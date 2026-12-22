# LINSORA / KADR — Backend Architecture & Audit Report

## 1. Executive Summary & Database Infrastructure Note

This document maps every frontend feature in the **LINSORA / KADR** photography platform to its implemented backend service, API endpoint, persistence model, and security rule.

### Cloud SQL (PostgreSQL) Quota Disclosure
At project start, `cloudsql.CheckFeatureEligibility` was invoked to provision the requested PostgreSQL + Drizzle ORM database on the project (`advance-ensign-w6tp2`), and returned:
- `eligible: false`
- `reasonCode: QUOTA_EXCEEDED`
- `message: DEVELOPER_EDITION_QUOTA_PER_PROJECT_EXHAUSTED`

In accordance with platform provisioning policy, the persistence layer uses the active **Firebase Firestore** database (`ai-studio-d94d6d3e-6f7c-41cd-bc73-e23034d18e14`) paired with deployed strict **`firestore.rules`**, **Firebase Authentication**, and a modular **Express + TypeScript backend** (`server/`) verified via `firebase-admin/auth`.

---

## 2. Backend Module Inventory (`/server/`)

| Module | Path | Responsibility |
| :--- | :--- | :--- |
| Config Loader | `server/config/env.ts` | Typed environment loader (`PORT`, `ALLOWED_ORIGINS`, upload caps, review thresholds, storage provider, webhook secret). |
| Security Middleware | `server/middleware/security.ts` | Structured `AppError`, CORS allowlist + localhost preview support, security headers (iframe-safe), fixed-window rate limiters, Zod validation formatter. |
| Auth Middleware | `server/middleware/auth.ts` | Zero-IAM Firebase ID token verification (`firebase-admin/auth` initialized with `{ projectId }`), `requireFirebaseAuth`, `optionalFirebaseAuth`, `requireAdminVault`, `requireAdminAccess`. |
| Admin Vault Service | `server/services/adminAuthService.ts` | Salted `scrypt` password hashing, HMAC-SHA256 vault session tokens, rate-limited logins, masked recovery phone, OTP password recovery flow. |
| Storage Service | `server/services/storageService.ts` | Binary magic-byte inspection (`detectMagicMime` for JPEG/PNG/WebP/MP4/WebM), base64 validation, file size caps, path traversal guards, ownership & `PUBLIC`/`UNLISTED`/`PRIVATE` metadata index (`uploads/.metadata.json`). |
| Privacy Service | `server/services/privacyService.ts` | Enforces `PUBLIC` / `UNLISTED` / `PRIVATE` profile visibility rules, redacts phone/links/stats per profile settings, hides numeric public ratings below `MIN_VERIFIED_REVIEWS_PUBLIC`, and redacts booking client PII until accepted. |
| Ranking Service | `server/services/rankingService.ts` | Computes strictly organic Bayesian quality scores (`top10` / `top20` / `top50`) unaffected by paid tiers/prices, plus `validateFeaturedSlotCapacity` enforcing `basic_50` (50) and `pro_20` (20) caps. |
| Booking Service | `server/services/bookingService.ts` | Validates booking payloads, prevents past dates and self-booking, detects same-day active/pending conflicts, and enforces `pending -> accepted|rejected|cancelled` and `accepted -> completed|cancelled` transitions by actor role. |
| Payment Service | `server/services/paymentService.ts` | Batch schedule & pricing computation, idempotent checkout quote generation (`Idempotency-Key`), and timing-safe HMAC-SHA256 webhook verification with replay deduplication. |
| Maintenance Job | `server/jobs/maintenanceJob.ts` | Overlap-guarded periodic maintenance runner tracking storage usage and runtime health. |
| Push Service | `server/services/pushService.ts` | Browser Web Push subscription persistence, RFC 8292 VAPID JWT signing, and RFC 8291 `aes128gcm` push payload dispatch. |
| OpenAPI Docs | `server/docs/openapi.ts` | Auto-serves OpenAPI 3.0.3 JSON spec (`/api/docs.json`) and interactive documentation explorer (`/api/docs`). |

---

## 3. Complete Feature & API Endpoint Matrix

### Authentication & Admin Vault (`/api/admin/auth/*`)
- `GET /api/admin/auth/status` — Returns lock state, recovery phone mask, and passcode mode.
- `POST /api/admin/auth/login` — Verifies passcode against salted `scrypt` hash or `ADMIN_PASSCODE` env; issues 8h HMAC vault token (rate-limited).
- `POST /api/admin/auth/change-password` — Requires valid Admin Vault token; updates hashed passcode.
- `POST /api/admin/auth/recovery-phone` — Requires valid Admin Vault token; sets recovery mobile number.
- `POST /api/admin/auth/forgot` — Issues 6-digit hashed OTP matching the stored recovery phone (rate-limited).
- `POST /api/admin/auth/reset` — Verifies OTP (max 5 attempts) and updates passcode.

