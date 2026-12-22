import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { ServerDataStore } from './firebaseAdminStore.ts';

interface PendingOtp {
  codeHash: string;
  expiresAt: number;
  attempts: number;
}

export interface AdminAuthOptions {
  nodeEnv?: string;
  envPasscode?: string;
  sessionSecret?: string;
  storeDir?: string;
  hasLiveOtpProvider?: boolean;
  serverDataStore?: ServerDataStore;
}

export interface VerifiedAdminVaultClaims {
  scope: string;
  iat: number;
  exp: number;
  jti: string;
}

const DEV_INITIAL_PASSCODE = ['0', '0', '0', '0'].join('');
const ADMIN_VAULT_SCOPE = 'linsora_admin_vault';

export class AdminAuthService {
  private readonly isProduction: boolean;
  private readonly hasLiveOtpProvider: boolean;
  private readonly sessionSecret: string | null;
  private readonly envPasscodeHash: string | null;
  private readonly envPasscodeConfigured: boolean;
  private readonly weakEnvPasscodeRejected: boolean;
  private readonly vaultFilePath: string | null;
  private readonly serverDataStore?: ServerDataStore;
  private adminPasscodeHash: string | null = null;
  private isDefaultPasscode: boolean = false;
  private adminRecoveryPhone: string = '';
  private pendingOtp: PendingOtp | null = null;
  private readonly loginAttempts = new Map<string, { count: number; resetAt: number }>();
  private readonly revokedJtis = new Map<string, number>();

  constructor(opts: AdminAuthOptions = {}) {
    this.isProduction =
      (opts.nodeEnv || process.env.NODE_ENV || 'development').trim().toLowerCase() === 'production';
    this.hasLiveOtpProvider = Boolean(opts.hasLiveOtpProvider);
    this.serverDataStore = opts.serverDataStore;

    const rawEnvPasscode = (opts.envPasscode || '').trim();
    this.weakEnvPasscodeRejected =
      this.isProduction && rawEnvPasscode.length > 0 && rawEnvPasscode === DEV_INITIAL_PASSCODE;

    const envPasscodeValid = this.isProduction
      ? rawEnvPasscode.length > 0 && rawEnvPasscode !== DEV_INITIAL_PASSCODE
      : rawEnvPasscode.length > 0;

    if (envPasscodeValid) {
      this.envPasscodeHash = this.hashPasscode(rawEnvPasscode);
      this.envPasscodeConfigured = true;
    } else {
      this.envPasscodeHash = null;
      this.envPasscodeConfigured = false;
    }

    // Never persist secrets or vault state to container disk in production
    this.vaultFilePath =
      !this.isProduction && opts.storeDir
        ? path.join(path.resolve(opts.storeDir), '.admin-vault.json')
        : null;

    let loaded: {
      sessionSecret?: string;
      adminPasscodeHash?: string;
      isDefaultPasscode?: boolean;
      adminRecoveryPhone?: string;
    } = {};
    if (this.vaultFilePath) {
      try {
        fs.mkdirSync(path.dirname(this.vaultFilePath), { recursive: true });
        if (fs.existsSync(this.vaultFilePath)) {
          loaded = JSON.parse(fs.readFileSync(this.vaultFilePath, 'utf8')) || {};
        }
      } catch {
        loaded = {};
      }
    }

    const rawEnvSecret = (opts.sessionSecret || '').trim();
    if (this.isProduction) {
      this.sessionSecret = rawEnvSecret.length >= 16 ? rawEnvSecret : null;
      this.adminPasscodeHash = null;
      this.isDefaultPasscode = false;
    } else {
      this.sessionSecret =
        rawEnvSecret ||
        (typeof loaded.sessionSecret === 'string' && loaded.sessionSecret.length >= 32
          ? loaded.sessionSecret
          : crypto.randomBytes(32).toString('hex'));

      if (
        typeof loaded.adminPasscodeHash === 'string' &&
        loaded.adminPasscodeHash.includes(':')
      ) {
        this.adminPasscodeHash = loaded.adminPasscodeHash;
        this.isDefaultPasscode = Boolean(loaded.isDefaultPasscode);
      } else if (!this.envPasscodeConfigured) {
        this.adminPasscodeHash = this.hashPasscode(DEV_INITIAL_PASSCODE);
        this.isDefaultPasscode = true;
      }
    }

    this.adminRecoveryPhone =
      typeof loaded.adminRecoveryPhone === 'string' ? loaded.adminRecoveryPhone : '';

    this.persistLocalDevVaultState();
  }

