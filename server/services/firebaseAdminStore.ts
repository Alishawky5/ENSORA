import crypto from 'crypto';
import { getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, type DocumentReference, type Firestore, type QuerySnapshot } from 'firebase-admin/firestore';
import { resolvePhotographerEntitlements, type EffectiveEntitlements } from '../../src/lib/permissions.ts';
import { parseYouTubeUrl } from '../../src/lib/youtube.ts';
import type {
  AccountDeletionJob,
  AppNotification,
  AuditLog,
  BatchSubscription,
  BookingRequest,
  FeatureDefinition,
  MediaAsset,
  PackageLimits,
  PhotographerProfile,
  PlatformSettings,
  PortfolioItem,
  Post,
  ShortVideo,
  SubscriptionPackage,
  UserAccount,
} from '../../src/types/platform.ts';
import type { ServerConfig } from '../config/env.ts';
import { AppError } from '../middleware/security.ts';
import type { CloudinaryService } from './cloudinaryService.ts';
import type { StoredPushSubscription } from './pushService.ts';

export type { AccountDeletionJob } from '../../src/types/platform.ts';

export interface CreatePortfolioInput {
  actorUid: string;
  isAdmin: boolean;
  albumTitle: string;
  title: string;
  imageUrl: string;
  cameraInfo?: string;
  sizeMb?: number;
  visibility?: 'PUBLIC' | 'UNLISTED' | 'PRIVATE';
  syncToFeed?: boolean;
  mediaAssetId?: string;
}

export interface CreatePostInput {
  actorUid: string;
  isAdmin: boolean;
  caption: string;
  hashtags: string[];
  mediaUrls: string[];
  mediaAssetIds?: string[];
  visibility?: 'PUBLIC' | 'UNLISTED' | 'PRIVATE';
}

export interface RepostInput {
  actorUid: string;
  isAdmin: boolean;
  originalPostId: string;
  caption?: string;
}

export interface CreateVideoInput {
  actorUid: string;
  isAdmin: boolean;
  title: string;
  description?: string;
  videoUrl: string;
  posterUrl?: string;
  posterAssetId?: string;
  visibility?: 'PUBLIC' | 'UNLISTED' | 'PRIVATE';
}

export interface SubscriptionSweepSummary {
  checkedPhotographers: number;
  checkedSubscriptions: number;
  expiredSubscriptionsCount: number;
  downgradedPhotographersCount: number;
  notifiedUsersCount: number;
}

export interface DeletionRetrySummary {
  checkedJobs: number;
  completedJobs: number;
  retriedAssets: number;
  remainingPendingJobs: number;
}

export interface ServerDataStore {
  isAvailable(): boolean;
  getUserAccount(uid: string): Promise<UserAccount | null>;
  isAdminDoc(uid: string): Promise<boolean>;
  listPhotographerProfiles(limitCount?: number): Promise<PhotographerProfile[]>;
  getPlatformSettings(): Promise<PlatformSettings | null>;

  // Quota & Subscription Lifecycle
  expireSubscriptionIfNeeded(uid: string): Promise<{ downgraded: boolean; expiredSubIds: string[] }>;
  expireEndedSubscriptions(): Promise<SubscriptionSweepSummary>;
  assertCanSignImageUpload(params: {
    uid: string;
    isAdmin: boolean;
    sizeBytes: number;
    purpose: string;
  }): Promise<EffectiveEntitlements>;

  // Atomic Studio Content Operations
  createPortfolioItem(input: CreatePortfolioInput): Promise<{
    item: PortfolioItem;
    syncedPost?: Post;
    entitlements: EffectiveEntitlements;
  }>;
  deletePortfolioItem(params: {
    id: string;
    actorUid: string;
    isAdmin: boolean;
  }): Promise<{ deletedId: string; galleryCount: number; storageUsedMb: number }>;

  createPost(input: CreatePostInput): Promise<{
    post: Post;
    entitlements: EffectiveEntitlements;
  }>;
  repostPost(input: RepostInput): Promise<{
    post: Post;
    entitlements: EffectiveEntitlements;
  }>;
  deletePost(params: {
    id: string;
    actorUid: string;
    isAdmin: boolean;
    adminEmail?: string;
  }): Promise<{ deletedId: string; postsCount: number }>;

  createVideo(input: CreateVideoInput): Promise<{
    video: ShortVideo;
    entitlements: EffectiveEntitlements;
  }>;
  deleteVideo(params: {
    id: string;
    actorUid: string;
    isAdmin: boolean;
    adminEmail?: string;
  }): Promise<{ deletedId: string; videosCount: number }>;

  // Account Deletion & Retries
  deleteAccountCompletely(params: {
    targetUid: string;
    actorUid: string;
    actorIsAdmin: boolean;
    actorEmail?: string;
  }): Promise<AccountDeletionJob>;
  retryPendingAccountDeletions(): Promise<DeletionRetrySummary>;
  listAccountDeletionJobs(limitCount?: number): Promise<AccountDeletionJob[]>;

  // Stateless Cloud Run Persistence (Push, Platform State, Revoked JTIs, Recovery Phone)
  getDemoEnabledState(): Promise<boolean>;
  setDemoEnabledState(enabled: boolean): Promise<void>;
  revokeAdminJti(jti: string, expiresAtMs: number): Promise<void>;
  isAdminJtiRevoked(jti: string): Promise<boolean>;
  getAdminRecoveryPhone(): Promise<string>;
  setAdminRecoveryPhone(phone: string): Promise<void>;

  listAllPushSubscriptions(): Promise<StoredPushSubscription[]>;
  listUserPushSubscriptions(userUid: string): Promise<StoredPushSubscription[]>;
  savePushSubscription(sub: StoredPushSubscription): Promise<void>;
  deletePushSubscription(id: string): Promise<boolean>;
}

const DEFAULT_FREE_PACKAGE: SubscriptionPackage = {
  id: 'pkg_free',
  nameAr: 'المجانية',
  nameEn: 'Free Photographers',
  price: 0,
  currency: 'EGP',
  durationDays: 365,
  isActive: true,
  showOnHome: true,
  homeOrder: 99,
  features: {
    upload_photos: true,
    upload_videos: false,
    appear_in_videos_feed: false,
    publish_posts: true,
    add_contact_links: false,
    show_phone: false,
    featured_appearance: false,
    albums_enabled: false,
  },
  limits: {
    maxPhotos: 8,
    maxVideos: 0,
    maxPosts: 4,
    maxStorageMb: 80,
  },
};

function makeServerId(prefix: string): string {
  return `${prefix}_${Date.now()}_${crypto.randomBytes(5).toString('hex')}`;
}

export function isExpiredIso(iso?: string | null, nowMs = Date.now()): boolean {
  if (!iso || typeof iso !== 'string') return false;
  const trimmed = iso.trim();
  if (!trimmed) return false;
  const parsed = new Date(trimmed).getTime();
  return Number.isFinite(parsed) && parsed <= nowMs;
}

export function sanitizePackageLimits(limits?: Partial<PackageLimits> | null): PackageLimits {
  return {
    maxPhotos: Math.max(0, Number(limits?.maxPhotos ?? 8) || 0),
    maxVideos: Math.max(0, Number(limits?.maxVideos ?? 0) || 0),
    maxPosts: Math.max(0, Number(limits?.maxPosts ?? 4) || 0),
    maxStorageMb: Math.max(0, Number(limits?.maxStorageMb ?? 80) || 0),
  };
}

export function computeEffectiveEntitlements(params: {
  photographer: PhotographerProfile | null;
  packages: SubscriptionPackage[];
  featureDefinitions: FeatureDefinition[];
  subscriptions: BatchSubscription[];
  settings: PlatformSettings | null;
  isAdmin: boolean;
  nowMs?: number;
}): EffectiveEntitlements {
  const nowMs = params.nowMs ?? Date.now();
  const packages = params.packages.length > 0 ? params.packages : [DEFAULT_FREE_PACKAGE];
  const activeSub =
    params.subscriptions.find(
      (s) =>
        s.status === 'active' &&
        (!s.benefitEndsAt || new Date(s.benefitEndsAt).getTime() > nowMs)
    ) || null;

  const entitlements = resolvePhotographerEntitlements(
    params.photographer,
    packages,
    params.featureDefinitions,
    activeSub,
    params.settings,
    params.isAdmin
  );

  return {
    ...entitlements,
    limits: params.isAdmin ? entitlements.limits : sanitizePackageLimits(entitlements.limits),
  };
}

export function assertCloudinaryImageUrl(
  url: string,
  cloudinary: CloudinaryService,
  expectedOwnerUid: string,
  allowAdminAnyOwner: boolean
) {
  const trimmed = (url || '').trim();
  if (!trimmed.startsWith('https://res.cloudinary.com/')) {
    throw new AppError(
      400,
      'INVALID_IMAGE_URL',
      'يجب رفع الصورة عبر Cloudinary قبل الحفظ.'
    );
  }
  const parsed = cloudinary.parseCloudinaryAssetRef({ secureUrl: trimmed });
  if (!parsed || parsed.resourceType !== 'image') {
    throw new AppError(
      400,
      'INVALID_IMAGE_URL',
      'يُسمح فقط بروابط الصور المعتمدة على Cloudinary (رفع ملفات الفيديو غير مسموح).'
    );
  }
  if (!allowAdminAnyOwner && parsed.ownerUid && parsed.ownerUid !== expectedOwnerUid) {
    throw new AppError(
      403,
      'FORBIDDEN_MEDIA_OWNERSHIP',
      'لا يمكنك استخدام رابط صورة يعود لحساب مستخدم آخر.'
    );
  }
  return parsed;
}

