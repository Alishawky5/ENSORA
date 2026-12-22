import type { NextFunction, Request, Response } from 'express';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import type { UserAccount } from '../../src/types/platform.ts';
import type { ServerConfig } from '../config/env.ts';
import type { AdminAuthService } from '../services/adminAuthService.ts';
import type { ServerDataStore } from '../services/firebaseAdminStore.ts';
import type { FirestoreDataProvider } from '../services/firestoreRestService.ts';

export interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  name?: string;
  isBootstrapAdmin: boolean;
  isAdmin?: boolean;
  idToken: string;
}

export interface AuthenticatedRequest extends Request {
  authUser?: VerifiedFirebaseUser;
  adminVaultUnlocked?: boolean;
  rawBody?: string;
}

export type FirebaseTokenVerifierFn = (
  authHeader: string | undefined,
  projectId: string,
  bootstrapAdminEmail?: string
) => Promise<VerifiedFirebaseUser | null>;

let firebaseAdminInitialized = false;

export function ensureFirebaseAuthVerifier(projectId: string) {
  if (!firebaseAdminInitialized && getApps().length === 0) {
    // Initialize with projectId ONLY — verifyIdToken requires zero IAM permissions.
    initializeApp({ projectId });
    firebaseAdminInitialized = true;
  } else {
    firebaseAdminInitialized = true;
  }
}

export async function verifyFirebaseBearerToken(
  authHeader: string | undefined,
  projectId: string,
  bootstrapAdminEmail = ''
): Promise<VerifiedFirebaseUser | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token || token.split('.').length !== 3) return null;

  try {
    ensureFirebaseAuthVerifier(projectId);
    const decoded = await getAuth().verifyIdToken(token);
    const email = (decoded.email || '').trim().toLowerCase();
    const emailVerified = Boolean(decoded.email_verified);
    const normalizedBootstrap = (bootstrapAdminEmail || '').trim().toLowerCase();
    return {
      uid: decoded.uid,
      email,
      emailVerified,
      name: typeof decoded.name === 'string' ? decoded.name : undefined,
      isBootstrapAdmin: Boolean(normalizedBootstrap) && email === normalizedBootstrap && emailVerified,
      idToken: token,
    };
  } catch {
    return null;
  }
}

export function evaluateUserAccountRestriction(
  account: Pick<UserAccount, 'status' | 'banExpiresAt' | 'banExpiresAtMs' | 'banReason'> | null,
  nowMs = Date.now()
): {
  restricted: boolean;
  code?: 'ACCOUNT_SUSPENDED' | 'ACCOUNT_TEMP_BANNED';
  message?: string;
  banExpiresAt?: string;
  banReason?: string;
} {
  if (!account) {
    return { restricted: false };
  }
  if (account.status === 'suspended') {
    return {
      restricted: true,
      code: 'ACCOUNT_SUSPENDED',
      banReason: account.banReason,
      message: account.banReason
        ? `تم إيقاف هذا الحساب من الإدارة: ${account.banReason}`
        : 'تم إيقاف هذا الحساب من الإدارة ولا يمكن تنفيذ العمليات عبر المنصة.',
    };
  }
  if (account.status === 'temp_banned') {
    const expiresMs =
      typeof account.banExpiresAtMs === 'number' && account.banExpiresAtMs > 0
        ? account.banExpiresAtMs
        : account.banExpiresAt
        ? new Date(account.banExpiresAt).getTime()
        : 0;
    if (!expiresMs || Number.isNaN(expiresMs) || expiresMs > nowMs) {
      return {
        restricted: true,
        code: 'ACCOUNT_TEMP_BANNED',
        banExpiresAt: account.banExpiresAt,
        banReason: account.banReason,
        message: account.banExpiresAt
          ? `حسابك محظور مؤقتاً حتى ${account.banExpiresAt.slice(0, 16).replace('T', ' ')}`
          : 'حسابك محظور مؤقتاً ولا يمكنك تنفيذ هذه العملية حالياً.',
      };
    }
  }
  return { restricted: false };
}

