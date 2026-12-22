import crypto from 'crypto';
import type { EffectiveEntitlements } from '../../src/lib/permissions.ts';
import { parseYouTubeUrl } from '../../src/lib/youtube.ts';
import type {
  AccountDeletionJob,
  AppNotification,
  AuditLog,
  BatchSubscription,
  BookingRequest,
  FeatureDefinition,
  MediaAsset,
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
import {
  assertCloudinaryImageUrl,
  assertYouTubePosterUrl,
  computeEffectiveEntitlements,
  isExpiredIso,
  type CreatePortfolioInput,
  type CreatePostInput,
  type CreateVideoInput,
  type DeletionRetrySummary,
  type RepostInput,
  type ServerDataStore,
  type SubscriptionSweepSummary,
} from './firebaseAdminStore.ts';
import type { StoredPushSubscription } from './pushService.ts';

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
}

export interface InMemoryServerStoreSeed {
  users?: Record<string, UserAccount>;
  photographers?: Record<string, PhotographerProfile>;
  admins?: Set<string>;
  packages?: Record<string, SubscriptionPackage>;
  featureDefinitions?: Record<string, FeatureDefinition>;
  subscriptions?: Record<string, BatchSubscription>;
  portfolioItems?: Record<string, PortfolioItem>;
  posts?: Record<string, Post>;
  videos?: Record<string, ShortVideo>;
  mediaAssets?: Record<string, MediaAsset>;
  notifications?: Record<string, AppNotification>;
  bookings?: Record<string, BookingRequest>;
  conversations?: Record<
    string,
    {
      clientId: string;
      photographerId: string;
      clientName?: string;
      photographerName?: string;
      clientAvatar?: string;
      photographerAvatar?: string;
      lastMessageText?: string;
      lastSenderId?: string;
      messages?: Array<{ id: string; senderId: string; text: string; mediaUrl?: string }>;
    }
  >;
  settings?: PlatformSettings | null;
  demoEnabled?: boolean;
}

export class InMemoryServerStore implements ServerDataStore {
  readonly users = new Map<string, UserAccount>();
  readonly photographers = new Map<string, PhotographerProfile>();
  readonly admins = new Set<string>();
  readonly packages = new Map<string, SubscriptionPackage>();
  readonly featureDefinitions = new Map<string, FeatureDefinition>();
  readonly subscriptions = new Map<string, BatchSubscription>();
  readonly portfolioItems = new Map<string, PortfolioItem>();
  readonly posts = new Map<string, Post>();
  readonly videos = new Map<string, ShortVideo>();
  readonly mediaAssets = new Map<string, MediaAsset>();
  readonly notifications = new Map<string, AppNotification>();
  readonly bookings = new Map<string, BookingRequest>();
  readonly conversations = new Map<
    string,
    {
      clientId: string;
      photographerId: string;
      clientName?: string;
      photographerName?: string;
      clientAvatar?: string;
      photographerAvatar?: string;
      lastMessageText?: string;
      lastSenderId?: string;
      messages: Array<{ id: string; senderId: string; text: string; mediaUrl?: string }>;
    }
  >();
  readonly auditLogs = new Map<string, AuditLog>();
  readonly deletionJobs = new Map<string, AccountDeletionJob>();
  readonly revokedJtis = new Map<string, number>();
  readonly pushSubscriptions = new Map<string, StoredPushSubscription>();
  readonly deletedAuthUids = new Set<string>();
  settings: PlatformSettings | null = null;
  demoEnabled = false;
  recoveryPhone = '';

  private readonly config: ServerConfig;
  private readonly cloudinary: CloudinaryService;
  private readonly onAuthDeleteUser?: (uid: string) => Promise<void>;