export function assertYouTubePosterUrl(
  posterUrl: string | undefined,
  cloudinary: CloudinaryService,
  expectedOwnerUid: string,
  allowAdminAnyOwner: boolean,
  fallbackThumbnail: string
): string {
  const trimmed = (posterUrl || '').trim();
  if (!trimmed) return fallbackThumbnail;
  if (/^https:\/\/i\.ytimg\.com\/vi\/[a-zA-Z0-9_-]{11}\//.test(trimmed)) {
    return trimmed;
  }
  assertCloudinaryImageUrl(trimmed, cloudinary, expectedOwnerUid, allowAdminAnyOwner);
  return trimmed;
}

export function isMissingCredentialError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('Could not load the default credentials') ||
    msg.includes('Unable to detect a Project Id') ||
    msg.includes('ENOTFOUND metadata') ||
    msg.includes('metadata.google.internal') ||
    msg.includes('DECODER routines') ||
    msg.includes('UNAUTHENTICATED')
  );
}

function wrapAdminFirestoreError(err: unknown, fallbackMessage: string): never {
  if (err instanceof AppError) throw err;
  if (isMissingCredentialError(err)) {
    throw new AppError(
      503,
      'FIREBASE_ADMIN_IAM_REQUIRED',
      'صلاحيات الخادم لقاعدة البيانات (Firebase Admin / Cloud Run Service Account IAM) غير متوفرة في بيئة التشغيل الحالية.',
      { detail: err instanceof Error ? err.message : String(err) }
    );
  }
  throw new AppError(
    503,
    'FIRESTORE_UNAVAILABLE',
    fallbackMessage,
    { detail: err instanceof Error ? err.message : String(err) }
  );
}

export class FirebaseAdminServerStore implements ServerDataStore {
  private readonly config: ServerConfig;
  private readonly cloudinary: CloudinaryService;
  private readonly app: App;
  private readonly db: Firestore;

  constructor(opts: { config: ServerConfig; cloudinary: CloudinaryService }) {
    this.config = opts.config;
    this.cloudinary = opts.cloudinary;
    if (getApps().length === 0) {
      this.app = initializeApp({ projectId: opts.config.firebaseProjectId });
    } else {
      this.app = getApps()[0]!;
    }
    this.db = getFirestore(this.app, opts.config.firestoreDatabaseId);
  }

  isAvailable(): boolean {
    return true;
  }

  async getUserAccount(uid: string): Promise<UserAccount | null> {
    try {
      const snap = await this.db.collection('users').doc(uid).get();
      return snap.exists ? (snap.data() as UserAccount) : null;
    } catch (err) {
      wrapAdminFirestoreError(err, 'تعذر قراءة بيانات الحساب من Firestore.');
    }
  }

  async isAdminDoc(uid: string): Promise<boolean> {
    try {
      const snap = await this.db.collection('admins').doc(uid).get();
      return snap.exists;
    } catch (err) {
      if (isMissingCredentialError(err)) return false;
      return false;
    }
  }

  async listPhotographerProfiles(limitCount = 500): Promise<PhotographerProfile[]> {
    try {
      const snap = await this.db.collection('photographers').limit(limitCount).get();
      return snap.docs.map((d) => d.data() as PhotographerProfile);
    } catch (err) {
      wrapAdminFirestoreError(err, 'تعذر جلب قائمة المصورين.');
    }
  }

  async getPlatformSettings(): Promise<PlatformSettings | null> {
    try {
      const snap = await this.db.collection('platform_settings').doc('global').get();
      return snap.exists ? (snap.data() as PlatformSettings) : null;
    } catch (err) {
      wrapAdminFirestoreError(err, 'تعذر قراءة إعدادات المنصة.');
    }
  }

  async expireSubscriptionIfNeeded(uid: string): Promise<{ downgraded: boolean; expiredSubIds: string[] }> {
    try {
      return await this.db.runTransaction(async (tx) => {
        const nowMs = Date.now();
        const nowIso = new Date(nowMs).toISOString();
        const photogRef = this.db.collection('photographers').doc(uid);
        const settingsRef = this.db.collection('platform_settings').doc('global');
        const subsQuery = this.db
          .collection('subscriptions')
          .where('photographerId', '==', uid)
          .where('status', '==', 'active');

        const [photogSnap, settingsSnap, subsSnap] = await Promise.all([
          tx.get(photogRef),
          tx.get(settingsRef),
          tx.get(subsQuery),
        ]);

        const settings = settingsSnap.exists ? (settingsSnap.data() as PlatformSettings) : null;
        const fallbackId = settings?.fallbackPackageId || 'pkg_free';
        const photog = photogSnap.exists ? (photogSnap.data() as PhotographerProfile) : null;

        const expiredSubIds: string[] = [];
        let hasActiveNonExpiredSub = false;

        for (const subDoc of subsSnap.docs) {
          const sub = subDoc.data() as BatchSubscription;
          if (isExpiredIso(sub.benefitEndsAt, nowMs)) {
            tx.update(subDoc.ref, { status: 'expired' });
            expiredSubIds.push(subDoc.id);
          } else {
            hasActiveNonExpiredSub = true;
          }
        }

        const profileExpired =
          Boolean(photog) &&
          photog!.currentPackageId !== fallbackId &&
          isExpiredIso(photog!.subscriptionEndsAt, nowMs);

        if (photog && !hasActiveNonExpiredSub && (profileExpired || (expiredSubIds.length > 0 && photog.currentPackageId !== fallbackId))) {
          tx.update(photogRef, {
            currentPackageId: fallbackId,
            activeBatchId: '',
            subscriptionEndsAt: '',
            isFeatured: false,
            featuredTierSlot: '',
            nameNeonGlow: false,
            updatedAt: nowIso,
          });

          const notifId = makeServerId('notif');
          const notif: AppNotification = {
            id: notifId,
            recipientId: uid,
            type: 'expired',
            titleAr: 'انتهت صلاحية باقتك وتم التحويل للباقة المجانية',
            titleEn: 'Your Plan Expired & Switched to Free Tier',
            bodyAr: 'تم تحويل حسابك إلى الباقة المجانية مع الحفاظ على جميع أعمالك الحالية. يمكنك حذف العناصر القديمة أو تجديد الباقة للرفع مجدداً.',
            bodyEn: 'Your account reverted to the Free tier. Your existing work is preserved and can still be deleted; renew your plan to publish beyond Free limits.',
            linkView: 'plans',
            isRead: false,
            createdAt: nowIso,
          };
          tx.set(this.db.collection('notifications').doc(notifId), notif);
          return { downgraded: true, expiredSubIds };
        }

        return { downgraded: false, expiredSubIds };
      });
    } catch (err) {
      wrapAdminFirestoreError(err, 'تعذر التحقق من انتهاء الاشتراك.');
    }
  }

  async expireEndedSubscriptions(): Promise<SubscriptionSweepSummary> {
    try {
      const nowIso = new Date().toISOString();
      const [expiredSubsSnap, photogsSnap] = await Promise.all([
        this.db
          .collection('subscriptions')
          .where('status', '==', 'active')
          .limit(300)
          .get(),
        this.db
          .collection('photographers')
          .where('subscriptionEndsAt', '>', '')
          .where('subscriptionEndsAt', '<=', nowIso)
          .limit(300)
          .get(),
      ]);

      const nowMs = Date.now();
      const candidateUids = new Set<string>();
      for (const docSnap of expiredSubsSnap.docs) {
        const sub = docSnap.data() as BatchSubscription;
        if (sub.photographerId && isExpiredIso(sub.benefitEndsAt, nowMs)) {
          candidateUids.add(sub.photographerId);
        }
      }
      for (const docSnap of photogsSnap.docs) {
        candidateUids.add(docSnap.id);
      }

      let expiredSubscriptionsCount = 0;
      let downgradedPhotographersCount = 0;
      let notifiedUsersCount = 0;

      for (const uid of candidateUids) {
        const result = await this.expireSubscriptionIfNeeded(uid);
        expiredSubscriptionsCount += result.expiredSubIds.length;
        if (result.downgraded) {
          downgradedPhotographersCount += 1;
          notifiedUsersCount += 1;
        }
      }

      return {
        checkedPhotographers: photogsSnap.size,
        checkedSubscriptions: expiredSubsSnap.size,
        expiredSubscriptionsCount,
        downgradedPhotographersCount,
        notifiedUsersCount,
      };
    } catch (err) {
      if (isMissingCredentialError(err)) {
        return {
          checkedPhotographers: 0,
          checkedSubscriptions: 0,
          expiredSubscriptionsCount: 0,
          downgradedPhotographersCount: 0,
          notifiedUsersCount: 0,
        };
      }
      throw err;
    }
  }

