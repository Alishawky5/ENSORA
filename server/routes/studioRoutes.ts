import { Router } from 'express';
import { z } from 'zod';
import type { AuthenticatedRequest } from '../middleware/auth.ts';
import type { AdminAuthService } from '../services/adminAuthService.ts';
import type { ServerDataStore } from '../services/firebaseAdminStore.ts';

const createPortfolioSchema = z.object({
  albumTitle: z.string().trim().min(1).max(100),
  title: z.string().trim().min(1).max(140),
  imageUrl: z.string().trim().min(10).max(1500),
  cameraInfo: z.string().trim().max(120).optional(),
  sizeMb: z.number().positive().max(50).optional(),
  visibility: z.enum(['PUBLIC', 'UNLISTED', 'PRIVATE']).optional(),
  syncToFeed: z.boolean().optional(),
  mediaAssetId: z.string().trim().max(160).optional(),
});

const createPostSchema = z.object({
  caption: z.string().max(2000).default(''),
  hashtags: z.array(z.string().max(60)).max(15).default([]),
  mediaUrls: z.array(z.string().trim().min(10).max(1500)).min(1).max(10),
  mediaAssetIds: z.array(z.string().trim().max(160)).max(10).optional(),
  visibility: z.enum(['PUBLIC', 'UNLISTED', 'PRIVATE']).optional(),
});

const repostSchema = z.object({
  originalPostId: z.string().trim().min(1).max(160),
  caption: z.string().max(2000).optional(),
});

const createVideoSchema = z.object({
  title: z.string().trim().min(1).max(160),
  description: z.string().max(1000).optional(),
  videoUrl: z.string().trim().min(10).max(500),
  posterUrl: z.string().trim().max(1500).optional(),
  posterAssetId: z.string().trim().max(160).optional(),
  visibility: z.enum(['PUBLIC', 'UNLISTED', 'PRIVATE']).optional(),
});

export function createStudioRouter(opts: {
  serverDataStore: ServerDataStore;
  adminAuth: AdminAuthService;
  requireFirebaseAuth: (req: AuthenticatedRequest, res: any, next: any) => any;
}) {
  const router = Router();

  const isDualFactorAdmin = async (req: AuthenticatedRequest): Promise<boolean> => {
    const firebaseAdmin = Boolean(req.authUser?.isAdmin || req.authUser?.isBootstrapAdmin);
    if (!firebaseAdmin) return false;
    const vaultHeader = req.headers['x-admin-vault-token'] as string | undefined;
    return await opts.adminAuth.verifyAdminTokenAsync(vaultHeader);
  };

  router.post(
    '/studio/portfolio',
    opts.requireFirebaseAuth,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = createPortfolioSchema.parse(req.body || {});
        const isAdmin = await isDualFactorAdmin(req);
        const result = await opts.serverDataStore.createPortfolioItem({
          actorUid: req.authUser!.uid,
          isAdmin,
          albumTitle: parsed.albumTitle,
          title: parsed.title,
          imageUrl: parsed.imageUrl,
          cameraInfo: parsed.cameraInfo,
          sizeMb: parsed.sizeMb,
          visibility: parsed.visibility,
          syncToFeed: parsed.syncToFeed,
          mediaAssetId: parsed.mediaAssetId,
        });
        return res.status(201).json(result);
      } catch (err) {
        return next(err);
      }
    }
  );

  router.delete(
    '/studio/portfolio/:id',
    opts.requireFirebaseAuth,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const isAdmin = await isDualFactorAdmin(req);
        const result = await opts.serverDataStore.deletePortfolioItem({
          id: req.params.id,
          actorUid: req.authUser!.uid,
          isAdmin,
        });
        return res.json({ deleted: true, ...result });
      } catch (err) {
        return next(err);
      }
    }
  );

  router.post(
    '/studio/posts',
    opts.requireFirebaseAuth,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = createPostSchema.parse(req.body || {});
        const isAdmin = await isDualFactorAdmin(req);
        const result = await opts.serverDataStore.createPost({
          actorUid: req.authUser!.uid,
          isAdmin,
          caption: parsed.caption,
          hashtags: parsed.hashtags,
          mediaUrls: parsed.mediaUrls,
          mediaAssetIds: parsed.mediaAssetIds,
          visibility: parsed.visibility,
        });
        return res.status(201).json(result);
      } catch (err) {
        return next(err);
      }
    }
  );

  router.post(
    '/studio/posts/repost',
    opts.requireFirebaseAuth,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = repostSchema.parse(req.body || {});
        const isAdmin = await isDualFactorAdmin(req);
        const result = await opts.serverDataStore.repostPost({
          actorUid: req.authUser!.uid,
          isAdmin,
          originalPostId: parsed.originalPostId,
          caption: parsed.caption,
        });
        return res.status(201).json(result);
      } catch (err) {
        return next(err);
      }
    }
  );

  router.delete(
    '/studio/posts/:id',
    opts.requireFirebaseAuth,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const isAdmin = await isDualFactorAdmin(req);
        const result = await opts.serverDataStore.deletePost({
          id: req.params.id,
          actorUid: req.authUser!.uid,
          isAdmin,
          adminEmail: req.authUser?.email,
        });
        return res.json({ deleted: true, ...result });
      } catch (err) {
        return next(err);
      }
    }
  );

  router.post(
    '/studio/videos',
    opts.requireFirebaseAuth,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = createVideoSchema.parse(req.body || {});
        const isAdmin = await isDualFactorAdmin(req);
        const result = await opts.serverDataStore.createVideo({
          actorUid: req.authUser!.uid,
          isAdmin,
          title: parsed.title,
          description: parsed.description,
          videoUrl: parsed.videoUrl,
          posterUrl: parsed.posterUrl,
          posterAssetId: parsed.posterAssetId,
          visibility: parsed.visibility,
        });
        return res.status(201).json(result);
      } catch (err) {
        return next(err);
      }
    }
  );

  router.delete(
    '/studio/videos/:id',
    opts.requireFirebaseAuth,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const isAdmin = await isDualFactorAdmin(req);
        const result = await opts.serverDataStore.deleteVideo({
          id: req.params.id,
          actorUid: req.authUser!.uid,
          isAdmin,
          adminEmail: req.authUser?.email,
        });
        return res.json({ deleted: true, ...result });
      } catch (err) {
        return next(err);
      }
    }
  );

  return router;
}
