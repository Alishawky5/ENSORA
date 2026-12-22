# LINSORA — Security & Release Readiness Walkthrough

# Security Summary

This audit and hardening pass covered the full LINSORA stack: `firestore.rules` across all 22 collections, client Firestore transactions (`src/lib/firestoreService.ts`), Express API & security telemetry (`server/`), dependency security, Cloudinary Free Tier capacity modeling, and real Firebase Firestore Emulator verification.

## Key Hardening & Fixes Applied

1. **Firestore Counters, Ratings & Reviews Atomic Hardening (`firestore.rules`, `src/lib/firestoreService.ts`)**:
   - **Followers & Likes Proof**: `followersCount` (`photographers`), `likesCount` (`posts`, `videos`), and `sharesCount` (`portfolio_items`, `posts`, `videos`) are locked to strict `+1`/`-1` deltas verified atomically via `exists`/`existsAfter` against the caller's subcollection doc (`followers/{uid}`, `likes/{uid}`, `shares/{uid}`).
   - **Profile Ratings & Verified Booking Reviews**: Split profile-rating and booking-review update paths on `photographers/{uid}` (`request.auth.uid != uid`, `rating` clamped `[1, 5]`); locked `profileRatingsCount` via `exists`/`existsAfter` on `profile_ratings/{photographerId}__{raterId}`; forced deterministic `rev_{bookingId}` review IDs so each completed booking can only ever receive one verified review; and locked `completedBookingsCount` (`+1` by profile owner only) and non-owner `busyDates` (`size +/- 1`).
   - **1000-Expression Limit Bug Fixed (`canUpdatePhotographer`)**: Extracted `canUpdatePhotographer(uid)` in `firestore.rules` to compute `incoming().diff(existing()).affectedKeys()` once instead of 9 times and guarded `request.auth.token.email` checks in `isAdmin()`, fixing a real `Maximum of 1000 expressions` evaluation failure discovered during live Firestore Emulator testing.
   - **Client Atomic Transactions**: Upgraded `togglePhotographerFollow`, `togglePostLike`, `shareContentOnce`, `toggleVideoLike`, `submitReview`, and `submitProfileRating` in `src/lib/firestoreService.ts` to use `runTransaction(db, ...)` so counts read fresh document state and commit atomically.

2. **Notifications, Conversations & Promo Immutability (`firestore.rules`)**:
   - Blocked non-admins from creating `notifications` with `type` in `['system', 'subscription', 'expiry_warning', 'expired']`.
   - Blocked self-conversations (`clientId == photographerId`) and locked `id`, `clientId`, `photographerId`, `participantIds`, and `createdAt` immutable on `conversations` updates.
   - Locked `promo_codes` non-admin `usedCount` increments against tampering with `id`, `code`, `discountType`, `discountValue`, `appliesTo`, `maxUses`, `isActive`, or `createdAt`.
   - Restricted `photographers.storageUsedMb` owner quota bumps to `<= existing + 100` MB per update.

3. **Ephemeral Server State & VAPID Env Telemetry (`server/services/pushService.ts`, `server/routes/platformRoutes.ts`, `server/app.ts`)**:
   - Added `vapidEnvManaged` and `ephemeralDiskFilesInUse` flags to `/api/health` and `/api/admin/readiness`, plus a production startup warning when `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` fall back to disk (`uploads/.vapid-keys.json`).

## Remaining Production Blockers & Spark-Tier Boundaries (No Live Rules Deployed)

- **Unmodified Live Firebase State**: Neither `firestore.rules` nor `firestore.indexes.json` were deployed to `advance-ensign-w6tp2`. Live production still requires deploying the updated local `firestore.rules`.
- **Spark Tier Server Boundaries**: Under Google-hosted Starter/Spark tier, AI Studio's `firebase-admin` service account lacks Firestore IAM write permissions and Firebase Storage returns `HTTP 404` (media is stored via Cloudinary Signed Uploads). Moving rating average calculation and counters (`reviewsCount`, `commentsCount`, `usedCount`) completely server-side requires upgrading to Blaze / Cloud Functions or a dedicated Firestore IAM service account.
- **Missing Production Environment Variables in `.env`**: Currently `.env` holds only `CLOUDINARY_*` keys. Before production launch, set `ADMIN_PASSCODE`, `ADMIN_SESSION_SECRET`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `ALLOWED_ORIGINS`, and (if online payment gateway webhooks are added) `PAYMENT_WEBHOOK_SECRET`.
- **Payments Status**: Instant online gateway settlement is not active; subscription payments currently operate via manual Egyptian wallet / InstaPay transfers (`payment_requests`) verified manually by an admin.
- **Dependency Audit (`npm audit --omit=dev`)**: Reports **4 high-severity** advisories in `@grpc/grpc-js@1.9.16` pulled transitively via `firebase@13.4.0 -> @firebase/firestore@4.20.0`. `npm audit fix --dry-run` fails with `ERESOLVE` peer conflicts (`vite`/`esbuild` and `typescript@7.0.2`), so dependencies were kept intact rather than applying unsafe `--force` overrides.

---

## PoC Verification

All checks below were executed after the final code and `firestore.rules` edits:

### 1. Automated Backend, Rules Emulator & Build Verification
- **`npm run test:rules`** (Firebase Firestore Emulator + OpenJDK 21 + `@firebase/rules-unit-testing` in `firestore.rules.test.ts`): **9 / 9 test cases passed across 10 suites** (`0` failed, port `127.0.0.1:8085`). Covered all 22 collections, unauthenticated vs user vs admin isolation, `media_assets` & `chat` `PRIVATE` enforcement (including Admin block), atomic follower/like/share counter guards, profile/booking ratings & deterministic `rev_{bookingId}`, `conversations`/`messages` participant isolation, `bookings` state machine, `payment_requests`, `promo_codes`, and `notifications`.
- **`npm test`** (`server/tests/backend.test.ts`): **40 / 40 tests passed across 15 suites**.
- **`npx eslint firestore.rules`**: **Passed (0 errors)**.
- **`npm run lint`** (`tsc --noEmit`): **Passed (0 TypeScript errors)**.
- **`npm run build`** (`vite build`): **Succeeded** (`index` 1.8 MB, lazy-split `AdminDashboardView` 221 KB, `PhotographerStudioView` 57 KB, CSS 95 KB).
- **Frontend Secret Scan**: `grep -rn "process\.env" src/ dist/` returned **0 matches** (`NO_PROCESS_ENV_IN_FRONTEND`).
- **E2E Browser Tests**: **NOT RUN** (`NO_BROWSER_BINARIES` — no Chromium/Chrome/Playwright browser binary installed in container, no user test account credentials authorized, and updated `firestore.rules` are not deployed live).

### 2. Live HTTP Endpoint PoC Checks (`http://127.0.0.1:3000`)
| Endpoint | Method | Observed HTTP Status | Result |
| --- | --- | --- | --- |
| `/api/health` | `GET` | `200 OK` | Returns service health, `cloudinary.configured: true`, `vapidEnvManaged`, `webhookConfigured` |
| `/api/admin/readiness` (no Vault token) | `GET` | `401 Unauthorized` | Enforces `ADMIN_VAULT_REQUIRED` |
| `/api/nonexistent-check` | `GET` | `404 Not Found` | Structured JSON `API_NOT_FOUND` |
| `/` | `GET` | `200 OK` | Serves SPA entry HTML cleanly |