  private async loadCatalogAndUserState(uid: string) {
    const [photogSnap, userSnap, packagesSnap, featuresSnap, settingsSnap, subsSnap] =
      await Promise.all([
        this.db.collection('photographers').doc(uid).get(),
        this.db.collection('users').doc(uid).get(),
        this.db.collection('packages').get(),
        this.db.collection('feature_definitions').get(),
        this.db.collection('platform_settings').doc('global').get(),
        this.db
          .collection('subscriptions')
          .where('photographerId', '==', uid)
          .where('status', '==', 'active')
          .get(),
      ]);

    return {
      photographer: photogSnap.exists ? (photogSnap.data() as PhotographerProfile) : null,
      user: userSnap.exists ? (userSnap.data() as UserAccount) : null,
      packages: packagesSnap.docs.map((d) => d.data() as SubscriptionPackage),
      featureDefinitions: featuresSnap.docs.map((d) => d.data() as FeatureDefinition),
      settings: settingsSnap.exists ? (settingsSnap.data() as PlatformSettings) : null,
      subscriptions: subsSnap.docs.map((d) => d.data() as BatchSubscription),
    };
  }

  async assertCanSignImageUpload(params: {
    uid: string;
    isAdmin: boolean;
    sizeBytes: number;
    purpose: string;
  }): Promise<EffectiveEntitlements> {
    if (params.purpose === 'video') {
      throw new AppError(
        400,
        'VIDEO_UPLOAD_DISABLED',
        'تم إيقاف رفع ملفات الفيديو؛ المنصة تدعم رفع الصور وإضافة روابط يوتيوب فقط.'
      );
    }

    try {
      await this.expireSubscriptionIfNeeded(params.uid);
      const state = await this.loadCatalogAndUserState(params.uid);

      if (!params.isAdmin && state.user && state.user.status !== 'active') {
        const expMs = Number(state.user.banExpiresAtMs || 0);
        if (state.user.status === 'suspended' || !expMs || expMs > Date.now()) {
          throw new AppError(
            403,
            'ACCOUNT_RESTRICTED',
            'حسابك مقيد حالياً ولا يمكنه رفع ملفات جديدة.'
          );
        }
      }

      const entitlements = computeEffectiveEntitlements({
        photographer: state.photographer,
        packages: state.packages,
        featureDefinitions: state.featureDefinitions,
        subscriptions: state.subscriptions,
        settings: state.settings,
        isAdmin: params.isAdmin,
      });

      if (params.isAdmin) return entitlements;

      const addedMb = Math.max(0.01, Number((params.sizeBytes / (1024 * 1024)).toFixed(2)));

      if (params.purpose === 'portfolio') {
        if (!state.photographer) {
          throw new AppError(
            403,
            'PHOTOGRAPHER_PROFILE_REQUIRED',
            'يتطلب رفع صور المعرض وجود حساب مصور مفعل.'
          );
        }
        if (entitlements.features.upload_photos === false) {
          throw new AppError(
            403,
            'FEATURE_LOCKED',
            'ميزة رفع الصور للمعرض غير متاحة في باقتك الحالية.'
          );
        }
        const portSnap = await this.db
          .collection('portfolio_items')
          .where('photographerId', '==', params.uid)
          .get();
        const actualCount = portSnap.size;
        const actualStorageMb = portSnap.docs.reduce(
          (sum, d) => sum + Number((d.data() as PortfolioItem).sizeMb || 0),
          0
        );
        if (actualCount >= entitlements.limits.maxPhotos) {
          throw new AppError(
            403,
            'QUOTA_EXCEEDED',
            `وصلت للحد الأقصى للصور (${entitlements.limits.maxPhotos}) في باقتك الحالية.`
          );
        }
        if (actualStorageMb + addedMb > entitlements.limits.maxStorageMb) {
          throw new AppError(
            403,
            'STORAGE_QUOTA_EXCEEDED',
            `تجاوزت مساحة التخزين المتاحة في باقتك (${entitlements.limits.maxStorageMb} ميجابايت).`
          );
        }
      } else if (params.purpose === 'post') {
        if (entitlements.features.publish_posts === false) {
          throw new AppError(
            403,
            'FEATURE_LOCKED',
            'ميزة نشر المنشورات غير مفعلة في باقتك الحالية.'
          );
        }
        const postsSnap = await this.db
          .collection('posts')
          .where('photographerId', '==', params.uid)
          .get();
        if (postsSnap.size >= entitlements.limits.maxPosts) {
          throw new AppError(
            403,
            'QUOTA_EXCEEDED',
            `وصلت للحد الأقصى للمنشورات (${entitlements.limits.maxPosts}) في باقتك الحالية.`
          );
        }
        if (state.photographer) {
          const portSnap = await this.db
            .collection('portfolio_items')
            .where('photographerId', '==', params.uid)
            .get();
          const actualStorageMb = portSnap.docs.reduce(
            (sum, d) => sum + Number((d.data() as PortfolioItem).sizeMb || 0),
            0
          );
          if (actualStorageMb + addedMb > entitlements.limits.maxStorageMb) {
            throw new AppError(
              403,
              'STORAGE_QUOTA_EXCEEDED',
              `تجاوزت مساحة التخزين المتاحة في باقتك (${entitlements.limits.maxStorageMb} ميجابايت).`
            );
          }
        }
      }

      return entitlements;
    } catch (err) {
      wrapAdminFirestoreError(err, 'تعذر التحقق من حدود الباقة قبل الرفع.');
    }
  }

  async createPortfolioItem(input: CreatePortfolioInput) {
    assertCloudinaryImageUrl(input.imageUrl, this.cloudinary, input.actorUid, input.isAdmin);
    await this.expireSubscriptionIfNeeded(input.actorUid);

    try {
      return await this.db.runTransaction(async (tx) => {
        const nowIso = new Date().toISOString();
        const photogRef = this.db.collection('photographers').doc(input.actorUid);
        const userRef = this.db.collection('users').doc(input.actorUid);
        const settingsRef = this.db.collection('platform_settings').doc('global');

        const [
          photogSnap,
          userSnap,
          packagesSnap,
          featuresSnap,
          settingsSnap,
          subsSnap,
          portSnap,
          postsSnap,
          assetSnap,
        ] = await Promise.all([
          tx.get(photogRef),
          tx.get(userRef),
          tx.get(this.db.collection('packages')),
          tx.get(this.db.collection('feature_definitions')),
          tx.get(settingsRef),
          tx.get(
            this.db
              .collection('subscriptions')
              .where('photographerId', '==', input.actorUid)
              .where('status', '==', 'active')
          ),
          tx.get(this.db.collection('portfolio_items').where('photographerId', '==', input.actorUid)),
          tx.get(this.db.collection('posts').where('photographerId', '==', input.actorUid)),
          input.mediaAssetId
            ? tx.get(this.db.collection('media_assets').doc(input.mediaAssetId))
            : Promise.resolve(null),
        ]);

        const photog = photogSnap.exists ? (photogSnap.data() as PhotographerProfile) : null;
        if (!photog && !input.isAdmin) {
          throw new AppError(403, 'PHOTOGRAPHER_PROFILE_REQUIRED', 'حساب المصور غير موجود.');
        }

        const entitlements = computeEffectiveEntitlements({
          photographer: photog,
          packages: packagesSnap.docs.map((d) => d.data() as SubscriptionPackage),
          featureDefinitions: featuresSnap.docs.map((d) => d.data() as FeatureDefinition),
          subscriptions: subsSnap.docs.map((d) => d.data() as BatchSubscription),
          settings: settingsSnap.exists ? (settingsSnap.data() as PlatformSettings) : null,
          isAdmin: input.isAdmin,
        });

        const safeSizeMb = Math.min(50, Math.max(0.01, Number((input.sizeMb || 1).toFixed(2))));
        const currentCount = portSnap.size;
        const currentStorageMb = portSnap.docs.reduce(
          (sum, d) => sum + Number((d.data() as PortfolioItem).sizeMb || 0),
          0
        );

        if (!input.isAdmin) {
          if (entitlements.features.upload_photos === false) {
            throw new AppError(403, 'FEATURE_LOCKED', 'ميزة رفع الصور للمعرض مغلقة في باقتك الحالية.');
          }
          if (currentCount >= entitlements.limits.maxPhotos) {
            throw new AppError(
              403,
              'QUOTA_EXCEEDED',
              `وصلت للحد الأقصى للصور (${entitlements.limits.maxPhotos}) في باقتك الحالية.`
            );
          }
          if (currentStorageMb + safeSizeMb > entitlements.limits.maxStorageMb) {
            throw new AppError(
              403,
              'STORAGE_QUOTA_EXCEEDED',
              `تجاوزت مساحة التخزين المتاحة في باقتك (${entitlements.limits.maxStorageMb} ميجابايت).`
            );
          }
        }

        const id = makeServerId('port');
        const safeAlbumTitle = input.albumTitle.trim().slice(0, 100) || 'ألبوم عام';
        const safeTitle = input.title.trim().slice(0, 140) || 'عمل جديد';
        const item: PortfolioItem = {
          id,
          photographerId: input.actorUid,
          albumTitle: safeAlbumTitle,
          title: safeTitle,
          imageUrl: input.imageUrl.trim(),
          ...(input.cameraInfo?.trim() ? { cameraInfo: input.cameraInfo.trim().slice(0, 120) } : {}),
          sizeMb: safeSizeMb,
          visibility: input.visibility || 'PUBLIC',
          isHidden: false,
          createdAt: nowIso,
        };

        tx.set(this.db.collection('portfolio_items').doc(id), item);

        let syncedPost: Post | undefined;
        let nextPostsCount = postsSnap.size;
        const canSyncPost =
          input.syncToFeed !== false &&
          item.visibility === 'PUBLIC' &&
          (input.isAdmin ||
            (entitlements.features.publish_posts !== false &&
              postsSnap.size < entitlements.limits.maxPosts));

        if (canSyncPost) {
          const userDoc = userSnap.exists ? (userSnap.data() as UserAccount) : null;
          const postId = makeServerId('post');
          syncedPost = {
            id: postId,
            photographerId: input.actorUid,
            photographerName: photog?.displayName || userDoc?.fullName || 'مصور LINSORA',
            photographerAvatar: photog?.avatarUrl || userDoc?.avatarUrl || '',
            caption: safeTitle + (safeAlbumTitle ? ` · ${safeAlbumTitle}` : ''),
            hashtags: [safeAlbumTitle.replace(/\s+/g, '_') || 'LINSORA'].slice(0, 15),
            mediaUrls: [item.imageUrl],
            likesCount: 0,
            commentsCount: 0,
            sharesCount: 0,
            visibility: 'PUBLIC',
            isHidden: false,
            createdAt: nowIso,
            updatedAt: nowIso,
          };
          tx.set(this.db.collection('posts').doc(postId), syncedPost);
          nextPostsCount += 1;
        }

        if (photog) {
          tx.update(photogRef, {
            galleryCount: currentCount + 1,
            storageUsedMb: Number((currentStorageMb + safeSizeMb).toFixed(2)),
            postsCount: nextPostsCount,
            updatedAt: nowIso,
          });
        }

        if (assetSnap && assetSnap.exists) {
          const asset = assetSnap.data() as MediaAsset;
          if (asset.ownerUid === input.actorUid || input.isAdmin) {
            tx.update(assetSnap.ref, {
              linkedCollection: 'portfolio_items',
              linkedRecordId: id,
              status: 'linked',
              linkError: '',
              updatedAt: nowIso,
            });
          }
        }

        return { item, syncedPost, entitlements };
      });
    } catch (err) {
      wrapAdminFirestoreError(err, 'تعذر إضافة الصورة للمعرض.');
    }
  }

