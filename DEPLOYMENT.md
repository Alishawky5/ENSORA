# Deployment & Operations Guide — LINSORA / KADR

## 1. Prerequisites
- Node.js `v22+` (native TypeScript execution via `node server.ts` is verified on Node `v22.23.5`).
- Firebase project configured via `firebase-applet-config.json`.

## 2. Hosting Architecture & `/api/*` Routing
LINSORA is a **full-stack application** (`server.ts` + Vite/React SPA + Express `/api/*` backend):

1. **Primary Mode (Single Full-Stack Origin — Recommended & Default Locally/Preview):**
   - `server.ts` mounts Express (`/api/*`, `/uploads/*`) before the SPA middleware (`vite.middlewares` in development, `dist/` static + `index.html` fallback in production).
   - Unknown `/api` or `/api/*` paths always return structured JSON `404` (`API_NOT_FOUND`), never `index.html`.
2. **Split Static Hosting Warning (`firebase.json` Hosting):**
   - `firebase.json` rewrites `**` to `/index.html` for standalone Firebase Hosting without a backend rewrite (because Cloud Run/Functions services are not assumed to be provisioned).
   - If you deploy `dist/` to standalone Firebase Hosting without routing `/api/**` to a running Express server, relative `/api/*` calls will receive HTML (`API_HTML_RESPONSE`).
   - To run split hosting, deploy Express separately (e.g., on your Node host), set `VITE_API_BASE_URL=https://your-api-origin` before running `npm run build`, and add your Hosting origin to `ALLOWED_ORIGINS` on the Express server.

## 3. Environment Configuration
Copy `.env.example` to `.env` (or configure secrets in your Node hosting environment):

- `PORT` — Server port (`3000` default).
- `APP_URL` — Public deployment URL (auto-registered in CORS allowlist).
- `ALLOWED_ORIGINS` — Comma-separated allowed frontend origins when split-hosted.
- `VITE_API_BASE_URL` — Optional API origin for split static hosting builds.
- `ADMIN_PASSCODE` — Required fixed override for Admin Vault passcode in production (`!= 0000`).
- `ADMIN_SESSION_SECRET` — Required fixed random hex secret (`>= 16 chars`) for Admin Vault tokens in production.
- `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `CLOUDINARY_FOLDER` — Server-only Cloudinary credentials.
- `PAYMENT_WEBHOOK_SECRET` — Optional HMAC-SHA256 secret to enable `/api/webhooks/payments`.
- `STORAGE_PROVIDER` — Defaults to `local` (legacy fallback; primary media storage is Cloudinary).

## 4. Verification Commands
Run all checks before deploying:

```bash
# TypeScript type check
npm run lint

# Automated backend integration & security test suite
npm test

# Validate Firestore security rules
npx eslint firestore.rules

# Production frontend build
npm run build
```

## 5. Running in Production
```bash
npm run build
NODE_ENV=production npm start
```
