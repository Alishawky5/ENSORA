import firebaseConfig from '../../firebase-applet-config.json' with { type: 'json' };

export type StorageProvider = 'local' | 'gcs' | 's3';

export interface CloudinaryConfig {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
  folder: string;
}

export interface ServerConfig {
  port: number;
  nodeEnv: string;
  appUrl: string;
  firebaseProjectId: string;
  firestoreDatabaseId: string;
  adminPasscodeEnv: string;
  adminSessionSecret: string;
  paymentWebhookSecret: string;
  storageProvider: StorageProvider;
  gcsBucket: string;
  s3Bucket: string;
  cloudinary: CloudinaryConfig;
  maxImageMb: number;
  bootstrapAdminEmail: string;
  minVerifiedReviewsPublic: number;
  maintenanceIntervalMs: number;
  allowedOrigins: string[];
  vapidPublicKey: string;
  vapidPrivateKey: string;
  vapidSubject: string;
}

export function loadServerConfig(): ServerConfig {
  const storageRaw = (process.env.STORAGE_PROVIDER || 'local').trim().toLowerCase();
  const storageProvider: StorageProvider =
    storageRaw === 'gcs' || storageRaw === 's3' ? storageRaw : 'local';

  const allowedOrigins = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const appUrl = (process.env.APP_URL || '').trim();
  if (appUrl && !allowedOrigins.includes(appUrl)) {
    allowedOrigins.push(appUrl);
  }

  const rawBootstrapEmail = (process.env.BOOTSTRAP_ADMIN_EMAIL || '').trim().toLowerCase();
  const bootstrapAdminEmail =
    rawBootstrapEmail === 'none' || rawBootstrapEmail === 'disabled'
      ? ''
      : rawBootstrapEmail || 'bodamohamed90301503@gmail.com';

  return {
    port: Number(process.env.PORT) || 3000,
    nodeEnv: process.env.NODE_ENV || 'development',
    appUrl,
    firebaseProjectId: firebaseConfig.projectId,
    firestoreDatabaseId: firebaseConfig.firestoreDatabaseId,
    adminPasscodeEnv: (process.env.ADMIN_PASSCODE || '').trim(),
    adminSessionSecret: (process.env.ADMIN_SESSION_SECRET || '').trim(),
    paymentWebhookSecret: (process.env.PAYMENT_WEBHOOK_SECRET || '').trim(),
    storageProvider,
    gcsBucket: (process.env.GCS_BUCKET || '').trim(),
    s3Bucket: (process.env.S3_BUCKET || '').trim(),
    cloudinary: {
      cloudName: (process.env.CLOUDINARY_CLOUD_NAME || '').trim(),
      apiKey: (process.env.CLOUDINARY_API_KEY || '').trim(),
      apiSecret: (process.env.CLOUDINARY_API_SECRET || '').trim(),
      folder: (process.env.CLOUDINARY_FOLDER || 'linsora')
        .trim()
        .replace(/^\/+|\/+$/g, '') || 'linsora',
    },
    maxImageMb: Math.max(1, Math.min(50, Number(process.env.UPLOAD_MAX_IMAGE_MB) || 10)),
    bootstrapAdminEmail,
    minVerifiedReviewsPublic: Math.max(1, Number(process.env.MIN_VERIFIED_REVIEWS_PUBLIC) || 3),
    maintenanceIntervalMs: Math.max(
      15_000,
      Number(process.env.MAINTENANCE_INTERVAL_MS) || 300_000
    ),
    allowedOrigins,
    vapidPublicKey: (process.env.VAPID_PUBLIC_KEY || '').trim(),
    vapidPrivateKey: (process.env.VAPID_PRIVATE_KEY || '').trim(),
    vapidSubject: (process.env.VAPID_SUBJECT || 'mailto:support@linsora.app').trim(),
  };
}