  private async countMediaUrlReferences(params: {
    url: string;
    ignoreCollection: string;
    ignoreRecordId: string;
  }): Promise<number> {
    const [postsSnap, portSnap, vidSnap, userAvSnap, userCovSnap, phAvSnap, phCovSnap] =
      await Promise.all([
        this.db.collection('posts').where('mediaUrls', 'array-contains', params.url).limit(5).get(),
        this.db.collection('portfolio_items').where('imageUrl', '==', params.url).limit(5).get(),
        this.db.collection('videos').where('posterUrl', '==', params.url).limit(5).get(),
        this.db.collection('users').where('avatarUrl', '==', params.url).limit(3).get(),
        this.db.collection('users').where('coverUrl', '==', params.url).limit(3).get(),
        this.db.collection('photographers').where('avatarUrl', '==', params.url).limit(3).get(),
        this.db.collection('photographers').where('coverUrl', '==', params.url).limit(3).get(),
      ]);

    const filterCount = (snap: QuerySnapshot, col: string) =>
      snap.docs.filter((d) => !(col === params.ignoreCollection && d.id === params.ignoreRecordId)).length;

    return (
      filterCount(postsSnap, 'posts') +
      filterCount(portSnap, 'portfolio_items') +
      filterCount(vidSnap, 'videos') +
      filterCount(userAvSnap, 'users') +
      filterCount(userCovSnap, 'users') +
      filterCount(phAvSnap, 'photographers') +
      filterCount(phCovSnap, 'photographers')
    );
  }

  private async destroyUnreferencedCloudinaryUrls(params: {
    urls: string[];
    ignoreCollection: string;
    ignoreRecordId: string;
  }): Promise<string[]> {
    const destroyedUrls: string[] = [];
    for (const rawUrl of Array.from(new Set(params.urls.map((u) => u.trim()).filter(Boolean)))) {
      const parsed = this.cloudinary.parseCloudinaryAssetRef({ secureUrl: rawUrl });
      if (!parsed) continue;
      const refsCount = await this.countMediaUrlReferences({
        url: rawUrl,
        ignoreCollection: params.ignoreCollection,
        ignoreRecordId: params.ignoreRecordId,
      });
      if (refsCount > 0) continue;
      await this.cloudinary.destroyAsset({
        publicId: parsed.publicId,
        resourceType: parsed.resourceType,
        invalidate: true,
      });
      destroyedUrls.push(rawUrl);
    }
    return destroyedUrls;
  }

  async deletePortfolioItem(params: { id: string; actorUid: string; isAdmin: boolean }) {
    try {
      const itemRef = this.db.collection('portfolio_items').doc(params.id);
      const itemSnap = await itemRef.get();
      if (!itemSnap.exists) {
        throw new AppError(404, 'PORTFOLIO_ITEM_NOT_FOUND', 'العنصر المطلوب غير موجود.');
      }
      const item = itemSnap.data() as PortfolioItem;
      if (!params.isAdmin && item.photographerId !== params.actorUid) {
        throw new AppError(403, 'FORBIDDEN', 'غير مصرح لك بحذف عنصر لا تملكه.');
      }

      const destroyedUrls = await this.destroyUnreferencedCloudinaryUrls({
        urls: [item.imageUrl],
        ignoreCollection: 'portfolio_items',
        ignoreRecordId: params.id,
      });

      const mediaAssetsToDelete = destroyedUrls.length
        ? await this.db
            .collection('media_assets')
            .where('ownerUid', '==', item.photographerId)
            .where('secureUrl', 'in', destroyedUrls.slice(0, 10))
            .get()
        : null;

      const sharesSnap = await itemRef.collection('shares').limit(300).get();

      return await this.db.runTransaction(async (tx) => {
        const nowIso = new Date().toISOString();
        const photogRef = this.db.collection('photographers').doc(item.photographerId);
        const [photogSnap, remainingSnap] = await Promise.all([
          tx.get(photogRef),
          tx.get(
            this.db.collection('portfolio_items').where('photographerId', '==', item.photographerId)
          ),
        ]);

        const remaining = remainingSnap.docs.filter((d) => d.id !== params.id);
        const nextGalleryCount = remaining.length;
        const nextStorageMb = Number(
          remaining
            .reduce((sum, d) => sum + Number((d.data() as PortfolioItem).sizeMb || 0), 0)
            .toFixed(2)
        );

        tx.delete(itemRef);
        sharesSnap.docs.forEach((d) => tx.delete(d.ref));
        mediaAssetsToDelete?.docs.forEach((d) => tx.delete(d.ref));
        if (photogSnap.exists) {
          tx.update(photogRef, {
            galleryCount: nextGalleryCount,
            storageUsedMb: nextStorageMb,
            updatedAt: nowIso,
          });
        }

        return {
          deletedId: params.id,
          galleryCount: nextGalleryCount,
          storageUsedMb: nextStorageMb,
        };
      });
    } catch (err) {
      wrapAdminFirestoreError(err, 'تعذر حذف الصورة من المعرض.');
    }
  }

