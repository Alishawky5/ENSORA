import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import type {
  BookingRequest,
  MediaAsset,
  PhotographerProfile,
  PromoCode,
  Review,
  UserAccount,
} from '../../src/types/platform.ts';
import {
  filterEgyptGovernorates,
  isValidEgyptLocation,
  normalizeEgyptGovernorate,
} from '../../src/lib/egyptGovernorates.ts';
import express from 'express';
import { ApiResponseError, isHtmlPayload, parseApiJsonResponse } from '../../src/lib/apiClient.ts';
import {
  getCloudinaryImageUrl,
  getCloudinaryVideoPosterUrl,
} from '../../src/lib/cloudinaryUrl.ts';
import { getYouTubeEmbedUrl, parseYouTubeUrl } from '../../src/lib/youtube.ts';
import { attachFrontendMiddleware, createKadrApp } from '../app.ts';
import { loadServerConfig } from '../config/env.ts';
import { createAuthMiddleware, evaluateUserAccountRestriction } from '../middleware/auth.ts';
import { errorHandlerMiddleware } from '../middleware/security.ts';
import { createDomainRouter } from '../routes/domainRoutes.ts';
import { createMediaRouter } from '../routes/mediaRoutes.ts';
import { AdminAuthService } from '../services/adminAuthService.ts';
import { CloudinaryService } from '../services/cloudinaryService.ts';
import {
  FirestoreRestDataProvider,
  type ActiveMediaReference,
  type FirestoreDataProvider,
} from '../services/firestoreRestService.ts';
import { InMemoryServerStore } from '../services/inMemoryServerStore.ts';
import { PaymentService } from '../services/paymentService.ts';
import { detectMagicMime, isDetectedMimeCompatible } from '../services/storageService.ts';
import {
  assertValidBookingCreate,
  assertValidBookingTransition,
  checkBookingAvailability,
  computeBookingQuote,
  validateBookingDate,
  validateEgyptianLocation,
} from '../services/bookingService.ts';
import {
  canViewProfile,
  serializeBookingForViewer,
  serializePhotographerPublic,
} from '../services/privacyService.ts';
import {
  buildOrganicRanking,
  calculateOrganicRankingScore,
  validateFeaturedSlotCapacity,
} from '../services/rankingService.ts';
import {
  createVapidJwtHeader,
  encryptWebPushPayload,
  pushDispatchSchema,
} from '../services/pushService.ts';
import { assertPushDispatchAuthorized } from '../routes/notificationRoutes.ts';
import {
  normalizePromoCode,
  validateAndCalculatePromo,
} from '../services/promoService.ts';
import {
  assertVerifiedCompletedBookingReview,
} from '../services/reviewService.ts';

function makeValidPngBase64(): string {
  // Valid PNG magic header + minimal IHDR-like padding (>= 12 bytes)
  const buf = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  ]);
  return `data:image/png;base64,${buf.toString('base64')}`;
}