  constructor(opts: {
    config: ServerConfig;
    cloudinary: CloudinaryService;
    seed?: InMemoryServerStoreSeed;
    onAuthDeleteUser?: (uid: string) => Promise<void>;
  }) {
    this.config = opts.config;
    this.cloudinary = opts.cloudinary;
    this.onAuthDeleteUser = opts.onAuthDeleteUser;

    if (opts.seed?.users) {
      Object.entries(opts.seed.users).forEach(([k, v]) => this.users.set(k, { ...v }));
    }
    if (opts.seed?.photographers) {
      Object.entries(opts.seed.photographers).forEach(([k, v]) =>
        this.photographers.set(k, { ...v })
      );
    }
    if (opts.seed?.admins) {
      opts.seed.admins.forEach((uid) => this.admins.add(uid));
    }
    if (opts.seed?.packages) {
      Object.entries(opts.seed.packages).forEach(([k, v]) => this.packages.set(k, { ...v }));
    }
    if (opts.seed?.featureDefinitions) {
      Object.entries(opts.seed.featureDefinitions).forEach(([k, v]) =>
        this.featureDefinitions.set(k, { ...v })
      );
    }
    if (opts.seed?.subscriptions) {
      Object.entries(opts.seed.subscriptions).forEach(([k, v]) =>
        this.subscriptions.set(k, { ...v })
      );
    }
    if (opts.seed?.portfolioItems) {
      Object.entries(opts.seed.portfolioItems).forEach(([k, v]) =>
        this.portfolioItems.set(k, { ...v })
      );
    }
    if (opts.seed?.posts) {
      Object.entries(opts.seed.posts).forEach(([k, v]) => this.posts.set(k, { ...v }));
    }
    if (opts.seed?.videos) {
      Object.entries(opts.seed.videos).forEach(([k, v]) => this.videos.set(k, { ...v }));
    }
    if (opts.seed?.mediaAssets) {
      Object.entries(opts.seed.mediaAssets).forEach(([k, v]) =>
        this.mediaAssets.set(k, { ...v })
      );
    }
    if (opts.seed?.notifications) {
      Object.entries(opts.seed.notifications).forEach(([k, v]) =>
        this.notifications.set(k, { ...v })
      );
    }
    if (opts.seed?.bookings) {
      Object.entries(opts.seed.bookings).forEach(([k, v]) => this.bookings.set(k, { ...v }));
    }
    if (opts.seed?.conversations) {
      Object.entries(opts.seed.conversations).forEach(([k, v]) =>
        this.conversations.set(k, {
          ...v,
          messages: [...(v.messages || [])],
        })
      );
    }
    this.settings = opts.seed?.settings || { fallbackPackageId: 'pkg_free', enableRatings: true };
    this.demoEnabled = Boolean(opts.seed?.demoEnabled);
  }

  isAvailable(): boolean {
    return true;
  }

  async getUserAccount(uid: string): Promise<UserAccount | null> {
    return this.users.get(uid) || null;
  }

  async isAdminDoc(uid: string): Promise<boolean> {
    return this.admins.has(uid);
  }

  async listPhotographerProfiles(limitCount = 500): Promise<PhotographerProfile[]> {
    return Array.from(this.photographers.values()).slice(0, limitCount);
  }

  async getPlatformSettings(): Promise<PlatformSettings | null> {
    return this.settings;
  }

  async expireSubscriptionIfNeeded(
    uid: string
  ): Promise<{ downgraded: boolean; expiredSubIds: string[] }> {
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const fallbackId = this.settings?.fallbackPackageId || 'pkg_free';
    const photog = this.photographers.get(uid) || null;

    const expiredSubIds: string[] = [];
    let hasActiveNonExpiredSub = false;

    for (const [subId, sub] of this.subscriptions.entries()) {
      if (sub.photographerId !== uid || sub.status !== 'active') continue;
      if (isExpiredIso(sub.benefitEndsAt, nowMs)) {
        this.subscriptions.set(subId, { ...sub, status: 'expired' });
        expiredSubIds.push(subId);
      } else {
        hasActiveNonExpiredSub = true;
      }
    }

    const profileExpired =
      Boolean(photog) &&
      photog!.currentPackageId !== fallbackId &&
      isExpiredIso(photog!.subscriptionEndsAt, nowMs);

    if (
      photog &&
      !hasActiveNonExpiredSub &&
      (profileExpired || (expiredSubIds.length > 0 && photog.currentPackageId !== fallbackId))
    ) {
      this.photographers.set(uid, {
        ...photog,
        currentPackageId: fallbackId,
        activeBatchId: '',
        subscriptionEndsAt: '',
        isFeatured: false,
        featuredTierSlot: '',
        nameNeonGlow: false,
        updatedAt: nowIso,
      });

      const notifId = makeId('notif');
      this.notifications.set(notifId, {
        id: notifId,
        recipientId: uid,
        type: 'expired',
        titleAr: 'انتهت صلاحية باقتك وتم التحويل للباقة المجانية',
        titleEn: 'Your Plan Expired & Switched to Free Tier',
        bodyAr:
          'تم تحويل حسابك إلى الباقة المجانية مع الحفاظ على جميع أعمالك الحالية. يمكنك حذف العناصر القديمة أو تجديد الباقة للرفع مجدداً.',
        bodyEn:
          'Your account reverted to the Free tier. Your existing work is preserved and can still be deleted.',
        linkView: 'plans',
        isRead: false,
        createdAt: nowIso,
      });

      return { downgraded: true, expiredSubIds };
    }

    return { downgraded: false, expiredSubIds };
  }