  async createPost(input: CreatePostInput) {
    if (!input.mediaUrls || input.mediaUrls.length === 0 || input.mediaUrls.length > 10) {
      throw new AppError(400, 'INVALID_MEDIA_URLS', 'يجب إرفاق صورة واحدة على الأقل (بحد أقصى 10 صور).');
    }
    for (const url of input.mediaUrls) {
      assertCloudinaryImageUrl(url, this.cloudinary, input.actorUid, input.isAdmin);
    }

    await this.expireSubscriptionIfNeeded(input.actorUid);

    try {
      return await this.db.runTransaction(async (tx) => {
        const nowIso = new Date().toISOString();
        const photogRef = this.db.collection('photographers').doc(input.actorUid);
        const userRef = this.db.collection('users').doc(input.actorUid);

        const [
          photogSnap,
          userSnap,
          packagesSnap,
          featuresSnap,
          settingsSnap,
          subsSnap,
          postsSnap,
          ...assetSnaps
        ] = await Promise.all([
          tx.get(photogRef),
          tx.get(userRef),
          tx.get(this.db.collection('packages')),
          tx.get(this.db.collection('feature_definitions')),
          tx.get(this.db.collection('platform_settings').doc('global')),
          tx.get(
            this.db
              .collection('subscriptions')
              .where('photographerId', '==', input.actorUid)
              .where('status', '==', 'active')
          ),
          tx.get(this.db.collection('posts').where('photographerId', '==', input.actorUid)),
          ...(input.mediaAssetIds || [])
            .slice(0, 10)
            .map((id) => tx.get(this.db.collection('media_assets').doc(id))),
        ]);

        const photog = photogSnap.exists ? (photogSnap.data() as PhotographerProfile) : null;
        const user = userSnap.exists ? (userSnap.data() as UserAccount) : null;
        if (!photog && !user && !input.isAdmin) {
          throw new AppError(403, 'ACCOUNT_NOT_FOUND', 'بيانات الحساب غير مكتملة.');
        }

        const entitlements = computeEffectiveEntitlements({
          photographer: photog,
          packages: packagesSnap.docs.map((d) => d.data() as SubscriptionPackage),
          featureDefinitions: featuresSnap.docs.map((d) => d.data() as FeatureDefinition),
          subscriptions: subsSnap.docs.map((d) => d.data() as BatchSubscription),
          settings: settingsSnap.exists ? (settingsSnap.data() as PlatformSettings) : null,
          isAdmin: input.isAdmin,
        });

        if (!input.isAdmin) {
          if (entitlements.features.publish_posts === false) {
            throw new AppError(403, 'FEATURE_LOCKED', 'ميزة نشر المنشورات غير مفعلة في باقتك الحالية.');
          }
          if (postsSnap.size >= entitlements.limits.maxPosts) {
            throw new AppError(
              403,
              'QUOTA_EXCEEDED',
              `وصلت للحد الأقصى للمنشورات (${entitlements.limits.maxPosts}) في باقتك الحالية.`
            );
          }
        }

        const id = makeServerId('post');
        const post: Post = {
          id,
          photographerId: input.actorUid,
          photographerName: photog?.displayName || user?.fullName || 'عضو LINSORA',
          photographerAvatar: photog?.avatarUrl || user?.avatarUrl || '',
          caption: (input.caption || '').trim().slice(0, 2000),
          hashtags: (input.hashtags || []).map((h) => h.trim()).filter(Boolean).slice(0, 15),
          mediaUrls: input.mediaUrls.map((u) => u.trim()).slice(0, 10),
          likesCount: 0,
          commentsCount: 0,
          sharesCount: 0,
          visibility: input.visibility || 'PUBLIC',
          isHidden: false,
          createdAt: nowIso,
          updatedAt: nowIso,
        };

        tx.set(this.db.collection('posts').doc(id), post);
        if (photog) {
          tx.update(photogRef, {
            postsCount: postsSnap.size + 1,
            updatedAt: nowIso,
          });
        }
        for (const aSnap of assetSnaps) {
          if (aSnap.exists) {
            const asset = aSnap.data() as MediaAsset;
            if (asset.ownerUid === input.actorUid || input.isAdmin) {
              tx.update(aSnap.ref, {
                linkedCollection: 'posts',
                linkedRecordId: id,
                status: 'linked',
                linkError: '',
                updatedAt: nowIso,
              });
            }
          }
        }

        return { post, entitlements };
      });
    } catch (err) {
      wrapAdminFirestoreError(err, 'تعذر إنشاء المنشور.');
    }
  }

  async repostPost(input: RepostInput) {
    await this.expireSubscriptionIfNeeded(input.actorUid);

    try {
      return await this.db.runTransaction(async (tx) => {
        const nowIso = new Date().toISOString();
        const origSnap = await tx.get(this.db.collection('posts').doc(input.originalPostId));
        if (!origSnap.exists) {
          throw new AppError(404, 'POST_NOT_FOUND', 'المنشور الأصلي غير موجود.');
        }
        const orig = origSnap.data() as Post;
        if (orig.isHidden && !input.isAdmin) {
          throw new AppError(403, 'POST_UNAVAILABLE', 'لا يمكن إعادة نشر هذا المنشور.');
        }

        const photogRef = this.db.collection('photographers').doc(input.actorUid);
        const userRef = this.db.collection('users').doc(input.actorUid);
        const [photogSnap, userSnap, packagesSnap, featuresSnap, settingsSnap, subsSnap, postsSnap] =
          await Promise.all([
            tx.get(photogRef),
            tx.get(userRef),
            tx.get(this.db.collection('packages')),
            tx.get(this.db.collection('feature_definitions')),
            tx.get(this.db.collection('platform_settings').doc('global')),
            tx.get(
              this.db
                .collection('subscriptions')
                .where('photographerId', '==', input.actorUid)
                .where('status', '==', 'active')
            ),
            tx.get(this.db.collection('posts').where('photographerId', '==', input.actorUid)),
          ]);

        const photog = photogSnap.exists ? (photogSnap.data() as PhotographerProfile) : null;
        const user = userSnap.exists ? (userSnap.data() as UserAccount) : null;

        const entitlements = computeEffectiveEntitlements({
          photographer: photog,
          packages: packagesSnap.docs.map((d) => d.data() as SubscriptionPackage),
          featureDefinitions: featuresSnap.docs.map((d) => d.data() as FeatureDefinition),
          subscriptions: subsSnap.docs.map((d) => d.data() as BatchSubscription),
          settings: settingsSnap.exists ? (settingsSnap.data() as PlatformSettings) : null,
          isAdmin: input.isAdmin,
        });

        if (!input.isAdmin) {
          if (entitlements.features.publish_posts === false) {
            throw new AppError(403, 'FEATURE_LOCKED', 'ميزة النشر غير مفعلة في باقتك الحالية.');
          }
          if (postsSnap.size >= entitlements.limits.maxPosts) {
            throw new AppError(
              403,
              'QUOTA_EXCEEDED',
              `وصلت للحد الأقصى للمنشورات (${entitlements.limits.maxPosts}) في باقتك الحالية.`
            );
          }
        }

        const rootPostId = orig.repostedFromPostId || orig.id;
        const rootAuthorId = orig.repostedFromAuthorId || orig.photographerId;
        const rootAuthorName = orig.repostedFromAuthorName || orig.photographerName;
        const rootAuthorAvatar = orig.repostedFromAuthorAvatar ?? orig.photographerAvatar ?? '';
        const rootCaption = orig.repostedFromCaption ?? orig.caption;

        const id = makeServerId('post');
        const actorName = photog?.displayName || user?.fullName || 'عضو LINSORA';
        const repost: Post = {
          id,
          photographerId: input.actorUid,
          photographerName: actorName,
          photographerAvatar: photog?.avatarUrl || user?.avatarUrl || '',
          caption: (input.caption || '').trim().slice(0, 2000),
          hashtags: (orig.hashtags || []).slice(0, 15),
          mediaUrls: (orig.mediaUrls || []).slice(0, 10),
          likesCount: 0,
          commentsCount: 0,
          sharesCount: 0,
          repostedFromPostId: rootPostId,
          repostedFromAuthorId: rootAuthorId,
          repostedFromAuthorName: rootAuthorName,
          repostedFromAuthorAvatar: rootAuthorAvatar,
          repostedFromCaption: rootCaption,
          visibility: 'PUBLIC',
          isHidden: false,
          createdAt: nowIso,
          updatedAt: nowIso,
        };

        tx.set(this.db.collection('posts').doc(id), repost);
        if (photog) {
          tx.update(photogRef, {
            postsCount: postsSnap.size + 1,
            updatedAt: nowIso,
          });
        }

        if (rootAuthorId && rootAuthorId !== input.actorUid) {
          const notifId = makeServerId('notif');
          const notif: AppNotification = {
            id: notifId,
            recipientId: rootAuthorId,
            type: 'repost',
            titleAr: 'تمت إعادة نشر منشورك',
            titleEn: 'Your post was reposted',
            bodyAr: `أعاد ${actorName} نشر منشورك مع الإشارة إليك`,
            bodyEn: `${actorName} reposted your post with attribution`,
            linkView: 'posts',
            linkTargetId: id,
            isRead: false,
            createdAt: nowIso,
          };
          tx.set(this.db.collection('notifications').doc(notifId), notif);
        }

        return { post: repost, entitlements };
      });
    } catch (err) {
      wrapAdminFirestoreError(err, 'تعذر إعادة نشر المنشور.');
    }
  }

  async deletePost(params: { id: string; actorUid: string; isAdmin: boolean; adminEmail?: string }) {
    try {
      const postRef = this.db.collection('posts').doc(params.id);
      const postSnap = await postRef.get();
      if (!postSnap.exists) {
        throw new AppError(404, 'POST_NOT_FOUND', 'المنشور غير موجود.');
      }
      const post = postSnap.data() as Post;
      if (!params.isAdmin && post.photographerId !== params.actorUid) {
        throw new AppError(403, 'FORBIDDEN', 'غير مصرح لك بحذف منشور لا تملكه.');
      }

      const destroyedUrls = await this.destroyUnreferencedCloudinaryUrls({
        urls: post.mediaUrls || [],
        ignoreCollection: 'posts',
        ignoreRecordId: params.id,
      });

      const [commentsSnap, likesSnap, sharesSnap, mediaAssetsSnap] = await Promise.all([
        postRef.collection('comments').limit(400).get(),
        postRef.collection('likes').limit(400).get(),
        postRef.collection('shares').limit(400).get(),
        destroyedUrls.length
          ? this.db
              .collection('media_assets')
              .where('ownerUid', '==', post.photographerId)
              .where('secureUrl', 'in', destroyedUrls.slice(0, 10))
              .get()
          : Promise.resolve(null),
      ]);

      return await this.db.runTransaction(async (tx) => {
        const nowIso = new Date().toISOString();
        const photogRef = this.db.collection('photographers').doc(post.photographerId);
        const [photogSnap, remainingPostsSnap] = await Promise.all([
          tx.get(photogRef),
          tx.get(this.db.collection('posts').where('photographerId', '==', post.photographerId)),
        ]);

        const nextPostsCount = remainingPostsSnap.docs.filter((d) => d.id !== params.id).length;

        tx.delete(postRef);
        commentsSnap.docs.forEach((d) => tx.delete(d.ref));
        likesSnap.docs.forEach((d) => tx.delete(d.ref));
        sharesSnap.docs.forEach((d) => tx.delete(d.ref));
        mediaAssetsSnap?.docs.forEach((d) => tx.delete(d.ref));

        if (photogSnap.exists) {
          tx.update(photogRef, {
            postsCount: nextPostsCount,
            updatedAt: nowIso,
          });
        }

        if (params.isAdmin && post.photographerId !== params.actorUid) {
          const logId = makeServerId('log');
          const log: AuditLog = {
            id: logId,
            adminUid: params.actorUid,
            adminEmail: params.adminEmail || 'admin',
            action: 'DELETE_POST',
            targetType: 'post',
            targetId: params.id,
            summary: `Deleted post ${params.id}`,
            createdAt: nowIso,
          };
          tx.set(this.db.collection('audit_logs').doc(logId), log);
        }

        return { deletedId: params.id, postsCount: nextPostsCount };
      });
    } catch (err) {
      wrapAdminFirestoreError(err, 'تعذر حذف المنشور.');
    }
  }

