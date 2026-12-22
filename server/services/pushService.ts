import crypto from 'crypto';
import { z } from 'zod';
import { AppError } from '../middleware/security.ts';
import type { ServerDataStore } from './firebaseAdminStore.ts';

export const pushSubscriptionSchema = z.object({
  endpoint: z.string().url().max(1000),
  keys: z.object({
    p256dh: z.string().min(16).max(256),
    auth: z.string().min(8).max(128),
  }),
});

export const pushDispatchSchema = z.object({
  recipientId: z.string().min(1).max(128),
  type: z.enum(['message', 'booking', 'system']).default('message'),
  titleAr: z.string().min(1).max(160),
  titleEn: z.string().min(1).max(160),
  bodyAr: z.string().max(400).optional().default(''),
  bodyEn: z.string().max(400).optional().default(''),
  linkView: z.string().max(40).optional().default('chat'),
  linkTargetId: z.string().max(160).optional().default(''),
});

export interface StoredPushSubscription {
  id: string;
  userUid: string;
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
  userAgent: string;
  createdAt: string;
  updatedAt: string;
}

function toBase64Url(buf: Buffer): string {
  return buf.toString('base64url');
}

function fromBase64Url(val: string): Buffer {
  return Buffer.from(val, 'base64url');
}

export function createVapidJwtHeader(opts: {
  audience: string;
  subject: string;
  vapidPublicKey: string;
  vapidPrivateKey: string;
}): string {
  const pubRaw = fromBase64Url(opts.vapidPublicKey);
  if (pubRaw.length !== 65 || pubRaw[0] !== 0x04) {
    throw new AppError(500, 'INVALID_VAPID_PUBLIC_KEY', 'VAPID public key must be 65-byte uncompressed P-256 point');
  }
  const privRaw = fromBase64Url(opts.vapidPrivateKey);
  if (privRaw.length !== 32) {
    throw new AppError(500, 'INVALID_VAPID_PRIVATE_KEY', 'VAPID private key must be 32-byte P-256 scalar');
  }

  const privateKey = crypto.createPrivateKey({
    key: {
      kty: 'EC',
      crv: 'P-256',
      x: toBase64Url(pubRaw.subarray(1, 33)),
      y: toBase64Url(pubRaw.subarray(33, 65)),
      d: toBase64Url(privRaw),
    },
    format: 'jwk',
  });

  const headerB64 = toBase64Url(Buffer.from(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claimsB64 = toBase64Url(
    Buffer.from(
      JSON.stringify({
        aud: opts.audience,
        exp: Math.floor(Date.now() / 1000) + 12 * 3600,
        sub: opts.subject,
      })
    )
  );
  const signingInput = `${headerB64}.${claimsB64}`;
  const sig = crypto.sign('sha256', Buffer.from(signingInput), {
    key: privateKey,
    dsaEncoding: 'ieee-p1363',
  });

  return `vapid t=${signingInput}.${toBase64Url(sig)}, k=${opts.vapidPublicKey}`;
}

export function encryptWebPushPayload(
  payloadText: string,
  subscription: { keys: { p256dh: string; auth: string } }
): Buffer {
  const clientPublic = fromBase64Url(subscription.keys.p256dh);
  const clientAuth = fromBase64Url(subscription.keys.auth);

  const serverEcdh = crypto.createECDH('prime256v1');
  const serverPublic = serverEcdh.generateKeys();
  const sharedSecret = serverEcdh.computeSecret(clientPublic);

  const salt = crypto.randomBytes(16);
  const infoKey = Buffer.concat([
    Buffer.from('WebPush: info\0', 'utf8'),
    clientPublic,
    serverPublic,
  ]);
  const prk = Buffer.from(crypto.hkdfSync('sha256', sharedSecret, clientAuth, infoKey, 32));
  const cek = Buffer.from(
    crypto.hkdfSync('sha256', prk, salt, Buffer.from('Content-Encoding: aes128gcm\0', 'utf8'), 16)
  );
  const nonce = Buffer.from(
    crypto.hkdfSync('sha256', prk, salt, Buffer.from('Content-Encoding: nonce\0', 'utf8'), 12)
  );

  const plaintext = Buffer.concat([Buffer.from(payloadText, 'utf8'), Buffer.from([0x02])]);
  const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();

  const header = Buffer.alloc(21 + serverPublic.length);
  salt.copy(header, 0);
  header.writeUInt32BE(4096, 16);
  header.writeUInt8(serverPublic.length, 20);
  serverPublic.copy(header, 21);

  return Buffer.concat([header, encrypted, authTag]);
}

export class PushService {
  private readonly vapidPublicKey: string;
  private readonly vapidPrivateKey: string;
  private readonly vapidSubject: string;
  private readonly vapidEnvManaged: boolean;
  private readonly serverDataStore?: ServerDataStore;
  private readonly memorySubs = new Map<string, StoredPushSubscription>();

  constructor(opts: {
    vapidPublicKey?: string;
    vapidPrivateKey?: string;
    vapidSubject?: string;
    nodeEnv?: string;
    serverDataStore?: ServerDataStore;
  }) {
    const isProduction =
      (opts.nodeEnv || process.env.NODE_ENV || 'development').trim().toLowerCase() === 'production';
    this.vapidSubject = (opts.vapidSubject || 'mailto:support@linsora.app').trim();
    this.serverDataStore = opts.serverDataStore;

    const envPub = (opts.vapidPublicKey || '').trim();
    const envPriv = (opts.vapidPrivateKey || '').trim();
    if (envPub && envPriv) {
      this.vapidPublicKey = envPub;
      this.vapidPrivateKey = envPriv;
      this.vapidEnvManaged = true;
    } else if (isProduction) {
      this.vapidPublicKey = '';
      this.vapidPrivateKey = '';
      this.vapidEnvManaged = false;
    } else {
      // Ephemeral in-memory VAPID pair for non-production development/testing only (no container disk files)
      const ecdh = crypto.createECDH('prime256v1');
      ecdh.generateKeys();
      this.vapidPublicKey = toBase64Url(ecdh.getPublicKey());
      this.vapidPrivateKey = toBase64Url(ecdh.getPrivateKey());
      this.vapidEnvManaged = false;
    }
  }

  private makeKey(userUid: string, endpoint: string): string {
    return crypto.createHash('sha256').update(`${userUid}::${endpoint}`).digest('hex').slice(0, 24);
  }

  isVapidConfigured(): boolean {
    return Boolean(this.vapidPublicKey && this.vapidPrivateKey);
  }

  isEnvManaged(): boolean {
    return this.vapidEnvManaged;
  }

  async getPublicConfigAsync() {
    const allSubs = this.serverDataStore
      ? await this.serverDataStore.listAllPushSubscriptions().catch(() => [])
      : Array.from(this.memorySubs.values());
    return {
      vapidConfigured: this.isVapidConfigured(),
      vapidEnvManaged: this.vapidEnvManaged,
      vapidPublicKey: this.vapidPublicKey || null,
      totalRegisteredDevices: allSubs.length,
    };
  }

  getPublicConfig() {
    return {
      vapidConfigured: this.isVapidConfigured(),
      vapidEnvManaged: this.vapidEnvManaged,
      vapidPublicKey: this.vapidPublicKey || null,
      totalRegisteredDevices: this.memorySubs.size,
    };
  }

  async registerSubscription(params: {
    userUid: string;
    endpoint: string;
    keys: { p256dh: string; auth: string };
    userAgent?: string;
  }): Promise<StoredPushSubscription> {
    const id = this.makeKey(params.userUid, params.endpoint);
    const now = new Date().toISOString();
    const record: StoredPushSubscription = {
      id,
      userUid: params.userUid,
      endpoint: params.endpoint,
      keys: params.keys,
      userAgent: String(params.userAgent || '').slice(0, 200),
      createdAt: now,
      updatedAt: now,
    };
    this.memorySubs.set(id, record);
    if (this.serverDataStore) {
      await this.serverDataStore.savePushSubscription(record);
    }
    return record;
  }

  async unregisterSubscription(userUid: string, endpoint: string): Promise<boolean> {
    const id = this.makeKey(userUid, endpoint);
    const memRemoved = this.memorySubs.delete(id);
    if (this.serverDataStore) {
      const storeRemoved = await this.serverDataStore.deletePushSubscription(id);
      return memRemoved || storeRemoved;
    }
    return memRemoved;
  }

  async listUserSubscriptions(userUid: string): Promise<StoredPushSubscription[]> {
    if (this.serverDataStore) {
      const stored = await this.serverDataStore.listUserPushSubscriptions(userUid).catch(() => []);
      if (stored.length > 0) return stored;
    }
    return Array.from(this.memorySubs.values()).filter((s) => s.userUid === userUid);
  }

  async dispatchPushToUser(
    recipientId: string,
    payload: {
      title: string;
      body: string;
      tag?: string;
      linkView?: string;
      linkTargetId?: string;
    }
  ): Promise<{
    attempted: number;
    delivered: number;
    mode: 'web_push_vapid' | 'live_session_sw_only';
  }> {
    const targets = await this.listUserSubscriptions(recipientId);
    if (!this.isVapidConfigured() || targets.length === 0) {
      return {
        attempted: targets.length,
        delivered: 0,
        mode: this.isVapidConfigured() ? 'web_push_vapid' : 'live_session_sw_only',
      };
    }

    const bodyJson = JSON.stringify(payload);
    let delivered = 0;

    for (const sub of targets) {
      try {
        const parsedUrl = new URL(sub.endpoint);
        const authorization = createVapidJwtHeader({
          audience: `${parsedUrl.protocol}//${parsedUrl.host}`,
          subject: this.vapidSubject,
          vapidPublicKey: this.vapidPublicKey,
          vapidPrivateKey: this.vapidPrivateKey,
        });
        const encryptedBody = encryptWebPushPayload(bodyJson, sub);

        const res = await fetch(sub.endpoint, {
          method: 'POST',
          headers: {
            TTL: '86400',
            Urgency: 'high',
            Authorization: authorization,
            'Content-Encoding': 'aes128gcm',
            'Content-Type': 'application/octet-stream',
            'Content-Length': String(encryptedBody.length),
          },
          body: new Uint8Array(encryptedBody),
        });

        if (res.status === 201 || res.status === 200 || res.status === 202) {
          delivered += 1;
        } else if (res.status === 404 || res.status === 410) {
          this.memorySubs.delete(sub.id);
          if (this.serverDataStore) {
            await this.serverDataStore.deletePushSubscription(sub.id).catch(() => undefined);
          }
        }
      } catch {
        // Ignore single endpoint failure
      }
    }

    return {
      attempted: targets.length,
      delivered,
      mode: 'web_push_vapid',
    };
  }
}