  async expireEndedSubscriptions(): Promise<SubscriptionSweepSummary> {
    const uids = new Set<string>();
    const nowMs = Date.now();
    for (const sub of this.subscriptions.values()) {
      if (sub.status === 'active' && isExpiredIso(sub.benefitEndsAt, nowMs)) {
        uids.add(sub.photographerId);
      }
    }
    for (const photog of this.photographers.values()) {
      if (isExpiredIso(photog.subscriptionEndsAt, nowMs)) {
        uids.add(photog.uid);
      }
    }

    let expiredSubscriptionsCount = 0;
    let downgradedPhotographersCount = 0;
    let notifiedUsersCount = 0;
    for (const uid of uids) {
      const res = await this.expireSubscriptionIfNeeded(uid);
      expiredSubscriptionsCount += res.expiredSubIds.length;
      if (res.downgraded) {
        downgradedPhotographersCount += 1;
        notifiedUsersCount += 1;
      }
    }
    return {
      checkedPhotographers: this.photographers.size,
      checkedSubscriptions: this.subscriptions.size,
      expiredSubscriptionsCount,
      downgradedPhotographersCount,
      notifiedUsersCount,
    };
  }

  private getEntitlementsFor(uid: string, isAdmin: boolean): EffectiveEntitlements {
    const photog = this.photographers.get(uid) || null;
    const subs = Array.from(this.subscriptions.values()).filter(
      (s) => s.photographerId === uid && s.status === 'active'
    );
    return computeEffectiveEntitlements({
      photographer: photog,
      packages: Array.from(this.packages.values()),
      featureDefinitions: Array.from(this.featureDefinitions.values()),
      subscriptions: subs,
      settings: this.settings,
      isAdmin,
    });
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

    await this.expireSubscriptionIfNeeded(params.uid);
    const user = this.users.get(params.uid) || null;
    if (!params.isAdmin && user && user.status !== 'active') {
      const expMs = Number(user.banExpiresAtMs || 0);
      if (user.status === 'suspended' || !expMs || expMs > Date.now()) {
        throw new AppError(403, 'ACCOUNT_RESTRICTED', 'حسابك مقيد حالياً ولا يمكنه رفع ملفات جديدة.');
      }
    }

    const entitlements = this.getEntitlementsFor(params.uid, params.isAdmin);
    if (params.isAdmin) return entitlements;

    const photog = this.photographers.get(params.uid) || null;
    const addedMb = Math.max(0.01, Number((params.sizeBytes / (1024 * 1024)).toFixed(2)));
    const portItems = Array.from(this.portfolioItems.values()).filter(
      (p) => p.photographerId === params.uid
    );
    const actualStorageMb = portItems.reduce((sum, p) => sum + Number(p.sizeMb || 0), 0);

    if (params.purpose === 'portfolio') {
      if (!photog) {
        throw new AppError(403, 'PHOTOGRAPHER_PROFILE_REQUIRED', 'يتطلب وجود حساب مصور.');
      }
      if (entitlements.features.upload_photos === false) {
        throw new AppError(403, 'FEATURE_LOCKED', 'ميزة رفع الصور للمعرض مغلقة في باقتك الحالية.');
      }
      if (portItems.length >= entitlements.limits.maxPhotos) {
        throw new AppError(403, 'QUOTA_EXCEEDED', 'وصلت للحد الأقصى للصور في باقتك الحالية.');
      }
      if (actualStorageMb + addedMb > entitlements.limits.maxStorageMb) {
        throw new AppError(403, 'STORAGE_QUOTA_EXCEEDED', 'تجاوزت مساحة التخزين المتاحة.');
      }
    } else if (params.purpose === 'post') {
      if (entitlements.features.publish_posts === false) {
        throw new AppError(403, 'FEATURE_LOCKED', 'ميزة نشر المنشورات غير مفعلة في باقتك الحالية.');
      }
      const postsCount = Array.from(this.posts.values()).filter(
        (p) => p.photographerId === params.uid
      ).length;
      if (postsCount >= entitlements.limits.maxPosts) {
        throw new AppError(403, 'QUOTA_EXCEEDED', 'وصلت للحد الأقصى للمنشورات في باقتك الحالية.');
      }
      if (photog && actualStorageMb + addedMb > entitlements.limits.maxStorageMb) {
        throw new AppError(403, 'STORAGE_QUOTA_EXCEEDED', 'تجاوزت مساحة التخزين المتاحة.');
      }
    }

    return entitlements;
  }