export function createAuthMiddleware(
  config: ServerConfig,
  adminAuth: AdminAuthService,
  dataProvider?: FirestoreDataProvider,
  tokenVerifier: FirebaseTokenVerifierFn = verifyFirebaseBearerToken,
  serverDataStore?: ServerDataStore
) {
  const resolveVerifiedUser = async (authHeader: string | undefined) => {
    const verified = await tokenVerifier(
      authHeader,
      config.firebaseProjectId,
      config.bootstrapAdminEmail
    );
    if (!verified) return null;

    let isAdmin =
      verified.isBootstrapAdmin ||
      (Boolean(config.bootstrapAdminEmail) &&
        verified.email === config.bootstrapAdminEmail &&
        verified.emailVerified);

    if (!isAdmin && serverDataStore) {
      isAdmin = await serverDataStore.isAdminDoc(verified.uid).catch(() => false);
    }
    if (!isAdmin && dataProvider) {
      isAdmin = await dataProvider.isAdminDoc(verified.uid, verified.idToken).catch(() => false);
    }

    const userWithAdmin: VerifiedFirebaseUser = {
      ...verified,
      isBootstrapAdmin:
        verified.isBootstrapAdmin ||
        (Boolean(config.bootstrapAdminEmail) &&
          verified.email === config.bootstrapAdminEmail &&
          verified.emailVerified),
      isAdmin,
    };

    if (isAdmin) {
      return { user: userWithAdmin, restriction: { restricted: false as const } };
    }

    const account = serverDataStore
      ? await serverDataStore.getUserAccount(verified.uid).catch(() => null)
      : dataProvider
      ? await dataProvider.getUserAccount(verified.uid, verified.idToken).catch(() => null)
      : null;

    const restriction = evaluateUserAccountRestriction(account);
    return { user: userWithAdmin, restriction };
  };

  const requireFirebaseAuth = async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ) => {
    try {
      const resolved = await resolveVerifiedUser(req.headers.authorization);
      if (!resolved) {
        return res.status(401).json({
          error: 'Valid Firebase Authentication Bearer token is required',
          code: 'UNAUTHORIZED',
        });
      }
      if (resolved.restriction.restricted) {
        return res.status(403).json({
          success: false,
          error: resolved.restriction.message || 'Account access restricted',
          code: resolved.restriction.code || 'ACCOUNT_SUSPENDED',
          banExpiresAt: resolved.restriction.banExpiresAt,
        });
      }
      req.authUser = resolved.user;
      return next();
    } catch (err) {
      return next(err);
    }
  };

  const optionalFirebaseAuth = async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ) => {
    try {
      const resolved = await resolveVerifiedUser(req.headers.authorization);
      if (resolved) {
        if (resolved.restriction.restricted) {
          return res.status(403).json({
            success: false,
            error: resolved.restriction.message || 'Account access restricted',
            code: resolved.restriction.code || 'ACCOUNT_SUSPENDED',
            banExpiresAt: resolved.restriction.banExpiresAt,
          });
        }
        req.authUser = resolved.user;
      }
      return next();
    } catch {
      return next();
    }
  };

  // Requires a valid Firebase ID token belonging to an active Administrator (admins/{uid} or BOOTSTRAP_ADMIN_EMAIL)
  const requireFirebaseAdminOnly = async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ) => {
    try {
      const resolved = await resolveVerifiedUser(req.headers.authorization);
      if (!resolved) {
        return res.status(401).json({
          success: false,
          error: 'Admin Firebase Authentication Bearer token is required',
          code: 'UNAUTHORIZED',
        });
      }
      if (resolved.restriction.restricted) {
        return res.status(403).json({
          success: false,
          error: resolved.restriction.message || 'Admin account restricted',
          code: resolved.restriction.code || 'ACCOUNT_SUSPENDED',
        });
      }
      if (!resolved.user.isAdmin && !resolved.user.isBootstrapAdmin) {
        return res.status(403).json({
          success: false,
          error: 'Administrator account privileges are required',
          code: 'ADMIN_ACCOUNT_REQUIRED',
        });
      }
      req.authUser = resolved.user;
      return next();
    } catch (err) {
      return next(err);
    }
  };

  // Dual-factor Admin guard: requires BOTH verified Firebase Admin AND non-revoked X-Admin-Vault-Token
  const requireAdminAccess = async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ) => {
    try {
      const resolved = await resolveVerifiedUser(req.headers.authorization);
      if (!resolved) {
        return res.status(401).json({
          success: false,
          error: 'Admin Firebase Authentication Bearer token is required',
          code: 'UNAUTHORIZED',
        });
      }
      if (resolved.restriction.restricted) {
        return res.status(403).json({
          success: false,
          error: resolved.restriction.message || 'Admin account restricted',
          code: resolved.restriction.code || 'ACCOUNT_SUSPENDED',
        });
      }
      if (!resolved.user.isAdmin && !resolved.user.isBootstrapAdmin) {
        return res.status(403).json({
          success: false,
          error: 'Administrator account privileges are required',
          code: 'ADMIN_ACCOUNT_REQUIRED',
        });
      }
      req.authUser = resolved.user;

      const vaultHeader = req.headers['x-admin-vault-token'] as string | undefined;
      if (!vaultHeader || !(await adminAuth.verifyAdminTokenAsync(vaultHeader))) {
        return res.status(401).json({
          success: false,
          error: 'Valid Admin Vault session token (X-Admin-Vault-Token) is required',
          code: 'ADMIN_VAULT_REQUIRED',
        });
      }
      req.adminVaultUnlocked = true;
      return next();
    } catch (err) {
      return next(err);
    }
  };

  return {
    requireFirebaseAuth,
    optionalFirebaseAuth,
    requireFirebaseAdminOnly,
    requireAdminVault: requireAdminAccess,
    requireAdminAccess,
  };
}