  async createVideo(input: CreateVideoInput) {
    const yt = parseYouTubeUrl(input.videoUrl);
    if (!yt) {
      throw new AppError(
        400,
        'INVALID_YOUTUBE_URL',
        'يُسمح فقط بروابط فيديو يوتيوب صالحة (youtube.com أو youtu.be).'
      );
    }

    const resolvedPosterUrl = assertYouTubePosterUrl(
      input.posterUrl,
      this.cloudinary,
      input.actorUid,
      input.isAdmin,
      yt.thumbnailUrl
    );

    await this.expireSubscriptionIfNeeded(input.actorUid);

    try {
      return await this.db.runTransaction(async (tx) => {
        const nowIso = new Date().toISOString();
        const photogRef = this.db.collection('photographers').doc(input.actorUid);
        const userRef = this.db.collection('users').doc(input.actorUid);

        const [
          photogSnap,
          userSnap,
          packagesSnap,
          featuresSnap,
          settingsSnap,
          subsSnap,
          videosSnap,
          posterAssetSnap,
        ] = await Promise.all([
          tx.get(photogRef),
          tx.get(userRef),
          tx.get(this.db.collection('packages')),
          tx.get(this.db.collection('feature_definitions')),
          tx.get(this.db.collection('platform_settings').doc('global')),
          tx.get(
            this.db
              .collection('subscriptions')
              .where('photographerId', '==', input.actorUid)
              .where('status', '==', 'active')
          ),
          tx.get(this.db.collection('videos').where('photographerId', '==', input.actorUid)),
          input.posterAssetId
            ? tx.get(this.db.collection('media_assets').doc(input.posterAssetId))
            : Promise.resolve(null),
        ]);

        const photog = photogSnap.exists ? (photogSnap.data() as PhotographerProfile) : null;
        if (!photog && !input.isAdmin) {
          throw new AppError(403, 'PHOTOGRAPHER_PROFILE_REQUIRED', 'حساب المصور غير موجود.');
        }
        const user = userSnap.exists ? (userSnap.data() as UserAccount) : null;

        const entitlements = computeEffectiveEntitlements({
          photographer: photog,
          packages: packagesSnap.docs.map((d) => d.data() as SubscriptionPackage),
          featureDefinitions: featuresSnap.docs.map((d) => d.data() as FeatureDefinition),
          subscriptions: subsSnap.docs.map((d) => d.data() as BatchSubscription),
          settings: settingsSnap.exists ? (settingsSnap.data() as PlatformSettings) : null,
          isAdmin: input.isAdmin,
        });

        if (!input.isAdmin) {
          if (entitlements.features.upload_videos !== true) {
            throw new AppError(
              403,
              'FEATURE_LOCKED',
              'ميزة إضافة فيديوهات يوتيوب غير مفعلة في باقتك الحالية.'
            );
          }
          if (videosSnap.size >= entitlements.limits.maxVideos) {
            throw new AppError(
              403,
              'QUOTA_EXCEEDED',
              `وصلت للحد الأقصى لفيديوهات يوتيوب (${entitlements.limits.maxVideos}) في باقتك الحالية.`
            );
          }
        }

        const id = makeServerId('vid');
        const safeTitle = input.title.trim().slice(0, 160) || 'فيديو يوتيوب';
        const video: ShortVideo = {
          id,
          photographerId: input.actorUid,
          photographerName: photog?.displayName || user?.fullName || 'مصور LINSORA',
          photographerAvatar: photog?.avatarUrl || user?.avatarUrl || '',
          title: safeTitle,
          ...(input.description?.trim() ? { description: input.description.trim().slice(0, 1000) } : {}),
          videoUrl: yt.canonicalWatchUrl,
          posterUrl: resolvedPosterUrl,
          durationSec: 0,
          likesCount: 0,
          sharesCount: 0,
          isPublicInFeed: input.isAdmin || Boolean(entitlements.features.appear_in_videos_feed),
          visibility: input.visibility || 'PUBLIC',
          isHidden: false,
          createdAt: nowIso,
        };

        tx.set(this.db.collection('videos').doc(id), video);
        if (photog) {
          tx.update(photogRef, {
            videosCount: videosSnap.size + 1,
            updatedAt: nowIso,
          });
        }

        if (posterAssetSnap && posterAssetSnap.exists) {
          const asset = posterAssetSnap.data() as MediaAsset;
          if (asset.ownerUid === input.actorUid || input.isAdmin) {
            tx.update(posterAssetSnap.ref, {
              linkedCollection: 'videos',
              linkedRecordId: id,
              status: 'linked',
              linkError: '',
              updatedAt: nowIso,
            });
          }
        }

        return { video, entitlements };
      });
    } catch (err) {
      wrapAdminFirestoreError(err, 'تعذر إضافة رابط يوتيوب.');
    }
  }

  async deleteVideo(params: { id: string; actorUid: string; isAdmin: boolean; adminEmail?: string }) {
    try {
      const vidRef = this.db.collection('videos').doc(params.id);
      const vidSnap = await vidRef.get();
      if (!vidSnap.exists) {
        throw new AppError(404, 'VIDEO_NOT_FOUND', 'الفيديو غير موجود.');
      }
      const video = vidSnap.data() as ShortVideo;
      if (!params.isAdmin && video.photographerId !== params.actorUid) {
        throw new AppError(403, 'FORBIDDEN', 'غير مصرح لك بحذف فيديو لا تملكه.');
      }

      const destroyedUrls = await this.destroyUnreferencedCloudinaryUrls({
        urls: video.posterUrl ? [video.posterUrl] : [],
        ignoreCollection: 'videos',
        ignoreRecordId: params.id,
      });

      const [likesSnap, sharesSnap, mediaAssetsSnap] = await Promise.all([
        vidRef.collection('likes').limit(400).get(),
        vidRef.collection('shares').limit(400).get(),
        destroyedUrls.length
          ? this.db
              .collection('media_assets')
              .where('ownerUid', '==', video.photographerId)
              .where('secureUrl', 'in', destroyedUrls.slice(0, 10))
              .get()
          : Promise.resolve(null),
      ]);

      return await this.db.runTransaction(async (tx) => {
        const nowIso = new Date().toISOString();
        const photogRef = this.db.collection('photographers').doc(video.photographerId);
        const [photogSnap, remainingSnap] = await Promise.all([
          tx.get(photogRef),
          tx.get(this.db.collection('videos').where('photographerId', '==', video.photographerId)),
        ]);

        const nextVideosCount = remainingSnap.docs.filter((d) => d.id !== params.id).length;

        tx.delete(vidRef);
        likesSnap.docs.forEach((d) => tx.delete(d.ref));
        sharesSnap.docs.forEach((d) => tx.delete(d.ref));
        mediaAssetsSnap?.docs.forEach((d) => tx.delete(d.ref));

        if (photogSnap.exists) {
          tx.update(photogRef, {
            videosCount: nextVideosCount,
            updatedAt: nowIso,
          });
        }

        if (params.isAdmin && video.photographerId !== params.actorUid) {
          const logId = makeServerId('log');
          const log: AuditLog = {
            id: logId,
            adminUid: params.actorUid,
            adminEmail: params.adminEmail || 'admin',
            action: 'DELETE_VIDEO',
            targetType: 'video',
            targetId: params.id,
            summary: `Deleted video ${params.id}`,
            createdAt: nowIso,
          };
          tx.set(this.db.collection('audit_logs').doc(logId), log);
        }

        return { deletedId: params.id, videosCount: nextVideosCount };
      });
    } catch (err) {
      wrapAdminFirestoreError(err, 'تعذر حذف الفيديو.');
    }
  }

  private async deleteCollectionDocs(refs: DocumentReference[]) {
    for (let i = 0; i < refs.length; i += 400) {
      const batch = this.db.batch();
      refs.slice(i, i + 400).forEach((r) => batch.delete(r));
      await batch.commit();
    }
  }

