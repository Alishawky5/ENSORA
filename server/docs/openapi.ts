export function buildOpenApiSpec(serverUrl = '') {
  return {
    openapi: '3.0.3',
    info: {
      title: 'LINSORA Backend API',
      version: '3.0.0',
      description:
        'Production REST API for LINSORA photography platform: Firebase ID Token verification, server-enforced package quotas & subscription expiration, Cloudinary image-only signed uploads & lifecycle cleanup, YouTube-only video embeds, dual-factor Admin Vault authentication with JTI revocation, traceable account deletion, booking validation, and Web Push.',
    },
    servers: serverUrl ? [{ url: serverUrl }] : [{ url: '/' }],
    components: {
      securitySchemes: {
        FirebaseBearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'Firebase JWT',
          description: 'Firebase Authentication ID token from client SDK (getIdToken())',
        },
        AdminVaultToken: {
          type: 'apiKey',
          in: 'header',
          name: 'X-Admin-Vault-Token',
          description: 'Admin Vault HMAC session token obtained from POST /api/admin/auth/login (used alongside Firebase Admin Bearer token)',
        },
      },
    },
    paths: {
      '/api/health': {
        get: {
          summary: 'Health check & background job status',
          responses: { '200': { description: 'Service healthy' } },
        },
      },
      '/api/admin/readiness': {
        get: {
          security: [{ FirebaseBearerAuth: [], AdminVaultToken: [] }],
          summary: 'Production readiness configuration diagnostics (Dual-factor Admin only)',
          responses: { '200': { description: 'Readiness report' } },
        },
      },
      '/api/docs.json': {
        get: {
          summary: 'OpenAPI 3.0 JSON specification',
          responses: { '200': { description: 'OpenAPI JSON document' } },
        },
      },
      '/api/admin/auth/status': {
        get: {
          security: [{ FirebaseBearerAuth: [] }],
          summary: 'Check Admin Vault lock & recovery phone state',
          responses: { '200': { description: 'Status object' } },
        },
      },
      '/api/admin/auth/login': {
        post: {
          security: [{ FirebaseBearerAuth: [] }],
          summary: 'Unlock Admin Vault using passcode (requires active Firebase Admin + rate limited)',
          responses: {
            '200': { description: 'Admin Vault session token issued' },
            '401': { description: 'Invalid password or missing Firebase auth' },
            '403': { description: 'Not a Firebase Admin account' },
            '429': { description: 'Rate limit exceeded' },
            '503': { description: 'ADMIN_PASSCODE or ADMIN_SESSION_SECRET not configured in production' },
          },
        },
      },
      '/api/admin/auth/logout': {
        post: {
          security: [{ FirebaseBearerAuth: [], AdminVaultToken: [] }],
          summary: 'Revoke current Admin Vault session JTI in Firestore',
          responses: { '200': { description: 'Vault session revoked' } },
        },
      },
      '/api/admin/auth/change-password': {
        post: {
          security: [{ FirebaseBearerAuth: [], AdminVaultToken: [] }],
          summary: 'Change Admin Vault password (non-production local vault only)',
          responses: { '200': { description: 'Password updated' } },
        },
      },
      '/api/admin/auth/recovery-phone': {
        post: {
          security: [{ FirebaseBearerAuth: [], AdminVaultToken: [] }],
          summary: 'Set Admin mobile recovery phone in Firestore',
          responses: { '200': { description: 'Saved' } },
        },
      },
      '/api/prototype/state': {
        get: {
          summary: 'Get prototype showcase toggle state (always disabled in production)',
          responses: { '200': { description: 'Prototype catalog state' } },
        },
      },
      '/api/prototype/toggle': {
        post: {
          security: [{ FirebaseBearerAuth: [], AdminVaultToken: [] }],
          summary: 'Toggle demo dataset visibility (blocked 403 in production)',
          responses: { '200': { description: 'Updated' }, '403': { description: 'Disabled in production' } },
        },
      },
      '/api/media/cloudinary/health': {
        get: {
          summary: 'Inspect server-side Cloudinary image-only configuration status',
          responses: { '200': { description: 'Cloudinary readiness state and image limits' } },
        },
      },
      '/api/media/cloudinary/signature': {
        post: {
          security: [{ FirebaseBearerAuth: [] }],
          summary: 'Issue a Cloudinary Signed Image Upload signature after server-side package quota & expiry checks',
          responses: {
            '200': { description: 'Signed Cloudinary image upload parameters' },
            '400': { description: 'Video upload disabled or unsupported image MIME' },
            '403': { description: 'Quota exceeded, feature locked, or account restricted' },
            '413': { description: 'File exceeds allowed size limit' },
          },
        },
      },
      '/api/media/cloudinary/destroy': {
        post: {
          security: [{ FirebaseBearerAuth: [] }],
          summary: 'Destroy an unreferenced Cloudinary asset after verifying caller ownership',
          responses: { '200': { description: 'Asset destroyed' }, '409': { description: 'Still referenced' } },
        },
      },
      '/api/studio/portfolio': {
        post: {
          security: [{ FirebaseBearerAuth: [] }],
          summary: 'Create portfolio image item atomically inside a Firestore transaction enforcing package limits',
          responses: { '201': { description: 'Portfolio item created' }, '403': { description: 'Quota or feature locked' } },
        },
      },
      '/api/studio/portfolio/{id}': {
        delete: {
          security: [{ FirebaseBearerAuth: [] }],
          summary: 'Delete portfolio image item (allowed even above free/expired limits) and clean up Cloudinary',
          responses: { '200': { description: 'Deleted' } },
        },
      },
      '/api/studio/posts': {
        post: {
          security: [{ FirebaseBearerAuth: [] }],
          summary: 'Create image post atomically inside a Firestore transaction enforcing post quota',
          responses: { '201': { description: 'Post created' }, '403': { description: 'Quota or feature locked' } },
        },
      },
      '/api/studio/posts/repost': {
        post: {
          security: [{ FirebaseBearerAuth: [] }],
          summary: 'Repost an existing post atomically enforcing post quota',
          responses: { '201': { description: 'Reposted' } },
        },
      },
      '/api/studio/posts/{id}': {
        delete: {
          security: [{ FirebaseBearerAuth: [] }],
          summary: 'Delete post and clean up unreferenced Cloudinary images',
          responses: { '200': { description: 'Deleted' } },
        },
      },
      '/api/studio/videos': {
        post: {
          security: [{ FirebaseBearerAuth: [] }],
          summary: 'Add YouTube video link atomically enforcing video quota and strict YouTube URL validation',
          responses: { '201': { description: 'YouTube video saved' }, '400': { description: 'Invalid YouTube URL' } },
        },
      },
      '/api/studio/videos/{id}': {
        delete: {
          security: [{ FirebaseBearerAuth: [] }],
          summary: 'Delete YouTube video link and clean up custom Cloudinary poster if unreferenced',
          responses: { '200': { description: 'Deleted' } },
        },
      },
      '/api/account': {
        delete: {
          security: [{ FirebaseBearerAuth: [] }],
          summary: 'Permanently delete caller Firebase Auth account, Firestore data, and Cloudinary assets with retry tracking',
          responses: { '200': { description: 'Deletion job status' } },
        },
      },
      '/api/admin/users/{uid}': {
        delete: {
          security: [{ FirebaseBearerAuth: [], AdminVaultToken: [] }],
          summary: 'Admin deletes user account completely with audit log and retry tracking',
          responses: { '200': { description: 'Deletion job status' } },
        },
      },
      '/api/admin/deletion-jobs': {
        get: {
          security: [{ FirebaseBearerAuth: [], AdminVaultToken: [] }],
          summary: 'List recent account deletion jobs and retry status',
          responses: { '200': { description: 'Deletion jobs' } },
        },
      },
      '/api/ranking': {
        post: {
          summary: 'Compute organic Top 10 / Top 20 / Top 50 rankings from Firestore',
          responses: { '200': { description: 'Sorted organic ranking list' } },
        },
      },
      '/api/featured/validate': {
        post: {
          security: [{ FirebaseBearerAuth: [], AdminVaultToken: [] }],
          summary: 'Validate Basic (50) and Professional (20) featured slot capacity limits',
          responses: { '200': { description: 'Capacity available' }, '409': { description: 'Capacity reached' } },
        },
      },
      '/api/privacy/sanitize-profiles': {
        post: {
          summary: 'Serialize photographer directory profiles applying visibility & PII redaction',
          responses: { '200': { description: 'Sanitized profile DTO list' } },
        },
      },
      '/api/bookings/availability': {
        post: {
          summary: 'Check whether a photographer session date is valid and available',
          responses: { '200': { description: 'Availability check payload' } },
        },
      },
      '/api/bookings/quote': {
        post: {
          security: [{ FirebaseBearerAuth: [] }],
          summary: 'Calculate authoritative booking quote',
          responses: { '200': { description: 'Authoritative booking quote' } },
        },
      },
      '/api/bookings/validate': {
        post: {
          security: [{ FirebaseBearerAuth: [] }],
          summary: 'Validate booking request input & date conflicts',
          responses: { '200': { description: 'Validated booking payload' } },
        },
      },
      '/api/bookings/validate-transition': {
        post: {
          security: [{ FirebaseBearerAuth: [] }],
          summary: 'Validate booking status state machine transition',
          responses: { '200': { description: 'Valid transition' } },
        },
      },
      '/api/batches/calculate': {
        post: {
          summary: 'Calculate batch registration & benefit window dates',
          responses: { '200': { description: 'Calculated schedule' } },
        },
      },
      '/api/payments/quote': {
        post: {
          security: [{ FirebaseBearerAuth: [] }],
          summary: 'Compute authoritative checkout quote with Idempotency-Key support',
          responses: { '200': { description: 'Authoritative payment quote' } },
        },
      },
      '/api/webhooks/payments': {
        post: {
          summary: 'Verify signed payment provider webhook',
          responses: { '200': { description: 'Webhook verified & recorded' } },
        },
      },
      '/api/jobs/status': {
        get: {
          security: [{ FirebaseBearerAuth: [], AdminVaultToken: [] }],
          summary: 'Inspect background maintenance job status',
          responses: { '200': { description: 'Job status' } },
        },
      },
      '/api/jobs/run': {
        post: {
          security: [{ FirebaseBearerAuth: [], AdminVaultToken: [] }],
          summary: 'Run subscription expiration & deletion retry sweep immediately',
          responses: { '200': { description: 'Job run summary' } },
        },
      },
      '/api/notifications/push-config': {
        get: {
          summary: 'Check Web Push VAPID availability and active device count',
          responses: { '200': { description: 'Push configuration' } },
        },
      },
      '/api/notifications/push-subscription': {
        get: { security: [{ FirebaseBearerAuth: [] }], summary: 'List active push subscriptions', responses: { '200': { description: 'OK' } } },
        post: { security: [{ FirebaseBearerAuth: [] }], summary: 'Register push subscription', responses: { '200': { description: 'Saved' } } },
        delete: { security: [{ FirebaseBearerAuth: [] }], summary: 'Remove push subscription', responses: { '200': { description: 'Removed' } } },
      },
      '/api/notifications/push-dispatch': {
        post: { security: [{ FirebaseBearerAuth: [] }], summary: 'Dispatch encrypted Web Push alert', responses: { '200': { description: 'Dispatched' } } },
      },
    },
  };
}