  private persistLocalDevVaultState() {
    if (!this.vaultFilePath || this.isProduction) return;
    try {
      const tmp = `${this.vaultFilePath}.${process.pid}.tmp`;
      const payload = JSON.stringify(
        {
          sessionSecret: this.sessionSecret,
          adminPasscodeHash: this.adminPasscodeHash,
          isDefaultPasscode: this.isDefaultPasscode,
          adminRecoveryPhone: this.adminRecoveryPhone,
          updatedAt: new Date().toISOString(),
        },
        null,
        2
      );
      fs.writeFileSync(tmp, payload, { encoding: 'utf8', mode: 0o600 });
      fs.renameSync(tmp, this.vaultFilePath);
    } catch {
      // Non-fatal on read-only filesystem
    }
  }

  private hashPasscode(plain: string): string {
    const salt = crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync(plain, salt, 64).toString('hex');
    return `${salt}:${derived}`;
  }

  private verifyPasscodeHash(plain: string, storedHash: string): boolean {
    const parts = storedHash.split(':');
    if (parts.length !== 2) return false;
    const [salt, expectedHex] = parts;
    const derived = crypto.scryptSync(plain, salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  }

  isProductionMode(): boolean {
    return this.isProduction;
  }

  isPasscodeConfigured(): boolean {
    if (this.isProduction) {
      return this.envPasscodeConfigured && Boolean(this.envPasscodeHash);
    }
    return this.envPasscodeConfigured || Boolean(this.adminPasscodeHash);
  }

  isSessionConfigured(): boolean {
    if (this.isProduction) {
      return Boolean(this.sessionSecret && this.sessionSecret.length >= 16);
    }
    return Boolean(this.sessionSecret && this.sessionSecret.length > 0);
  }

  isOtpRecoveryAvailable(): boolean {
    if (this.envPasscodeConfigured) return false;
    if (this.isProduction) return this.hasLiveOtpProvider;
    return true;
  }

  normalizePhone(raw: string): string {
    return raw.replace(/[\s\-()]/g, '').trim();
  }

  maskPhone(phone: string): string {
    const clean = this.normalizePhone(phone);
    if (clean.length <= 4) return clean ? '****' : '';
    return `${'*'.repeat(Math.max(4, clean.length - 4))}${clean.slice(-4)}`;
  }

  verifyCurrentPasscode(input: string): boolean {
    if (this.envPasscodeConfigured && this.envPasscodeHash) {
      return this.verifyPasscodeHash(input, this.envPasscodeHash);
    }
    if (this.isProduction || !this.adminPasscodeHash) {
      return false;
    }
    return this.verifyPasscodeHash(input, this.adminPasscodeHash);
  }

  signAdminToken(nowMs = Date.now()): string {
    if (!this.isSessionConfigured() || !this.sessionSecret) {
      throw new Error('Admin session signing secret (ADMIN_SESSION_SECRET) is not configured');
    }
    const payload = Buffer.from(
      JSON.stringify({
        scope: ADMIN_VAULT_SCOPE,
        iat: nowMs,
        exp: nowMs + 8 * 3600 * 1000,
        jti: crypto.randomBytes(12).toString('hex'),
      })
    ).toString('base64url');
    const sig = crypto
      .createHmac('sha256', this.sessionSecret)
      .update(payload)
      .digest('base64url');
    return `${payload}.${sig}`;
  }

  private normalizeTokenHeader(authHeader: string | undefined): string {
    if (!authHeader) return '';
    return authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : authHeader.trim();
  }

  parseAndVerifyTokenClaims(
    authHeader: string | undefined,
    nowMs = Date.now()
  ): VerifiedAdminVaultClaims | null {
    if (!this.isSessionConfigured() || !this.sessionSecret) return null;
    if (!authHeader) return null;
    const token = this.normalizeTokenHeader(authHeader);
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [payloadB64, sigB64] = parts;
    if (!payloadB64 || !sigB64) return null;
    const expectedSig = crypto
      .createHmac('sha256', this.sessionSecret)
      .update(payloadB64)
      .digest('base64url');
    const a = Buffer.from(sigB64);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    try {
      const decoded = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
      const valid =
        (decoded?.scope === ADMIN_VAULT_SCOPE || decoded?.scope === 'kadr_admin_vault') &&
        typeof decoded.exp === 'number' &&
        Number.isFinite(decoded.exp) &&
        decoded.exp > nowMs &&
        typeof decoded.iat === 'number' &&
        Number.isFinite(decoded.iat) &&
        decoded.iat <= nowMs + 60_000 &&
        typeof decoded.jti === 'string' &&
        decoded.jti.length >= 8;
      if (!valid) return null;
      return decoded as VerifiedAdminVaultClaims;
    } catch {
      return null;
    }
  }

  verifyAdminToken(authHeader: string | undefined, nowMs = Date.now()): boolean {
    // Expect explicit Bearer prefix if raw header is passed from standard helpers
    if (!authHeader || !authHeader.startsWith('Bearer ')) return false;
    const claims = this.parseAndVerifyTokenClaims(authHeader, nowMs);
    if (!claims) return false;
    const localExp = this.revokedJtis.get(claims.jti);
    if (localExp && localExp > 0) return false;
    return true;
  }

  async verifyAdminTokenAsync(
    authHeader: string | undefined,
    nowMs = Date.now()
  ): Promise<boolean> {
    if (!authHeader) return false;
    const normalized = authHeader.startsWith('Bearer ') ? authHeader : `Bearer ${authHeader}`;
    if (!this.verifyAdminToken(normalized, nowMs)) return false;
    const claims = this.parseAndVerifyTokenClaims(normalized, nowMs);
    if (!claims) return false;
    if (this.serverDataStore) {
      try {
        const revoked = await this.serverDataStore.isAdminJtiRevoked(claims.jti);
        if (revoked) {
          this.revokedJtis.set(claims.jti, claims.exp);
          return false;
        }
      } catch {
        return false;
      }
    }
    return true;
  }

  async revokeToken(authHeader: string | undefined): Promise<{ revoked: boolean; jti?: string }> {
    const claims = this.parseAndVerifyTokenClaims(authHeader);
    if (!claims) return { revoked: false };
    this.revokedJtis.set(claims.jti, claims.exp);
    // Prune expired local JTIs
    const now = Date.now();
    for (const [jti, exp] of this.revokedJtis.entries()) {
      if (exp < now) this.revokedJtis.delete(jti);
    }
    if (this.serverDataStore) {
      await this.serverDataStore.revokeAdminJti(claims.jti, claims.exp).catch(() => undefined);
    }
    return { revoked: true, jti: claims.jti };
  }

  private async resolveRecoveryPhone(): Promise<string> {
    if (this.adminRecoveryPhone) return this.adminRecoveryPhone;
    if (this.serverDataStore) {
      const stored = await this.serverDataStore.getAdminRecoveryPhone().catch(() => '');
      if (stored) {
        this.adminRecoveryPhone = stored;
        return stored;
      }
    }
    return '';
  }

  getStatus(authHeader: string | undefined) {
    const passcodeConfigured = this.isPasscodeConfigured();
    const sessionConfigured = this.isSessionConfigured();
    const authConfigured = passcodeConfigured && sessionConfigured;
    const isUnlocked = authConfigured && this.verifyAdminToken(authHeader);
    return {
      isProduction: this.isProduction,
      authConfigured,
      passcodeConfigured,
      sessionConfigured,
      otpRecoveryAvailable: this.isOtpRecoveryAvailable(),
      hasPasswordSet: passcodeConfigured,
      envManaged: this.envPasscodeConfigured || this.isProduction,
      isDefaultPasscode: !this.isProduction && !this.envPasscodeConfigured && this.isDefaultPasscode,
      hasRecoveryPhone: Boolean(this.adminRecoveryPhone),
      recoveryPhoneMasked: this.maskPhone(this.adminRecoveryPhone),
      isUnlocked,
      recoveryPhone: isUnlocked ? this.adminRecoveryPhone : undefined,
    };
  }

  async getStatusAsync(authHeader: string | undefined) {
    const passcodeConfigured = this.isPasscodeConfigured();
    const sessionConfigured = this.isSessionConfigured();
    const authConfigured = passcodeConfigured && sessionConfigured;
    const isUnlocked = authConfigured && (await this.verifyAdminTokenAsync(authHeader));
    const recoveryPhone = await this.resolveRecoveryPhone();
    return {
      isProduction: this.isProduction,
      authConfigured,
      passcodeConfigured,
      sessionConfigured,
      otpRecoveryAvailable: this.isOtpRecoveryAvailable(),
      hasPasswordSet: passcodeConfigured,
      envManaged: this.envPasscodeConfigured || this.isProduction,
      isDefaultPasscode: !this.isProduction && !this.envPasscodeConfigured && this.isDefaultPasscode,
      hasRecoveryPhone: Boolean(recoveryPhone),
      recoveryPhoneMasked: this.maskPhone(recoveryPhone),
      isUnlocked,
      recoveryPhone: isUnlocked ? recoveryPhone : undefined,
    };
  }

  login(clientIp: string, password: string) {
    if (!this.isPasscodeConfigured()) {
      return {
        ok: false as const,
        status: 503,
        code: 'ADMIN_PASSCODE_REQUIRED',
        error: this.weakEnvPasscodeRejected
          ? 'Admin login is disabled in production: default weak ADMIN_PASSCODE is prohibited.'
          : 'Admin login is disabled: ADMIN_PASSCODE environment variable is not configured.',
      };
    }

    if (!this.isSessionConfigured()) {
      return {
        ok: false as const,
        status: 503,
        code: 'ADMIN_SESSION_SECRET_REQUIRED',
        error: 'Admin sessions are disabled: ADMIN_SESSION_SECRET environment variable is not configured.',
      };
    }

    const now = Date.now();
    const record = this.loginAttempts.get(clientIp);
    if (record && record.resetAt > now && record.count >= 10) {
      return {
        ok: false as const,
        status: 429,
        code: 'RATE_LIMIT_EXCEEDED',
        error: 'Too many failed attempts. Please wait a few minutes or contact the server administrator.',
      };
    }

    if (!password) {
      return {
        ok: false as const,
        status: 400,
        code: 'PASSWORD_REQUIRED',
        error: 'Password is required',
      };
    }

    if (!this.verifyCurrentPasscode(password)) {
      const nextCount = record && record.resetAt > now ? record.count + 1 : 1;
      this.loginAttempts.set(clientIp, { count: nextCount, resetAt: now + 5 * 60 * 1000 });
      return {
        ok: false as const,
        status: 401,
        code: 'INVALID_ADMIN_PASSCODE',
        error: 'Invalid admin password',
      };
    }

    this.loginAttempts.delete(clientIp);
    return {
      ok: true as const,
      token: this.signAdminToken(),
      isDefaultPasscode: !this.isProduction && !this.envPasscodeConfigured && this.isDefaultPasscode,
    };
  }

  changePassword(currentPassword: string, newPasswordRaw: string) {
    if (this.isProduction || this.envPasscodeConfigured) {
      return {
        ok: false as const,
        status: 400,
        code: 'ENV_MANAGED_PASSCODE',
        error: 'Admin password is managed by server environment variable ADMIN_PASSCODE',
      };
    }
    if (!this.isSessionConfigured()) {
      return {
        ok: false as const,
        status: 503,
        code: 'ADMIN_SESSION_SECRET_REQUIRED',
        error: 'Admin sessions are disabled: ADMIN_SESSION_SECRET is not configured.',
      };
    }
    const newPassword = newPasswordRaw.trim();
    if (!this.verifyCurrentPasscode(currentPassword)) {
      return {
        ok: false as const,
        status: 401,
        code: 'INVALID_CURRENT_PASSWORD',
        error: 'Current password is incorrect',
      };
    }
    if (newPassword.length < 4 || newPassword.length > 64) {
      return {
        ok: false as const,
        status: 400,
        code: 'INVALID_NEW_PASSWORD',
        error: 'New password must be 4 to 64 characters',
      };
    }
    this.adminPasscodeHash = this.hashPasscode(newPassword);
    this.isDefaultPasscode = false;
    this.persistLocalDevVaultState();
    return { ok: true as const, updated: true, token: this.signAdminToken() };
  }

  async setRecoveryPhoneAsync(rawPhone: string) {
    const phone = this.normalizePhone(rawPhone);
    if (phone && !/^\+?[0-9]{8,15}$/.test(phone)) {
      return {
        ok: false as const,
        status: 400,
        code: 'INVALID_PHONE_FORMAT',
        error: 'Invalid mobile phone format',
      };
    }
    this.adminRecoveryPhone = phone;
    this.persistLocalDevVaultState();
    if (this.serverDataStore) {
      await this.serverDataStore.setAdminRecoveryPhone(phone).catch(() => undefined);
    }
    return {
      ok: true as const,
      saved: true,
      hasRecoveryPhone: Boolean(this.adminRecoveryPhone),
      recoveryPhoneMasked: this.maskPhone(this.adminRecoveryPhone),
      recoveryPhone: this.adminRecoveryPhone,
    };
  }

  requestOtp(rawPhone: string) {
    if (this.isProduction && !this.hasLiveOtpProvider) {
      this.pendingOtp = null;
      return {
        ok: false as const,
        status: 503,
        code: 'OTP_RECOVERY_UNAVAILABLE',
        error:
          'Account recovery via OTP is unavailable in production because no live SMS or WhatsApp provider is configured. Update ADMIN_PASSCODE on the server.',
      };
    }

    if (this.envPasscodeConfigured) {
      this.pendingOtp = null;
      return {
        ok: false as const,
        status: 400,
        code: 'ENV_MANAGED_PASSCODE',
        error: 'Admin password is managed by server environment variable ADMIN_PASSCODE',
      };
    }

    if (!this.adminRecoveryPhone) {
      return {
        ok: false as const,
        status: 400,
        code: 'RECOVERY_PHONE_NOT_SET',
        error: 'No recovery mobile phone is configured inside Admin settings yet.',
      };
    }
    const phone = this.normalizePhone(rawPhone);
    if (!phone || phone !== this.adminRecoveryPhone) {
      return {
        ok: false as const,
        status: 403,
        code: 'RECOVERY_PHONE_MISMATCH',
        error: 'The entered mobile number does not match the registered Admin recovery number.',
      };
    }

    if (this.isProduction) {
      return {
        ok: false as const,
        status: 503,
        code: 'OTP_RECOVERY_UNAVAILABLE',
        error: 'Account recovery via OTP is unavailable in production.',
      };
    }

    const otp = String(crypto.randomInt(100000, 999999));
    this.pendingOtp = {
      codeHash: this.hashPasscode(otp),
      expiresAt: Date.now() + 10 * 60 * 1000,
      attempts: 0,
    };

    return {
      ok: true as const,
      sent: true,
      deliveryMode: 'dev_preview' as const,
      maskedPhone: this.maskPhone(this.adminRecoveryPhone),
      previewOtp: otp,
    };
  }

  resetWithOtp(otpRaw: string, newPasswordRaw: string) {
    if (this.isProduction && !this.hasLiveOtpProvider) {
      this.pendingOtp = null;
      return {
        ok: false as const,
        status: 503,
        code: 'OTP_RECOVERY_UNAVAILABLE',
        error:
          'Account recovery via OTP is unavailable in production because no live SMS or WhatsApp provider is configured.',
      };
    }

    if (this.envPasscodeConfigured || this.isProduction) {
      this.pendingOtp = null;
      return {
        ok: false as const,
        status: 400,
        code: 'ENV_MANAGED_PASSCODE',
        error: 'Admin password is managed by server environment variable ADMIN_PASSCODE',
      };
    }

    if (!this.isSessionConfigured()) {
      return {
        ok: false as const,
        status: 503,
        code: 'ADMIN_SESSION_SECRET_REQUIRED',
        error: 'Admin sessions are disabled: ADMIN_SESSION_SECRET is not configured.',
      };
    }

    if (!this.pendingOtp || this.pendingOtp.expiresAt < Date.now()) {
      this.pendingOtp = null;
      return {
        ok: false as const,
        status: 400,
        code: 'OTP_EXPIRED',
        error: 'Verification code expired. Please request a new code.',
      };
    }
    if (this.pendingOtp.attempts >= 5) {
      this.pendingOtp = null;
      return {
        ok: false as const,
        status: 429,
        code: 'OTP_ATTEMPTS_EXCEEDED',
        error: 'Too many invalid codes. Request a new OTP.',
      };
    }

    const otp = otpRaw.trim();
    const newPassword = newPasswordRaw.trim();
    if (!this.verifyPasscodeHash(otp, this.pendingOtp.codeHash)) {
      this.pendingOtp.attempts += 1;
      return {
        ok: false as const,
        status: 401,
        code: 'INVALID_OTP',
        error: 'Invalid verification code',
      };
    }
    if (newPassword.length < 4 || newPassword.length > 64) {
      return {
        ok: false as const,
        status: 400,
        code: 'INVALID_NEW_PASSWORD',
        error: 'New password must be 4 to 64 characters',
      };
    }

    this.pendingOtp = null;
    this.adminPasscodeHash = this.hashPasscode(newPassword);
    this.isDefaultPasscode = false;
    this.persistLocalDevVaultState();
    return { ok: true as const, reset: true, token: this.signAdminToken() };
  }
}