  async deleteAccountCompletely(params: {
    targetUid: string;
    actorUid: string;
    actorIsAdmin: boolean;
    actorEmail?: string;
  }): Promise<AccountDeletionJob> {
    if (!params.actorIsAdmin && params.targetUid !== params.actorUid) {
      throw new AppError(403, 'FORBIDDEN', 'لا يمكنك حذف حساب مستخدم آخر.');
    }

    const nowIso = new Date().toISOString();
    const uid = params.targetUid;
    const jobRef = this.db.collection('account_deletion_jobs').doc(uid);

    const existingJobSnap = await jobRef.get().catch(() => null);
    const existingAttempts = existingJobSnap?.exists
      ? Number((existingJobSnap.data() as AccountDeletionJob).attempts || 0)
      : 0;

    const job: AccountDeletionJob = {
      uid,
      status: 'in_progress',
      startedAt:
        existingJobSnap?.exists && (existingJobSnap.data() as AccountDeletionJob).startedAt
          ? (existingJobSnap.data() as AccountDeletionJob).startedAt
          : nowIso,
      updatedAt: nowIso,
      attempts: existingAttempts + 1,
      deletedCollections: [],
      pendingCloudinaryAssets: [],
      failedSteps: [],
    };

    try {
      await jobRef.set(job, { merge: true });

      const userSnap = await this.db.collection('users').doc(uid).get();
      const targetUser = userSnap.exists ? (userSnap.data() as UserAccount) : null;
      if (
        this.config.bootstrapAdminEmail &&
        targetUser?.email?.trim().toLowerCase() === this.config.bootstrapAdminEmail
      ) {
        throw new AppError(
          403,
          'CANNOT_DELETE_BOOTSTRAP_ADMIN',
          'لا يمكن حذف حساب المدير الأساسي للمنصة.'
        );
      }

      const cloudinaryAssetMap = new Map<string, { publicId: string; resourceType: 'image' | 'video' }>();
      const collectUrl = (url?: string | null) => {
        if (!url || typeof url !== 'string') return;
        const parsed = this.cloudinary.parseCloudinaryAssetRef({ secureUrl: url });
        if (parsed) {
          cloudinaryAssetMap.set(parsed.publicId, {
            publicId: parsed.publicId,
            resourceType: parsed.resourceType,
          });
        }
      };

      const [
        photogSnap,
        portfolioSnap,
        postsSnap,
        videosSnap,
        mediaAssetsSnap,
        notifsSnap,
        subsSnap,
        payReqsSnap,
        pushSubsSnap,
        usernamesSnap,
        publicIdsSnap,
        followersSnap,
        reviewsByClientSnap,
        reviewsForPhotogSnap,
        ratingsByRaterSnap,
        ratingsForPhotogSnap,
        clientBookingsSnap,
        photogBookingsSnap,
        convsSnap,
      ] = await Promise.all([
        this.db.collection('photographers').doc(uid).get(),
        this.db.collection('portfolio_items').where('photographerId', '==', uid).get(),
        this.db.collection('posts').where('photographerId', '==', uid).get(),
        this.db.collection('videos').where('photographerId', '==', uid).get(),
        this.db.collection('media_assets').where('ownerUid', '==', uid).get(),
        this.db.collection('notifications').where('recipientId', '==', uid).get(),
        this.db.collection('subscriptions').where('photographerId', '==', uid).get(),
        this.db.collection('payment_requests').where('userId', '==', uid).get(),
        this.db.collection('push_subscriptions').where('userUid', '==', uid).get(),
        this.db.collection('usernames').where('uid', '==', uid).get(),
        this.db.collection('public_ids').where('uid', '==', uid).get(),
        this.db.collection('photographers').doc(uid).collection('followers').get(),
        this.db.collection('reviews').where('clientId', '==', uid).get(),
        this.db.collection('reviews').where('photographerId', '==', uid).get(),
        this.db.collection('profile_ratings').where('raterId', '==', uid).get(),
        this.db.collection('profile_ratings').where('photographerId', '==', uid).get(),
        this.db.collection('bookings').where('clientId', '==', uid).get(),
        this.db.collection('bookings').where('photographerId', '==', uid).get(),
        this.db.collection('conversations').where('participantIds', 'array-contains', uid).get(),
      ]);

      if (targetUser) {
        collectUrl(targetUser.avatarUrl);
        collectUrl(targetUser.coverUrl);
      }
      if (photogSnap.exists) {
        const p = photogSnap.data() as PhotographerProfile;
        collectUrl(p.avatarUrl);
        collectUrl(p.coverUrl);
      }
      for (const d of portfolioSnap.docs) {
        collectUrl((d.data() as PortfolioItem).imageUrl);
      }
      for (const d of postsSnap.docs) {
        const post = d.data() as Post;
        (post.mediaUrls || []).forEach((u) => collectUrl(u));
      }
      for (const d of videosSnap.docs) {
        collectUrl((d.data() as ShortVideo).posterUrl);
      }
      for (const d of mediaAssetsSnap.docs) {
        const asset = d.data() as MediaAsset;
        if (asset.publicId) {
          cloudinaryAssetMap.set(asset.publicId, {
            publicId: asset.publicId,
            resourceType: (asset.resourceType as string) === 'video' ? 'video' : 'image',
          });
        }
      }

      // Collect subcollections + refs to delete
      const refsToDelete: DocumentReference[] = [];
      for (const d of portfolioSnap.docs) {
        refsToDelete.push(d.ref);
        const shares = await d.ref.collection('shares').get();
        shares.docs.forEach((s) => refsToDelete.push(s.ref));
      }
      for (const d of postsSnap.docs) {
        refsToDelete.push(d.ref);
        const [cmts, likes, shares] = await Promise.all([
          d.ref.collection('comments').get(),
          d.ref.collection('likes').get(),
          d.ref.collection('shares').get(),
        ]);
        cmts.docs.forEach((x) => refsToDelete.push(x.ref));
        likes.docs.forEach((x) => refsToDelete.push(x.ref));
        shares.docs.forEach((x) => refsToDelete.push(x.ref));
      }
      for (const d of videosSnap.docs) {
        refsToDelete.push(d.ref);
        const [likes, shares] = await Promise.all([
          d.ref.collection('likes').get(),
          d.ref.collection('shares').get(),
        ]);
        likes.docs.forEach((x) => refsToDelete.push(x.ref));
        shares.docs.forEach((x) => refsToDelete.push(x.ref));
      }

      [
        mediaAssetsSnap,
        notifsSnap,
        subsSnap,
        payReqsSnap,
        pushSubsSnap,
        usernamesSnap,
        publicIdsSnap,
        followersSnap,
        reviewsForPhotogSnap,
        ratingsByRaterSnap,
        ratingsForPhotogSnap,
      ].forEach((snap) => snap.docs.forEach((d) => refsToDelete.push(d.ref)));

      // Anonymize counterparty reviews authored by deleted client
      for (const d of reviewsByClientSnap.docs) {
        if ((d.data() as { photographerId?: string }).photographerId !== uid) {
          await d.ref.update({ clientName: 'حساب محذوف' });
        } else {
          refsToDelete.push(d.ref);
        }
      }

      // Anonymize PII & cancel active bookings without breaking counterparty records
      const seenBookings = new Set<string>();
      for (const bSnap of [...clientBookingsSnap.docs, ...photogBookingsSnap.docs]) {
        if (seenBookings.has(bSnap.id)) continue;
        seenBookings.add(bSnap.id);
        const bk = bSnap.data() as BookingRequest;
        const patch: Record<string, unknown> = { updatedAt: nowIso };
        if (bk.clientId === uid) {
          patch.clientName = 'حساب محذوف';
          patch.clientEmail = '';
          patch.clientPhone = '';
          patch.notes = '';
        }
        if (bk.photographerId === uid) {
          patch.photographerName = 'حساب محذوف';
        }
        if (bk.status === 'pending' || bk.status === 'accepted') {
          patch.status = 'cancelled';
          patch.statusReason = 'تم إلغاء الحجز تلقائياً بسبب حذف أحد الحسابات';
        }
        await bSnap.ref.update(patch);
      }

      // Handle conversations & messages: anonymize deleted side, destroy deleted user's chat Cloudinary attachments
      for (const convDoc of convsSnap.docs) {
        const conv = convDoc.data() as Record<string, unknown>;
        const msgsSnap = await convDoc.ref.collection('messages').get();
        for (const mDoc of msgsSnap.docs) {
          const msg = mDoc.data() as { senderId?: string; mediaUrl?: string };
          if (msg.senderId === uid) {
            collectUrl(msg.mediaUrl);
            await mDoc.ref.update({
              text: '[تم حذف هذه الرسالة مع الحساب]',
              mediaUrl: '',
            });
          }
        }
        const convPatch: Record<string, unknown> = {};
        if (conv.clientId === uid) {
          convPatch.clientName = 'حساب محذوف';
          convPatch.clientAvatar = '';
          convPatch.clientUnreadCount = 0;
        }
        if (conv.photographerId === uid) {
          convPatch.photographerName = 'حساب محذوف';
          convPatch.photographerAvatar = '';
          convPatch.photographerUnreadCount = 0;
        }
        if (conv.lastSenderId === uid) {
          convPatch.lastMessageText = '[رسالة محذوفة]';
        }
        const nextClientName =
          conv.clientId === uid ? 'حساب محذوف' : String(conv.clientName || '');
        const nextPhotogName =
          conv.photographerId === uid ? 'حساب محذوف' : String(conv.photographerName || '');
        if (nextClientName === 'حساب محذوف' && nextPhotogName === 'حساب محذوف') {
          msgsSnap.docs.forEach((m) => refsToDelete.push(m.ref));
          refsToDelete.push(convDoc.ref);
        } else {
          await convDoc.ref.update(convPatch);
        }
      }

      refsToDelete.push(this.db.collection('photographer_private').doc(uid));
      refsToDelete.push(this.db.collection('photographers').doc(uid));
      refsToDelete.push(this.db.collection('users').doc(uid));
      refsToDelete.push(this.db.collection('admins').doc(uid));

      await this.deleteCollectionDocs(refsToDelete);
      job.deletedCollections = [
        'users',
        'photographers',
        'photographer_private',
        'portfolio_items',
        'posts',
        'videos',
        'media_assets',
        'notifications',
        'subscriptions',
        'payment_requests',
        'push_subscriptions',
        'usernames',
        'public_ids',
        'bookings_anonymized',
        'conversations_anonymized',
      ];

      // Destroy all collected Cloudinary images with per-asset failure tracking for retries
      for (const asset of cloudinaryAssetMap.values()) {
        try {
          await this.cloudinary.destroyAsset({
            publicId: asset.publicId,
            resourceType: asset.resourceType,
            invalidate: true,
          });
        } catch (err) {
          job.pendingCloudinaryAssets.push(asset);
          job.lastError = err instanceof Error ? err.message : String(err);
        }
      }

      // Delete Firebase Authentication user
      try {
        await getAuth(this.app).deleteUser(uid);
      } catch (err: unknown) {
        const code = (err as { code?: string })?.code || '';
        if (code !== 'auth/user-not-found') {
          job.failedSteps.push('firebase_auth_delete');
          job.lastError = err instanceof Error ? err.message : String(err);
        }
      }

      if (params.actorIsAdmin) {
        const logId = makeServerId('log');
        const log: AuditLog = {
          id: logId,
          adminUid: params.actorUid,
          adminEmail: params.actorEmail || 'admin',
          action: 'DELETE_USER_ACCOUNT',
          targetType: 'user',
          targetId: uid,
          summary: `Deleted user account ${uid} (pendingCloudinary=${job.pendingCloudinaryAssets.length}, failedSteps=${job.failedSteps.length})`,
          createdAt: nowIso,
        };
        await this.db.collection('audit_logs').doc(logId).set(log);
      }

      job.status =
        job.pendingCloudinaryAssets.length === 0 && job.failedSteps.length === 0
          ? 'completed'
          : 'partial_retry_needed';
      job.updatedAt = new Date().toISOString();
      if (job.status === 'completed') {
        job.completedAt = job.updatedAt;
      }

      await jobRef.set(job);
      return job;
    } catch (err) {
      if (err instanceof AppError) throw err;
      job.status = 'partial_retry_needed';
      job.updatedAt = new Date().toISOString();
      job.lastError = err instanceof Error ? err.message : String(err);
      await jobRef.set(job).catch(() => undefined);
      wrapAdminFirestoreError(err, 'حدث خطأ أثناء حذف الحساب وتم تسجيل المهمة لإعادة المحاولة.');
    }
  }

