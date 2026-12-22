import { Router } from 'express';
import { z } from 'zod';
import type { AuthenticatedRequest } from '../middleware/auth.ts';
import { createRateLimiter } from '../middleware/security.ts';
import type { AdminAuthService } from '../services/adminAuthService.ts';

const loginSchema = z.object({
  password: z.string().min(1).max(128),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(4).max(64),
});

const recoveryPhoneSchema = z.object({
  phone: z.string().max(32),
});

const forgotSchema = z.object({
  phone: z.string().min(1).max(32),
});

const resetSchema = z.object({
  otp: z.string().min(4).max(12),
  newPassword: z.string().min(4).max(64),
});

export function createAdminAuthRouter(
  adminAuth: AdminAuthService,
  opts?: {
    requireFirebaseAdminOnly?: (req: AuthenticatedRequest, res: any, next: any) => any;
  }
) {
  const router = Router();
  const requireFirebaseAdmin =
    opts?.requireFirebaseAdminOnly || ((_req: AuthenticatedRequest, _res: any, next: any) => next());

  const authRateLimit = createRateLimiter({
    windowMs: 5 * 60 * 1000,
    maxRequests: 30,
    keyPrefix: 'admin_auth',
  });

  router.get(
    '/status',
    requireFirebaseAdmin,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const vaultHeader = req.headers['x-admin-vault-token'] as string | undefined;
        const status = await adminAuth.getStatusAsync(vaultHeader);
        res.json(status);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/login',
    requireFirebaseAdmin,
    authRateLimit,
    (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = loginSchema.parse(req.body || {});
        const key = `${req.ip || 'local'}:${req.authUser?.uid || 'anon'}`;
        const result = adminAuth.login(key, parsed.password);
        if (!result.ok) {
          return res.status(result.status).json({
            success: false,
            error: result.error,
            code: result.code,
          });
        }
        return res.json({
          token: result.token,
          isDefaultPasscode: result.isDefaultPasscode,
        });
      } catch (err) {
        return next(err);
      }
    }
  );

  router.post(
    '/logout',
    requireFirebaseAdmin,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const vaultHeader = req.headers['x-admin-vault-token'] as string | undefined;
        const result = await adminAuth.revokeToken(vaultHeader);
        return res.json({ loggedOut: true, ...result });
      } catch (err) {
        return next(err);
      }
    }
  );

  router.post(
    '/change-password',
    requireFirebaseAdmin,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const vaultHeader = req.headers['x-admin-vault-token'] as string | undefined;
        if (!(await adminAuth.verifyAdminTokenAsync(vaultHeader))) {
          return res.status(401).json({
            success: false,
            error: 'Admin vault authentication required',
            code: 'ADMIN_AUTH_REQUIRED',
          });
        }
        const parsed = changePasswordSchema.parse(req.body || {});
        const result = adminAuth.changePassword(parsed.currentPassword, parsed.newPassword);
        if (!result.ok) {
          return res.status(result.status).json({
            success: false,
            error: result.error,
            code: result.code,
          });
        }
        return res.json({ updated: result.updated, token: result.token });
      } catch (err) {
        return next(err);
      }
    }
  );

  router.post(
    '/recovery-phone',
    requireFirebaseAdmin,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const vaultHeader = req.headers['x-admin-vault-token'] as string | undefined;
        if (!(await adminAuth.verifyAdminTokenAsync(vaultHeader))) {
          return res.status(401).json({
            success: false,
            error: 'Admin vault authentication required',
            code: 'ADMIN_AUTH_REQUIRED',
          });
        }
        const parsed = recoveryPhoneSchema.parse(req.body || {});
        const result = await adminAuth.setRecoveryPhoneAsync(parsed.phone);
        if (!result.ok) {
          return res.status(result.status).json({
            success: false,
            error: result.error,
            code: result.code,
          });
        }
        return res.json({
          saved: result.saved,
          hasRecoveryPhone: result.hasRecoveryPhone,
          recoveryPhoneMasked: result.recoveryPhoneMasked,
          recoveryPhone: result.recoveryPhone,
        });
      } catch (err) {
        return next(err);
      }
    }
  );

  router.post(
    '/forgot',
    requireFirebaseAdmin,
    authRateLimit,
    (req: AuthenticatedRequest, res, next) => {
      try {
        if (adminAuth.isProductionMode() && !adminAuth.isOtpRecoveryAvailable()) {
          return res.status(503).json({
            success: false,
            code: 'OTP_RECOVERY_UNAVAILABLE',
            error:
              'Account recovery via OTP is unavailable in production because no live SMS or WhatsApp provider is configured.',
          });
        }
        const parsed = forgotSchema.parse(req.body || {});
        const result = adminAuth.requestOtp(parsed.phone);
        if (!result.ok) {
          return res.status(result.status).json({
            success: false,
            error: result.error,
            code: result.code,
          });
        }
        const responsePayload: {
          sent: boolean;
          deliveryMode: string;
          maskedPhone: string;
          previewOtp?: string;
        } = {
          sent: result.sent,
          deliveryMode: result.deliveryMode,
          maskedPhone: result.maskedPhone,
        };
        if (!adminAuth.isProductionMode() && result.previewOtp) {
          responsePayload.previewOtp = result.previewOtp;
        }
        return res.json(responsePayload);
      } catch (err) {
        return next(err);
      }
    }
  );

  router.post(
    '/reset',
    requireFirebaseAdmin,
    authRateLimit,
    (req: AuthenticatedRequest, res, next) => {
      try {
        if (adminAuth.isProductionMode() && !adminAuth.isOtpRecoveryAvailable()) {
          return res.status(503).json({
            success: false,
            code: 'OTP_RECOVERY_UNAVAILABLE',
            error:
              'Account recovery via OTP is unavailable in production because no live SMS or WhatsApp provider is configured.',
          });
        }
        const parsed = resetSchema.parse(req.body || {});
        const result = adminAuth.resetWithOtp(parsed.otp, parsed.newPassword);
        if (!result.ok) {
          return res.status(result.status).json({
            success: false,
            error: result.error,
            code: result.code,
          });
        }
        return res.json({ reset: result.reset, token: result.token });
      } catch (err) {
        return next(err);
      }
    }
  );

  return router;
}