  async createPortfolioItem(input: CreatePortfolioInput) {
    assertCloudinaryImageUrl(input.imageUrl, this.cloudinary, input.actorUid, input.isAdmin);
    await this.expireSubscriptionIfNeeded(input.actorUid);

    const photog = this.photographers.get(input.actorUid) || null;
    if (!photog && !input.isAdmin) {
      throw new AppError(403, 'PHOTOGRAPHER_PROFILE_REQUIRED', 'حساب المصور غير موجود.');
    }

    const entitlements = this.getEntitlementsFor(input.actorUid, input.isAdmin);
    const ownedItems = Array.from(this.portfolioItems.values()).filter(
      (i) => i.photographerId === input.actorUid
    );
    const currentStorageMb = ownedItems.reduce((sum, i) => sum + Number(i.sizeMb || 0), 0);
    const safeSizeMb = Math.min(50, Math.max(0.01, Number((input.sizeMb || 1).toFixed(2))));

    if (!input.isAdmin) {
      if (entitlements.features.upload_photos === false) {
        throw new AppError(403, 'FEATURE_LOCKED', 'ميزة رفع الصور للمعرض مغلقة في باقتك.');
      }
      if (ownedItems.length >= entitlements.limits.maxPhotos) {
        throw new AppError(403, 'QUOTA_EXCEEDED', 'وصلت للحد الأقصى للصور في باقتك.');
      }
      if (currentStorageMb + safeSizeMb > entitlements.limits.maxStorageMb) {
        throw new AppError(403, 'STORAGE_QUOTA_EXCEEDED', 'تجاوزت مساحة التخزين المتاحة.');
      }
    }

    const nowIso = new Date().toISOString();
    const id = makeId('port');
    const item: PortfolioItem = {
      id,
      photographerId: input.actorUid,
      albumTitle: input.albumTitle.trim().slice(0, 100) || 'ألبوم عام',
      title: input.title.trim().slice(0, 140) || 'عمل جديد',
      imageUrl: input.imageUrl.trim(),
      ...(input.cameraInfo?.trim() ? { cameraInfo: input.cameraInfo.trim().slice(0, 120) } : {}),
      sizeMb: safeSizeMb,
      visibility: input.visibility || 'PUBLIC',
      isHidden: false,
      createdAt: nowIso,
    };
    this.portfolioItems.set(id, item);

    const ownedPosts = Array.from(this.posts.values()).filter(
      (p) => p.photographerId === input.actorUid
    );
    let syncedPost: Post | undefined;
    let nextPostsCount = ownedPosts.length;

    if (
      input.syncToFeed !== false &&
      item.visibility === 'PUBLIC' &&
      (input.isAdmin ||
        (entitlements.features.publish_posts !== false &&
          ownedPosts.length < entitlements.limits.maxPosts))
    ) {
      const postId = makeId('post');
      syncedPost = {
        id: postId,
        photographerId: input.actorUid,
        photographerName: photog?.displayName || 'مصور LINSORA',
        photographerAvatar: photog?.avatarUrl || '',
        caption: `${item.title}${item.albumTitle ? ` · ${item.albumTitle}` : ''}`,
        hashtags: [item.albumTitle.replace(/\s+/g, '_') || 'LINSORA'],
        mediaUrls: [item.imageUrl],
        likesCount: 0,
        commentsCount: 0,
        sharesCount: 0,
        visibility: 'PUBLIC',
        isHidden: false,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      this.posts.set(postId, syncedPost);
      nextPostsCount += 1;
    }

    if (photog) {
      this.photographers.set(input.actorUid, {
        ...photog,
        galleryCount: ownedItems.length + 1,
        storageUsedMb: Number((currentStorageMb + safeSizeMb).toFixed(2)),
        postsCount: nextPostsCount,
        updatedAt: nowIso,
      });
    }

    return { item, syncedPost, entitlements };
  }

  private countUrlRefs(url: string, ignoreCol: string, ignoreId: string): number {
    let count = 0;
    for (const [id, p] of this.posts.entries()) {
      if (ignoreCol === 'posts' && id === ignoreId) continue;
      if (p.mediaUrls.includes(url)) count += 1;
    }
    for (const [id, item] of this.portfolioItems.entries()) {
      if (ignoreCol === 'portfolio_items' && id === ignoreId) continue;
      if (item.imageUrl === url) count += 1;
    }
    for (const [id, vid] of this.videos.entries()) {
      if (ignoreCol === 'videos' && id === ignoreId) continue;
      if (vid.posterUrl === url) count += 1;
    }
    return count;
  }

  async deletePortfolioItem(params: { id: string; actorUid: string; isAdmin: boolean }) {
    const item = this.portfolioItems.get(params.id);
    if (!item) {
      throw new AppError(404, 'PORTFOLIO_ITEM_NOT_FOUND', 'العنصر غير موجود.');
    }
    if (!params.isAdmin && item.photographerId !== params.actorUid) {
      throw new AppError(403, 'FORBIDDEN', 'غير مصرح لك بحذف هذا العنصر.');
    }

    const parsed = this.cloudinary.parseCloudinaryAssetRef({ secureUrl: item.imageUrl });
    if (parsed && this.countUrlRefs(item.imageUrl, 'portfolio_items', params.id) === 0) {
      await this.cloudinary.destroyAsset({
        publicId: parsed.publicId,
        resourceType: parsed.resourceType,
        invalidate: true,
      });
    }

    this.portfolioItems.delete(params.id);
    const remaining = Array.from(this.portfolioItems.values()).filter(
      (i) => i.photographerId === item.photographerId
    );
    const nextStorageMb = Number(
      remaining.reduce((sum, i) => sum + Number(i.sizeMb || 0), 0).toFixed(2)
    );
    const photog = this.photographers.get(item.photographerId);
    if (photog) {
      this.photographers.set(item.photographerId, {
        ...photog,
        galleryCount: remaining.length,
        storageUsedMb: nextStorageMb,
        updatedAt: new Date().toISOString(),
      });
    }

    return {
      deletedId: params.id,
      galleryCount: remaining.length,
      storageUsedMb: nextStorageMb,
    };
  }

  async createPost(input: CreatePostInput) {
    if (!input.mediaUrls?.length || input.mediaUrls.length > 10) {
      throw new AppError(400, 'INVALID_MEDIA_URLS', 'يجب إرفاق صورة واحدة على الأقل (بحد أقصى 10).');
    }
    for (const url of input.mediaUrls) {
      assertCloudinaryImageUrl(url, this.cloudinary, input.actorUid, input.isAdmin);
    }

    await this.expireSubscriptionIfNeeded(input.actorUid);
    const entitlements = this.getEntitlementsFor(input.actorUid, input.isAdmin);
    const ownedPosts = Array.from(this.posts.values()).filter(
      (p) => p.photographerId === input.actorUid
    );

    if (!input.isAdmin) {
      if (entitlements.features.publish_posts === false) {
        throw new AppError(403, 'FEATURE_LOCKED', 'ميزة نشر المنشورات غير مفعلة.');
      }
      if (ownedPosts.length >= entitlements.limits.maxPosts) {
        throw new AppError(403, 'QUOTA_EXCEEDED', 'وصلت للحد الأقصى للمنشورات في باقتك الحالية.');
      }
    }

    const nowIso = new Date().toISOString();
    const id = makeId('post');
    const photog = this.photographers.get(input.actorUid);
    const user = this.users.get(input.actorUid);
    const post: Post = {
      id,
      photographerId: input.actorUid,
      photographerName: photog?.displayName || user?.fullName || 'عضو LINSORA',
      photographerAvatar: photog?.avatarUrl || user?.avatarUrl || '',
      caption: (input.caption || '').trim().slice(0, 2000),
      hashtags: (input.hashtags || []).map((h) => h.trim()).filter(Boolean).slice(0, 15),
      mediaUrls: input.mediaUrls.map((u) => u.trim()),
      likesCount: 0,
      commentsCount: 0,
      sharesCount: 0,
      visibility: input.visibility || 'PUBLIC',
      isHidden: false,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    this.posts.set(id, post);

    if (photog) {
      this.photographers.set(input.actorUid, {
        ...photog,
        postsCount: ownedPosts.length + 1,
        updatedAt: nowIso,
      });
    }

    return { post, entitlements };
  }

  async repostPost(input: RepostInput) {
    const orig = this.posts.get(input.originalPostId);
    if (!orig) {
      throw new AppError(404, 'POST_NOT_FOUND', 'المنشور الأصلي غير موجود.');
    }
    if (orig.isHidden && !input.isAdmin) {
      throw new AppError(403, 'POST_UNAVAILABLE', 'لا يمكن إعادة نشر هذا المنشور.');
    }

    await this.expireSubscriptionIfNeeded(input.actorUid);
    const entitlements = this.getEntitlementsFor(input.actorUid, input.isAdmin);
    const ownedPosts = Array.from(this.posts.values()).filter(
      (p) => p.photographerId === input.actorUid
    );

    if (!input.isAdmin) {
      if (entitlements.features.publish_posts === false) {
        throw new AppError(403, 'FEATURE_LOCKED', 'ميزة النشر غير مفعلة.');
      }
      if (ownedPosts.length >= entitlements.limits.maxPosts) {
        throw new AppError(403, 'QUOTA_EXCEEDED', 'وصلت للحد الأقصى للمنشورات في باقتك الحالية.');
      }
    }

    const nowIso = new Date().toISOString();
    const id = makeId('post');
    const photog = this.photographers.get(input.actorUid);
    const user = this.users.get(input.actorUid);
    const post: Post = {
      id,
      photographerId: input.actorUid,
      photographerName: photog?.displayName || user?.fullName || 'عضو LINSORA',
      photographerAvatar: photog?.avatarUrl || user?.avatarUrl || '',
      caption: (input.caption || '').trim().slice(0, 2000),
      hashtags: [...(orig.hashtags || [])],
      mediaUrls: [...(orig.mediaUrls || [])],
      likesCount: 0,
      commentsCount: 0,
      sharesCount: 0,
      repostedFromPostId: orig.repostedFromPostId || orig.id,
      repostedFromAuthorId: orig.repostedFromAuthorId || orig.photographerId,
      repostedFromAuthorName: orig.repostedFromAuthorName || orig.photographerName,
      repostedFromAuthorAvatar: orig.repostedFromAuthorAvatar || orig.photographerAvatar || '',
      repostedFromCaption: orig.repostedFromCaption || orig.caption,
      visibility: 'PUBLIC',
      isHidden: false,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    this.posts.set(id, post);

    if (photog) {
      this.photographers.set(input.actorUid, {
        ...photog,
        postsCount: ownedPosts.length + 1,
        updatedAt: nowIso,
      });
    }

    return { post, entitlements };
  }

  async deletePost(params: { id: string; actorUid: string; isAdmin: boolean; adminEmail?: string }) {
    const post = this.posts.get(params.id);
    if (!post) {
      throw new AppError(404, 'POST_NOT_FOUND', 'المنشور غير موجود.');
    }
    if (!params.isAdmin && post.photographerId !== params.actorUid) {
      throw new AppError(403, 'FORBIDDEN', 'غير مصرح لك بحذف هذا المنشور.');
    }

    for (const url of post.mediaUrls || []) {
      const parsed = this.cloudinary.parseCloudinaryAssetRef({ secureUrl: url });
      if (parsed && this.countUrlRefs(url, 'posts', params.id) === 0) {
        await this.cloudinary.destroyAsset({
          publicId: parsed.publicId,
          resourceType: parsed.resourceType,
          invalidate: true,
        });
      }
    }

    this.posts.delete(params.id);
    const remainingCount = Array.from(this.posts.values()).filter(
      (p) => p.photographerId === post.photographerId
    ).length;
    const photog = this.photographers.get(post.photographerId);
    if (photog) {
      this.photographers.set(post.photographerId, {
        ...photog,
        postsCount: remainingCount,
        updatedAt: new Date().toISOString(),
      });
    }
    if (params.isAdmin && post.photographerId !== params.actorUid) {
      const logId = makeId('log');
      this.auditLogs.set(logId, {
        id: logId,
        adminUid: params.actorUid,
        adminEmail: params.adminEmail || 'admin',
        action: 'DELETE_POST',
        targetType: 'post',
        targetId: params.id,
        summary: `Deleted post ${params.id}`,
        createdAt: new Date().toISOString(),
      });
    }
    return { deletedId: params.id, postsCount: remainingCount };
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
    const photog = this.photographers.get(input.actorUid) || null;
    if (!photog && !input.isAdmin) {
      throw new AppError(403, 'PHOTOGRAPHER_PROFILE_REQUIRED', 'حساب المصور غير موجود.');
    }

    const entitlements = this.getEntitlementsFor(input.actorUid, input.isAdmin);
    const ownedVideos = Array.from(this.videos.values()).filter(
      (v) => v.photographerId === input.actorUid
    );

    if (!input.isAdmin) {
      if (entitlements.features.upload_videos !== true) {
        throw new AppError(403, 'FEATURE_LOCKED', 'ميزة إضافة فيديوهات يوتيوب مغلقة في باقتك.');
      }
      if (ownedVideos.length >= entitlements.limits.maxVideos) {
        throw new AppError(403, 'QUOTA_EXCEEDED', 'وصلت للحد الأقصى لفيديوهات يوتيوب.');
      }
    }

    const nowIso = new Date().toISOString();
    const id = makeId('vid');
    const video: ShortVideo = {
      id,
      photographerId: input.actorUid,
      photographerName: photog?.displayName || 'مصور LINSORA',
      photographerAvatar: photog?.avatarUrl || '',
      title: input.title.trim().slice(0, 160) || 'فيديو يوتيوب',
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
    this.videos.set(id, video);

    if (photog) {
      this.photographers.set(input.actorUid, {
        ...photog,
        videosCount: ownedVideos.length + 1,
        updatedAt: nowIso,
      });
    }

    return { video, entitlements };
  }

  async deleteVideo(params: { id: string; actorUid: string; isAdmin: boolean; adminEmail?: string }) {
    const video = this.videos.get(params.id);
    if (!video) {
      throw new AppError(404, 'VIDEO_NOT_FOUND', 'الفيديو غير موجود.');
    }
    if (!params.isAdmin && video.photographerId !== params.actorUid) {
      throw new AppError(403, 'FORBIDDEN', 'غير مصرح لك بحذف هذا الفيديو.');
    }

    if (video.posterUrl) {
      const parsed = this.cloudinary.parseCloudinaryAssetRef({ secureUrl: video.posterUrl });
      if (parsed && this.countUrlRefs(video.posterUrl, 'videos', params.id) === 0) {
        await this.cloudinary.destroyAsset({
          publicId: parsed.publicId,
          resourceType: parsed.resourceType,
          invalidate: true,
        });
      }
    }

    this.videos.delete(params.id);
    const remainingCount = Array.from(this.videos.values()).filter(
      (v) => v.photographerId === video.photographerId
    ).length;
    const photog = this.photographers.get(video.photographerId);
    if (photog) {
      this.photographers.set(video.photographerId, {
        ...photog,
        videosCount: remainingCount,
        updatedAt: new Date().toISOString(),
      });
    }
    if (params.isAdmin && video.photographerId !== params.actorUid) {
      const logId = makeId('log');
      this.auditLogs.set(logId, {
        id: logId,
        adminUid: params.actorUid,
        adminEmail: params.adminEmail || 'admin',
        action: 'DELETE_VIDEO',
        targetType: 'video',
        targetId: params.id,
        summary: `Deleted video ${params.id}`,
        createdAt: new Date().toISOString(),
      });
    }
    return { deletedId: params.id, videosCount: remainingCount };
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

    const uid = params.targetUid;
    const nowIso = new Date().toISOString();
    const targetUser = this.users.get(uid) || null;
    if (
      this.config.bootstrapAdminEmail &&
      targetUser?.email?.trim().toLowerCase() === this.config.bootstrapAdminEmail
    ) {
      throw new AppError(403, 'CANNOT_DELETE_BOOTSTRAP_ADMIN', 'لا يمكن حذف حساب المدير الأساسي.');
    }

    const prevJob = this.deletionJobs.get(uid);
    const job: AccountDeletionJob = {
      uid,
      status: 'in_progress',
      startedAt: prevJob?.startedAt || nowIso,
      updatedAt: nowIso,
      attempts: (prevJob?.attempts || 0) + 1,
      deletedCollections: [],
      pendingCloudinaryAssets: [],
      failedSteps: [],
    };
    this.deletionJobs.set(uid, job);

    const assets = new Map<string, { publicId: string; resourceType: 'image' | 'video' }>();
    const collect = (url?: string | null) => {
      if (!url) return;
      const parsed = this.cloudinary.parseCloudinaryAssetRef({ secureUrl: url });
      if (parsed) {
        assets.set(parsed.publicId, {
          publicId: parsed.publicId,
          resourceType: parsed.resourceType,
        });
      }
    };

    const photog = this.photographers.get(uid);
    if (targetUser) {
      collect(targetUser.avatarUrl);
      collect(targetUser.coverUrl);
    }
    if (photog) {
      collect(photog.avatarUrl);
      collect(photog.coverUrl);
    }

    for (const [id, item] of Array.from(this.portfolioItems.entries())) {
      if (item.photographerId === uid) {
        collect(item.imageUrl);
        this.portfolioItems.delete(id);
      }
    }
    for (const [id, post] of Array.from(this.posts.entries())) {
      if (post.photographerId === uid) {
        post.mediaUrls.forEach(collect);
        this.posts.delete(id);
      }
    }
    for (const [id, video] of Array.from(this.videos.entries())) {
      if (video.photographerId === uid) {
        collect(video.posterUrl);
        this.videos.delete(id);
      }
    }
    for (const [id, asset] of Array.from(this.mediaAssets.entries())) {
      if (asset.ownerUid === uid) {
        if (asset.publicId) {
          assets.set(asset.publicId, { publicId: asset.publicId, resourceType: 'image' });
        }
        this.mediaAssets.delete(id);
      }
    }
    for (const [id, notif] of Array.from(this.notifications.entries())) {
      if (notif.recipientId === uid) this.notifications.delete(id);
    }
    for (const [id, sub] of Array.from(this.subscriptions.entries())) {
      if (sub.photographerId === uid) this.subscriptions.delete(id);
    }
    for (const [id, push] of Array.from(this.pushSubscriptions.entries())) {
      if (push.userUid === uid) this.pushSubscriptions.delete(id);
    }
    for (const [id, bk] of this.bookings.entries()) {
      if (bk.clientId === uid || bk.photographerId === uid) {
        this.bookings.set(id, {
          ...bk,
          clientName: bk.clientId === uid ? 'حساب محذوف' : bk.clientName,
          clientEmail: bk.clientId === uid ? '' : bk.clientEmail,
          clientPhone: bk.clientId === uid ? '' : bk.clientPhone,
          notes: bk.clientId === uid ? '' : bk.notes,
          photographerName: bk.photographerId === uid ? 'حساب محذوف' : bk.photographerName,
          status: bk.status === 'pending' || bk.status === 'accepted' ? 'cancelled' : bk.status,
          updatedAt: nowIso,
        });
      }
    }
    for (const [cid, conv] of this.conversations.entries()) {
      if (conv.clientId === uid || conv.photographerId === uid) {
        conv.messages = conv.messages.map((m) => {
          if (m.senderId !== uid) return m;
          collect(m.mediaUrl);
          return { ...m, text: '[تم حذف هذه الرسالة مع الحساب]', mediaUrl: '' };
        });
        if (conv.clientId === uid) {
          conv.clientName = 'حساب محذوف';
          conv.clientAvatar = '';
        }
        if (conv.photographerId === uid) {
          conv.photographerName = 'حساب محذوف';
          conv.photographerAvatar = '';
        }
      }
    }

    this.users.delete(uid);
    this.photographers.delete(uid);
    this.admins.delete(uid);
    job.deletedCollections = [
      'users',
      'photographers',
      'portfolio_items',
      'posts',
      'videos',
      'media_assets',
      'notifications',
      'subscriptions',
      'push_subscriptions',
      'bookings_anonymized',
      'conversations_anonymized',
    ];

    for (const asset of assets.values()) {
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

    try {
      if (this.onAuthDeleteUser) {
        await this.onAuthDeleteUser(uid);
      }
      this.deletedAuthUids.add(uid);
    } catch (err) {
      job.failedSteps.push('firebase_auth_delete');
      job.lastError = err instanceof Error ? err.message : String(err);
    }

    if (params.actorIsAdmin) {
      const logId = makeId('log');
      this.auditLogs.set(logId, {
        id: logId,
        adminUid: params.actorUid,
        adminEmail: params.actorEmail || 'admin',
        action: 'DELETE_USER_ACCOUNT',
        targetType: 'user',
        targetId: uid,
        summary: `Deleted user account ${uid}`,
        createdAt: nowIso,
      });
    }

    job.status =
      job.pendingCloudinaryAssets.length === 0 && job.failedSteps.length === 0
        ? 'completed'
        : 'partial_retry_needed';
    job.updatedAt = new Date().toISOString();
    if (job.status === 'completed') job.completedAt = job.updatedAt;
    this.deletionJobs.set(uid, job);
    return job;
  }

  async retryPendingAccountDeletions(): Promise<DeletionRetrySummary> {
    let checkedJobs = 0;
    let completedJobs = 0;
    let retriedAssets = 0;
    let remainingPendingJobs = 0;

    for (const [uid, job] of this.deletionJobs.entries()) {
      if (job.status !== 'partial_retry_needed') continue;
      checkedJobs += 1;

      const nextPending: Array<{ publicId: string; resourceType: 'image' | 'video' }> = [];
      for (const asset of job.pendingCloudinaryAssets) {
        retriedAssets += 1;
        try {
          await this.cloudinary.destroyAsset({
            publicId: asset.publicId,
            resourceType: asset.resourceType,
            invalidate: true,
          });
        } catch {
          nextPending.push(asset);
        }
      }

      const nextFailedSteps: string[] = [];
      if (job.failedSteps.includes('firebase_auth_delete')) {
        try {
          if (this.onAuthDeleteUser) await this.onAuthDeleteUser(uid);
          this.deletedAuthUids.add(uid);
        } catch {
          nextFailedSteps.push('firebase_auth_delete');
        }
      }

      const done = nextPending.length === 0 && nextFailedSteps.length === 0;
      const updatedAt = new Date().toISOString();
      this.deletionJobs.set(uid, {
        ...job,
        pendingCloudinaryAssets: nextPending,
        failedSteps: nextFailedSteps,
        attempts: job.attempts + 1,
        status: done ? 'completed' : 'partial_retry_needed',
        updatedAt,
        ...(done ? { completedAt: updatedAt } : {}),
      });
      if (done) completedJobs += 1;
      else remainingPendingJobs += 1;
    }

    return { checkedJobs, completedJobs, retriedAssets, remainingPendingJobs };
  }

  async listAccountDeletionJobs(limitCount = 50): Promise<AccountDeletionJob[]> {
    return Array.from(this.deletionJobs.values())
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, limitCount);
  }

  async getDemoEnabledState(): Promise<boolean> {
    if (this.config.nodeEnv === 'production') return false;
    return this.demoEnabled;
  }

  async setDemoEnabledState(enabled: boolean): Promise<void> {
    if (this.config.nodeEnv === 'production') {
      throw new AppError(403, 'DEMO_DISABLED_IN_PRODUCTION', 'Demo mode is disabled in production.');
    }
    this.demoEnabled = Boolean(enabled);
  }

  async revokeAdminJti(jti: string, expiresAtMs: number): Promise<void> {
    this.revokedJtis.set(jti, expiresAtMs);
  }

  async isAdminJtiRevoked(jti: string): Promise<boolean> {
    return this.revokedJtis.has(jti);
  }

  async getAdminRecoveryPhone(): Promise<string> {
    return this.recoveryPhone;
  }

  async setAdminRecoveryPhone(phone: string): Promise<void> {
    this.recoveryPhone = phone;
  }

  async listAllPushSubscriptions(): Promise<StoredPushSubscription[]> {
    return Array.from(this.pushSubscriptions.values());
  }

  async listUserPushSubscriptions(userUid: string): Promise<StoredPushSubscription[]> {
    return Array.from(this.pushSubscriptions.values()).filter((s) => s.userUid === userUid);
  }

  async savePushSubscription(sub: StoredPushSubscription): Promise<void> {
    this.pushSubscriptions.set(sub.id, sub);
  }

  async deletePushSubscription(id: string): Promise<boolean> {
    return this.pushSubscriptions.delete(id);
  }
}
