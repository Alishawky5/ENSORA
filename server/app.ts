import express from 'express';
import path from 'path';
import { loadServerConfig, type ServerConfig } from './config/env.ts';
import { MaintenanceJobRunner } from './jobs/maintenanceJob.ts';
import {
  createAuthMiddleware,
  type AuthenticatedRequest,
  type FirebaseTokenVerifierFn,
} from './middleware/auth.ts';
import {
  corsMiddleware,
  errorHandlerMiddleware,
  securityHeadersMiddleware,
} from './middleware/security.ts';
import { createAccountRouter } from './routes/accountRoutes.ts';
import { createAdminAuthRouter } from './routes/adminAuthRoutes.ts';
import { createDomainRouter } from './routes/domainRoutes.ts';
import { createMediaRouter } from './routes/mediaRoutes.ts';
import { createNotificationRouter } from './routes/notificationRoutes.ts';
import { createPlatformRouter } from './routes/platformRoutes.ts';
import { createStudioRouter } from './routes/studioRoutes.ts';
import { AdminAuthService } from './services/adminAuthService.ts';
import { CloudinaryService } from './services/cloudinaryService.ts';
import {
  FirebaseAdminServerStore,
  type ServerDataStore,
} from './services/firebaseAdminStore.ts';
import {
  createFirestoreRestDataProvider,
  type FirestoreDataProvider,
} from './services/firestoreRestService.ts';
import { PaymentService } from './services/paymentService.ts';
import { PushService } from './services/pushService.ts';

export interface CreateAppOptions {
  configOverrides?: Partial<ServerConfig>;
  uploadsDir?: string;
  startMaintenance?: boolean;
  firestoreDataProvider?: FirestoreDataProvider;
  serverDataStore?: ServerDataStore;
  firebaseTokenVerifier?: FirebaseTokenVerifierFn;
  cloudinaryFetchImpl?: typeof fetch;
}

