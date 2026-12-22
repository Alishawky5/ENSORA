import { Router } from 'express';
import { z } from 'zod';
import { buildPrototypeDataset } from '../../src/lib/prototypeFixtures.ts';
import type { ServerConfig } from '../config/env.ts';
import { buildOpenApiSpec, renderDocsHtml } from '../docs/openapi.ts';
import type { MaintenanceJobRunner } from '../jobs/maintenanceJob.ts';
import type { AuthenticatedRequest } from '../middleware/auth.ts';
import { AppError } from '../middleware/security.ts';
import type { AdminAuthService } from '../services/adminAuthService.ts';
import type { CloudinaryService } from '../services/cloudinaryService.ts';
import type { ServerDataStore } from '../services/firebaseAdminStore.ts';
import type { PushService } from '../services/pushService.ts';

const toggleSchema = z.object({
  enabled: z.boolean(),
});

export function createPlatformRouter(opts: {
  config: ServerConfig;
  adminAuth: AdminAuthService;
  pushService: PushService;
  cloudinary: CloudinaryService;
  maintenance: MaintenanceJobRunner;
  serverDataStore: ServerDataStore;
  requireAdminAccess: (req: AuthenticatedRequest, res: any, next: any) => any;
}) {
  const router = Router();
  const isProd = opts.config.nodeEnv === 'production';

  router.get('/health', async (_req, res) => {
    const vaultStatus = await opts.adminAuth.getStatusAsync(undefined);
    const pushConfig = await opts.pushService.getPublicConfigAsync();
    const cloudinaryHealth = opts.cloudinary.getPublicHealth();
    const demoEnabled = isProd
      ? false
      : await opts.serverDataStore.getDemoEnabledState().catch(() => false);
    res.json({
      status: 'ok',
      service: 'linsora-backend',
      nodeEnv: opts.config.nodeEnv,
      persistence: 'firebase-firestore',
      databaseId: opts.config.firestoreDatabaseId,
      imagesOnly: true,
      videoUploadEnabled: false,
      cloudinary: cloudinaryHealth,
      cloudinaryConfigured: cloudinaryHealth.configured,
      maintenance: opts.maintenance.getStatus(),
      demoEnabled,
      webhookConfigured: Boolean(opts.config.paymentWebhookSecret),
      vapidConfigured: pushConfig.vapidConfigured,
      vapidEnvManaged: pushConfig.vapidEnvManaged,
      isDefaultAdminPasscode: vaultStatus.isDefaultPasscode,
      adminAuthConfigured: vaultStatus.authConfigured,
      adminPasscodeConfigured: vaultStatus.passcodeConfigured,
      adminSessionConfigured: vaultStatus.sessionConfigured,
      otpRecoveryAvailable: vaultStatus.otpRecoveryAvailable,
      hasRecoveryPhone: vaultStatus.hasRecoveryPhone,
    });
  });

  router.get('/admin/readiness', opts.requireAdminAccess, async (_req, res, next) => {
    try {
      const vaultStatus = await opts.adminAuth.getStatusAsync(undefined);
      const pushConfig = await opts.pushService.getPublicConfigAsync();
      const cloudinaryHealth = opts.cloudinary.getPublicHealth();
      const demoEnabled = isProd
        ? false
        : await opts.serverDataStore.getDemoEnabledState().catch(() => false);
      res.json({
        nodeEnv: opts.config.nodeEnv,
        firebaseProjectId: opts.config.firebaseProjectId,
        firestoreDatabaseId: opts.config.firestoreDatabaseId,
        bootstrapAdminConfigured: Boolean(opts.config.bootstrapAdminEmail),
        demoEnabled,
        imagesOnly: true,
        videoUploadEnabled: false,
        authConfigured: vaultStatus.authConfigured,
        passcodeConfigured: vaultStatus.passcodeConfigured,
        sessionConfigured: vaultStatus.sessionConfigured,
        otpRecoveryAvailable: vaultStatus.otpRecoveryAvailable,
        isDefaultAdminPasscode: vaultStatus.isDefaultPasscode,
        envManagedPasscode: vaultStatus.envManaged,
        hasRecoveryPhone: vaultStatus.hasRecoveryPhone,
        vapidConfigured: pushConfig.vapidConfigured,
        vapidEnvManaged: pushConfig.vapidEnvManaged,
        vapidPublicKey: pushConfig.vapidPublicKey,
        registeredPushDevices: pushConfig.totalRegisteredDevices,
        storageProvider: 'cloudinary',
        cloudinary: cloudinaryHealth,
        webhookConfigured: Boolean(opts.config.paymentWebhookSecret),
        ephemeralDiskFilesInUse: !isProd && !vaultStatus.envManaged,
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/docs.json', (req, res) => {
    const origin = `${req.protocol}://${req.get('host') || 'localhost'}`;
    res.json(buildOpenApiSpec(origin));
  });

  router.get('/docs', (_req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(renderDocsHtml());
  });

  router.get('/prototype/state', async (_req, res, next) => {
    try {
      if (isProd) {
        return res.json({ demoEnabled: false, data: null });
      }
      const enabled = await opts.serverDataStore.getDemoEnabledState().catch(() => false);
      return res.json({
        demoEnabled: enabled,
        data: enabled ? buildPrototypeDataset() : null,
      });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/prototype/toggle', opts.requireAdminAccess, async (req, res, next) => {
    try {
      if (isProd) {
        throw new AppError(
          403,
          'DEMO_DISABLED_IN_PRODUCTION',
          'الوضع التجريبي معطّل نهائياً في بيئة الإنتاج.'
        );
      }
      const parsed = toggleSchema.parse(req.body || {});
      await opts.serverDataStore.setDemoEnabledState(parsed.enabled);
      return res.json({ demoEnabled: parsed.enabled });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/jobs/status', opts.requireAdminAccess, (_req, res) => {
    return res.json(opts.maintenance.getStatus());
  });

  router.post('/jobs/run', opts.requireAdminAccess, async (_req, res, next) => {
    try {
      const summary = await opts.maintenance.runOnce();
      return res.json({ executed: true, summary });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