function makeProfile(overrides: Partial<PhotographerProfile> = {}): PhotographerProfile {
  return {
    uid: 'ph_1',
    displayName: 'Test Creator',
    handle: 'testcreator',
    bio: 'Bio',
    specialties: ['زفاف وخطوبة'],
    city: 'القاهرة',
    startingPrice: 2000,
    currency: 'EGP',
    rating: 4.9,
    reviewsCount: 12,
    followersCount: 500,
    completedBookingsCount: 14,
    currentPackageId: 'pkg_free',
    isActive: true,
    isFeatured: false,
    featuredTierSlot: '',
    visibility: 'PUBLIC',
    showPhone: false,
    businessPhone: '+201001112233',
    instagramUrl: 'https://instagram.com/testcreator',
    websiteUrl: 'https://example.com',
    hideSocialLinks: false,
    hideStats: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function createInMemoryFirestoreProvider() {
  const users = new Map<string, UserAccount>();
  const admins = new Set<string>();
  const photographers = new Map<string, PhotographerProfile>();
  const bookings = new Map<string, BookingRequest>();
  const promos = new Map<string, PromoCode>();
  const reviews = new Map<string, Review>();
  const mediaAssets = new Map<string, MediaAsset>();
  const activeRefsByKey = new Map<string, ActiveMediaReference[]>();

  const provider: FirestoreDataProvider = {
    async getUserAccount(uid) {
      return users.get(uid) || null;
    },
    async isAdminDoc(uid) {
      return admins.has(uid);
    },
    async getPhotographerProfile(uid) {
      return photographers.get(uid) || null;
    },
    async listPhotographerProfiles(limitCount = 250) {
      return Array.from(photographers.values()).slice(0, limitCount);
    },
    async getBooking(bookingId) {
      return bookings.get(bookingId) || null;
    },
    async listBookingsForParticipantAndPhotographer({ viewerUid, isAdmin, photographerId }) {
      return Array.from(bookings.values()).filter(
        (b) =>
          b.photographerId === photographerId &&
          (isAdmin || b.clientId === viewerUid || b.photographerId === viewerUid)
      );
    },
    async findPromoByCode(code) {
      const normalized = code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
      return (
        Array.from(promos.values()).find((p) => p.code.toUpperCase() === normalized) || null
      );
    },
    async listReviewsForPhotographer(photographerId) {
      return Array.from(reviews.values()).filter((r) => r.photographerId === photographerId);
    },
    async findMediaAssetByPublicIdOrUrl({ publicId, secureUrl }) {
      return (
        Array.from(mediaAssets.values()).find(
          (m) => m.publicId === publicId || (secureUrl && m.secureUrl === secureUrl)
        ) || null
      );
    },
    async findActiveMediaReferences({ publicId, secureUrl, ignoreCollection, ignoreRecordId }) {
      const list = [
        ...(activeRefsByKey.get(publicId) || []),
        ...(secureUrl ? activeRefsByKey.get(secureUrl) || [] : []),
      ];
      return list.filter(
        (ref) => !(ignoreCollection && ignoreRecordId && ref.collection === ignoreCollection && ref.id === ignoreRecordId)
      );
    },
  };

  return {
    provider,
    users,
    admins,
    photographers,
    bookings,
    promos,
    reviews,
    mediaAssets,
    activeRefsByKey,
  };
}

describe('LINSORA / KADR Production Backend Suite', () => {
  let tmpUploadsDir: string;
  let server: ReturnType<ReturnType<typeof createKadrApp>['app']['listen']>;
  let cleanup: () => void;
  let serverStore: InMemoryServerStore;
  let pushService: ReturnType<typeof createKadrApp>['pushService'];
  let suiteStore: ReturnType<typeof createInMemoryFirestoreProvider>;
  let baseUrl: string;
  const webhookSecret = 'test_webhook_hmac_secret_2026';

  const makeMockTokenVerifier = () => async (header: string | undefined) => {
    const uid = header?.replace('Bearer tok_', '').trim();
    if (!uid) return null;
    return {
      uid,
      email: `${uid}@linsora.app`,
      emailVerified: true,
      isBootstrapAdmin: uid === 'admin_bootstrap',
      idToken: `tok_${uid}`,
    };
  };

  before(async () => {
    tmpUploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kadr-backend-test-'));
    suiteStore = createInMemoryFirestoreProvider();
    suiteStore.admins.add('admin_1');
    const baseCfg = {
      ...loadServerConfig(),
      paymentWebhookSecret: webhookSecret,
      adminSessionSecret: 'test_admin_session_secret_hex',
      minVerifiedReviewsPublic: 3,
    };
    const cld = new CloudinaryService({
      config: baseCfg.cloudinary,
      maxImageMb: baseCfg.maxImageMb,
    });
    serverStore = new InMemoryServerStore({
      config: baseCfg,
      cloudinary: cld,
      seed: {
        admins: new Set(['admin_1']),
      },
    });

    const instance = createKadrApp({
      uploadsDir: tmpUploadsDir,
      startMaintenance: false,
      firestoreDataProvider: suiteStore.provider,
      serverDataStore: serverStore,
      firebaseTokenVerifier: makeMockTokenVerifier(),
      configOverrides: {
        paymentWebhookSecret: webhookSecret,
        adminSessionSecret: 'test_admin_session_secret_hex',
        minVerifiedReviewsPublic: 3,
      },
    });
    pushService = instance.pushService;
    cleanup = instance.cleanup;
    await new Promise<void>((resolve) => {
      server = instance.app.listen(0, '127.0.0.1', () => {
        const addr = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    cleanup();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(tmpUploadsDir, { recursive: true, force: true });
  });

  describe('Platform Health, OpenAPI & 404 Handling', () => {
    it('GET /api/health returns service diagnostics with imagesOnly and videoUploadEnabled=false', async () => {
      const res = await fetch(`${baseUrl}/api/health`);
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.status, 'ok');
      assert.equal(data.persistence, 'firebase-firestore');
      assert.equal(data.imagesOnly, true);
      assert.equal(data.videoUploadEnabled, false);
      assert.equal(data.webhookConfigured, true);
      assert.equal(typeof data.vapidEnvManaged, 'boolean');
    });

    it('GET /api/docs.json and /api/docs return OpenAPI specification without legacy /api/upload', async () => {
      const jsonRes = await fetch(`${baseUrl}/api/docs.json`);
      assert.equal(jsonRes.status, 200);
      const spec = await jsonRes.json();
      assert.equal(spec.openapi, '3.0.3');
      assert.equal(spec.paths['/api/upload'], undefined);
      assert.ok(spec.paths['/api/media/cloudinary/signature']);
      assert.ok(spec.paths['/api/studio/posts']);
      assert.ok(spec.paths['/api/studio/videos']);
      assert.ok(spec.paths['/api/account']);
      assert.ok(spec.paths['/api/ranking']);

      const htmlRes = await fetch(`${baseUrl}/api/docs`);
      assert.equal(htmlRes.status, 200);
      assert.match(await htmlRes.text(), /OpenAPI/i);
    });

    it('Unknown /api, /api/* and removed /api/upload routes return structured JSON 404 instead of HTML', async () => {
      for (const p of ['/api', '/api/upload', '/api/nonexistent/endpoint', '/api/media/nonexistent']) {
        const res = await fetch(`${baseUrl}${p}`);
        assert.equal(res.status, 404);
        assert.match(res.headers.get('content-type') || '', /application\/json/i);
        const data = await res.json();
        assert.equal(data.success, false);
        assert.equal(data.code, 'API_NOT_FOUND');
        assert.ok(typeof data.error === 'string' && data.error.length > 0);
      }
    });

    it('apiClient catches HTML SPA fallbacks cleanly instead of crashing JSON.parse with SyntaxError', async () => {
      assert.equal(isHtmlPayload('<!doctype html><html><body>SPA</body></html>', 'text/html'), true);
      assert.equal(isHtmlPayload('{"ok":true}', 'application/json'), false);

      const htmlResponse = new Response('<!doctype html><html><head></head><body>App</body></html>', {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
      });
      await assert.rejects(
        () => parseApiJsonResponse(htmlResponse, '/api/media/cloudinary/signature'),
        (err: unknown) =>
          err instanceof ApiResponseError &&
          err.isHtmlFallback === true &&
          err.code === 'API_HTML_RESPONSE'
      );
    });
  });

  describe('Admin Vault Dual-Factor Auth, Logout Revocation & Authorization Guards', () => {
    let vaultToken = '';

    it('rejects missing/non-admin Firebase users (401/403) and wrong passcode (401), issuing token for verified admin + 0000', async () => {
      const noAuth = await fetch(`${baseUrl}/api/admin/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: '0000' }),
      });
      assert.equal(noAuth.status, 401);

      const nonAdmin = await fetch(`${baseUrl}/api/admin/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer tok_regular_user',
        },
        body: JSON.stringify({ password: '0000' }),
      });
      assert.equal(nonAdmin.status, 403);
      assert.equal((await nonAdmin.json()).code, 'ADMIN_ACCOUNT_REQUIRED');

      const bad = await fetch(`${baseUrl}/api/admin/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer tok_admin_1',
        },
        body: JSON.stringify({ password: 'wrong' }),
      });
      assert.equal(bad.status, 401);

      const ok = await fetch(`${baseUrl}/api/admin/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer tok_admin_1',
        },
        body: JSON.stringify({ password: '0000' }),
      });
      assert.equal(ok.status, 200);
      const body = await ok.json();
      assert.ok(body.token);
      vaultToken = body.token;
    });

    it('protects change-password and recovery-phone with dual-factor auth', async () => {
      const unauth = await fetch(`${baseUrl}/api/admin/auth/change-password`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer tok_admin_1',
        },
        body: JSON.stringify({ currentPassword: '0000', newPassword: '1234' }),
      });
      assert.equal(unauth.status, 401);

      const phoneRes = await fetch(`${baseUrl}/api/admin/auth/recovery-phone`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer tok_admin_1',
          'x-admin-vault-token': vaultToken,
        },
        body: JSON.stringify({ phone: '+201001234567' }),
      });
      assert.equal(phoneRes.status, 200);
      const phoneJson = await phoneRes.json();
      assert.equal(phoneJson.hasRecoveryPhone, true);
      assert.match(phoneJson.recoveryPhoneMasked, /\*+4567$/);
    });

    it('supports OTP recovery flow and revokes tokens permanently on POST /api/admin/auth/logout', async () => {
      const forgotRes = await fetch(`${baseUrl}/api/admin/auth/forgot`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer tok_admin_1',
        },
        body: JSON.stringify({ phone: '+201001234567' }),
      });
      assert.equal(forgotRes.status, 200);
      const forgotJson = await forgotRes.json();
      assert.ok(forgotJson.previewOtp);

      const resetRes = await fetch(`${baseUrl}/api/admin/auth/reset`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer tok_admin_1',
        },
        body: JSON.stringify({ otp: forgotJson.previewOtp, newPassword: 'newpass99' }),
      });
      assert.equal(resetRes.status, 200);
      const resetJson = await resetRes.json();
      assert.equal(resetJson.reset, true);
      const oldToken = vaultToken;
      vaultToken = resetJson.token;

      // Logout revokes oldToken
      const logoutRes = await fetch(`${baseUrl}/api/admin/auth/logout`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer tok_admin_1',
          'x-admin-vault-token': oldToken,
        },
      });
      assert.equal(logoutRes.status, 200);

      const revokedUse = await fetch(`${baseUrl}/api/admin/readiness`, {
        headers: {
          Authorization: 'Bearer tok_admin_1',
          'x-admin-vault-token': oldToken,
        },
      });
      assert.equal(revokedUse.status, 401);
      assert.equal((await revokedUse.json()).code, 'ADMIN_VAULT_REQUIRED');
    });

    it('rejects unauthenticated requests on protected routes and enforces dual-factor admin token', async () => {
      const endpoints = [
        { method: 'POST', path: '/api/media/cloudinary/signature', body: {} },
        { method: 'POST', path: '/api/studio/portfolio', body: {} },
        { method: 'POST', path: '/api/studio/posts', body: {} },
        { method: 'POST', path: '/api/studio/videos', body: {} },
        { method: 'DELETE', path: '/api/account' },
        { method: 'POST', path: '/api/bookings/quote', body: {} },
        { method: 'POST', path: '/api/bookings/validate', body: {} },
        { method: 'POST', path: '/api/bookings/validate-transition', body: {} },
        { method: 'POST', path: '/api/payments/quote', body: {} },
        { method: 'POST', path: '/api/prototype/toggle', body: { enabled: true } },
        { method: 'POST', path: '/api/featured/validate', body: {} },
        { method: 'POST', path: '/api/promos/validate', body: {} },
        { method: 'POST', path: '/api/reviews/validate', body: {} },
      ];

      for (const ep of endpoints) {
        const res = await fetch(`${baseUrl}${ep.path}`, {
          method: ep.method,
          headers: ep.body ? { 'Content-Type': 'application/json' } : undefined,
          body: ep.body ? JSON.stringify(ep.body) : undefined,
        });
        assert.equal(res.status, 401, `Expected 401 for unauthenticated ${ep.method} ${ep.path}`);
      }

      const toggleOk = await fetch(`${baseUrl}/api/prototype/toggle`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer tok_admin_1',
          'x-admin-vault-token': vaultToken,
        },
        body: JSON.stringify({ enabled: false }),
      });
      assert.equal(toggleOk.status, 200);
      const toggleJson = await toggleOk.json();
      assert.equal(toggleJson.demoEnabled, false);
    });
  });

  describe('Image-Only Magic-Byte Inspection', () => {
    it('detects PNG, JPEG, GIF, WEBP magic bytes and rejects fake MIME, PDF, and video containers', () => {
      const pngBuf = Buffer.from(makeValidPngBase64().split(',')[1], 'base64');
      assert.equal(detectMagicMime(pngBuf), 'image/png');
      assert.equal(isDetectedMimeCompatible('image/png', detectMagicMime(pngBuf)), true);

      const fakePngBuf = Buffer.from('not-actually-a-png-file-payload');
      assert.equal(detectMagicMime(fakePngBuf), null);
      assert.equal(isDetectedMimeCompatible('image/png', detectMagicMime(fakePngBuf)), false);

      const gifBuf = Buffer.from('GIF89a\x01\x00\x01\x00\x80\x00\x00\xff\xff\xff', 'latin1');
      assert.equal(detectMagicMime(gifBuf), 'image/gif');

      const movBuf = Buffer.from([0x00, 0x00, 0x00, 0x14, 0x66, 0x74, 0x79, 0x70, 0x71, 0x74, 0x20, 0x20]);
      assert.equal(detectMagicMime(movBuf), null);

      const pdfBuf = Buffer.from('%PDF-1.4\n1 0 obj');
      assert.equal(detectMagicMime(pdfBuf), null);
    });
  });

  describe('Cloudinary Signed Uploads, Validation & Secret Isolation', () => {
    it('GET /api/media/cloudinary/health reports unconfigured state cleanly without leaking secrets', async () => {
      const res = await fetch(`${baseUrl}/api/media/cloudinary/health`);
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.provider, 'cloudinary');
      assert.equal(data.configured, false);
      assert.ok(Array.isArray(data.missingEnvVars));
      assert.ok(data.missingEnvVars.includes('CLOUDINARY_CLOUD_NAME'));
      assert.ok(data.missingEnvVars.includes('CLOUDINARY_API_KEY'));
      assert.ok(data.missingEnvVars.includes('CLOUDINARY_API_SECRET'));
      assert.equal((data as any).apiSecret, undefined);
    });

    it('rejects signature requests with 503 when Cloudinary env vars are missing', () => {
      const unconfigured = new CloudinaryService({
        config: { cloudName: '', apiKey: '', apiSecret: '', folder: 'linsora' },
        maxImageMb: 10,
      });
      assert.equal(unconfigured.isConfigured(), false);
      assert.throws(
        () =>
          unconfigured.createSignedUpload({
            ownerUid: 'user_123',
            filename: 'avatar.jpg',
            mimeType: 'image/jpeg',
            sizeBytes: 200_000,
          }),
        (err: any) =>
          err.code === 'CLOUDINARY_NOT_CONFIGURED' &&
          err.statusCode === 503 &&
          !JSON.stringify(err).includes('test_secret')
      );
    });

    it('generates valid SHA-1 Cloudinary image signatures, disables video uploads, and never leaks apiSecret', () => {
      const secretValue = 'super_secret_cloudinary_key_999';
      const service = new CloudinaryService({
        config: {
          cloudName: 'demo_linsora_cloud',
          apiKey: '998877665544',
          apiSecret: secretValue,
          folder: 'linsora',
        },
        maxImageMb: 10,
      });

      assert.equal(service.isConfigured(), true);
      const health = service.getPublicHealth();
      assert.equal(health.configured, true);
      assert.equal(health.cloudName, 'demo_linsora_cloud');
      assert.equal(health.imagesOnly, true);
      assert.equal(health.videoUploadEnabled, false);
      assert.equal(health.maxImageMb, 10);
      assert.equal(JSON.stringify(health).includes(secretValue), false);

      const signed = service.createSignedUpload({
        ownerUid: 'user_abc_123',
        filename: 'wedding portrait.png',
        mimeType: 'image/png',
        sizeBytes: 2_500_000,
        accept: 'image',
        purpose: 'post',
        visibility: 'PUBLIC',
        nowSeconds: 1700000000,
      });

      assert.equal(signed.provider, 'cloudinary');
      assert.equal(signed.cloudName, 'demo_linsora_cloud');
      assert.equal(signed.apiKey, '998877665544');
      assert.equal(signed.uploadUrl, 'https://api.cloudinary.com/v1_1/demo_linsora_cloud/image/upload');
      assert.equal(signed.folder, 'linsora/users/user_abc_123/post');
      assert.equal(signed.resourceType, 'image');
      assert.equal(signed.timestamp, 1700000000);
      assert.equal(JSON.stringify(signed).includes(secretValue), false);

      // Independently compute Cloudinary SHA-1 signature to verify exact compliance
      const expectedStr = [
        `allowed_formats=${signed.allowedFormats}`,
        `context=${signed.context}`,
        `folder=${signed.folder}`,
        `public_id=${signed.publicId}`,
        `timestamp=${signed.timestamp}`,
      ].join('&');
      const expectedSig = crypto
        .createHash('sha1')
        .update(`${expectedStr}${secretValue}`)
        .digest('hex');
      assert.equal(signed.signature, expectedSig);

      // Block SVG and video uploads cleanly
      assert.throws(
        () =>
          service.createSignedUpload({
            ownerUid: 'user_abc_123',
            filename: 'xss.svg',
            mimeType: 'image/svg+xml',
            sizeBytes: 1024,
          }),
        (err: any) => err.code === 'UNSUPPORTED_MEDIA_TYPE' && err.statusCode === 400
      );

      assert.throws(
        () =>
          service.createSignedUpload({
            ownerUid: 'user_abc_123',
            filename: 'clip.mp4',
            mimeType: 'video/mp4',
            sizeBytes: 5_000_000,
          }),
        (err: any) => err.code === 'VIDEO_UPLOAD_DISABLED' && err.statusCode === 400
      );

      assert.throws(
        () =>
          service.createSignedUpload({
            ownerUid: 'user_abc_123',
            filename: 'huge.jpg',
            mimeType: 'image/jpeg',
            sizeBytes: 11 * 1024 * 1024,
            accept: 'image',
          }),
        (err: any) => err.code === 'PAYLOAD_TOO_LARGE' && err.statusCode === 413
      );

      // Chat uploads MUST always coerce visibility to PRIVATE even if PUBLIC is requested
      const chatSigned = service.createSignedUpload({
        ownerUid: 'user_abc_123',
        filename: 'chat-photo.jpg',
        mimeType: 'image/jpeg',
        sizeBytes: 512_000,
        purpose: 'chat',
        visibility: 'PUBLIC',
        nowSeconds: 1700000100,
      });
      assert.equal(chatSigned.folder, 'linsora/users/user_abc_123/chat');
      assert.match(chatSigned.context, /visibility=PRIVATE/);
      assert.equal(chatSigned.context.includes('visibility=PUBLIC'), false);
    });

    it('getCloudinaryImageUrl injects f_auto/q_auto transforms safely without double-stacking or breaking non-Cloudinary URLs', () => {
      const raw = 'https://res.cloudinary.com/tzj9bpva/image/upload/v1700000000/linsora/users/u1/post/med_1.webp';
      assert.equal(
        getCloudinaryImageUrl(raw, 'thumb'),
        'https://res.cloudinary.com/tzj9bpva/image/upload/w_480,c_limit,f_auto,q_auto:good/v1700000000/linsora/users/u1/post/med_1.webp'
      );
      assert.equal(
        getCloudinaryImageUrl(raw, 'avatar'),
        'https://res.cloudinary.com/tzj9bpva/image/upload/w_160,h_160,c_fill,g_auto,f_auto,q_auto:good/v1700000000/linsora/users/u1/post/med_1.webp'
      );
      const alreadyTransformed =
        'https://res.cloudinary.com/tzj9bpva/image/upload/w_480,c_limit,f_auto,q_auto:good/v1/linsora/x.jpg';
      assert.equal(getCloudinaryImageUrl(alreadyTransformed, 'full'), alreadyTransformed);

      const nonCloudinary = 'https://res.cloudinary.com/tzj9bpva/video/upload/v1/linsora/clip.mp4';
      assert.equal(getCloudinaryImageUrl(nonCloudinary, 'preview'), nonCloudinary);
      assert.equal(getCloudinaryImageUrl('/assets/local.png', 'preview'), '/assets/local.png');
    });

    it('configured createKadrApp exposes public cloudName without exposing apiSecret on /api/health or /api/media/cloudinary/health', async () => {
      const secretValue = 'isolated_app_cloudinary_secret';
      const customApp = createKadrApp({
        uploadsDir: tmpUploadsDir,
        startMaintenance: false,
        serverDataStore: serverStore,
        firestoreDataProvider: suiteStore.provider,
        firebaseTokenVerifier: makeMockTokenVerifier(),
        configOverrides: {
          cloudinary: {
            cloudName: 'linsora_free_cloud',
            apiKey: '11223344',
            apiSecret: secretValue,
            folder: 'linsora',
          },
        },
      });
      const customServer = await new Promise<ReturnType<typeof customApp.app.listen>>((resolve) => {
        const s = customApp.app.listen(0, '127.0.0.1', () => resolve(s));
      });
      try {
        const port = (customServer.address() as AddressInfo).port;
        const customBase = `http://127.0.0.1:${port}`;

        const healthRes = await fetch(`${customBase}/api/health`);
        assert.equal(healthRes.status, 200);
        const healthBody = await healthRes.text();
        assert.equal(healthBody.includes(secretValue), false);
        const healthJson = JSON.parse(healthBody);
        assert.equal(healthJson.cloudinaryConfigured, true);

        const cloudRes = await fetch(`${customBase}/api/media/cloudinary/health`);
        assert.equal(cloudRes.status, 200);
        const cloudBody = await cloudRes.text();
        assert.equal(cloudBody.includes(secretValue), false);
        const cloudJson = JSON.parse(cloudBody);
        assert.equal(cloudJson.configured, true);
        assert.equal(cloudJson.cloudName, 'linsora_free_cloud');
      } finally {
        customApp.cleanup();
        await new Promise<void>((resolve) => customServer.close(() => resolve()));
      }
    });

    it('POST /api/media/cloudinary/signature rejects video uploads, enforces auth/image limits, and applies burst rate limits', async () => {
      const cfg = loadServerConfig();
      const cld = new CloudinaryService({
        config: {
          cloudName: 'linsora_test_cloud',
          apiKey: '22334455',
          apiSecret: 'router_test_secret_not_exposed',
          folder: 'linsora',
        },
        maxImageMb: 10,
      });
      const memStore = new InMemoryServerStore({
        config: cfg,
        cloudinary: cld,
        seed: {
          photographers: {
            rate_test_uid_1: makeProfile({ uid: 'rate_test_uid_1', currentPackageId: 'pkg_free' }),
          },
        },
      });
      const testRouterApp = express();
      testRouterApp.use(express.json());
      testRouterApp.use(
        '/api',
        createMediaRouter({
          cloudinary: cld,
          serverDataStore: memStore,
          requireFirebaseAuth: (req, _res, next) => {
            req.authUser = {
              uid: 'rate_test_uid_1',
              email: 'tester@linsora.app',
              emailVerified: true,
              isBootstrapAdmin: false,
              idToken: 'rate_tok_1',
            };
            next();
          },
        })
      );
      testRouterApp.use(errorHandlerMiddleware);

      const routerServer = await new Promise<ReturnType<typeof testRouterApp.listen>>((resolve) => {
        const s = testRouterApp.listen(0, '127.0.0.1', () => resolve(s));
      });

      try {
        const rBase = `http://127.0.0.1:${(routerServer.address() as AddressInfo).port}`;

        const hRes = await fetch(`${rBase}/api/media/cloudinary/health`);
        assert.equal(hRes.status, 200);
        const hJson = await hRes.json();
        assert.equal(hJson.maxImageBytes, 10 * 1024 * 1024);
        assert.equal(hJson.imagesOnly, true);
        assert.equal(hJson.videoUploadEnabled, false);
        assert.equal(hJson.planProfile, 'images-and-youtube-only');
        assert.equal(JSON.stringify(hJson).includes('router_test_secret_not_exposed'), false);

        // Video upload disabled -> 400 VIDEO_UPLOAD_DISABLED
        const vidRes = await fetch(`${rBase}/api/media/cloudinary/signature`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            filename: 'reel.mp4',
            mimeType: 'video/mp4',
            sizeBytes: 2_000_000,
          }),
        });
        assert.equal(vidRes.status, 400);
        assert.equal((await vidRes.json()).code, 'VIDEO_UPLOAD_DISABLED');

        // Oversized image -> 413
        const bigRes = await fetch(`${rBase}/api/media/cloudinary/signature`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            filename: 'too-big.jpg',
            mimeType: 'image/jpeg',
            sizeBytes: 15 * 1024 * 1024,
            accept: 'image',
            purpose: 'post',
          }),
        });
        assert.equal(bigRes.status, 413);

        // Invalid MIME -> 400
        const badTypeRes = await fetch(`${rBase}/api/media/cloudinary/signature`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            filename: 'script.svg',
            mimeType: 'image/svg+xml',
            sizeBytes: 1024,
          }),
        });
        assert.equal(badTypeRes.status, 400);

        let sawSuccess = false;
        let sawRateLimit = false;
        for (let i = 0; i < 15; i += 1) {
          const res = await fetch(`${rBase}/api/media/cloudinary/signature`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              filename: `shot_${i}.webp`,
              mimeType: 'image/webp',
              sizeBytes: 350_000,
              accept: 'image',
              purpose: 'portfolio',
              visibility: 'PUBLIC',
            }),
          });
          if (res.status === 200) {
            sawSuccess = true;
            const json = await res.json();
            assert.equal(json.folder, 'linsora/users/rate_test_uid_1/portfolio');
            assert.equal(JSON.stringify(json).includes('router_test_secret_not_exposed'), false);
          } else if (res.status === 429) {
            sawRateLimit = true;
            const errJson = await res.json();
            assert.equal(errJson.code, 'RATE_LIMIT_EXCEEDED');
            break;
          }
        }
        assert.equal(sawSuccess, true);
        assert.equal(sawRateLimit, true);
      } finally {
        await new Promise<void>((resolve) => routerServer.close(() => resolve()));
      }
    });
  });

  describe('Organic Ranking vs Featured Visibility Isolation', () => {
    it('ranks creators strictly by organic reputation & ignores paid package price', async () => {
      const freeHighQuality = makeProfile({
        uid: 'free_pro',
        displayName: 'Organic Top',
        rating: 4.9,
        reviewsCount: 25,
        followersCount: 1800,
        completedBookingsCount: 20,
        currentPackageId: 'pkg_free',
        startingPrice: 900,
      });
      const expensiveLowQuality = makeProfile({
        uid: 'paid_low',
        displayName: 'Paid Low',
        rating: 3.5,
        reviewsCount: 4,
        followersCount: 50,
        completedBookingsCount: 1,
        currentPackageId: 'pkg_gold',
        startingPrice: 25000,
        isFeatured: true,
        featuredTierSlot: 'pro_20',
      });
      const lowReviewUnverified = makeProfile({
        uid: 'one_review_five',
        displayName: 'Single Review',
        rating: 5.0,
        reviewsCount: 1,
        followersCount: 20,
        completedBookingsCount: 0,
      });

      assert.ok(
        calculateOrganicRankingScore(freeHighQuality, 3) >
          calculateOrganicRankingScore(expensiveLowQuality, 3)
      );
      assert.ok(
        calculateOrganicRankingScore(freeHighQuality, 3) >
          calculateOrganicRankingScore(lowReviewUnverified, 3)
      );

      suiteStore.photographers.clear();
      suiteStore.photographers.set(expensiveLowQuality.uid, expensiveLowQuality);
      suiteStore.photographers.set(lowReviewUnverified.uid, lowReviewUnverified);
      suiteStore.photographers.set(freeHighQuality.uid, freeHighQuality);

      const res = await fetch(`${baseUrl}/api/ranking`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cohort: 'top10',
        }),
      });
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.results[0].uid, 'free_pro');
      assert.equal(data.results[0].rank, 1);
      // Creator below minVerifiedReviews (3) has rating masked to null
      const unverified = data.results.find((r: any) => r.uid === 'one_review_five');
      assert.equal(unverified.rating, null);
      assert.equal(unverified.verifiedReviewsMetThreshold, false);
    });

    it('enforces featured tier capacities (pro_20 max 20, basic_50 max 50)', () => {
      const twentyProCreators = Array.from({ length: 20 }, (_, i) =>
        makeProfile({ uid: `pro_${i}`, featuredTierSlot: 'pro_20', isFeatured: true })
      );
      assert.throws(
        () => validateFeaturedSlotCapacity(twentyProCreators, 'pro_20', 'pro_21'),
        (err: any) => err.code === 'FEATURED_SLOT_CAPACITY_REACHED' && err.statusCode === 409
      );

      // Idempotent update for an already-assigned occupant succeeds
      const existingCheck = validateFeaturedSlotCapacity(twentyProCreators, 'pro_20', 'pro_0');
      assert.equal(existingCheck.used, 20);
      assert.equal(existingCheck.capacity, 20);

      // Top50 slice limit works cleanly
      const many = Array.from({ length: 60 }, (_, i) => makeProfile({ uid: `c_${i}` }));
      assert.equal(buildOrganicRanking(many, { cohort: 'top50' }).length, 50);
    });
  });

  describe('Privacy Serialization & PII Redaction', () => {
    it('enforces PUBLIC / UNLISTED / PRIVATE access and redacts sensitive fields', () => {
      const priv = makeProfile({ uid: 'p1', visibility: 'PRIVATE' });
      const unlisted = makeProfile({ uid: 'u1', visibility: 'UNLISTED' });
      const pub = makeProfile({
        uid: 'pub1',
        visibility: 'PUBLIC',
        showPhone: false,
        hideSocialLinks: true,
        hideStats: true,
        reviewsCount: 2,
      });

      assert.equal(canViewProfile(priv, { viewerUid: 'other' }), false);
      assert.equal(canViewProfile(priv, { viewerUid: 'p1' }), true);
      assert.equal(canViewProfile(priv, { isAdmin: true }), true);

      assert.equal(canViewProfile(unlisted, { viewerUid: 'other', isDirectLookup: false }), false);
      assert.equal(canViewProfile(unlisted, { viewerUid: 'other', isDirectLookup: true }), true);

      const dto = serializePhotographerPublic(pub, {
        viewerUid: 'other',
        minVerifiedReviews: 3,
      });
      assert.equal(dto.businessPhone, undefined);
      assert.equal(dto.instagramUrl, undefined);
      assert.equal(dto.websiteUrl, undefined);
      assert.equal(dto.followersCount, undefined);
      assert.equal(dto.rating, null);

      const ownerDto = serializePhotographerPublic(pub, {
        viewerUid: 'pub1',
        minVerifiedReviews: 3,
      });
      assert.equal(ownerDto.businessPhone, '+201001112233');
      assert.equal(ownerDto.rating, 4.9);
    });

    it('redacts client phone and email on pending bookings until accepted', () => {
      const pendingBooking: BookingRequest = {
        id: 'b_1',
        clientId: 'client_1',
        clientName: 'Client',
        clientEmail: 'client@example.com',
        clientPhone: '+201009998877',
        photographerId: 'ph_1',
        photographerName: 'Creator',
        serviceType: 'Wedding',
        eventDate: '2030-05-10T12:00:00.000Z',
        location: 'Cairo',
        status: 'pending',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      };

      const pendingView = serializeBookingForViewer(pendingBooking, { viewerUid: 'ph_1' });
      assert.equal(pendingView.clientEmail, undefined);
      assert.equal(pendingView.clientPhone, undefined);

      const acceptedView = serializeBookingForViewer(
        { ...pendingBooking, status: 'accepted' },
        { viewerUid: 'ph_1' }
      );
      assert.equal(acceptedView.clientEmail, 'client@example.com');
      assert.equal(acceptedView.clientPhone, '+201009998877');
    });
  });

  describe('Booking Rules & State Machine', () => {
    it('rejects past dates, self-booking, and same-day booking conflicts', () => {
      assert.throws(
        () => validateBookingDate('2020-01-01T10:00:00.000Z'),
        (err: any) => err.code === 'PAST_EVENT_DATE'
      );

      const futureIso = new Date(Date.now() + 7 * 86400 * 1000).toISOString();
      assert.throws(
        () =>
          assertValidBookingCreate({
            clientId: 'u_same',
            photographerId: 'u_same',
            eventDateIso: futureIso,
          }),
        (err: any) => err.code === 'SELF_BOOKING_FORBIDDEN'
      );

      assert.throws(
        () =>
          assertValidBookingCreate({
            clientId: 'client_2',
            photographerId: 'ph_1',
            eventDateIso: futureIso,
            existingBookings: [
              {
                id: 'b_existing',
                clientId: 'client_1',
                clientName: 'Other',
                photographerId: 'ph_1',
                photographerName: 'Creator',
                serviceType: 'Event',
                eventDate: futureIso,
                location: 'Alexandria',
                status: 'accepted',
                createdAt: '2026-01-01T00:00:00.000Z',
                updatedAt: '2026-01-01T00:00:00.000Z',
              },
            ],
          }),
        (err: any) => err.code === 'BOOKING_DATE_CONFLICT'
      );
    });

    it('enforces valid booking status transitions by role', () => {
      assertValidBookingTransition({
        currentStatus: 'pending',
        nextStatus: 'accepted',
        actor: 'photographer',
      });
      assertValidBookingTransition({
        currentStatus: 'accepted',
        nextStatus: 'completed',
        actor: 'photographer',
      });
      assertValidBookingTransition({
        currentStatus: 'pending',
        nextStatus: 'cancelled',
        actor: 'client',
      });

      assert.throws(
        () =>
          assertValidBookingTransition({
            currentStatus: 'pending',
            nextStatus: 'accepted',
            actor: 'client',
          }),
        (err: any) => err.code === 'INVALID_STATUS_TRANSITION'
      );
      assert.throws(
        () =>
          assertValidBookingTransition({
            currentStatus: 'completed',
            nextStatus: 'pending',
            actor: 'photographer',
          }),
        (err: any) => err.code === 'INVALID_STATUS_TRANSITION'
      );
    });

    it('detects busyDates conflicts on POST /api/bookings/availability and computes authoritative booking quotes with promo', async () => {
      const futureDay = new Date(Date.now() + 14 * 86400 * 1000).toISOString().slice(0, 10);
      const freeDay = new Date(Date.now() + 21 * 86400 * 1000).toISOString().slice(0, 10);

      suiteStore.photographers.set(
        'ph_1',
        makeProfile({
          uid: 'ph_1',
          busyDates: [futureDay],
        })
      );

      const conflictRes = await fetch(`${baseUrl}/api/bookings/availability`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          photographerId: 'ph_1',
          eventDate: futureDay,
          // Forged empty busyDates in client payload must be ignored in favor of Firestore
          busyDates: [],
        }),
      });
      assert.equal(conflictRes.status, 200);
      const conflictJson = await conflictRes.json();
      assert.equal(conflictJson.available, false);
      assert.equal(conflictJson.reasonCode, 'BOOKING_DATE_CONFLICT');

      const availRes = await fetch(`${baseUrl}/api/bookings/availability`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          photographerId: 'ph_1',
          eventDate: freeDay,
        }),
      });
      assert.equal(availRes.status, 200);
      const availJson = await availRes.json();
      assert.equal(availJson.available, true);
      assert.equal(availJson.targetDay, freeDay);

      const selfCheck = checkBookingAvailability({
        clientId: 'ph_1',
        photographerId: 'ph_1',
        eventDateRaw: freeDay,
      });
      assert.equal(selfCheck.available, false);
      assert.equal(selfCheck.reasonCode, 'SELF_BOOKING_FORBIDDEN');

      const quote = computeBookingQuote({
        clientId: 'client_99',
        photographerId: 'ph_1',
        eventDateRaw: freeDay,
        locationRaw: 'المنوفيه',
        budget: 4000,
        currency: 'EGP',
        busyDates: [futureDay],
        promoCode: 'WED20',
        promoRecord: {
          id: 'promo_book_1',
          code: 'WED20',
          titleAr: 'خصم 20%',
          titleEn: '20% Off',
          appliesTo: 'bookings',
          discountType: 'percent',
          discountValue: 20,
          maxDiscountAmount: 600,
          minOrderAmount: 1000,
          maxUses: 50,
          usedCount: 1,
          isActive: true,
          createdAt: '2026-01-01T00:00:00.000Z',
        },
      });
      assert.equal(quote.normalizedLocation, 'المنوفية');
      assert.equal(quote.originalAmount, 4000);
      assert.equal(quote.discountAmount, 600);
      assert.equal(quote.finalAmount, 3400);
      assert.equal(quote.appliedPromoCode, 'WED20');
    });
  });

  describe('Batches & Signed Payment Webhook Security', () => {
    it('calculates batch schedules and verifies signed webhooks with replay protection', async () => {
      const calcRes = await fetch(`${baseUrl}/api/batches/calculate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          registrationOpensAt: '2026-12-01T00:00:00.000Z',
          registrationDurationHours: 48,
          benefitStartsAt: '2026-12-05T00:00:00.000Z',
          benefitDurationDays: 90,
          basePrice: 1200,
          discountPrice: 900,
        }),
      });
      assert.equal(calcRes.status, 200);
      const calcJson = await calcRes.json();
      assert.equal(calcJson.finalPrice, 900);
      assert.equal(calcJson.savings, 300);

      const payload = {
        eventId: 'evt_test_001',
        eventType: 'payment.verified',
        requestId: 'pay_req_101',
        amount: 900,
        currency: 'EGP',
        reference: 'TXN998877',
      };
      const raw = JSON.stringify(payload);
      const sig = crypto.createHmac('sha256', webhookSecret).update(raw).digest('hex');

      const badSigRes = await fetch(`${baseUrl}/api/webhooks/payments`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-payment-signature': 'sha256=deadbeef',
        },
        body: raw,
      });
      assert.equal(badSigRes.status, 401);

      const firstRes = await fetch(`${baseUrl}/api/webhooks/payments`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-payment-signature': `sha256=${sig}`,
        },
        body: raw,
      });
      assert.equal(firstRes.status, 200);
      const firstJson = await firstRes.json();
      assert.equal(firstJson.received, true);
      assert.equal(firstJson.duplicate, false);

      const replayRes = await fetch(`${baseUrl}/api/webhooks/payments`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-payment-signature': `sha256=${sig}`,
        },
        body: raw,
      });
      assert.equal(replayRes.status, 200);
      const replayJson = await replayRes.json();
      assert.equal(replayJson.duplicate, true);
    });
  });

  describe('Web Push & Device Notifications', () => {
    it('exposes push-config and enforces auth on push subscription & dispatch routes', async () => {
      const cfgRes = await fetch(`${baseUrl}/api/notifications/push-config`);
      assert.equal(cfgRes.status, 200);
      const cfg = await cfgRes.json();
      assert.equal(typeof cfg.vapidConfigured, 'boolean');

      const protectedRoutes = [
        { method: 'GET', path: '/api/notifications/push-subscription' },
        { method: 'POST', path: '/api/notifications/push-subscription', body: {} },
        { method: 'DELETE', path: '/api/notifications/push-subscription', body: {} },
        { method: 'POST', path: '/api/notifications/push-dispatch', body: {} },
      ];
      for (const ep of protectedRoutes) {
        const res = await fetch(`${baseUrl}${ep.path}`, {
          method: ep.method,
          headers: ep.body ? { 'Content-Type': 'application/json' } : undefined,
          body: ep.body ? JSON.stringify(ep.body) : undefined,
        });
        assert.equal(res.status, 401, `Expected 401 on unauthenticated ${ep.method} ${ep.path}`);
      }
    });

    it('stores subscriptions per user and signs VAPID + encrypts aes128gcm payloads cleanly', async () => {
      const ecdh = crypto.createECDH('prime256v1');
      const clientPub = ecdh.generateKeys().toString('base64url');
      const clientAuth = crypto.randomBytes(16).toString('base64url');

      const saved = await pushService.registerSubscription({
        userUid: 'user_notif_1',
        endpoint: 'https://fcm.googleapis.com/fcm/send/example-token-123',
        keys: { p256dh: clientPub, auth: clientAuth },
      });
      assert.equal(saved.userUid, 'user_notif_1');
      assert.equal((await pushService.listUserSubscriptions('user_notif_1')).length, 1);

      // Generate P-256 VAPID pair and test ES256 JWT + RFC 8291 encryption
      const vapid = crypto.createECDH('prime256v1');
      vapid.generateKeys();
      const vapidPubB64 = vapid.getPublicKey().toString('base64url');
      const vapidPrivB64 = vapid.getPrivateKey().toString('base64url');

      const authHeader = createVapidJwtHeader({
        audience: 'https://fcm.googleapis.com',
        subject: 'mailto:support@linsora.app',
        vapidPublicKey: vapidPubB64,
        vapidPrivateKey: vapidPrivB64,
      });
      assert.match(authHeader, /^vapid t=[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+, k=/);

      const encrypted = encryptWebPushPayload(
        JSON.stringify({ title: 'يوجد لديك رسالة جديدة', body: 'مرحباً' }),
        saved
      );
      // 16 salt + 4 rs + 1 idlen(65) + 65 pubkey + encrypted payload + 16 auth tag
      assert.ok(encrypted.length > 102);
      assert.equal(encrypted.readUInt32BE(16), 4096);
      assert.equal(encrypted.readUInt8(20), 65);

      const removed = await pushService.unregisterSubscription(
        'user_notif_1',
        'https://fcm.googleapis.com/fcm/send/example-token-123'
      );
      assert.equal(removed, true);
      assert.equal((await pushService.listUserSubscriptions('user_notif_1')).length, 0);
    });
  });

  describe('Egypt-Only Locations Normalization & Enforcement', () => {
    it('normalizes Egyptian governorate variants & cities (including المنوفيه -> المنوفية) and strips non-Egyptian locations', () => {
      assert.equal(normalizeEgyptGovernorate('المنوفيه'), 'المنوفية');
      assert.equal(normalizeEgyptGovernorate('Monufia'), 'المنوفية');
      assert.equal(normalizeEgyptGovernorate('شبين الكوم'), 'المنوفية');
      assert.equal(normalizeEgyptGovernorate('مدينة السادات'), 'المنوفية');
      assert.equal(normalizeEgyptGovernorate('Port Said'), 'بورسعيد');
      assert.equal(normalizeEgyptGovernorate('Sharm El Sheikh'), 'جنوب سيناء');
      assert.equal(normalizeEgyptGovernorate('Hurghada'), 'البحر الأحمر');
      assert.equal(normalizeEgyptGovernorate('Alexandria'), 'الإسكندرية');
      assert.equal(normalizeEgyptGovernorate('Luxor'), 'الأقصر');
      assert.equal(normalizeEgyptGovernorate('Aswan'), 'أسوان');

      assert.equal(isValidEgyptLocation('Riyadh'), false);
      assert.equal(isValidEgyptLocation('الرياض'), false);
      assert.equal(isValidEgyptLocation('Dubai'), false);
      assert.equal(isValidEgyptLocation('المنوفيه'), true);
      assert.equal(isValidEgyptLocation('بورسعيد'), true);

      const cleanedAreas = filterEgyptGovernorates(
        ['بورسعيد', 'Riyadh', 'المنوفيه', 'Dubai', 'Cairo'],
        'القاهرة'
      );
      assert.deepEqual(cleanedAreas, ['بورسعيد', 'المنوفية', 'القاهرة']);

      const sanitized = serializePhotographerPublic(
        makeProfile({
          city: 'Dubai',
          workAreas: ['Riyadh', 'المنوفيه', 'بورسعيد'],
        }),
        { viewerUid: 'other' }
      );
      assert.equal(sanitized.city, 'القاهرة');
      assert.deepEqual(sanitized.workAreas, ['المنوفية', 'بورسعيد']);
    });

    it('rejects non-Egyptian locations in booking validation and ranking filters', async () => {
      assert.equal(validateEgyptianLocation('المنوفيه'), 'المنوفية');
      assert.equal(validateEgyptianLocation('Cairo'), 'القاهرة');

      assert.throws(
        () => validateEgyptianLocation('Dubai'),
        (err: any) => err.code === 'NON_EGYPT_LOCATION_FORBIDDEN' && err.statusCode === 400
      );
      assert.throws(
        () => validateEgyptianLocation('الرياض'),
        (err: any) => err.code === 'NON_EGYPT_LOCATION_FORBIDDEN' && err.statusCode === 400
      );

      suiteStore.photographers.clear();
      suiteStore.photographers.set('ph_monufia', makeProfile({ uid: 'ph_monufia', city: 'المنوفية' }));
      suiteStore.photographers.set('ph_portsaid', makeProfile({ uid: 'ph_portsaid', city: 'بورسعيد' }));

      const badRankRes = await fetch(`${baseUrl}/api/ranking`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cohort: 'top10',
          city: 'Riyadh',
        }),
      });
      assert.equal(badRankRes.status, 400);
      const badRankJson = await badRankRes.json();
      assert.equal(badRankJson.code, 'NON_EGYPT_LOCATION_FORBIDDEN');

      const goodRankRes = await fetch(`${baseUrl}/api/ranking`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cohort: 'top10',
          city: 'المنوفيه',
        }),
      });
      assert.equal(goodRankRes.status, 200);
      const goodRankJson = await goodRankRes.json();
      assert.equal(goodRankJson.results.length, 1);
      assert.equal(goodRankJson.results[0].uid, 'ph_monufia');
      assert.equal(goodRankJson.results[0].city, 'المنوفية');
    });
  });

  describe('Promo Discount Codes & Verified Completed-Booking Reviews', () => {
    it('calculates percent & fixed promos cleanly and enforces caps, scope, min order, expiry, and usage limits', () => {
      assert.equal(normalizePromoCode('  linsora-20! '), 'LINSORA-20');

      const percentPromo = {
        id: 'promo_1',
        code: 'EID25',
        titleAr: 'خصم العيد',
        titleEn: 'Eid Discount',
        appliesTo: 'bookings' as const,
        discountType: 'percent' as const,
        discountValue: 25,
        maxDiscountAmount: 500,
        minOrderAmount: 1000,
        maxUses: 10,
        usedCount: 2,
        expiresAt: '2099-01-01T00:00:00.000Z',
        isActive: true,
        createdAt: '2026-01-01T00:00:00.000Z',
      };

      const capped = validateAndCalculatePromo({
        promo: percentPromo,
        code: 'eid25',
        context: 'bookings',
        orderAmount: 3000,
      });
      assert.equal(capped.discountAmount, 500);
      assert.equal(capped.finalAmount, 2500);

      const fixedPromo = {
        id: 'promo_2',
        code: 'WELCOME200',
        titleAr: 'ترحيب',
        titleEn: 'Welcome',
        appliesTo: 'packages' as const,
        discountType: 'fixed' as const,
        discountValue: 200,
        maxUses: 0,
        usedCount: 0,
        isActive: true,
        createdAt: '2026-01-01T00:00:00.000Z',
      };
      const fixedResult = validateAndCalculatePromo({
        promo: fixedPromo,
        code: 'WELCOME200',
        context: 'packages',
        orderAmount: 1000,
      });
      assert.equal(fixedResult.discountAmount, 200);
      assert.equal(fixedResult.finalAmount, 800);

      assert.throws(
        () =>
          validateAndCalculatePromo({
            promo: percentPromo,
            code: 'EID25',
            context: 'packages',
            orderAmount: 3000,
          }),
        (err: any) => err.code === 'PROMO_WRONG_CONTEXT' && err.statusCode === 400
      );

      assert.throws(
        () =>
          validateAndCalculatePromo({
            promo: percentPromo,
            code: 'EID25',
            context: 'bookings',
            orderAmount: 600,
          }),
        (err: any) => err.code === 'PROMO_MIN_ORDER_NOT_MET' && err.statusCode === 400
      );

      assert.throws(
        () =>
          validateAndCalculatePromo({
            promo: { ...percentPromo, isActive: false },
            code: 'EID25',
            context: 'bookings',
            orderAmount: 2000,
          }),
        (err: any) => err.code === 'PROMO_INACTIVE' && err.statusCode === 400
      );

      assert.throws(
        () =>
          validateAndCalculatePromo({
            promo: { ...percentPromo, expiresAt: '2020-01-01T00:00:00.000Z' },
            code: 'EID25',
            context: 'bookings',
            orderAmount: 2000,
          }),
        (err: any) => err.code === 'PROMO_EXPIRED' && err.statusCode === 400
      );

      assert.throws(
        () =>
          validateAndCalculatePromo({
            promo: { ...percentPromo, usedCount: 10 },
            code: 'EID25',
            context: 'bookings',
            orderAmount: 2000,
          }),
        (err: any) => err.code === 'PROMO_MAX_USES_REACHED' && err.statusCode === 400
      );
    });

    it('enforces completed booking verification, ownership, anti-self-review, and anti-duplicate review rules', () => {
      const validResult = assertVerifiedCompletedBookingReview({
        clientId: 'client_1',
        photographerId: 'ph_1',
        bookingId: 'bk_completed_1',
        rating: 5,
        booking: {
          id: 'bk_completed_1',
          clientId: 'client_1',
          photographerId: 'ph_1',
          status: 'completed',
        },
        existingReviews: [],
      });
      assert.equal(validResult.verifiedBooking, true);
      assert.equal(validResult.bookingId, 'bk_completed_1');

      assert.throws(
        () =>
          assertVerifiedCompletedBookingReview({
            clientId: 'client_1',
            photographerId: 'ph_1',
            bookingId: 'bk_missing',
            rating: 5,
            booking: null,
          }),
        (err: any) => err.code === 'BOOKING_REQUIRED_FOR_REVIEW' && err.statusCode === 403
      );

      for (const badStatus of ['pending', 'accepted', 'rejected', 'cancelled'] as const) {
        assert.throws(
          () =>
            assertVerifiedCompletedBookingReview({
              clientId: 'client_1',
              photographerId: 'ph_1',
              bookingId: 'bk_1',
              rating: 5,
              booking: {
                id: 'bk_1',
                clientId: 'client_1',
                photographerId: 'ph_1',
                status: badStatus,
              },
            }),
          (err: any) => err.code === 'BOOKING_NOT_COMPLETED' && err.statusCode === 403
        );
      }

      assert.throws(
        () =>
          assertVerifiedCompletedBookingReview({
            clientId: 'client_other',
            photographerId: 'ph_1',
            bookingId: 'bk_1',
            rating: 5,
            booking: {
              id: 'bk_1',
              clientId: 'client_1',
              photographerId: 'ph_1',
              status: 'completed',
            },
          }),
        (err: any) => err.code === 'BOOKING_PARTICIPANT_MISMATCH' && err.statusCode === 403
      );

      assert.throws(
        () =>
          assertVerifiedCompletedBookingReview({
            clientId: 'ph_1',
            photographerId: 'ph_1',
            bookingId: 'bk_1',
            rating: 5,
            booking: {
              id: 'bk_1',
              clientId: 'ph_1',
              photographerId: 'ph_1',
              status: 'completed',
            },
          }),
        (err: any) => err.code === 'SELF_REVIEW_FORBIDDEN' && err.statusCode === 400
      );

      assert.throws(
        () =>
          assertVerifiedCompletedBookingReview({
            clientId: 'client_1',
            photographerId: 'ph_1',
            bookingId: 'bk_1',
            rating: 5,
            booking: {
              id: 'bk_1',
              clientId: 'client_1',
              photographerId: 'ph_1',
              status: 'completed',
            },
            existingReviews: [
              {
                id: 'rev_1',
                clientId: 'client_1',
                photographerId: 'ph_1',
                bookingId: 'bk_1',
              },
            ],
          }),
        (err: any) => err.code === 'BOOKING_ALREADY_REVIEWED' && err.statusCode === 409
      );
    });
  });

  describe('Production Launch Readiness & Restart Persistence', () => {
    it('enforces dual-factor admin auth on GET /api/admin/readiness and returns launch diagnostics when unlocked', async () => {
      const unauth = await fetch(`${baseUrl}/api/admin/readiness`);
      assert.equal(unauth.status, 401);

      const loginRes = await fetch(`${baseUrl}/api/admin/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer tok_admin_1',
        },
        body: JSON.stringify({ password: 'newpass99' }),
      });
      assert.equal(loginRes.status, 200);
      const { token } = await loginRes.json();

      const res = await fetch(`${baseUrl}/api/admin/readiness`, {
        headers: {
          Authorization: 'Bearer tok_admin_1',
          'x-admin-vault-token': token,
        },
      });
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(typeof data.demoEnabled, 'boolean');
      assert.equal(data.isDefaultAdminPasscode, false);
      assert.equal(data.hasRecoveryPhone, true);
      assert.equal(data.imagesOnly, true);
      assert.equal(data.videoUploadEnabled, false);
      assert.equal(typeof data.vapidConfigured, 'boolean');
      assert.equal(typeof data.vapidEnvManaged, 'boolean');
      assert.equal(typeof data.ephemeralDiskFilesInUse, 'boolean');
      assert.equal(data.webhookConfigured, true);
    });

    it('persists AdminAuthService passcode, recovery phone, and session tokens across restarts', async () => {
      const persistDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kadr-vault-persist-'));
      try {
        const first = new AdminAuthService({ storeDir: persistDir });
        assert.equal(first.getStatus(undefined).isDefaultPasscode, true);
        const passUpdate = first.changePassword('0000', 'strongpass2026');
        assert.equal(passUpdate.ok, true);
        const phoneUpdate = await first.setRecoveryPhoneAsync('+201012345678');
        assert.equal(phoneUpdate.ok, true);
        const firstToken = first.signAdminToken();

        const reloaded = new AdminAuthService({ storeDir: persistDir });
        const status = reloaded.getStatus(`Bearer ${firstToken}`);
        assert.equal(status.isUnlocked, true);
        assert.equal(status.isDefaultPasscode, false);
        assert.equal(status.hasRecoveryPhone, true);
        assert.equal(reloaded.login('127.0.0.1', '0000').ok, false);
        assert.equal(reloaded.login('127.0.0.1', 'strongpass2026').ok, true);
      } finally {
        fs.rmSync(persistDir, { recursive: true, force: true });
      }
    });

    it('persists demoEnabled state across createKadrApp restarts sharing serverDataStore', async () => {
      const appDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kadr-platform-persist-'));
      const cfg = loadServerConfig();
      const persistStore = new InMemoryServerStore({
        config: cfg,
        cloudinary: new CloudinaryService({
          config: cfg.cloudinary,
          maxImageMb: cfg.maxImageMb,
        }),
        seed: {
          admins: new Set(['admin_1']),
        },
      });
      try {
        const first = createKadrApp({
          uploadsDir: appDir,
          startMaintenance: false,
          serverDataStore: persistStore,
          firebaseTokenVerifier: makeMockTokenVerifier(),
          firestoreDataProvider: suiteStore.provider,
          configOverrides: { nodeEnv: 'development' },
        });
        const firstServer = await new Promise<ReturnType<typeof first.app.listen>>((resolve) => {
          const s = first.app.listen(0, '127.0.0.1', () => resolve(s));
        });
        const firstUrl = `http://127.0.0.1:${(firstServer.address() as AddressInfo).port}`;

        const loginRes = await fetch(`${firstUrl}/api/admin/auth/login`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer tok_admin_1',
          },
          body: JSON.stringify({ password: '0000' }),
        });
        const { token } = await loginRes.json();

        const toggleRes = await fetch(`${firstUrl}/api/prototype/toggle`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer tok_admin_1',
            'x-admin-vault-token': token,
          },
          body: JSON.stringify({ enabled: false }),
        });
        assert.equal(toggleRes.status, 200);
        assert.equal((await toggleRes.json()).demoEnabled, false);

        first.cleanup();
        await new Promise<void>((resolve) => firstServer.close(() => resolve()));

        const second = createKadrApp({
          uploadsDir: appDir,
          startMaintenance: false,
          serverDataStore: persistStore,
          firebaseTokenVerifier: makeMockTokenVerifier(),
          firestoreDataProvider: suiteStore.provider,
          configOverrides: { nodeEnv: 'development' },
        });
        const secondServer = await new Promise<ReturnType<typeof second.app.listen>>((resolve) => {
          const s = second.app.listen(0, '127.0.0.1', () => resolve(s));
        });
        const secondUrl = `http://127.0.0.1:${(secondServer.address() as AddressInfo).port}`;

        const stateRes = await fetch(`${secondUrl}/api/prototype/state`);
        assert.equal(stateRes.status, 200);
        const stateJson = await stateRes.json();
        assert.equal(stateJson.demoEnabled, false);
        assert.equal(stateJson.data, null);

        second.cleanup();
        await new Promise<void>((resolve) => secondServer.close(() => resolve()));
      } finally {
        fs.rmSync(appDir, { recursive: true, force: true });
      }
    });
  });

  describe('Production Admin Auth Hardening, Prototype Lock & OTP Leak Prevention', () => {
    it('rejects missing ADMIN_PASSCODE and blocks default 0000 passcode in production even if dev vault file exists', async () => {
      const prodDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kadr-prod-no-pass-'));
      try {
        const devSeed = new AdminAuthService({ nodeEnv: 'development', storeDir: prodDir });
        await devSeed.setRecoveryPhoneAsync('+201099887766');

        const prodApp = createKadrApp({
          uploadsDir: prodDir,
          startMaintenance: false,
          serverDataStore: serverStore,
          firebaseTokenVerifier: makeMockTokenVerifier(),
          firestoreDataProvider: suiteStore.provider,
          configOverrides: {
            nodeEnv: 'production',
            adminPasscodeEnv: '',
            adminSessionSecret: 'prod_session_secret_at_least_32_chars_long',
          },
        });
        const prodServer = await new Promise<ReturnType<typeof prodApp.app.listen>>((resolve) => {
          const s = prodApp.app.listen(0, '127.0.0.1', () => resolve(s));
        });
        const prodUrl = `http://127.0.0.1:${(prodServer.address() as AddressInfo).port}`;

        try {
          const statusRes = await fetch(`${prodUrl}/api/admin/auth/status`, {
            headers: { Authorization: 'Bearer tok_admin_1' },
          });
          assert.equal(statusRes.status, 200);
          const statusJson = await statusRes.json();
          assert.equal(statusJson.isProduction, true);
          assert.equal(statusJson.passcodeConfigured, false);
          assert.equal(statusJson.authConfigured, false);
          assert.equal(statusJson.isDefaultPasscode, false);
          assert.equal(statusJson.otpRecoveryAvailable, false);

          const loginDefaultRes = await fetch(`${prodUrl}/api/admin/auth/login`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: 'Bearer tok_admin_1',
            },
            body: JSON.stringify({ password: '0000' }),
          });
          assert.equal(loginDefaultRes.status, 503);
          const loginDefaultJson = await loginDefaultRes.json();
          assert.equal(loginDefaultJson.code, 'ADMIN_PASSCODE_REQUIRED');
          assert.equal(loginDefaultJson.token, undefined);

          const weakService = new AdminAuthService({
            nodeEnv: 'production',
            envPasscode: '0000',
            sessionSecret: 'prod_session_secret_at_least_32_chars_long',
            storeDir: prodDir,
          });
          assert.equal(weakService.isPasscodeConfigured(), false);
          const weakLogin = weakService.login('127.0.0.1', '0000');
          assert.equal(weakLogin.ok, false);
          if (!weakLogin.ok) {
            assert.equal(weakLogin.status, 503);
            assert.equal(weakLogin.code, 'ADMIN_PASSCODE_REQUIRED');
          }
        } finally {
          prodApp.cleanup();
          await new Promise<void>((resolve) => prodServer.close(() => resolve()));
        }
      } finally {
        fs.rmSync(prodDir, { recursive: true, force: true });
      }
    });

    it('rejects login, token signing, and token verification when ADMIN_SESSION_SECRET is missing or too short in production', async () => {
      const prodDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kadr-prod-no-secret-'));
      try {
        const devSeed = new AdminAuthService({ nodeEnv: 'development', storeDir: prodDir });
        const forgedFromDevDisk = devSeed.signAdminToken();

        const prodApp = createKadrApp({
          uploadsDir: prodDir,
          startMaintenance: false,
          serverDataStore: serverStore,
          firebaseTokenVerifier: makeMockTokenVerifier(),
          firestoreDataProvider: suiteStore.provider,
          configOverrides: {
            nodeEnv: 'production',
            adminPasscodeEnv: 'StrongProdPass#2026',
            adminSessionSecret: '',
          },
        });
        const prodServer = await new Promise<ReturnType<typeof prodApp.app.listen>>((resolve) => {
          const s = prodApp.app.listen(0, '127.0.0.1', () => resolve(s));
        });
        const prodUrl = `http://127.0.0.1:${(prodServer.address() as AddressInfo).port}`;

        try {
          assert.equal(prodApp.adminAuth.isSessionConfigured(), false);
          assert.throws(() => prodApp.adminAuth.signAdminToken());
          assert.equal(prodApp.adminAuth.verifyAdminToken(`Bearer ${forgedFromDevDisk}`), false);

          const loginRes = await fetch(`${prodUrl}/api/admin/auth/login`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: 'Bearer tok_admin_1',
            },
            body: JSON.stringify({ password: 'StrongProdPass#2026' }),
          });
          assert.equal(loginRes.status, 503);
          const loginJson = await loginRes.json();
          assert.equal(loginJson.code, 'ADMIN_SESSION_SECRET_REQUIRED');
          assert.equal(loginJson.token, undefined);

          const readinessRes = await fetch(`${prodUrl}/api/admin/readiness`, {
            headers: {
              Authorization: 'Bearer tok_admin_1',
              'x-admin-vault-token': forgedFromDevDisk,
            },
          });
          assert.equal(readinessRes.status, 401);

          const shortSecretAuth = new AdminAuthService({
            nodeEnv: 'production',
            envPasscode: 'StrongProdPass#2026',
            sessionSecret: 'too_short',
          });
          assert.equal(shortSecretAuth.isSessionConfigured(), false);
        } finally {
          prodApp.cleanup();
          await new Promise<void>((resolve) => prodServer.close(() => resolve()));
        }
      } finally {
        fs.rmSync(prodDir, { recursive: true, force: true });
      }
    });

    it('never leaks previewOtp or allows OTP password recovery in production without live SMS/WhatsApp provider', async () => {
      const prodDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kadr-prod-no-otp-'));
      try {
        const devSeed = new AdminAuthService({ nodeEnv: 'development', storeDir: prodDir });
        await devSeed.setRecoveryPhoneAsync('+201055443322');

        const prodApp = createKadrApp({
          uploadsDir: prodDir,
          startMaintenance: false,
          serverDataStore: serverStore,
          firebaseTokenVerifier: makeMockTokenVerifier(),
          firestoreDataProvider: suiteStore.provider,
          configOverrides: {
            nodeEnv: 'production',
            adminPasscodeEnv: 'StrongProdPass#2026',
            adminSessionSecret: 'prod_session_secret_at_least_32_chars_long',
          },
        });
        const prodServer = await new Promise<ReturnType<typeof prodApp.app.listen>>((resolve) => {
          const s = prodApp.app.listen(0, '127.0.0.1', () => resolve(s));
        });
        const prodUrl = `http://127.0.0.1:${(prodServer.address() as AddressInfo).port}`;

        try {
          const forgotRes = await fetch(`${prodUrl}/api/admin/auth/forgot`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: 'Bearer tok_admin_1',
            },
            body: JSON.stringify({ phone: '+201055443322' }),
          });
          assert.equal(forgotRes.status, 503);
          const forgotRaw = await forgotRes.text();
          assert.equal(forgotRaw.includes('previewOtp'), false);
          assert.equal(forgotRaw.includes('mvp_preview'), false);
          assert.equal(forgotRaw.includes('dev_preview'), false);
          const forgotJson = JSON.parse(forgotRaw);
          assert.equal(forgotJson.code, 'OTP_RECOVERY_UNAVAILABLE');
          assert.equal(forgotJson.previewOtp, undefined);

          const resetRes = await fetch(`${prodUrl}/api/admin/auth/reset`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: 'Bearer tok_admin_1',
            },
            body: JSON.stringify({ otp: '123456', newPassword: 'hackedPassword123' }),
          });
          assert.equal(resetRes.status, 503);
          const resetJson = await resetRes.json();
          assert.equal(resetJson.code, 'OTP_RECOVERY_UNAVAILABLE');
          assert.equal(resetJson.token, undefined);
          assert.equal(prodApp.adminAuth.login('127.0.0.1', 'hackedPassword123').ok, false);
        } finally {
          prodApp.cleanup();
          await new Promise<void>((resolve) => prodServer.close(() => resolve()));
        }
      } finally {
        fs.rmSync(prodDir, { recursive: true, force: true });
      }
    });

    it('supports dual-factor admin operations in production, permanently blocks /api/prototype/toggle (403), and hides secrets', async () => {
      const prodDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kadr-prod-valid-'));
      const prodPass = 'KadrProdVault#9911';
      const prodSecret = 'prod_hmac_secret_9a8b7c6d5e4f3a2b1c0d9e8f';
      try {
        const prodApp = createKadrApp({
          uploadsDir: prodDir,
          startMaintenance: false,
          serverDataStore: serverStore,
          firebaseTokenVerifier: makeMockTokenVerifier(),
          firestoreDataProvider: suiteStore.provider,
          configOverrides: {
            nodeEnv: 'production',
            adminPasscodeEnv: prodPass,
            adminSessionSecret: prodSecret,
          },
        });
        const prodServer = await new Promise<ReturnType<typeof prodApp.app.listen>>((resolve) => {
          const s = prodApp.app.listen(0, '127.0.0.1', () => resolve(s));
        });
        const prodUrl = `http://127.0.0.1:${(prodServer.address() as AddressInfo).port}`;

        try {
          const badLogin = await fetch(`${prodUrl}/api/admin/auth/login`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: 'Bearer tok_admin_1',
            },
            body: JSON.stringify({ password: '0000' }),
          });
          assert.equal(badLogin.status, 401);

          const goodLogin = await fetch(`${prodUrl}/api/admin/auth/login`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: 'Bearer tok_admin_1',
            },
            body: JSON.stringify({ password: prodPass }),
          });
          assert.equal(goodLogin.status, 200);
          const loginText = await goodLogin.text();
          assert.equal(loginText.includes(prodPass), false);
          assert.equal(loginText.includes(prodSecret), false);
          const { token, isDefaultPasscode } = JSON.parse(loginText);
          assert.equal(typeof token, 'string');
          assert.equal(isDefaultPasscode, false);

          assert.equal(prodApp.adminAuth.verifyAdminToken(`Bearer ${token}tampered`), false);
          assert.equal(
            prodApp.adminAuth.verifyAdminToken(`Bearer ${token}`, Date.now() + 9 * 3600 * 1000),
            false
          );

          const readinessRes = await fetch(`${prodUrl}/api/admin/readiness`, {
            headers: {
              Authorization: 'Bearer tok_admin_1',
              'x-admin-vault-token': token,
            },
          });
          assert.equal(readinessRes.status, 200);
          const readinessJson = await readinessRes.json();
          assert.equal(readinessJson.authConfigured, true);
          assert.equal(readinessJson.envManagedPasscode, true);
          assert.equal(readinessJson.isDefaultAdminPasscode, false);
          assert.equal(readinessJson.otpRecoveryAvailable, false);

          const toggleRes = await fetch(`${prodUrl}/api/prototype/toggle`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: 'Bearer tok_admin_1',
              'x-admin-vault-token': token,
            },
            body: JSON.stringify({ enabled: true }),
          });
          assert.equal(toggleRes.status, 403);
          assert.equal((await toggleRes.json()).code, 'DEMO_DISABLED_IN_PRODUCTION');

          if (fs.existsSync(path.join(prodDir, '.admin-vault.json'))) {
            const diskRaw = fs.readFileSync(path.join(prodDir, '.admin-vault.json'), 'utf8');
            assert.equal(diskRaw.includes('sessionSecret'), false);
            assert.equal(diskRaw.includes('adminPasscodeHash'), false);
            assert.equal(diskRaw.includes(prodPass), false);
            assert.equal(diskRaw.includes(prodSecret), false);
          }
        } finally {
          prodApp.cleanup();
          await new Promise<void>((resolve) => prodServer.close(() => resolve()));
        }
      } finally {
        fs.rmSync(prodDir, { recursive: true, force: true });
      }
    });
  });

  describe('Security & Readiness Final Hardening Guards', () => {
    it('enforces dual-factor admin guards (UNAUTHORIZED / ADMIN_ACCOUNT_REQUIRED / ADMIN_VAULT_REQUIRED) across all admin routes', async () => {
      const adminRoutes = [
        { method: 'GET', path: '/api/admin/readiness' },
        { method: 'GET', path: '/api/admin/deletion-jobs' },
        { method: 'POST', path: '/api/prototype/toggle', body: { enabled: false } },
        { method: 'POST', path: '/api/featured/validate', body: { tier: 'pro_20', targetUid: 'u1', profiles: [] } },
        { method: 'GET', path: '/api/jobs/status' },
        { method: 'POST', path: '/api/jobs/run' },
      ];
      for (const route of adminRoutes) {
        const res = await fetch(`${baseUrl}${route.path}`, {
          method: route.method,
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer tok_non_admin',
          },
          body: route.body ? JSON.stringify(route.body) : undefined,
        });
        assert.equal(res.status, 403, `Expected 403 ADMIN_ACCOUNT_REQUIRED on ${route.method} ${route.path}`);
        const json = await res.json();
        assert.equal(json.code, 'ADMIN_ACCOUNT_REQUIRED');

        // Firebase Admin WITHOUT vault token gets 401 ADMIN_VAULT_REQUIRED
        const resNoVault = await fetch(`${baseUrl}${route.path}`, {
          method: route.method,
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer tok_admin_1',
          },
          body: route.body ? JSON.stringify(route.body) : undefined,
        });
        assert.equal(resNoVault.status, 401, `Expected 401 ADMIN_VAULT_REQUIRED on ${route.method} ${route.path}`);
        assert.equal((await resNoVault.json()).code, 'ADMIN_VAULT_REQUIRED');
      }
    });

    it('validates booking push-dispatch payloads and blocks self-push, system spoofing, and admin linkView for non-admins', () => {
      const bookingPayload = pushDispatchSchema.parse({
        recipientId: 'photog_123',
        type: 'booking',
        titleAr: 'طلب حجز جلسة جديد',
        titleEn: 'New Session Booking Request',
        bodyAr: 'زفاف · القاهرة · 2026-12-25',
        bodyEn: 'Wedding · Cairo · 2026-12-25',
        linkView: 'studio',
        linkTargetId: 'bk_999',
      });
      assert.equal(bookingPayload.type, 'booking');
      assert.doesNotThrow(() =>
        assertPushDispatchAuthorized({
          senderUid: 'client_1',
          isAdmin: false,
          recipientId: bookingPayload.recipientId,
          type: bookingPayload.type,
          linkView: bookingPayload.linkView,
        })
      );

      assert.throws(
        () =>
          assertPushDispatchAuthorized({
            senderUid: 'user_1',
            isAdmin: false,
            recipientId: 'user_2',
            type: 'system',
            linkView: 'home',
          }),
        (err: any) => err.code === 'FORBIDDEN_SYSTEM_PUSH' && err.statusCode === 403
      );

      assert.throws(
        () =>
          assertPushDispatchAuthorized({
            senderUid: 'user_1',
            isAdmin: false,
            recipientId: 'user_2',
            type: 'message',
            linkView: 'admin',
          }),
        (err: any) => err.code === 'FORBIDDEN_PUSH_TARGET' && err.statusCode === 403
      );

      assert.throws(
        () =>
          assertPushDispatchAuthorized({
            senderUid: 'user_1',
            isAdmin: false,
            recipientId: 'user_1',
            type: 'message',
            linkView: 'chat',
          }),
        (err: any) => err.code === 'SELF_PUSH_NOT_ALLOWED' && err.statusCode === 400
      );

      assert.doesNotThrow(() =>
        assertPushDispatchAuthorized({
          senderUid: 'admin_1',
          isAdmin: true,
          recipientId: 'user_2',
          type: 'system',
          linkView: 'admin',
        })
      );
    });

    it('verifies /api/webhooks/payments HMAC using exact raw JSON bytes with custom whitespace/key ordering', async () => {
      const prettyRaw =
        '{\n  "reference": "TXN_RAW_01",\n  "currency": "EGP",\n  "amount": 500,\n  "requestId": "pay_req_raw_1",\n  "eventType": "payment.verified",\n  "eventId": "evt_raw_bytes_1"\n}';
      const sig = crypto.createHmac('sha256', webhookSecret).update(prettyRaw).digest('hex');

      const res = await fetch(`${baseUrl}/api/webhooks/payments`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-payment-signature': `sha256=${sig}`,
        },
        body: prettyRaw,
      });
      assert.equal(res.status, 200);
      const json = await res.json();
      assert.equal(json.received, true);
      assert.equal(json.duplicate, false);
    });
  });

  describe('Phase 1 Security & Architecture Remediation (GAP-01..04)', () => {
    it('GAP-01: attachFrontendMiddleware in production mode never serves SPA HTML on /api* or /uploads*', async () => {
      const distDir = path.resolve(process.cwd(), 'dist');
      const createdDummyDist = !fs.existsSync(path.join(distDir, 'index.html'));
      if (createdDummyDist) {
        fs.mkdirSync(distDir, { recursive: true });
        fs.writeFileSync(path.join(distDir, 'index.html'), '<!doctype html><html><body>LINSORA SPA</body></html>');
      }

      const prodApp = createKadrApp({
        uploadsDir: tmpUploadsDir,
        startMaintenance: false,
        serverDataStore: serverStore,
        firebaseTokenVerifier: makeMockTokenVerifier(),
        firestoreDataProvider: suiteStore.provider,
        configOverrides: {
          nodeEnv: 'production',
          adminPasscodeEnv: 'StrongProdPass#2026',
          adminSessionSecret: 'prod_session_secret_at_least_32_chars_long',
        },
      });
      await attachFrontendMiddleware(prodApp.app, 'production');

      const pServer = await new Promise<ReturnType<typeof prodApp.app.listen>>((resolve) => {
        const s = prodApp.app.listen(0, '127.0.0.1', () => resolve(s));
      });
      const pUrl = `http://127.0.0.1:${(pServer.address() as AddressInfo).port}`;

      try {
        for (const p of ['/api', '/api/unknown/route', '/api/media/unknown', '/uploads/missing.png']) {
          const r = await fetch(`${pUrl}${p}`);
          assert.equal(r.status, 404, `Expected 404 JSON for ${p}`);
          assert.match(r.headers.get('content-type') || '', /application\/json/i);
          const text = await r.text();
          assert.equal(isHtmlPayload(text, r.headers.get('content-type') || undefined), false);
        }

        const spaRes = await fetch(`${pUrl}/nonexistent-client-route`);
        assert.equal(spaRes.status, 200);
        assert.match(await spaRes.text(), /<!doctype html>/i);
      } finally {
        prodApp.cleanup();
        await new Promise<void>((resolve) => pServer.close(() => resolve()));
        if (createdDummyDist) {
          fs.rmSync(path.join(distDir, 'index.html'), { force: true });
        }
      }
    });

    it('GAP-02: FirestoreRestDataProvider decodes REST documents, executes queries, and detects cross-user post reposts', async () => {
      const repostUrl =
        'https://res.cloudinary.com/tzj9bpva/image/upload/v1/linsora/users/photog_1/portfolio/shot_1.webp';

      const mockFirestoreServer = http.createServer(async (req, res) => {
        const chunks: Buffer[] = [];
        for await (const ch of req) chunks.push(ch as Buffer);
        const bodyStr = Buffer.concat(chunks).toString('utf8');
        const url = new URL(req.url || '/', 'http://127.0.0.1');

        res.setHeader('Content-Type', 'application/json');

        if (req.method === 'GET' && url.pathname.endsWith('/documents/users/u_active')) {
          return res.end(
            JSON.stringify({
              name: 'projects/p1/databases/db1/documents/users/u_active',
              fields: {
                uid: { stringValue: 'u_active' },
                email: { stringValue: 'a@linsora.app' },
                fullName: { stringValue: 'Active User' },
                role: { stringValue: 'client' },
                status: { stringValue: 'active' },
                termsAccepted: { booleanValue: true },
                createdAt: { stringValue: '2026-01-01T00:00:00.000Z' },
                updatedAt: { stringValue: '2026-01-01T00:00:00.000Z' },
              },
            })
          );
        }

        if (req.method === 'GET' && url.pathname.endsWith('/documents/photographers')) {
          return res.end(
            JSON.stringify({
              documents: [
                {
                  name: 'projects/p1/databases/db1/documents/photographers/ph_1',
                  fields: {
                    uid: { stringValue: 'ph_1' },
                    displayName: { stringValue: 'Rest Creator' },
                    city: { stringValue: 'القاهرة' },
                    specialties: { arrayValue: { values: [{ stringValue: 'زفاف' }] } },
                    currentPackageId: { stringValue: 'pkg_free' },
                    isActive: { booleanValue: true },
                    rating: { doubleValue: 4.8 },
                    reviewsCount: { integerValue: '10' },
                    createdAt: { stringValue: '2026-01-01T00:00:00.000Z' },
                    updatedAt: { stringValue: '2026-01-01T00:00:00.000Z' },
                  },
                },
              ],
            })
          );
        }

        if (req.method === 'POST' && url.pathname.endsWith('/documents:runQuery')) {
          const parsed = JSON.parse(bodyStr || '{}');
          const colId = parsed?.structuredQuery?.from?.[0]?.collectionId;
          const fieldPath = parsed?.structuredQuery?.where?.fieldFilter?.field?.fieldPath;
          const op = parsed?.structuredQuery?.where?.fieldFilter?.op;

          if (colId === 'photographers') {
            return res.end(
              JSON.stringify([
                {
                  document: {
                    name: 'projects/p1/databases/db1/documents/photographers/ph_1',
                    fields: {
                      uid: { stringValue: 'ph_1' },
                      displayName: { stringValue: 'Rest Creator' },
                      city: { stringValue: 'القاهرة' },
                      specialties: { arrayValue: { values: [{ stringValue: 'زفاف' }] } },
                      currentPackageId: { stringValue: 'pkg_free' },
                      isActive: { booleanValue: true },
                      rating: { doubleValue: 4.8 },
                      reviewsCount: { integerValue: '10' },
                      createdAt: { stringValue: '2026-01-01T00:00:00.000Z' },
                      updatedAt: { stringValue: '2026-01-01T00:00:00.000Z' },
                    },
                  },
                },
              ])
            );
          }

          if (colId === 'promo_codes' && fieldPath === 'code') {
            return res.end(
              JSON.stringify([
                {
                  document: {
                    name: 'projects/p1/databases/db1/documents/promo_codes/pr_1',
                    fields: {
                      id: { stringValue: 'pr_1' },
                      code: { stringValue: 'LINSORA15' },
                      titleAr: { stringValue: 'خصم 15%' },
                      titleEn: { stringValue: '15% Off' },
                      appliesTo: { stringValue: 'bookings' },
                      discountType: { stringValue: 'percent' },
                      discountValue: { integerValue: '15' },
                      maxUses: { integerValue: '10' },
                      usedCount: { integerValue: '0' },
                      isActive: { booleanValue: true },
                      createdAt: { stringValue: '2026-01-01T00:00:00.000Z' },
                    },
                  },
                },
              ])
            );
          }

          if (colId === 'posts' && fieldPath === 'mediaUrls' && op === 'ARRAY_CONTAINS') {
            return res.end(
              JSON.stringify([
                {
                  document: {
                    name: 'projects/p1/databases/db1/documents/posts/repost_by_other_user',
                    fields: {
                      id: { stringValue: 'repost_by_other_user' },
                      photographerId: { stringValue: 'other_user_uid' },
                      mediaUrls: { arrayValue: { values: [{ stringValue: repostUrl }] } },
                    },
                  },
                },
              ])
            );
          }

          return res.end(JSON.stringify([{ readTime: '2026-12-14T00:00:00Z' }]));
        }

        res.statusCode = 404;
        return res.end(JSON.stringify({ error: { code: 404, message: 'NOT_FOUND' } }));
      });

      await new Promise<void>((resolve) => mockFirestoreServer.listen(0, '127.0.0.1', () => resolve()));
      const fsBaseUrl = `http://127.0.0.1:${(mockFirestoreServer.address() as AddressInfo).port}`;

      try {
        const restProvider = new FirestoreRestDataProvider({
          projectId: 'p1',
          databaseId: 'db1',
          baseUrlOverride: fsBaseUrl,
        });

        const user = await restProvider.getUserAccount('u_active', 'tok_1');
        assert.equal(user?.fullName, 'Active User');

        const profiles = await restProvider.listPhotographerProfiles(50);
        assert.equal(profiles.length, 1);
        assert.equal(profiles[0].reviewsCount, 10);

        const promo = await restProvider.findPromoByCode('linsora15', 'tok_1');
        assert.equal(promo?.discountValue, 15);

        const refs = await restProvider.findActiveMediaReferences({
          publicId: 'linsora/users/photog_1/portfolio/shot_1',
          secureUrl: repostUrl,
          ownerUid: 'photog_1',
          ignoreCollection: 'portfolio_items',
          ignoreRecordId: 'port_1',
          idToken: 'tok_1',
        });
        assert.deepEqual(refs, [{ collection: 'posts', id: 'repost_by_other_user' }]);
      } finally {
        await new Promise<void>((resolve) => mockFirestoreServer.close(() => resolve()));
      }
    });

    it('GAP-02 & GAP-03: Domain endpoints enforce Firestore truth over forged client bodies AND enforce suspension / temp-ban locks', async () => {
      const store = createInMemoryFirestoreProvider();
      const adminAuth = new AdminAuthService({ nodeEnv: 'development', storeDir: tmpUploadsDir });
      const futureDay = new Date(Date.now() + 10 * 86400 * 1000).toISOString().slice(0, 10);
      const openDay = new Date(Date.now() + 18 * 86400 * 1000).toISOString().slice(0, 10);

      store.users.set('client_active', {
        uid: 'client_active',
        email: 'active@example.com',
        fullName: 'Active Client',
        role: 'client',
        status: 'active',
        termsAccepted: true,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      });
      store.users.set('user_suspended', {
        uid: 'user_suspended',
        email: 'sus@example.com',
        fullName: 'Suspended User',
        role: 'client',
        status: 'suspended',
        banReason: 'Spam violations',
        termsAccepted: true,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      });
      store.users.set('user_temp_active', {
        uid: 'user_temp_active',
        email: 'tb1@example.com',
        fullName: 'Temp Banned',
        role: 'client',
        status: 'temp_banned',
        banExpiresAt: new Date(Date.now() + 2 * 3600 * 1000).toISOString(),
        banExpiresAtMs: Date.now() + 2 * 3600 * 1000,
        termsAccepted: true,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      });
      store.users.set('user_temp_expired', {
        uid: 'user_temp_expired',
        email: 'tb2@example.com',
        fullName: 'Expired Ban User',
        role: 'client',
        status: 'temp_banned',
        banExpiresAt: new Date(Date.now() - 3600 * 1000).toISOString(),
        banExpiresAtMs: Date.now() - 3600 * 1000,
        termsAccepted: true,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      });

      store.photographers.set(
        'ph_truth',
        makeProfile({
          uid: 'ph_truth',
          displayName: 'Truth Creator',
          busyDates: [futureDay],
          isActive: true,
        })
      );
      store.promos.set('promo_real', {
        id: 'promo_real',
        code: 'REAL10',
        titleAr: 'خصم 10%',
        titleEn: '10% Off',
        appliesTo: 'bookings',
        discountType: 'percent',
        discountValue: 10,
        maxUses: 50,
        usedCount: 0,
        isActive: true,
        createdAt: '2026-01-01T00:00:00.000Z',
      });
      store.bookings.set('bk_pending_real', {
        id: 'bk_pending_real',
        clientId: 'client_active',
        clientName: 'Active Client',
        photographerId: 'ph_truth',
        photographerName: 'Truth Creator',
        serviceType: 'Wedding',
        eventDate: `${openDay}T12:00:00.000Z`,
        location: 'القاهرة',
        status: 'pending',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      });

      const app = express();
      app.use(express.json());
      const testConfig = {
        ...loadServerConfig(),
        nodeEnv: 'development' as const,
        firebaseProjectId: 'p1',
        firestoreDatabaseId: 'db1',
        minVerifiedReviewsPublic: 3,
      };
      const auth = createAuthMiddleware(
        testConfig,
        adminAuth,
        store.provider,
        async (header) => {
          const uid = header?.replace('Bearer tok_', '').trim();
          if (!uid) return null;
          return {
            uid,
            email: `${uid}@example.com`,
            emailVerified: true,
            isBootstrapAdmin: false,
            idToken: `tok_${uid}`,
          };
        }
      );

      app.use(
        '/api',
        createDomainRouter({
          config: testConfig,
          requireFirebaseAuth: auth.requireFirebaseAuth,
          optionalFirebaseAuth: auth.optionalFirebaseAuth,
          requireAdminAccess: auth.requireAdminVault,
          paymentService: new PaymentService('test_webhook_secret'),
          dataProvider: store.provider,
        })
      );
      app.use(errorHandlerMiddleware);

      const srv = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
        const s = app.listen(0, '127.0.0.1', () => resolve(s));
      });
      const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;

      try {
        // Suspended & actively temp-banned users receive 403 on protected routes
        const susRes = await fetch(`${url}/api/bookings/quote`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok_user_suspended' },
          body: JSON.stringify({ photographerId: 'ph_truth', eventDate: openDay, location: 'القاهرة', budget: 1000 }),
        });
        assert.equal(susRes.status, 403);
        assert.equal((await susRes.json()).code, 'ACCOUNT_SUSPENDED');

        const tbRes = await fetch(`${url}/api/bookings/quote`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok_user_temp_active' },
          body: JSON.stringify({ photographerId: 'ph_truth', eventDate: openDay, location: 'القاهرة', budget: 1000 }),
        });
        assert.equal(tbRes.status, 403);
        assert.equal((await tbRes.json()).code, 'ACCOUNT_TEMP_BANNED');

        // Expired temp-ban succeeds and ignores forged promoRecord (99% off) in favor of Firestore REAL10 (10%)
        const expRes = await fetch(`${url}/api/bookings/quote`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok_user_temp_expired' },
          body: JSON.stringify({
            photographerId: 'ph_truth',
            eventDate: openDay,
            location: 'القاهرة',
            budget: 2000,
            promoCode: 'REAL10',
            promoRecord: {
              id: 'forged',
              code: 'REAL10',
              titleAr: 'Fake',
              titleEn: 'Fake',
              appliesTo: 'bookings',
              discountType: 'percent',
              discountValue: 99,
              maxUses: 0,
              usedCount: 0,
              isActive: true,
              createdAt: '2026-01-01T00:00:00.000Z',
            },
          }),
        });
        assert.equal(expRes.status, 200);
        const expJson = await expRes.json();
        assert.equal(expJson.discountAmount, 200);
        assert.equal(expJson.finalAmount, 1800);

        // Forged client booking status ('completed') is ignored when Firestore booking is 'pending' -> 403
        const forgedRevRes = await fetch(`${url}/api/reviews/validate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok_client_active' },
          body: JSON.stringify({
            photographerId: 'ph_truth',
            bookingId: 'bk_pending_real',
            rating: 5,
            bookingRecord: {
              id: 'bk_pending_real',
              clientId: 'client_active',
              photographerId: 'ph_truth',
              status: 'completed',
            },
          }),
        });
        assert.equal(forgedRevRes.status, 403);
        assert.equal((await forgedRevRes.json()).code, 'BOOKING_NOT_COMPLETED');

        // Forged client booking status ('accepted') ignored on transition ('completed' requires 'accepted' in Firestore)
        const forgedTransRes = await fetch(`${url}/api/bookings/validate-transition`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok_ph_truth' },
          body: JSON.stringify({
            bookingId: 'bk_pending_real',
            status: 'completed',
            booking: {
              id: 'bk_pending_real',
              clientId: 'client_active',
              photographerId: 'ph_truth',
              status: 'accepted',
            },
          }),
        });
        assert.equal(forgedTransRes.status, 409);

        // Check restriction evaluator directly as well
        assert.equal(evaluateUserAccountRestriction(null).restricted, false);
      } finally {
        await new Promise<void>((resolve) => srv.close(() => resolve()));
      }
    });

    it('GAP-04: Cloudinary destroy verifies ownership, protects chat assets, blocks in-use refs (409), and fails cleanly on upstream 502', async () => {
      const store = createInMemoryFirestoreProvider();
      let upstreamShouldFail = false;
      const destroyCalls: Array<{ url: string; body: string }> = [];

      const cld = new CloudinaryService({
        config: {
          cloudName: 'tzj9bpva',
          apiKey: 'cld_key_1',
          apiSecret: 'cld_secret_1',
          folder: 'linsora',
        },
        maxImageMb: 10,
        fetchImpl: async (input, init) => {
          destroyCalls.push({ url: String(input), body: String(init?.body || '') });
          if (upstreamShouldFail) {
            return new Response(JSON.stringify({ error: { message: 'Cloudinary down' } }), {
              status: 500,
              headers: { 'content-type': 'application/json' },
            });
          }
          return new Response(JSON.stringify({ result: 'ok' }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        },
      });

      const ownedUrl =
        'https://res.cloudinary.com/tzj9bpva/image/upload/v1/linsora/users/owner_1/portfolio/shot_99.webp';
      const chatUrl =
        'https://res.cloudinary.com/tzj9bpva/image/upload/v1/linsora/users/owner_1/chat/msg_1.webp';

      // Verify CloudinaryService parses our cloud URLs cleanly and rejects foreign clouds
      assert.equal(
        cld.parseCloudinaryAssetRef({ secureUrl: ownedUrl })?.publicId,
        'linsora/users/owner_1/portfolio/shot_99'
      );
      assert.equal(
        cld.parseCloudinaryAssetRef({
          secureUrl: 'https://res.cloudinary.com/foreign_cloud/image/upload/v1/linsora/users/owner_1/portfolio/x.jpg',
        }),
        null
      );

      let currentActor: { uid: string; isAdmin: boolean } = { uid: 'intruder_2', isAdmin: false };
      const rApp = express();
      rApp.use(express.json());
      rApp.use(
        '/api',
        createMediaRouter({
          cloudinary: cld,
          serverDataStore: new InMemoryServerStore({
            config: loadServerConfig(),
            cloudinary: cld,
          }),
          dataProvider: store.provider,
          requireFirebaseAuth: (req, _res, next) => {
            req.authUser = {
              uid: currentActor.uid,
              email: `${currentActor.uid}@example.com`,
              emailVerified: true,
              isBootstrapAdmin: currentActor.isAdmin,
              isAdmin: currentActor.isAdmin,
              idToken: 'tok',
            };
            next();
          },
        })
      );
      rApp.use(errorHandlerMiddleware);

      const srv = await new Promise<ReturnType<typeof rApp.listen>>((resolve) => {
        const s = rApp.listen(0, '127.0.0.1', () => resolve(s));
      });
      const rUrl = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;

      try {
        // 1. Non-owner rejected with 403
        const nonOwnerRes = await fetch(`${rUrl}/api/media/cloudinary/destroy`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ secureUrl: ownedUrl }),
        });
        assert.equal(nonOwnerRes.status, 403);
        assert.equal((await nonOwnerRes.json()).code, 'FORBIDDEN_MEDIA_OWNERSHIP');

        // 2. Non-owner Admin CANNOT destroy another user's chat media asset
        currentActor = { uid: 'admin_1', isAdmin: true };
        const adminChatRes = await fetch(`${rUrl}/api/media/cloudinary/destroy`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ secureUrl: chatUrl }),
        });
        assert.equal(adminChatRes.status, 403);

        // 3. Owner blocked with 409 if asset is still referenced in another record (e.g. a feed post)
        currentActor = { uid: 'owner_1', isAdmin: false };
        store.activeRefsByKey.set('linsora/users/owner_1/portfolio/shot_99', [
          { collection: 'portfolio_items', id: 'item_being_deleted' },
          { collection: 'posts', id: 'post_still_live' },
        ]);
        const inUseRes = await fetch(`${rUrl}/api/media/cloudinary/destroy`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            secureUrl: ownedUrl,
            ignoreCollection: 'portfolio_items',
            ignoreRecordId: 'item_being_deleted',
          }),
        });
        assert.equal(inUseRes.status, 409);
        assert.equal((await inUseRes.json()).code, 'MEDIA_ASSET_IN_USE');
        assert.equal(destroyCalls.length, 0);

        // 4. Upstream Cloudinary failure surfaces 502 CLOUDINARY_DESTROY_FAILED so client keeps Firestore intact
        store.activeRefsByKey.set('linsora/users/owner_1/portfolio/shot_99', [
          { collection: 'portfolio_items', id: 'item_being_deleted' },
        ]);
        upstreamShouldFail = true;
        const failRes = await fetch(`${rUrl}/api/media/cloudinary/destroy`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            secureUrl: ownedUrl,
            ignoreCollection: 'portfolio_items',
            ignoreRecordId: 'item_being_deleted',
          }),
        });
        assert.equal(failRes.status, 502);
        assert.equal((await failRes.json()).code, 'CLOUDINARY_DESTROY_FAILED');

        // 5. Healthy destroy succeeds cleanly with invalidate=true
        upstreamShouldFail = false;
        const okRes = await fetch(`${rUrl}/api/media/cloudinary/destroy`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            secureUrl: ownedUrl,
            ignoreCollection: 'portfolio_items',
            ignoreRecordId: 'item_being_deleted',
          }),
        });
        assert.equal(okRes.status, 200);
        const okJson = await okRes.json();
        assert.equal(okJson.destroyed, true);
        assert.equal(okJson.result, 'ok');
        assert.match(destroyCalls[destroyCalls.length - 1].body, /invalidate=true/);
      } finally {
        await new Promise<void>((resolve) => srv.close(() => resolve()));
      }
    });
  });

  describe('YouTube URL Parsing & Embed Safety', () => {
    it('parses standard watch, shorts, live, embed, and youtu.be URLs safely', () => {
      const watch = parseYouTubeUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s');
      assert.ok(watch);
      assert.equal(watch.videoId, 'dQw4w9WgXcQ');
      assert.equal(watch.canonicalWatchUrl, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
      assert.equal(
        watch.embedUrl,
        'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0&modestbranding=1&playsinline=1'
      );
      assert.equal(watch.thumbnailUrl, 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg');

      const shortLink = parseYouTubeUrl('https://youtu.be/M7lc1UVf-VE?si=abc');
      assert.ok(shortLink);
      assert.equal(shortLink.videoId, 'M7lc1UVf-VE');

      const shorts = parseYouTubeUrl('https://youtube.com/shorts/aqz-KE-bpKQ?feature=share');
      assert.ok(shorts);
      assert.equal(shorts.videoId, 'aqz-KE-bpKQ');

      const embedUrl = getYouTubeEmbedUrl('youtube.com/live/jfKfPfyJRdk', { autoplay: true });
      assert.match(embedUrl, /^https:\/\/www\.youtube-nocookie\.com\/embed\/jfKfPfyJRdk/);
      assert.match(embedUrl, /autoplay=1/);
    });

    it('rejects non-YouTube domains, javascript schemes, and malformed IDs', () => {
      assert.equal(parseYouTubeUrl('https://vimeo.com/123456789'), null);
      assert.equal(parseYouTubeUrl('https://evil-youtube.com/watch?v=dQw4w9WgXcQ'), null);
      assert.equal(parseYouTubeUrl('javascript:alert(1)'), null);
      assert.equal(parseYouTubeUrl('https://www.youtube.com/watch?v=too_short'), null);
      assert.equal(parseYouTubeUrl('https://www.youtube.com/watch?v=bad/char!1234'), null);
      assert.equal(parseYouTubeUrl(''), null);
    });

    it('resolves YouTube thumbnail as default video poster when no custom cover exists', () => {
      assert.equal(
        getCloudinaryVideoPosterUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ', ''),
        'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg'
      );
      assert.equal(
        getCloudinaryVideoPosterUrl(
          'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
          '/assets/images/portfolio_fashion_portrait_1796653514981.jpg'
        ),
        'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg'
      );
      assert.equal(
        getCloudinaryVideoPosterUrl(
          'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
          'https://res.cloudinary.com/demo/image/upload/v1/cover.jpg'
        ),
        'https://res.cloudinary.com/demo/image/upload/w_960,c_limit,f_auto,q_auto:good/v1/cover.jpg'
      );
    });
  });

  describe('Server-Authoritative Quotas, Race Safety, Subscription Expiry & Traceable Deletion', () => {
    it('ignores spoofed profile counters, enforces free-tier limits on signature & studio APIs, prevents concurrent race bypasses, and allows over-quota deletes', async () => {
      const cfg = {
        ...loadServerConfig(),
        cloudinary: {
          cloudName: 'tzj9bpva',
          apiKey: 'cld_k',
          apiSecret: 'cld_s_test_not_exposed',
          folder: 'linsora',
        },
      };
      const cld = new CloudinaryService({
        config: cfg.cloudinary,
        maxImageMb: 10,
        fetchImpl: async () =>
          new Response(JSON.stringify({ result: 'ok' }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          }),
      });
      const store = new InMemoryServerStore({
        config: cfg,
        cloudinary: cld,
        seed: {
          admins: new Set(['admin_q']),
          photographers: {
            ph_q: makeProfile({
              uid: 'ph_q',
              currentPackageId: 'pkg_gold', // Spoofed without active subscription / expired -> treated as free!
              subscriptionEndsAt: '2020-01-01T00:00:00.000Z',
              postsCount: 0, // Spoofed counter; real posts in store = 3
              galleryCount: 0,
              videosCount: 0,
              storageUsedMb: 0,
            }),
          },
          posts: {
            post_q_1: {
              id: 'post_q_1',
              photographerId: 'ph_q',
              photographerName: 'Creator',
              caption: '1',
              hashtags: [],
              mediaUrls: ['https://res.cloudinary.com/tzj9bpva/image/upload/v1/linsora/users/ph_q/post/p1.jpg'],
              likesCount: 0,
              commentsCount: 0,
              sharesCount: 0,
              isHidden: false,
              createdAt: '2026-01-01T00:00:00.000Z',
            },
            post_q_2: {
              id: 'post_q_2',
              photographerId: 'ph_q',
              photographerName: 'Creator',
              caption: '2',
              hashtags: [],
              mediaUrls: ['https://res.cloudinary.com/tzj9bpva/image/upload/v1/linsora/users/ph_q/post/p2.jpg'],
              likesCount: 0,
              commentsCount: 0,
              sharesCount: 0,
              isHidden: false,
              createdAt: '2026-01-01T00:00:00.000Z',
            },
            post_q_3: {
              id: 'post_q_3',
              photographerId: 'ph_q',
              photographerName: 'Creator',
              caption: '3',
              hashtags: [],
              mediaUrls: ['https://res.cloudinary.com/tzj9bpva/image/upload/v1/linsora/users/ph_q/post/p3.jpg'],
              likesCount: 0,
              commentsCount: 0,
              sharesCount: 0,
              isHidden: false,
              createdAt: '2026-01-01T00:00:00.000Z',
            },
          },
        },
      });

      const appInst = createKadrApp({
        uploadsDir: tmpUploadsDir,
        startMaintenance: false,
        serverDataStore: store,
        firestoreDataProvider: suiteStore.provider,
        firebaseTokenVerifier: makeMockTokenVerifier(),
        configOverrides: {
          cloudinary: cfg.cloudinary,
          adminSessionSecret: 'test_admin_secret_quota_123456',
        },
      });
      const srv = await new Promise<ReturnType<typeof appInst.app.listen>>((resolve) => {
        const s = appInst.app.listen(0, '127.0.0.1', () => resolve(s));
      });
      const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;

      try {
        // Free plan maxPosts = 4; 3 exist so 5 concurrent requests should allow strictly 1 success (4th) and 4 QUOTA_EXCEEDED
        const img = 'https://res.cloudinary.com/tzj9bpva/image/upload/v1/linsora/users/ph_q/post/new.jpg';
        const raceResponses = await Promise.all(
          Array.from({ length: 5 }, (_, idx) =>
            fetch(`${url}/api/studio/posts`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: 'Bearer tok_ph_q',
              },
              body: JSON.stringify({
                caption: `Concurrent post ${idx}`,
                hashtags: ['wedding'],
                mediaUrls: [img],
              }),
            })
          )
        );
        const statuses = raceResponses.map((r) => r.status).sort();
        assert.deepEqual(statuses, [201, 403, 403, 403, 403]);

        // Signature for purpose='post' is now blocked too because actual posts = 4
        const sigBlocked = await fetch(`${url}/api/media/cloudinary/signature`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer tok_ph_q',
          },
          body: JSON.stringify({
            filename: 'extra.jpg',
            mimeType: 'image/jpeg',
            sizeBytes: 250_000,
            purpose: 'post',
          }),
        });
        assert.equal(sigBlocked.status, 403);
        assert.equal((await sigBlocked.json()).code, 'QUOTA_EXCEEDED');

        // Over-quota / expired creator can still DELETE an existing post
        const delRes = await fetch(`${url}/api/studio/posts/post_q_1`, {
          method: 'DELETE',
          headers: { Authorization: 'Bearer tok_ph_q' },
        });
        assert.equal(delRes.status, 200);
        const delJson = await delRes.json();
        assert.equal(delJson.deleted, true);
        assert.equal(delJson.postsCount, 3);
      } finally {
        appInst.cleanup();
        await new Promise<void>((resolve) => srv.close(() => resolve()));
      }
    });

    it('enforces YouTube-only videos on /api/studio/videos, downgrades expired subscriptions via MaintenanceJobRunner, and executes traceable account deletion with Cloudinary retries', async () => {
      let cloudinaryFailCount = 2; // Fail twice, then succeed on maintenance retry!
      const destroyedPublicIds: string[] = [];

      const cfg = {
        ...loadServerConfig(),
        cloudinary: {
          cloudName: 'tzj9bpva',
          apiKey: 'cld_k',
          apiSecret: 'cld_s_test_secret_123',
          folder: 'linsora',
        },
      };
      const cld = new CloudinaryService({
        config: cfg.cloudinary,
        maxImageMb: 10,
        fetchImpl: async (_input, init) => {
          const bodyStr = String(init?.body || '');
          const params = new URLSearchParams(bodyStr);
          const pid = params.get('public_id') || '';
          if (cloudinaryFailCount > 0) {
            cloudinaryFailCount -= 1;
            return new Response(JSON.stringify({ error: { message: 'Temporary Cloudinary 500' } }), {
              status: 500,
              headers: { 'content-type': 'application/json' },
            });
          }
          destroyedPublicIds.push(pid);
          return new Response(JSON.stringify({ result: 'ok' }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        },
      });

      const store = new InMemoryServerStore({
        config: cfg,
        cloudinary: cld,
        seed: {
          admins: new Set(['admin_m']),
          packages: {
            pkg_free: {
              id: 'pkg_free',
              nameAr: 'المجانية',
              nameEn: 'Free',
              price: 0,
              currency: 'EGP',
              durationDays: 365,
              isActive: true,
              showOnHome: true,
              homeOrder: 99,
              features: { upload_photos: true, upload_videos: false, publish_posts: true },
              limits: { maxPhotos: 8, maxVideos: 0, maxPosts: 4, maxStorageMb: 80 },
            },
            pkg_pro: {
              id: 'pkg_pro',
              nameAr: 'برو',
              nameEn: 'Pro',
              price: 499,
              currency: 'EGP',
              durationDays: 30,
              isActive: true,
              showOnHome: true,
              homeOrder: 1,
              features: {
                upload_photos: true,
                upload_videos: true,
                appear_in_videos_feed: true,
                publish_posts: true,
                featured_appearance: true,
              },
              limits: { maxPhotos: 100, maxVideos: 10, maxPosts: 50, maxStorageMb: 1000 },
            },
          },
          users: {
            ph_exp: {
              uid: 'ph_exp',
              email: 'exp@linsora.app',
              fullName: 'Expired Pro',
              role: 'photographer',
              status: 'active',
              termsAccepted: true,
              createdAt: '2026-01-01T00:00:00.000Z',
              updatedAt: '2026-01-01T00:00:00.000Z',
            },
            ph_yt: {
              uid: 'ph_yt',
              email: 'yt@linsora.app',
              fullName: 'YouTube Pro',
              role: 'photographer',
              status: 'active',
              termsAccepted: true,
              createdAt: '2026-01-01T00:00:00.000Z',
              updatedAt: '2026-01-01T00:00:00.000Z',
            },
            u_del: {
              uid: 'u_del',
              email: 'delete-me@linsora.app',
              fullName: 'User To Delete',
              role: 'photographer',
              status: 'active',
              termsAccepted: true,
              createdAt: '2026-01-01T00:00:00.000Z',
              updatedAt: '2026-01-01T00:00:00.000Z',
            },
          },
          photographers: {
            ph_exp: makeProfile({
              uid: 'ph_exp',
              currentPackageId: 'pkg_pro',
              subscriptionEndsAt: '2020-01-01T00:00:00.000Z',
              isFeatured: true,
              featuredTierSlot: 'pro_20',
            }),
            ph_yt: makeProfile({
              uid: 'ph_yt',
              currentPackageId: 'pkg_pro',
              subscriptionEndsAt: '2099-01-01T00:00:00.000Z',
            }),
            u_del: makeProfile({
              uid: 'u_del',
              avatarUrl: 'https://res.cloudinary.com/tzj9bpva/image/upload/v1/linsora/users/u_del/avatar/a1.jpg',
            }),
          },
          subscriptions: {
            sub_exp_1: {
              id: 'sub_exp_1',
              photographerId: 'ph_exp',
              batchId: 'batch_pro_1',
              packageId: 'pkg_pro',
              pricePaid: 499,
              currency: 'EGP',
              paymentMode: 'direct',
              status: 'active',
              joinedAt: '2019-12-01T00:00:00.000Z',
              benefitEndsAt: '2020-01-01T00:00:00.000Z',
            },
            sub_yt_1: {
              id: 'sub_yt_1',
              photographerId: 'ph_yt',
              batchId: 'batch_pro_1',
              packageId: 'pkg_pro',
              pricePaid: 499,
              currency: 'EGP',
              paymentMode: 'direct',
              status: 'active',
              joinedAt: '2026-01-01T00:00:00.000Z',
              benefitEndsAt: '2099-01-01T00:00:00.000Z',
            },
          },
          portfolioItems: {
            port_del_1: {
              id: 'port_del_1',
              photographerId: 'u_del',
              albumTitle: 'Portraits',
              title: 'Shot 1',
              imageUrl: 'https://res.cloudinary.com/tzj9bpva/image/upload/v1/linsora/users/u_del/portfolio/s1.jpg',
              sharesCount: 0,
              isHidden: false,
              createdAt: '2026-01-01T00:00:00.000Z',
            },
          },
          conversations: {
            conv_del_1: {
              clientId: 'ph_yt',
              photographerId: 'u_del',
              photographerName: 'User To Delete',
              messages: [{ id: 'm1', senderId: 'u_del', text: 'Secret chat PII' }],
            },
          },
        },
      });

      const lifecycleDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kadr-lifecycle-'));
      const appInst = createKadrApp({
        uploadsDir: lifecycleDir,
        startMaintenance: false,
        serverDataStore: store,
        firestoreDataProvider: suiteStore.provider,
        firebaseTokenVerifier: makeMockTokenVerifier(),
        configOverrides: {
          nodeEnv: 'development',
          cloudinary: cfg.cloudinary,
          adminSessionSecret: 'test_admin_secret_lifecycle_1234',
        },
      });
      const srv = await new Promise<ReturnType<typeof appInst.app.listen>>((resolve) => {
        const s = appInst.app.listen(0, '127.0.0.1', () => resolve(s));
      });
      const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;

      try {
        // Login Admin Vault
        const loginRes = await fetch(`${url}/api/admin/auth/login`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer tok_admin_m',
          },
          body: JSON.stringify({ password: '0000' }),
        });
        assert.equal(loginRes.status, 200);
        const { token: adminVault } = await loginRes.json();

        // 1. YouTube-only video validation on /api/studio/videos
        const badVidRes = await fetch(`${url}/api/studio/videos`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer tok_ph_yt',
          },
          body: JSON.stringify({
            title: 'Invalid MP4',
            videoUrl: 'https://res.cloudinary.com/tzj9bpva/video/upload/v1/linsora/clip.mp4',
          }),
        });
        assert.equal(badVidRes.status, 400);
        assert.equal((await badVidRes.json()).code, 'INVALID_YOUTUBE_URL');

        const okVidRes = await fetch(`${url}/api/studio/videos`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer tok_ph_yt',
          },
          body: JSON.stringify({
            title: 'YouTube Reel',
            videoUrl: 'https://youtu.be/dQw4w9WgXcQ',
          }),
        });
        assert.equal(okVidRes.status, 201);
        const okVidJson = await okVidRes.json();
        assert.equal(okVidJson.video.videoUrl, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
        assert.equal(okVidJson.video.posterUrl, 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg');

        // 2. Non-admin blocked from /api/jobs/run; dual-factor admin executes maintenance sweep
        const userRunRes = await fetch(`${url}/api/jobs/run`, {
          method: 'POST',
          headers: { Authorization: 'Bearer tok_ph_yt' },
        });
        assert.equal(userRunRes.status, 403);

        const jobRes = await fetch(`${url}/api/jobs/run`, {
          method: 'POST',
          headers: {
            Authorization: 'Bearer tok_admin_m',
            'x-admin-vault-token': adminVault,
          },
        });
        assert.equal(jobRes.status, 200);
        const jobJson = await jobRes.json();
        assert.equal(jobJson.executed, true);
        assert.equal(jobJson.summary.lastStats.subscriptions.downgradedPhotographersCount, 1);
        assert.equal(jobJson.summary.lastStats.subscriptions.expiredSubscriptionsCount, 1);

        const downgraded = store.photographers.get('ph_exp')!;
        assert.equal(downgraded.currentPackageId, 'pkg_free');
        assert.equal(downgraded.isFeatured, false);
        assert.equal(downgraded.featuredTierSlot, '');
        assert.equal(store.subscriptions.get('sub_exp_1')!.status, 'expired');
        assert.ok(
          Array.from(store.notifications.values()).some((n) => n.recipientId === 'ph_exp')
        );

        // 3. Traceable account deletion with initial Cloudinary transient failure -> partial_retry_needed -> resolved by maintenance job
        const delAcctRes = await fetch(`${url}/api/account`, {
          method: 'DELETE',
          headers: { Authorization: 'Bearer tok_u_del' },
        });
        assert.equal(delAcctRes.status, 200);
        const delAcctJson = await delAcctRes.json();
        assert.equal(delAcctJson.deleted, true);
        assert.equal(delAcctJson.job.status, 'partial_retry_needed');
        assert.equal(delAcctJson.job.pendingCloudinaryAssets.length, 2);
        assert.equal(store.deletedAuthUids.has('u_del'), true);
        assert.equal(store.users.has('u_del'), false);
        assert.equal(store.photographers.has('u_del'), false);
        assert.equal(store.portfolioItems.has('port_del_1'), false);
        // Conversation messages from deleted user are anonymized with media stripped
        const convAfter = store.conversations.get('conv_del_1')!;
        assert.equal(convAfter.photographerName, 'حساب محذوف');
        assert.equal(convAfter.messages[0].mediaUrl, '');
        assert.equal(convAfter.messages[0].text, '[تم حذف هذه الرسالة مع الحساب]');

        // Admin audit list shows partial_retry_needed job
        const listJobs1 = await fetch(`${url}/api/admin/deletion-jobs`, {
          headers: {
            Authorization: 'Bearer tok_admin_m',
            'x-admin-vault-token': adminVault,
          },
        });
        assert.equal(listJobs1.status, 200);
        const listJson1 = await listJobs1.json();
        assert.equal(listJson1.jobs[0].status, 'partial_retry_needed');

        // Run maintenance retry now that cloudinaryFailCount reached 0 -> completes retry cleanly!
        const retryRunRes = await fetch(`${url}/api/jobs/run`, {
          method: 'POST',
          headers: {
            Authorization: 'Bearer tok_admin_m',
            'x-admin-vault-token': adminVault,
          },
        });
        assert.equal(retryRunRes.status, 200);
        const retryRunJson = await retryRunRes.json();
        assert.equal(retryRunJson.summary.lastStats.deletions.completedJobs, 1);
        assert.equal(retryRunJson.summary.lastStats.deletions.remainingPendingJobs, 0);
        assert.equal(destroyedPublicIds.length, 2);
      } finally {
        appInst.cleanup();
        await new Promise<void>((resolve) => srv.close(() => resolve()));
        fs.rmSync(lifecycleDir, { recursive: true, force: true });
      }
    });
  });
});