### Media Uploads & Access Control (`/api/upload`, `/api/media/*`, `/uploads/*`)
- `POST /api/upload` (`requireFirebaseAuth`, rate-limited) — Validates declared MIME vs magic bytes, enforces size caps, writes persistently to `/uploads`, records owner & visibility.
- `GET /api/media/my` (`requireFirebaseAuth`) — Lists caller's owned uploaded assets.
- `PATCH /api/media/:id` (`requireFirebaseAuth`) — Owner/admin update of visibility (`PUBLIC` / `UNLISTED` / `PRIVATE`) or filename.
- `DELETE /api/media/:id` (`requireFirebaseAuth`) — Owner/admin deletion of disk file + metadata entry.
- `GET /uploads/:filename` — Blocks `PRIVATE` assets (`403`) unless requested by owner or admin.

### Discovery, Privacy, Bookings & Payments (`/api/*`)
- `POST /api/ranking` — Computes organic Top 10 / 20 / 50 leaderboard (`rating`, `reviewsCount`, `followersCount`, `completedBookingsCount`).
- `POST /api/featured/validate` (`requireAdminAccess`) — Validates featured capacity slots (`basic_50`: 50, `pro_20`: 20).
- `POST /api/privacy/sanitize-profiles` (`optionalFirebaseAuth`) — Filters/redacts creator profiles according to viewer identity and visibility rules.
- `POST /api/bookings/validate` (`requireFirebaseAuth`) — Enforces future date, anti-self-booking, and same-day conflict check before Firestore commit.
- `POST /api/bookings/validate-transition` (`requireFirebaseAuth`) — Enforces participant/admin role checks and allowed status state transitions.
- `POST /api/batches/calculate` — Server calculation of registration open/close windows, benefit period, and savings.
- `POST /api/payments/quote` (`requireFirebaseAuth`) — Computes authoritative price quote with optional 24h `Idempotency-Key` replay protection.
- `POST /api/webhooks/payments` (rate-limited) — Verifies `x-payment-signature` HMAC-SHA256 signature and deduplicates `eventId`.

### Platform & Observability (`/api/*`)
- `GET /api/health` — Service health, Firestore DB target, storage stats, maintenance runner stats, webhook configuration status.
- `GET /api/docs.json` & `GET /api/docs` — OpenAPI 3.0.3 schema and interactive API explorer.
- `GET /api/prototype/state` & `POST /api/prototype/toggle` (`requireAdminAccess`) — Controls prototype dataset fixture availability.
- `GET /api/jobs/status` & `POST /api/jobs/run` (`requireAdminAccess`) — Background maintenance job inspection and manual trigger.
- `GET /api/notifications/push-config`, `GET|POST|DELETE /api/notifications/push-subscription`, `POST /api/notifications/push-dispatch` — Browser/OS notification registration via Service Worker (`/sw.js`) and closed-browser Web Push dispatch.

---

## 4. Firestore Collections & Security Rules (`firestore.rules`)

All client persistence collections are protected by deployed `firestore.rules`:
- `/users/{userId}` — Owner or bootstrap admin access.
- `/photographers/{uid}` — Public profiles readable (client & server filter `PRIVATE`/`UNLISTED`), owner/admin mutations validated.
- `/portfolio/{itemId}`, `/posts/{postId}`, `/videos/{videoId}` — Media items supporting `visibility` (`PUBLIC` | `UNLISTED` | `PRIVATE`), likes subcollections, and comments.
- `/bookings/{bookingId}` — Strict RBAC: readable by `clientId`, `photographerId`, or admin; validated creation (`status == 'pending'`, `clientId == request.auth.uid`); transition rules enforcing valid states by actor.
- `/payment_requests/{reqId}`, `/subscriptions/{subId}`, `/packages/{pkgId}`, `/batches/{batchId}`, `/notifications/{notifId}`, `/reports/{reportId}`, `/settings/{docId}`, `/audit_logs/{logId}`.

---

## 5. External Credentials Required for Optional Third-Party Integrations

All core authentication, booking, privacy, ranking, media upload, and batch/payment-request workflows run out of the box. The following external features are intentionally gated behind explicit configuration errors (`503`/`501`) until credentials are supplied:

1. **Automated Payment Gateway Webhooks** (`POST /api/webhooks/payments`):
   - Requires `PAYMENT_WEBHOOK_SECRET` in runtime secrets (currently manual Egyptian wallet / InstaPay / Fawry transfer-receipt verification is active).
2. **Production SMS OTP Delivery** (`POST /api/admin/auth/forgot`):
   - Requires an SMS provider API key/sender credential (currently operates in `mvp_preview` mode when no SMS provider is configured).
3. **External Cloud Object Storage** (`STORAGE_PROVIDER=gcs` or `s3`):
   - Requires `GCS_BUCKET` / `S3_BUCKET` and cloud storage credentials (currently `STORAGE_PROVIDER=local` persists uploads cleanly on disk).
4. **Closed-Browser Web Push Delivery** (`POST /api/notifications/push-dispatch`):
   - In-app automatic popups and background/minimized-tab OS device notifications work out of the box via Firestore `onSnapshot` + `/sw.js`. Full closed-browser background push additionally requires `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` in environment secrets.
