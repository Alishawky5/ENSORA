import { Router } from 'express';
import type { AuthenticatedRequest } from '../middleware/auth.ts';
import type { ServerDataStore } from '../services/firebaseAdminStore.ts';

export function createAccountRouter(opts: {
  serverDataStore: ServerDataStore;
  requireFirebaseAuth: (req: AuthenticatedRequest, res: any, next: any) => any;
  requireAdminAccess: (req: AuthenticatedRequest, res: any, next: any) => any;
}) {
  const router = Router();

  // Authenticated user deletes their own account completely (Firebase Auth + Firestore + Cloudinary + retry job)
  router.delete('/account', opts.requireFirebaseAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const job = await opts.serverDataStore.deleteAccountCompletely({
        targetUid: req.authUser!.uid,
        actorUid: req.authUser!.uid,
        actorIsAdmin: false,
        actorEmail: req.authUser?.email,
      });
      return res.json({ deleted: true, job });
    } catch (err) {
      return next(err);
    }
  });

  // Dual-factor Admin deletes any user account with traceable audit log and retry queue
  router.delete(
    '/admin/users/:uid',
    opts.requireAdminAccess,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const targetUid = String(req.params.uid || '').trim();
        const job = await opts.serverDataStore.deleteAccountCompletely({
          targetUid,
          actorUid: req.authUser!.uid,
          actorIsAdmin: true,
          actorEmail: req.authUser?.email,
        });
        return res.json({ deleted: true, job });
      } catch (err) {
        return next(err);
      }
    }
  );

  router.get(
    '/admin/deletion-jobs',
    opts.requireAdminAccess,
    async (_req: AuthenticatedRequest, res, next) => {
      try {
        const jobs = await opts.serverDataStore.listAccountDeletionJobs(50);
        return res.json({ jobs, count: jobs.length });
      } catch (err) {
        return next(err);
      }
    }
  );

  return router;
}