export function createKadrApp(options: CreateAppOptions = {}) {
  const baseConfig = loadServerConfig();
  const config: ServerConfig = {
    ...baseConfig,
    ...options.configOverrides,
  };

  const cloudinary = new CloudinaryService({
    config: config.cloudinary,
    maxImageMb: config.maxImageMb,
    fetchImpl: options.cloudinaryFetchImpl,
  });

  const serverDataStore: ServerDataStore =
    options.serverDataStore ||
    new FirebaseAdminServerStore({
      config,
      cloudinary,
    });

  const adminAuth = new AdminAuthService({
    nodeEnv: config.nodeEnv,
    envPasscode: config.adminPasscodeEnv,
    sessionSecret: config.adminSessionSecret,
    storeDir: options.uploadsDir,
    serverDataStore,
  });

  if (
    config.nodeEnv === 'production' &&
    (!adminAuth.isPasscodeConfigured() || !adminAuth.isSessionConfigured())
  ) {
    console.warn(
      '[LINSORA Security] Production Admin Vault disabled: configure ADMIN_PASSCODE (not 0000) and ADMIN_SESSION_SECRET (>= 16 chars) in environment variables.'
    );
  }

  const paymentService = new PaymentService(config.paymentWebhookSecret);
  const pushService = new PushService({
    nodeEnv: config.nodeEnv,
    vapidPublicKey: config.vapidPublicKey,
    vapidPrivateKey: config.vapidPrivateKey,
    vapidSubject: config.vapidSubject,
    serverDataStore,
  });

  if (config.nodeEnv === 'production' && !pushService.isEnvManaged()) {
    console.warn(
      '[LINSORA Security] VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY are not set in environment; Web Push delivery will be disabled in production.'
    );
  }

  const maintenance = new MaintenanceJobRunner({
    intervalMs: config.maintenanceIntervalMs,
    serverDataStore,
  });

  if (options.startMaintenance !== false) {
    maintenance.start();
  }

  const dataProvider = options.firestoreDataProvider || createFirestoreRestDataProvider(config);
  const auth = createAuthMiddleware(
    config,
    adminAuth,
    dataProvider,
    options.firebaseTokenVerifier,
    serverDataStore
  );

  const app = express();
  app.set('trust proxy', 1);
  app.use(securityHeadersMiddleware());
  app.use(corsMiddleware(config));
  app.use(
    express.json({
      limit: '2mb',
      verify: (req, _res, buf) => {
        if (buf.length <= 1024 * 1024) {
          (req as AuthenticatedRequest).rawBody = buf.toString('utf8');
        }
      },
    })
  );

  app.use(
    '/api/admin/auth',
    createAdminAuthRouter(adminAuth, {
      requireFirebaseAdminOnly: auth.requireFirebaseAdminOnly,
    })
  );
  app.use(
    '/api',
    createMediaRouter({
      cloudinary,
      dataProvider,
      serverDataStore,
      requireFirebaseAuth: auth.requireFirebaseAuth,
    })
  );
  app.use(
    '/api',
    createStudioRouter({
      serverDataStore,
      adminAuth,
      requireFirebaseAuth: auth.requireFirebaseAuth,
    })
  );
  app.use(
    '/api',
    createAccountRouter({
      serverDataStore,
      requireFirebaseAuth: auth.requireFirebaseAuth,
      requireAdminAccess: auth.requireAdminAccess,
    })
  );
  app.use(
    '/api',
    createPlatformRouter({
      config,
      adminAuth,
      pushService,
      cloudinary,
      maintenance,
      serverDataStore,
      requireAdminAccess: auth.requireAdminAccess,
    })
  );
  app.use(
    '/api',
    createDomainRouter({
      config,
      paymentService,
      dataProvider,
      requireFirebaseAuth: auth.requireFirebaseAuth,
      optionalFirebaseAuth: auth.optionalFirebaseAuth,
      requireAdminAccess: auth.requireAdminAccess,
    })
  );
  app.use(
    '/api',
    createNotificationRouter({
      pushService,
      requireFirebaseAuth: auth.requireFirebaseAuth,
      verifyAdminVaultHeaderAsync: (header) => adminAuth.verifyAdminTokenAsync(header),
    })
  );

  // Unknown API endpoints return structured JSON 404 rather than HTML SPA fallback
  app.use('/api', (req, res) => {
    const url = req.originalUrl || req.path || '';
    const isUploadRoute = url.includes('/media') || url.includes('/upload');
    res.status(404).json({
      success: false,
      error: isUploadRoute ? 'Upload endpoint not found' : 'API endpoint not found',
      code: 'API_NOT_FOUND',
    });
  });

  app.use(errorHandlerMiddleware);

  return {
    app,
    config,
    adminAuth,
    cloudinary,
    serverDataStore,
    paymentService,
    pushService,
    maintenance,
    cleanup: () => {
      maintenance.stop();
    },
  };
}

export function attachFrontendMiddleware(app: express.Express, nodeEnv: string) {
  // Absolute SPA fallback barrier: neither Vite dev server nor production static fallback may ever serve HTML under /api or /uploads
  app.use(['/api', '/uploads'], (req, res) => {
    const url = req.originalUrl || req.path || '';
    const isUploads = url.startsWith('/uploads');
    const isUploadRoute = url.includes('/media') || url.includes('/upload');
    res.status(404).json({
      success: false,
      error: isUploads
        ? 'Media file not found'
        : isUploadRoute
        ? 'Upload endpoint not found'
        : 'API endpoint not found',
      code: isUploads ? 'MEDIA_NOT_FOUND' : 'API_NOT_FOUND',
    });
  });

  if (nodeEnv !== 'production') {
    return import('vite').then(async ({ createServer: createViteServer }) => {
      app.get('/@vite/client', (_req, res) => {
        res.type('application/javascript').send(`
const sheetsMap = new Map();
function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style && style.parentNode) {
    style.parentNode.removeChild(style);
    sheetsMap.delete(id);
  }
}
function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    decline() {},
    on() {},
    off() {},
    send() {},
  };
}
function injectQuery(url, queryToInject) {
  if (url[0] !== '.' && url[0] !== '/') return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return \`\${pathname}?\${queryToInject}\${search ? '&' + search.slice(1) : ''}\${hash || ''}\`;
}
class ErrorOverlay extends HTMLElement {}
export { ErrorOverlay, createHotContext, injectQuery, removeStyle, updateStyle };
`);
      });
      const vite = await createViteServer({
        server: {
          middlewareMode: true,
          hmr: false,
          ws: false,
          watch: null,
        },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    });
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
    return Promise.resolve();
  }
}
