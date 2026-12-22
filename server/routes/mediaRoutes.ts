import { Router } from 'express';
import { z } from 'zod';
import type { AuthenticatedRequest } from '../middleware/auth.ts';
import { AppError, createRateLimiter } from '../middleware/security.ts';
import type { CloudinaryService } from '../services/cloudinaryService.ts';
import type { ServerDataStore } from '../services/firebaseAdminStore.ts';
import type { FirestoreDataProvider } from '../services/firestoreRestService.ts';
import { ALLOWED_MEDIA_MIMES } from '../services/storageService.ts';

const cloudinarySignatureSchema = z.object({
  filename: z.string().min(1).max(140).default('image'),
  mimeType: z.string().trim().toLowerCase(),
  sizeBytes: z.number().int().positive(),
  accept: z.string().optional(),
  purpose: z.string().optional(),
  visibility: z.enum(['PUBLIC', 'UNLISTED', 'PRIVATE']).optional(),
});

const cloudinaryDestroySchema = z
  .object({
    publicId: z.string().trim().min(1).max(300).optional(),
    secureUrl: z.string().trim().min(16).max(1500).optional(),
    resourceType: z.enum(['image', 'video']).optional(),
    ignoreCollection: z
      .enum(['users', 'photographers', 'posts', 'portfolio_items', 'videos', 'messages', ''])
      .optional(),
    ignoreRecordId: z.string().trim().max(160).optional(),
  })
  .refine((val) => Boolean(val.publicId || val.secureUrl), {
    message: 'publicId or secureUrl is required to destroy a Cloudinary asset',
  });

