import { Router } from 'express';
import type { AuthenticatedRequest } from '../middleware/auth.ts';
import { AppError, createRateLimiter } from '../middleware/security.ts';
import {
  pushDispatchSchema,
  PushService,
  pushSubscriptionSchema,
} from '../services/pushService.ts';

const SAFE_CLIENT_LINK_VIEWS = new Set([
  'chat',
  'studio',
  'profile',
  'home',
  'search',
  'posts',
  'videos',
  'plans',
]);

export function assertPushDispatchAuthorized(params: {
  senderUid: string;
  isAdmin: boolean;
  recipientId: string;
  type: 'message' | 'booking' | 'system';
  linkView: string;
}) {
  if (!params.isAdmin) {
    if (params.type === 'system') {
      throw new AppError(403, 'FORBIDDEN_SYSTEM_PUSH', 'Only administrators can dispatch system alerts');
    }
    if (params.linkView === 'admin' || !SAFE_CLIENT_LINK_VIEWS.has(params.linkView)) {
      throw new AppError(403, 'FORBIDDEN_PUSH_TARGET', 'Invalid notification linkView for standard user');
    }
    if (params.recipientId === params.senderUid) {
      throw new AppError(400, 'SELF_PUSH_NOT_ALLOWED', 'Cannot dispatch push notifications to self');
    }
  }
}

export function createNotificationRouter(opts: {
  pushService: PushService;
  requireFirebaseAuth: (req: AuthenticatedRequest, res: any, next: any) => any;
  verifyAdminVaultHeaderAsync?: (header?: string) => Promise<boolean>;
}) {
  const router = Router();
  const dispatchLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: 120,
    keyPrefix: 'push_dispatch',
  });

  router.get('/notifications/push-config', async (_req, res, next) => {
    try {
      res.json(await opts.pushService.getPublicConfigAsync());
    } catch (err) {
      next(err);
    }
  });

  router.get(
    '/notifications/push-subscription',
    opts.requireFirebaseAuth,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const subs = await opts.pushService.listUserSubscriptions(req.authUser!.uid);
        res.json({
          count: subs.length,
          subscriptions: subs.map((s) => ({
            id: s.id,
            endpoint: s.endpoint,
            updatedAt: s.updatedAt,
          })),
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/notifications/push-subscription',
    opts.requireFirebaseAuth,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = pushSubscriptionSchema.parse(req.body || {});
        const saved = await opts.pushService.registerSubscription({
          userUid: req.authUser!.uid,
          endpoint: parsed.endpoint,
          keys: parsed.keys,
          userAgent: req.headers['user-agent'] || '',
        });
        return res.json({
          subscribed: true,
          id: saved.id,
          vapidConfigured: opts.pushService.isVapidConfigured(),
        });
      } catch (err) {
        return next(err);
      }
    }
  );

  router.delete(
    '/notifications/push-subscription',
    opts.requireFirebaseAuth,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const endpoint = typeof req.body?.endpoint === 'string' ? req.body.endpoint : '';
        const removed = endpoint
          ? await opts.pushService.unregisterSubscription(req.authUser!.uid, endpoint)
          : false;
        return res.json({ unsubscribed: removed });
      } catch (err) {
        return next(err);
      }
    }
  );

  router.post(
    '/notifications/push-dispatch',
    opts.requireFirebaseAuth,
    dispatchLimiter,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = pushDispatchSchema.parse(req.body || {});
        const hasAdminVault = opts.verifyAdminVaultHeaderAsync
          ? await opts.verifyAdminVaultHeaderAsync(
              req.headers['x-admin-vault-token'] as string | undefined
            )
          : false;
        const isAdmin = Boolean(
          (req.authUser?.isAdmin || req.authUser?.isBootstrapAdmin) && hasAdminVault
        );

        assertPushDispatchAuthorized({
          senderUid: req.authUser!.uid,
          isAdmin,
          recipientId: parsed.recipientId,
          type: parsed.type,
          linkView: parsed.linkView,
        });

        const title = parsed.type === 'message' ? 'يوجد لديك رسالة جديدة' : parsed.titleAr;
        const body =
          parsed.bodyAr || parsed.bodyEn || parsed.titleAr || 'لديك إشعار جديد في LINSORA';

        const result = await opts.pushService.dispatchPushToUser(parsed.recipientId, {
          title,
          body,
          tag: `linsora-${parsed.type}-${parsed.linkTargetId || 'general'}`,
          linkView: parsed.linkView,
          linkTargetId: parsed.linkTargetId,
        });

        return res.json({ ok: true, ...result });
      } catch (err) {
        return next(err);
      }
    }
  );

  return router;
}