export function renderDocsHtml(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>LINSORA Backend API Documentation</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; margin: 0; background: #0a0a0b; color: #f4f4f5; line-height: 1.5; }
    header { padding: 24px 32px; border-bottom: 1px solid #27272a; background: #111113; }
    h1 { margin: 0; font-size: 22px; color: #f59e0b; }
    main { max-width: 980px; margin: 24px auto; padding: 0 20px 60px; }
    .card { border: 1px solid #27272a; border-radius: 12px; padding: 16px 20px; margin-bottom: 12px; background: #141417; }
    .method { display: inline-block; font-size: 11px; font-weight: 700; padding: 2px 8px; border-radius: 6px; margin-right: 10px; text-transform: uppercase; }
    .get { background: #064e3b; color: #6ee7b7; }
    .post { background: #1e3a8a; color: #93c5fd; }
    .patch { background: #78350f; color: #fcd34d; }
    .delete { background: #7f1d1d; color: #fca5a5; }
    code { font-family: ui-monospace, monospace; font-size: 13px; color: #fde68a; }
    a { color: #fbbf24; }
    .desc { color: #a1a1aa; font-size: 13px; margin-top: 6px; }
  </style>
</head>
<body>
  <header>
    <h1>LINSORA Backend API Explorer</h1>
    <div style="font-size:13px;color:#a1a1aa;margin-top:6px;">
      OpenAPI 3.0.3 Spec: <a href="/api/docs.json">/api/docs.json</a>
    </div>
  </header>
  <main id="routes"></main>
  <script>
    fetch('/api/docs.json').then(r => r.json()).then(spec => {
      const container = document.getElementById('routes');
      for (const [path, methods] of Object.entries(spec.paths || {})) {
        for (const [method, info] of Object.entries(methods)) {
          const card = document.createElement('div');
          card.className = 'card';
          card.innerHTML = '<span class="method ' + method + '">' + method + '</span><code>' + path + '</code>' +
            '<div class="desc">' + (info.summary || '') + '</div>';
          container.appendChild(card);
        }
      }
    });
  </script>
</body>
</html>`;
}