  async retryPendingAccountDeletions(): Promise<DeletionRetrySummary> {
    try {
      const snap = await this.db
        .collection('account_deletion_jobs')
        .where('status', '==', 'partial_retry_needed')
        .limit(50)
        .get();

      let completedJobs = 0;
      let retriedAssets = 0;
      let remainingPendingJobs = 0;

      for (const d of snap.docs) {
        const job = d.data() as AccountDeletionJob;
        const nextPendingAssets: Array<{ publicId: string; resourceType: 'image' | 'video' }> = [];

        for (const asset of job.pendingCloudinaryAssets || []) {
          retriedAssets += 1;
          try {
            await this.cloudinary.destroyAsset({
              publicId: asset.publicId,
              resourceType: asset.resourceType,
              invalidate: true,
            });
          } catch {
            nextPendingAssets.push(asset);
          }
        }

        const nextFailedSteps: string[] = [];
        if ((job.failedSteps || []).includes('firebase_auth_delete')) {
          try {
            await getAuth(this.app).deleteUser(job.uid);
          } catch (err: unknown) {
            const code = (err as { code?: string })?.code || '';
            if (code !== 'auth/user-not-found') {
              nextFailedSteps.push('firebase_auth_delete');
            }
          }
        }

        const done = nextPendingAssets.length === 0 && nextFailedSteps.length === 0;
        const updatedAt = new Date().toISOString();
        await d.ref.update({
          pendingCloudinaryAssets: nextPendingAssets,
          failedSteps: nextFailedSteps,
          attempts: Number(job.attempts || 0) + 1,
          status: done ? 'completed' : 'partial_retry_needed',
          updatedAt,
          ...(done ? { completedAt: updatedAt } : {}),
        });

        if (done) completedJobs += 1;
        else remainingPendingJobs += 1;
      }

      return {
        checkedJobs: snap.size,
        completedJobs,
        retriedAssets,
        remainingPendingJobs,
      };
    } catch (err) {
      if (isMissingCredentialError(err)) {
        return { checkedJobs: 0, completedJobs: 0, retriedAssets: 0, remainingPendingJobs: 0 };
      }
      throw err;
    }
  }

  async listAccountDeletionJobs(limitCount = 50): Promise<AccountDeletionJob[]> {
    try {
      const snap = await this.db
        .collection('account_deletion_jobs')
        .orderBy('updatedAt', 'desc')
        .limit(limitCount)
        .get();
      return snap.docs.map((d) => d.data() as AccountDeletionJob);
    } catch (err) {
      wrapAdminFirestoreError(err, 'تعذر قراءة سجل عمليات حذف الحسابات.');
    }
  }

  async getDemoEnabledState(): Promise<boolean> {
    if (this.config.nodeEnv === 'production') return false;
    try {
      const snap = await this.db.collection('platform_state').doc('runtime').get();
      return snap.exists ? Boolean(snap.data()?.demoEnabled) : false;
    } catch {
      return false;
    }
  }

  async setDemoEnabledState(enabled: boolean): Promise<void> {
    if (this.config.nodeEnv === 'production') {
      throw new AppError(403, 'DEMO_DISABLED_IN_PRODUCTION', 'Demo mode is disabled in production.');
    }
    try {
      await this.db.collection('platform_state').doc('runtime').set(
        {
          demoEnabled: Boolean(enabled),
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );
    } catch (err) {
      wrapAdminFirestoreError(err, 'تعذر تحديث حالة العرض التجريبي.');
    }
  }

  async revokeAdminJti(jti: string, expiresAtMs: number): Promise<void> {
    try {
      await this.db.collection('admin_revoked_tokens').doc(jti).set({
        jti,
        expiresAtMs,
        revokedAt: new Date().toISOString(),
      });
    } catch (err) {
      wrapAdminFirestoreError(err, 'تعذر إلغاء جلسة الإدارة.');
    }
  }

  async isAdminJtiRevoked(jti: string): Promise<boolean> {
    try {
      const snap = await this.db.collection('admin_revoked_tokens').doc(jti).get();
      return snap.exists;
    } catch (err) {
      if (isMissingCredentialError(err)) return false;
      throw err;
    }
  }

  async getAdminRecoveryPhone(): Promise<string> {
    try {
      const snap = await this.db.collection('platform_state').doc('admin_vault').get();
      return snap.exists ? String(snap.data()?.recoveryPhone || '') : '';
    } catch {
      return '';
    }
  }

  async setAdminRecoveryPhone(phone: string): Promise<void> {
    try {
      await this.db.collection('platform_state').doc('admin_vault').set(
        {
          recoveryPhone: phone,
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );
    } catch (err) {
      wrapAdminFirestoreError(err, 'تعذر حفظ رقم الاسترداد.');
    }
  }

  async listAllPushSubscriptions(): Promise<StoredPushSubscription[]> {
    try {
      const snap = await this.db.collection('push_subscriptions').limit(500).get();
      return snap.docs.map((d) => d.data() as StoredPushSubscription);
    } catch (err) {
      if (isMissingCredentialError(err)) return [];
      wrapAdminFirestoreError(err, 'تعذر قراءة اشتراكات الإشعارات.');
    }
  }

  async listUserPushSubscriptions(userUid: string): Promise<StoredPushSubscription[]> {
    try {
      const snap = await this.db
        .collection('push_subscriptions')
        .where('userUid', '==', userUid)
        .limit(50)
        .get();
      return snap.docs.map((d) => d.data() as StoredPushSubscription);
    } catch (err) {
      if (isMissingCredentialError(err)) return [];
      wrapAdminFirestoreError(err, 'تعذر قراءة اشتراكات إشعارات المستخدم.');
    }
  }

  async savePushSubscription(sub: StoredPushSubscription): Promise<void> {
    try {
      await this.db.collection('push_subscriptions').doc(sub.id).set(sub);
    } catch (err) {
      wrapAdminFirestoreError(err, 'تعذر حفظ اشتراك الإشعارات.');
    }
  }

  async deletePushSubscription(id: string): Promise<boolean> {
    try {
      const ref = this.db.collection('push_subscriptions').doc(id);
      const snap = await ref.get();
      if (!snap.exists) return false;
      await ref.delete();
      return true;
    } catch (err) {
      wrapAdminFirestoreError(err, 'تعذر حذف اشتراك الإشعارات.');
    }
  }
}