export function createMediaRouter(opts: {
  cloudinary: CloudinaryService;
  dataProvider?: FirestoreDataProvider;
  serverDataStore: ServerDataStore;
  requireFirebaseAuth: (req: AuthenticatedRequest, res: any, next: any) => any;
}) {
  const router = Router();
  const perUserKey = (req: AuthenticatedRequest) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const uid = req.authUser?.uid || 'anon';
    return `${ip}:${uid}`;
  };

  const signBurstLimiter = createRateLimiter({
    windowMs: 10 * 1000,
    maxRequests: 12,
    keyPrefix: 'cloudinary_sign_burst',
    keyGenerator: perUserKey,
  });
  const signLimiter = createRateLimiter({
    windowMs: 5 * 60 * 1000,
    maxRequests: 60,
    keyPrefix: 'cloudinary_sign',
    keyGenerator: perUserKey,
  });
  const destroyLimiter = createRateLimiter({
    windowMs: 5 * 60 * 1000,
    maxRequests: 60,
    keyPrefix: 'cloudinary_destroy',
    keyGenerator: perUserKey,
  });

  router.get('/media/cloudinary/health', (_req, res) => {
    return res.json(opts.cloudinary.getPublicHealth());
  });

  router.post(
    '/media/cloudinary/signature',
    opts.requireFirebaseAuth,
    signBurstLimiter,
    signLimiter,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = cloudinarySignatureSchema.parse(req.body || {});
        if (
          parsed.mimeType.startsWith('video/') ||
          parsed.accept === 'video' ||
          parsed.purpose === 'video'
        ) {
          throw new AppError(
            400,
            'VIDEO_UPLOAD_DISABLED',
            'تم إيقاف رفع ملفات الفيديو؛ المنصة تدعم رفع الصور وإضافة روابط يوتيوب فقط.'
          );
        }

        if (!(parsed.mimeType in ALLOWED_MEDIA_MIMES)) {
          throw new AppError(
            400,
            'UNSUPPORTED_MEDIA_TYPE',
            'صيغة الملف غير مدعومة — يُسمح فقط برفع الصور المعتمدة.'
          );
        }

        const safePurpose =
          parsed.purpose &&
          ['avatar', 'cover', 'post', 'portfolio', 'chat', 'general'].includes(parsed.purpose)
            ? parsed.purpose
            : 'general';

        const isActorAdmin = Boolean(req.authUser?.isAdmin || req.authUser?.isBootstrapAdmin);

        // Enforce server-side package entitlements, expiration downgrade, and actual quotas BEFORE issuing signature
        await opts.serverDataStore.assertCanSignImageUpload({
          uid: req.authUser!.uid,
          isAdmin: isActorAdmin,
          sizeBytes: parsed.sizeBytes,
          purpose: safePurpose,
        });

        const signed = opts.cloudinary.createSignedUpload({
          ownerUid: req.authUser!.uid,
          filename: parsed.filename,
          mimeType: parsed.mimeType,
          sizeBytes: parsed.sizeBytes,
          accept: 'image',
          purpose: safePurpose,
          visibility: parsed.visibility,
        });

        return res.json(signed);
      } catch (err) {
        return next(err);
      }
    }
  );

  router.post(
    '/media/cloudinary/destroy',
    opts.requireFirebaseAuth,
    destroyLimiter,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        if (!opts.dataProvider) {
          throw new AppError(
            503,
            'FIRESTORE_UNAVAILABLE',
            'قاعدة البيانات غير متاحة للتحقق من ملكية ومرجعية الملف قبل الحذف.'
          );
        }

        const parsed = cloudinaryDestroySchema.parse(req.body || {});
        const parsedRef = opts.cloudinary.parseCloudinaryAssetRef({
          publicId: parsed.publicId,
          secureUrl: parsed.secureUrl,
          resourceType: parsed.resourceType,
        });

        if (!parsedRef) {
          throw new AppError(
            400,
            'INVALID_CLOUDINARY_ASSET',
            'رابط أو معرف الملف في Cloudinary غير صالح أو لا ينتمي للمنصة.'
          );
        }

        const actorUid = req.authUser!.uid;
        const isActorAdmin = Boolean(req.authUser?.isAdmin || req.authUser?.isBootstrapAdmin);

        const mediaAsset = await opts.dataProvider.findMediaAssetByPublicIdOrUrl({
          publicId: parsedRef.publicId,
          secureUrl: parsed.secureUrl,
          ownerUid: parsedRef.ownerUid || actorUid,
          idToken: req.authUser!.idToken,
        });

        const effectiveOwnerUid = mediaAsset?.ownerUid || parsedRef.ownerUid;
        if (!effectiveOwnerUid) {
          throw new AppError(
            403,
            'FORBIDDEN_MEDIA_OWNERSHIP',
            'تعذر التحقق من ملكية الملف المطلوب حذفه.'
          );
        }

        const isChatAsset = mediaAsset?.purpose === 'chat' || parsedRef.purpose === 'chat';

        if (isChatAsset && effectiveOwnerUid !== actorUid) {
          throw new AppError(
            403,
            'FORBIDDEN_MEDIA_OWNERSHIP',
            'مرفقات المحادثات الخاصة لا يمكن حذفها إلا بواسطة مالكها.'
          );
        }

        if (effectiveOwnerUid !== actorUid && !isActorAdmin) {
          throw new AppError(
            403,
            'FORBIDDEN_MEDIA_OWNERSHIP',
            'غير مصرح لك بحذف ملف يخص مستخدماً آخر.'
          );
        }

        const activeReferences = await opts.dataProvider.findActiveMediaReferences({
          publicId: parsedRef.publicId,
          secureUrl: mediaAsset?.secureUrl || parsed.secureUrl,
          ownerUid: effectiveOwnerUid,
          ignoreCollection: parsed.ignoreCollection || undefined,
          ignoreRecordId: parsed.ignoreRecordId || undefined,
          idToken: req.authUser!.idToken,
        });

        if (activeReferences.length > 0) {
          throw new AppError(
            409,
            'MEDIA_ASSET_IN_USE',
            'لا يمكن حذف الملف من Cloudinary لأنه لا يزال مستخدماً في محتوى آخر بالمنصة.',
            { references: activeReferences }
          );
        }

        const resourceType =
          parsed.resourceType || mediaAsset?.resourceType || parsedRef.resourceType;
        const destroyed = await opts.cloudinary.destroyAsset({
          publicId: parsedRef.publicId,
          resourceType,
          invalidate: true,
        });

        return res.json({
          success: true,
          ...destroyed,
          mediaAssetId: mediaAsset?.id || null,
        });
      } catch (err) {
        return next(err);
      }
    }
  );

  return router;
}
