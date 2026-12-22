import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  orderBy,
  query,
  runTransaction,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  AccountDeletionJob,
  AdminUser,
  AppNotification,
  AuditLog,
  BatchSubscription,
  BookingRequest,
  BookingStatus,
  Conversation,
  FeatureDefinition,
  MediaAsset,
  MediaLinkedCollection,
  PaymentMethodKey,
  PaymentRequest,
  PhotographerProfile,
  PlatformSettings,
  PortfolioItem,
  Post,
  PostComment,
  ProfileRating,
  PromoAppliesTo,
  PromoCode,
  Report,
  Review,
  ShortVideo,
  SubscriptionBatch,
  SubscriptionPackage,
  UserAccount,
  UserRole,
} from '../types/platform';
import {
  filterEgyptGovernorates,
  normalizeEgyptGovernorate,
  tryMatchEgyptGovernorate,
} from './egyptGovernorates';
import { auth, checkFirebaseStorageHealth, db, handleFirestoreError, OperationType } from './firebase';
import { GENERATED_ASSETS } from './i18n';
import { buildPrototypeDataset } from './prototypeFixtures';
import { apiFetchJson, ApiResponseError, buildApiUrl, parseApiJsonResponse } from './apiClient';
import {
  destroyCloudinaryAsset,
  getAdminAuthHeaders,
  getAuthHeaders,
  isOurCloudinaryUrl,
  MediaUploadError,
  migrateLocalUrlToFirebaseStorage,
} from './uploadMedia';
import { parseYouTubeUrl } from './youtube';

export function makeSafeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 9);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '_');
}

export function cleanObj<T extends object>(obj: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      out[k] = v;
    }
  }
  return out as T;
}

function normalizeAssetIds(ids?: (string | undefined | null)[]): string[] {
  if (!Array.isArray(ids)) return [];
  return Array.from(
    new Set(
      ids
        .map((id) => (typeof id === 'string' ? id.trim() : ''))
        .filter((id) => Boolean(id) && /^[a-zA-Z0-9_-]+$/.test(id))
    )
  );
}

function attachMediaAssetLinksToBatch(
  batch: ReturnType<typeof writeBatch>,
  params: {
    assetIds?: (string | undefined | null)[];
    linkedCollection: Exclude<MediaLinkedCollection, ''>;
    linkedRecordId: string;
    now: string;
  }
): string[] {
  const validIds = normalizeAssetIds(params.assetIds);
  for (const assetId of validIds) {
    batch.update(doc(db, 'media_assets', assetId), {
      status: 'linked',
      linkedCollection: params.linkedCollection,
      linkedRecordId: params.linkedRecordId,
      linkError: '',
      updatedAt: params.now,
    });
  }
  return validIds;
}

async function handleRecordLinkFailure(
  error: unknown,
  assetIds: string[],
  linkedCollection: Exclude<MediaLinkedCollection, ''>,
  fallbackOp: OperationType,
  fallbackPath: string
): Promise<never> {
  const rawMessage = error instanceof Error ? error.message : String(error);
  if (assetIds.length > 0) {
    const now = new Date().toISOString();
    await Promise.all(
      assetIds.map((assetId) =>
        updateDoc(doc(db, 'media_assets', assetId), {
          status: 'link_failed',
          linkError: rawMessage.slice(0, 380),
          updatedAt: now,
        }).catch(() => undefined)
      )
    );
    throw new MediaUploadError(
      'record_link',
      'MEDIA_RECORD_LINK_FAILED',
      `تم رفع الملف إلى Cloudinary وحفظه في media_assets، لكن فشل ربطه بالسجل المطلوب (${linkedCollection}): ${rawMessage}`
    );
  }
  handleFirestoreError(error, fallbackOp, fallbackPath);
}

// --- Unique Username & Public ID Helpers ---

export function normalizeUsername(raw: string): string {
  return (raw || '')
    .trim()
    .replace(/^@+/, '')
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '');
}

export function isValidUsernameFormat(raw: string): boolean {
  const norm = normalizeUsername(raw);
  return /^[a-z0-9_]{3,32}$/.test(norm);
}

export function normalizePublicId(raw: string): string {
  return (raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '');
}

export function isValidPublicIdFormat(raw: string): boolean {
  const norm = normalizePublicId(raw);
  return /^[A-Z0-9_-]{4,32}$/.test(norm);
}

export function generateRandomPublicId(): string {
  const num = Math.floor(100000 + Math.random() * 900000);
  return `LN-${num}`;
}

export async function isUsernameAvailable(
  rawUsername: string,
  currentUid?: string
): Promise<{ available: boolean; normalized: string }> {
  const normalized = normalizeUsername(rawUsername);
  if (!isValidUsernameFormat(normalized)) {
    return { available: false, normalized };
  }
  try {
    const snap = await getDoc(doc(db, 'usernames', normalized));
    if (!snap.exists()) return { available: true, normalized };
    const data = snap.data() as { uid?: string };
    return { available: Boolean(currentUid && data.uid === currentUid), normalized };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `usernames/${normalized}`);
  }
}

export async function isPublicIdAvailable(
  rawPublicId: string,
  currentUid?: string
): Promise<{ available: boolean; normalized: string }> {
  const normalized = normalizePublicId(rawPublicId);
  if (!isValidPublicIdFormat(normalized)) {
    return { available: false, normalized };
  }
  try {
    const snap = await getDoc(doc(db, 'public_ids', normalized));
    if (!snap.exists()) return { available: true, normalized };
    const data = snap.data() as { uid?: string };
    return { available: Boolean(currentUid && data.uid === currentUid), normalized };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `public_ids/${normalized}`);
  }
}

export async function generateUniquePublicId(currentUid?: string): Promise<string> {
  for (let i = 0; i < 6; i++) {
    const candidate = generateRandomPublicId();
    const res = await isPublicIdAvailable(candidate, currentUid).catch(() => ({
      available: true,
      normalized: candidate,
    }));
    if (res.available) return res.normalized;
  }
  return `LN-${Date.now().toString().slice(-7)}`;
}

// --- User & Photographer Profiles ---

export interface PhotographerPrivateData {
  uid: string;
  privatePhone?: string;
  payoutNotes?: string;
  updatedAt: string;
}

export async function fetchPhotographerPrivateData(
  uid: string
): Promise<PhotographerPrivateData | null> {
  try {
    const snap = await getDoc(doc(db, 'photographer_private', uid));
    return snap.exists() ? (snap.data() as PhotographerPrivateData) : null;
  } catch {
    return null;
  }
}

export async function savePhotographerPrivateData(
  uid: string,
  data: { privatePhone?: string; payoutNotes?: string }
): Promise<void> {
  const now = new Date().toISOString();
  try {
    const payload = cleanObj<PhotographerPrivateData>({
      uid,
      privatePhone: data.privatePhone !== undefined ? data.privatePhone.trim().slice(0, 32) : undefined,
      payoutNotes: data.payoutNotes !== undefined ? data.payoutNotes.trim().slice(0, 500) : undefined,
      updatedAt: now,
    });
    await setDoc(doc(db, 'photographer_private', uid), payload, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `photographer_private/${uid}`);
  }
}

export async function getUserAccount(uid: string): Promise<UserAccount | null> {
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    return snap.exists() ? (snap.data() as UserAccount) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${uid}`);
  }
}

export async function createUserAndOptionalPhotographer(params: {
  uid: string;
  email: string;
  fullName: string;
  username?: string;
  publicId?: string;
  onboardingCompleted?: boolean;
  phone?: string;
  role: UserRole;
  avatarUrl?: string;
  coverUrl?: string;
  avatarAssetId?: string;
  coverAssetId?: string;
  fallbackPackageId?: string;
}): Promise<UserAccount> {
  const now = new Date().toISOString();
  const userDoc: UserAccount = cleanObj<UserAccount>({
    uid: params.uid,
    email: params.email,
    phone: params.phone || '',
    fullName: params.fullName,
    username: params.username ? normalizeUsername(params.username) : undefined,
    publicId: params.publicId ? normalizePublicId(params.publicId) : undefined,
    onboardingCompleted: params.onboardingCompleted,
    role: params.role,
    status: 'active',
    avatarUrl: params.avatarUrl || '',
    coverUrl: params.coverUrl || '',
    termsAccepted: true,
    createdAt: now,
    updatedAt: now,
  });

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'users', params.uid), userDoc);

    if (userDoc.username && isValidUsernameFormat(userDoc.username)) {
      batch.set(doc(db, 'usernames', userDoc.username), {
        uid: params.uid,
        username: userDoc.username,
        createdAt: now,
      });
    }
    if (userDoc.publicId && isValidPublicIdFormat(userDoc.publicId)) {
      batch.set(doc(db, 'public_ids', userDoc.publicId), {
        uid: params.uid,
        publicId: userDoc.publicId,
        createdAt: now,
      });
    }

    if (params.role === 'photographer') {
      const photogDoc: PhotographerProfile = cleanObj<PhotographerProfile>({
        uid: params.uid,
        displayName: params.fullName,
        handle: userDoc.username || undefined,
        username: userDoc.username || undefined,
        publicId: userDoc.publicId || undefined,
        avatarUrl: params.avatarUrl || GENERATED_ASSETS.avatarLead,
        coverUrl: params.coverUrl || GENERATED_ASSETS.heroStudio,
        bio: '',
        specialties: ['تصوير الأعراس'],
        city: 'القاهرة',
        workAreas: ['القاهرة'],
        startingPrice: 1500,
        currency: 'EGP',
        rating: 0,
        reviewsCount: 0,
        profileRatingsCount: 0,
        followersCount: 0,
        currentPackageId: params.fallbackPackageId || 'pkg_free',
        activeBatchId: '',
        subscriptionEndsAt: '',
        galleryCount: 0,
        videosCount: 0,
        postsCount: 0,
        storageUsedMb: 0,
        isActive: true,
        isFeatured: false,
        showPhone: false,
        businessPhone: '',
        instagramUrl: '',
        websiteUrl: '',
        createdAt: now,
        updatedAt: now,
      });
      batch.set(doc(db, 'photographers', params.uid), photogDoc);
      if (params.phone?.trim()) {
        batch.set(doc(db, 'photographer_private', params.uid), {
          uid: params.uid,
          privatePhone: params.phone.trim().slice(0, 32),
          updatedAt: now,
        });
      }
    }

    const linkedIds = attachMediaAssetLinksToBatch(batch, {
      assetIds: [params.avatarAssetId, params.coverAssetId],
      linkedCollection: 'users',
      linkedRecordId: params.uid,
      now,
    });

    try {
      await batch.commit();
    } catch (commitError) {
      return await handleRecordLinkFailure(
        commitError,
        linkedIds,
        'users',
        OperationType.WRITE,
        `users/${params.uid}`
      );
    }
    return userDoc;
  } catch (error) {
    if (error instanceof MediaUploadError) throw error;
    handleFirestoreError(error, OperationType.WRITE, `users/${params.uid}`);
  }
}

export async function completeUserOnboarding(params: {
  uid: string;
  email: string;
  fullName: string;
  username: string;
  publicId?: string;
  role: UserRole;
  avatarUrl: string;
  coverUrl?: string;
  avatarAssetId?: string;
  coverAssetId?: string;
  phone?: string;
  existingUser?: UserAccount | null;
  fallbackPackageId?: string;
}): Promise<UserAccount> {
  const normUsername = normalizeUsername(params.username);
  if (!isValidUsernameFormat(normUsername)) {
    throw new Error(
      'اسم المستخدم (Username) يجب أن يحتوي على 3 إلى 32 حرفاً إنجليزياً صغيراً أو أرقاماً أو (_) فقط'
    );
  }
  const usernameCheck = await isUsernameAvailable(normUsername, params.uid);
  if (!usernameCheck.available) {
    throw new Error('اسم المستخدم هذا مستخدم بالفعل من قِبل حساب آخر / Username is already taken');
  }

  let finalPublicId = params.publicId ? normalizePublicId(params.publicId) : '';
  if (finalPublicId) {
    if (!isValidPublicIdFormat(finalPublicId)) {
      throw new Error('صيغة الـ ID غير صالحة (4-32 حرفاً أو رقماً أو - أو _)');
    }
    const idCheck = await isPublicIdAvailable(finalPublicId, params.uid);
    if (!idCheck.available) {
      throw new Error('هذا الـ ID مستخدم بالفعل / This ID is already taken');
    }
  } else {
    finalPublicId = await generateUniquePublicId(params.uid);
  }

  const now = new Date().toISOString();
  const safeName = params.fullName.trim();
  if (safeName.length < 2) {
    throw new Error('يرجى كتابة الاسم الكامل (حرفين على الأقل)');
  }

  const nextUser: UserAccount = cleanObj<UserAccount>({
    ...(params.existingUser || {}),
    uid: params.uid,
    email: params.email,
    phone: params.phone ?? params.existingUser?.phone ?? '',
    fullName: safeName,
    username: normUsername,
    publicId: finalPublicId,
    onboardingCompleted: true,
    role: params.role,
    status: params.existingUser?.status || 'active',
    avatarUrl: params.avatarUrl || params.existingUser?.avatarUrl || '',
    coverUrl: params.coverUrl ?? params.existingUser?.coverUrl ?? '',
    mediaStyle: params.existingUser?.mediaStyle,
    termsAccepted: true,
    createdAt: params.existingUser?.createdAt || now,
    updatedAt: now,
  });

  try {
    const batch = writeBatch(db);
    if (params.existingUser) {
      batch.update(
        doc(db, 'users', params.uid),
        cleanObj({
          fullName: nextUser.fullName,
          phone: nextUser.phone,
          username: nextUser.username,
          publicId: nextUser.publicId,
          onboardingCompleted: true,
          role: nextUser.role,
          avatarUrl: nextUser.avatarUrl,
          coverUrl: nextUser.coverUrl,
          updatedAt: now,
        })
      );
    } else {
      batch.set(doc(db, 'users', params.uid), nextUser);
    }

    if (
      params.existingUser?.username &&
      params.existingUser.username !== normUsername
    ) {
      batch.delete(doc(db, 'usernames', params.existingUser.username));
    }
    batch.set(doc(db, 'usernames', normUsername), {
      uid: params.uid,
      username: normUsername,
      createdAt: now,
    });

    if (
      params.existingUser?.publicId &&
      params.existingUser.publicId !== finalPublicId
    ) {
      batch.delete(doc(db, 'public_ids', params.existingUser.publicId));
    }
    batch.set(doc(db, 'public_ids', finalPublicId), {
      uid: params.uid,
      publicId: finalPublicId,
      createdAt: now,
    });

    const photogRef = doc(db, 'photographers', params.uid);
    const photogSnap = await getDoc(photogRef).catch(() => null);
    if (params.role === 'photographer') {
      if (photogSnap && photogSnap.exists()) {
        batch.update(
          photogRef,
          cleanObj({
            displayName: nextUser.fullName,
            handle: normUsername,
            username: normUsername,
            publicId: finalPublicId,
            avatarUrl: nextUser.avatarUrl,
            coverUrl: nextUser.coverUrl,
            updatedAt: now,
          })
        );
      } else {
        const photogDoc: PhotographerProfile = cleanObj<PhotographerProfile>({
          uid: params.uid,
          displayName: nextUser.fullName,
          handle: normUsername,
          username: normUsername,
          publicId: finalPublicId,
          avatarUrl: nextUser.avatarUrl || GENERATED_ASSETS.avatarLead,
          coverUrl: nextUser.coverUrl || GENERATED_ASSETS.heroStudio,
          bio: '',
          specialties: ['تصوير الأعراس'],
          city: 'القاهرة',
          workAreas: ['القاهرة'],
          startingPrice: 1500,
          currency: 'EGP',
          rating: 0,
          reviewsCount: 0,
          profileRatingsCount: 0,
          followersCount: 0,
          currentPackageId: params.fallbackPackageId || 'pkg_free',
          activeBatchId: '',
          subscriptionEndsAt: '',
          galleryCount: 0,
          videosCount: 0,
          postsCount: 0,
          storageUsedMb: 0,
          isActive: true,
          isFeatured: false,
          showPhone: false,
          businessPhone: '',
          instagramUrl: '',
          websiteUrl: '',
          createdAt: now,
          updatedAt: now,
        });
        batch.set(photogRef, photogDoc);
        if (nextUser.phone?.trim()) {
          batch.set(doc(db, 'photographer_private', params.uid), {
            uid: params.uid,
            privatePhone: nextUser.phone.trim().slice(0, 32),
            updatedAt: now,
          });
        }
      }
    }

    const linkedIds = attachMediaAssetLinksToBatch(batch, {
      assetIds: [params.avatarAssetId, params.coverAssetId],
      linkedCollection: 'users',
      linkedRecordId: params.uid,
      now,
    });

    try {
      await batch.commit();
    } catch (commitError) {
      return await handleRecordLinkFailure(
        commitError,
        linkedIds,
        'users',
        OperationType.WRITE,
        `users/${params.uid}`
      );
    }
    return nextUser;
  } catch (error) {
    if (error instanceof MediaUploadError) throw error;
    handleFirestoreError(error, OperationType.WRITE, `users/${params.uid}`);
  }
}

export async function ensureAdminPhotographerProfile(params: {
  uid: string;
  userProfile?: UserAccount | null;
  displayName?: string;
  avatarUrl?: string;
  fallbackPackageId?: string;
}): Promise<PhotographerProfile> {
  const ref = doc(db, 'photographers', params.uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data() as PhotographerProfile;
    }
    const now = new Date().toISOString();
    const safeName =
      (params.userProfile?.fullName || params.displayName || 'إدارة LINSORA').trim();
    const newProfile: PhotographerProfile = cleanObj<PhotographerProfile>({
      uid: params.uid,
      displayName: safeName.length >= 2 ? safeName : `${safeName}_admin`,
      handle: params.userProfile?.username || undefined,
      username: params.userProfile?.username || undefined,
      publicId: params.userProfile?.publicId || undefined,
      avatarUrl:
        params.userProfile?.avatarUrl || params.avatarUrl || GENERATED_ASSETS.avatarLead,
      coverUrl: params.userProfile?.coverUrl || GENERATED_ASSETS.heroStudio,
      mediaStyle: params.userProfile?.mediaStyle,
      bio: '',
      specialties: ['تصوير الأعراس', 'الأزياء والبورتريه'],
      city: 'القاهرة',
      workAreas: ['القاهرة'],
      startingPrice: 1500,
      currency: 'EGP',
      rating: 5,
      reviewsCount: 0,
      profileRatingsCount: 0,
      followersCount: 0,
      currentPackageId: 'pkg_vip',
      activeBatchId: '',
      subscriptionEndsAt: '',
      galleryCount: 0,
      videosCount: 0,
      postsCount: 0,
      storageUsedMb: 0,
      isActive: true,
      isFeatured: true,
      nameNeonGlow: true,
      neonColor: '#F59E0B',
      showPhone: false,
      businessPhone: params.userProfile?.phone || '',
      instagramUrl: '',
      websiteUrl: '',
      createdAt: now,
      updatedAt: now,
    });
    await setDoc(ref, newProfile);
    return newProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `photographers/${params.uid}`);
  }
}

export async function ensureCreatorPhotographerProfile(params: {
  uid: string;
  userProfile?: UserAccount | null;
  displayName?: string;
  avatarUrl?: string;
}): Promise<PhotographerProfile> {
  const ref = doc(db, 'photographers', params.uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data() as PhotographerProfile;
    }
    const now = new Date().toISOString();
    const safeName =
      (params.userProfile?.fullName || params.displayName || 'مصور في LINSORA').trim();
    const newProfile: PhotographerProfile = cleanObj<PhotographerProfile>({
      uid: params.uid,
      displayName: safeName.length >= 2 ? safeName : `${safeName}_creator`,
      handle: params.userProfile?.username || undefined,
      username: params.userProfile?.username || undefined,
      publicId: params.userProfile?.publicId || undefined,
      avatarUrl:
        params.userProfile?.avatarUrl || params.avatarUrl || GENERATED_ASSETS.avatarLead,
      coverUrl: params.userProfile?.coverUrl || GENERATED_ASSETS.heroStudio,
      mediaStyle: params.userProfile?.mediaStyle,
      bio: '',
      specialties: ['تصوير الأعراس'],
      city: 'القاهرة',
      workAreas: ['القاهرة'],
      startingPrice: 1500,
      currency: 'EGP',
      rating: 0,
      reviewsCount: 0,
      profileRatingsCount: 0,
      followersCount: 0,
      completedBookingsCount: 0,
      currentPackageId: 'pkg_free',
      activeBatchId: '',
      subscriptionEndsAt: '',
      galleryCount: 0,
      videosCount: 0,
      postsCount: 0,
      storageUsedMb: 0,
      isActive: true,
      isFeatured: false,
      showPhone: false,
      businessPhone: '',
      instagramUrl: '',
      websiteUrl: '',
      createdAt: now,
      updatedAt: now,
    });
    await setDoc(ref, newProfile);
    return newProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `photographers/${params.uid}`);
  }
}

async function cascadeProfileToContent(params: {
  uid: string;
  authorDisplayName?: string;
  displayName?: string;
  avatarUrl?: string;
  publishMediaUrl?: string;
  publishCaption?: string;
  currentPostsCount?: number;
}) {
  const now = new Date().toISOString();
  try {
    const batch = writeBatch(db);
    let ops = 0;

    if (params.displayName !== undefined || params.avatarUrl !== undefined) {
      const [postsSnap, vidsSnap] = await Promise.all([
        getDocs(query(collection(db, 'posts'), where('photographerId', '==', params.uid), limit(40))).catch(() => null),
        getDocs(query(collection(db, 'videos'), where('photographerId', '==', params.uid), limit(40))).catch(() => null),
      ]);

      postsSnap?.docs.forEach((d) => {
        const patch = cleanObj({
          photographerName: params.displayName,
          photographerAvatar: params.avatarUrl,
          updatedAt: now,
        });
        if (Object.keys(patch).length > 1) {
          batch.update(d.ref, patch);
          ops++;
        }
      });

      vidsSnap?.docs.forEach((d) => {
        const patch = cleanObj({
          photographerName: params.displayName,
          photographerAvatar: params.avatarUrl,
        });
        if (Object.keys(patch).length > 0) {
          batch.update(d.ref, patch);
          ops++;
        }
      });
    }

    if (ops > 0) {
      await batch.commit();
    }
  } catch {
    // Non-fatal cascade
  }
}

export async function updateUserProfile(
  uid: string,
  updates: Partial<
    Pick<
      UserAccount,
      'fullName' | 'phone' | 'avatarUrl' | 'coverUrl' | 'mediaStyle' | 'username' | 'publicId'
    >
  >,
  opts?: {
    previousUser?: UserAccount | null;
    publishProfileUpdate?: boolean;
    currentPostsCount?: number;
    avatarAssetId?: string;
    coverAssetId?: string;
  }
): Promise<{ username?: string; publicId?: string }> {
  const now = new Date().toISOString();
  const payloadUpdates: Record<string, unknown> = { ...cleanObj(updates) };

  let nextUsername = updates.username ? normalizeUsername(updates.username) : undefined;
  let nextPublicId = updates.publicId ? normalizePublicId(updates.publicId) : undefined;

  if (nextUsername !== undefined) {
    if (!isValidUsernameFormat(nextUsername)) {
      throw new Error('اسم المستخدم يجب أن يكون 3-32 حرفاً إنجليزياً صغيراً أو أرقاماً أو _');
    }
    const check = await isUsernameAvailable(nextUsername, uid);
    if (!check.available) {
      throw new Error('اسم المستخدم هذا مستخدم بالفعل / Username is already taken');
    }
    payloadUpdates.username = nextUsername;
  }

  if (nextPublicId !== undefined) {
    if (!isValidPublicIdFormat(nextPublicId)) {
      throw new Error('الـ ID يجب أن يكون 4-32 حرفاً أو رقماً أو - أو _');
    }
    const check = await isPublicIdAvailable(nextPublicId, uid);
    if (!check.available) {
      throw new Error('هذا الـ ID مستخدم بالفعل / Public ID is already taken');
    }
    payloadUpdates.publicId = nextPublicId;
  }

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', uid), {
      ...payloadUpdates,
      updatedAt: now,
    });

    if (nextUsername) {
      if (opts?.previousUser?.username && opts.previousUser.username !== nextUsername) {
        batch.delete(doc(db, 'usernames', opts.previousUser.username));
      }
      batch.set(doc(db, 'usernames', nextUsername), {
        uid,
        username: nextUsername,
        createdAt: now,
      });
    }

    if (nextPublicId) {
      if (opts?.previousUser?.publicId && opts.previousUser.publicId !== nextPublicId) {
        batch.delete(doc(db, 'public_ids', opts.previousUser.publicId));
      }
      batch.set(doc(db, 'public_ids', nextPublicId), {
        uid,
        publicId: nextPublicId,
        createdAt: now,
      });
    }

    const photogRef = doc(db, 'photographers', uid);
    const photogSnap = await getDoc(photogRef).catch(() => null);
    let photogData: PhotographerProfile | null = null;
    if (photogSnap && photogSnap.exists()) {
      photogData = photogSnap.data() as PhotographerProfile;
      const photogSync = cleanObj({
        displayName: updates.fullName,
        handle: nextUsername,
        username: nextUsername,
        publicId: nextPublicId,
        avatarUrl: updates.avatarUrl,
        coverUrl: updates.coverUrl,
        mediaStyle: updates.mediaStyle,
      });
      if (Object.keys(photogSync).length > 0) {
        batch.update(photogRef, {
          ...photogSync,
          updatedAt: now,
        });
      }
    }

    const linkedIds = attachMediaAssetLinksToBatch(batch, {
      assetIds: [opts?.avatarAssetId, opts?.coverAssetId],
      linkedCollection: 'users',
      linkedRecordId: uid,
      now,
    });

    try {
      await batch.commit();
    } catch (commitError) {
      return await handleRecordLinkFailure(
        commitError,
        linkedIds,
        'users',
        OperationType.UPDATE,
        `users/${uid}`
      );
    }

    const effectiveName = updates.fullName || opts?.previousUser?.fullName || photogData?.displayName;
    const effectiveAvatar = updates.avatarUrl || opts?.previousUser?.avatarUrl || photogData?.avatarUrl;
    const avatarChanged =
      Boolean(updates.avatarUrl) && updates.avatarUrl !== opts?.previousUser?.avatarUrl;
    const coverChanged =
      Boolean(updates.coverUrl) && updates.coverUrl !== opts?.previousUser?.coverUrl;
    const shouldPublish =
      opts?.publishProfileUpdate !== false &&
      Boolean(photogData || opts?.previousUser?.role === 'photographer') &&
      (avatarChanged || coverChanged);

    await cascadeProfileToContent({
      uid,
      authorDisplayName: effectiveName,
      displayName: updates.fullName ? effectiveName : undefined,
      avatarUrl: updates.avatarUrl ? effectiveAvatar : undefined,
      publishMediaUrl: shouldPublish
        ? avatarChanged
          ? updates.avatarUrl
          : updates.coverUrl
        : undefined,
      publishCaption: avatarChanged
        ? `قام ${effectiveName || 'المصور'} بتحديث صورته الشخصية`
        : coverChanged
        ? `قام ${effectiveName || 'المصور'} بتحديث صورة الغلاف`
        : undefined,
      currentPostsCount: opts?.currentPostsCount ?? photogData?.postsCount ?? 0,
    });

    return { username: nextUsername, publicId: nextPublicId };
  } catch (error) {
    if (error instanceof MediaUploadError) throw error;
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function updatePhotographerProfile(
  uid: string,
  updates: Partial<PhotographerProfile>,
  opts?: {
    previousProfile?: PhotographerProfile | null;
    previousUser?: UserAccount | null;
    publishProfileUpdate?: boolean;
    avatarAssetId?: string;
    coverAssetId?: string;
  }
): Promise<void> {
  const sanitizedUpdates: Partial<PhotographerProfile> = { ...updates };
  if (typeof sanitizedUpdates.city === 'string') {
    const matched = tryMatchEgyptGovernorate(sanitizedUpdates.city);
    if (!matched) {
      throw new Error('يرجى اختيار محافظة مصرية صالحة فقط / Only Egyptian governorates are supported');
    }
    sanitizedUpdates.city = matched.ar;
  }
  if (Array.isArray(sanitizedUpdates.workAreas)) {
    sanitizedUpdates.workAreas = filterEgyptGovernorates(
      sanitizedUpdates.workAreas,
      sanitizedUpdates.city || 'القاهرة'
    );
  }

  let nextUsername: string | undefined;
  let nextPublicId: string | undefined;

  if (typeof sanitizedUpdates.username === 'string' && sanitizedUpdates.username.trim()) {
    nextUsername = normalizeUsername(sanitizedUpdates.username);
    if (!isValidUsernameFormat(nextUsername)) {
      throw new Error('اسم المستخدم يجب أن يكون 3-32 حرفاً إنجليزياً صغيراً أو أرقاماً أو _');
    }
    const check = await isUsernameAvailable(nextUsername, uid);
    if (!check.available) {
      throw new Error('اسم المستخدم هذا مستخدم بالفعل / Username is already taken');
    }
    sanitizedUpdates.username = nextUsername;
    sanitizedUpdates.handle = nextUsername;
  }

  if (typeof sanitizedUpdates.publicId === 'string' && sanitizedUpdates.publicId.trim()) {
    nextPublicId = normalizePublicId(sanitizedUpdates.publicId);
    if (!isValidPublicIdFormat(nextPublicId)) {
      throw new Error('الـ ID يجب أن يكون 4-32 حرفاً أو رقماً أو - أو _');
    }
    const check = await isPublicIdAvailable(nextPublicId, uid);
    if (!check.available) {
      throw new Error('هذا الـ ID مستخدم بالفعل / Public ID is already taken');
    }
    sanitizedUpdates.publicId = nextPublicId;
  }

  const now = new Date().toISOString();
  const effectiveShowPhone =
    'showPhone' in sanitizedUpdates
      ? Boolean(sanitizedUpdates.showPhone)
      : Boolean(opts?.previousProfile?.showPhone);
  const rawBusinessPhone =
    typeof sanitizedUpdates.businessPhone === 'string'
      ? sanitizedUpdates.businessPhone.trim().slice(0, 32)
      : (opts?.previousProfile?.businessPhone || '').trim().slice(0, 32);

  const shouldIsolatePhone =
    'businessPhone' in sanitizedUpdates || 'showPhone' in sanitizedUpdates;
  if (shouldIsolatePhone) {
    // Keep private phone hidden from public photographers/{uid} unless showPhone is enabled
    sanitizedUpdates.businessPhone = effectiveShowPhone ? rawBusinessPhone : '';
  }

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'photographers', uid), {
      ...cleanObj(sanitizedUpdates),
      updatedAt: now,
    });

    if (shouldIsolatePhone && rawBusinessPhone) {
      batch.set(
        doc(db, 'photographer_private', uid),
        {
          uid,
          privatePhone: rawBusinessPhone,
          updatedAt: now,
        },
        { merge: true }
      );
    }

    const userSync = cleanObj({
      fullName: sanitizedUpdates.displayName,
      username: nextUsername,
      publicId: nextPublicId,
      avatarUrl: sanitizedUpdates.avatarUrl,
      coverUrl: sanitizedUpdates.coverUrl,
      mediaStyle: sanitizedUpdates.mediaStyle,
    });
    if (Object.keys(userSync).length > 0) {
      const userRef = doc(db, 'users', uid);
      const userSnap = await getDoc(userRef).catch(() => null);
      if (userSnap?.exists()) {
        batch.update(userRef, {
          ...userSync,
          updatedAt: now,
        });
      }
    }

    const oldUsername = opts?.previousProfile?.username || opts?.previousUser?.username;
    if (nextUsername) {
      if (oldUsername && oldUsername !== nextUsername) {
        batch.delete(doc(db, 'usernames', oldUsername));
      }
      batch.set(doc(db, 'usernames', nextUsername), {
        uid,
        username: nextUsername,
        createdAt: now,
      });
    }

    const oldPublicId = opts?.previousProfile?.publicId || opts?.previousUser?.publicId;
    if (nextPublicId) {
      if (oldPublicId && oldPublicId !== nextPublicId) {
        batch.delete(doc(db, 'public_ids', oldPublicId));
      }
      batch.set(doc(db, 'public_ids', nextPublicId), {
        uid,
        publicId: nextPublicId,
        createdAt: now,
      });
    }

    const linkedIds = attachMediaAssetLinksToBatch(batch, {
      assetIds: [opts?.avatarAssetId, opts?.coverAssetId],
      linkedCollection: 'photographers',
      linkedRecordId: uid,
      now,
    });

    try {
      await batch.commit();
    } catch (commitError) {
      return await handleRecordLinkFailure(
        commitError,
        linkedIds,
        'photographers',
        OperationType.UPDATE,
        `photographers/${uid}`
      );
    }

    const effectiveName = sanitizedUpdates.displayName || opts?.previousProfile?.displayName;
    const effectiveAvatar = sanitizedUpdates.avatarUrl || opts?.previousProfile?.avatarUrl;
    const avatarChanged =
      Boolean(sanitizedUpdates.avatarUrl) &&
      sanitizedUpdates.avatarUrl !== opts?.previousProfile?.avatarUrl;
    const coverChanged =
      Boolean(sanitizedUpdates.coverUrl) &&
      sanitizedUpdates.coverUrl !== opts?.previousProfile?.coverUrl;
    const shouldPublish =
      opts?.publishProfileUpdate !== false && (avatarChanged || coverChanged);

    await cascadeProfileToContent({
      uid,
      authorDisplayName: effectiveName,
      displayName: sanitizedUpdates.displayName ? effectiveName : undefined,
      avatarUrl: sanitizedUpdates.avatarUrl ? effectiveAvatar : undefined,
      publishMediaUrl: shouldPublish
        ? avatarChanged
          ? sanitizedUpdates.avatarUrl
          : sanitizedUpdates.coverUrl
        : undefined,
      publishCaption: avatarChanged
        ? `قام ${effectiveName || 'المصور'} بتحديث صورته الشخصية`
        : coverChanged
        ? `قام ${effectiveName || 'المصور'} بتحديث صورة الغلاف`
        : undefined,
      currentPostsCount: opts?.previousProfile?.postsCount ?? 0,
    });
  } catch (error) {
    if (error instanceof MediaUploadError) throw error;
    handleFirestoreError(error, OperationType.UPDATE, `photographers/${uid}`);
  }
}

export async function hasUserFollowedPhotographer(
  photographerId: string,
  followerUid: string
): Promise<boolean> {
  try {
    const snap = await getDoc(doc(db, 'photographers', photographerId, 'followers', followerUid));
    return snap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `photographers/${photographerId}/followers/${followerUid}`);
  }
}

export async function togglePhotographerFollow(
  photographer: PhotographerProfile,
  followerUid: string,
  currentlyFollowed: boolean
): Promise<boolean> {
  const now = new Date().toISOString();
  const followRef = doc(db, 'photographers', photographer.uid, 'followers', followerUid);
  const photogRef = doc(db, 'photographers', photographer.uid);
  try {
    return await runTransaction(db, async (tx) => {
      const [photogSnap, followSnap] = await Promise.all([tx.get(photogRef), tx.get(followRef)]);
      const liveFollowers = photogSnap.exists()
        ? Number((photogSnap.data() as PhotographerProfile).followersCount || 0)
        : Number(photographer.followersCount || 0);
      const isCurrentlyFollowed = followSnap.exists();
      if (isCurrentlyFollowed) {
        tx.delete(followRef);
        tx.update(photogRef, {
          followersCount: Math.max(0, liveFollowers - 1),
          updatedAt: now,
        });
        return false;
      }
      tx.set(followRef, { uid: followerUid, createdAt: now });
      tx.update(photogRef, {
        followersCount: liveFollowers + 1,
        updatedAt: now,
      });
      return true;
    });
  } catch (error) {
    if (currentlyFollowed && error instanceof Error && error.message.includes('NOT_FOUND')) {
      return false;
    }
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `photographers/${photographer.uid}/followers/${followerUid}`
    );
  }
}

// --- Portfolio Gallery Items ---

export async function fetchPhotographerPortfolio(photographerId: string): Promise<PortfolioItem[]> {
  try {
    const q = query(
      collection(db, 'portfolio_items'),
      where('photographerId', '==', photographerId),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as PortfolioItem)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'portfolio_items');
  }
}

export async function addPortfolioItem(
  item: Omit<PortfolioItem, 'id' | 'createdAt' | 'isHidden'>,
  _currentCounts: { galleryCount: number; storageUsedMb: number },
  authorMeta?: {
    displayName: string;
    avatarUrl?: string;
    currentPostsCount?: number;
    syncToFeed?: boolean;
    mediaAssetId?: string;
    adminVaultToken?: string | null;
  }
): Promise<PortfolioItem> {
  const path = '/api/studio/portfolio';
  const headers = authorMeta?.adminVaultToken
    ? await getAdminAuthHeaders(authorMeta.adminVaultToken)
    : await getAuthHeaders();
  const data = await apiFetchJson<{ item: PortfolioItem }>(path, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      albumTitle: item.albumTitle.trim().slice(0, 100) || 'ألبوم عام',
      title: item.title.trim().slice(0, 140) || 'عمل جديد',
      imageUrl: item.imageUrl.trim(),
      ...(item.cameraInfo?.trim() ? { cameraInfo: item.cameraInfo.trim().slice(0, 120) } : {}),
      sizeMb: Math.min(50, Math.max(0.01, Number((item.sizeMb || 1).toFixed(2)))),
      visibility: item.visibility || 'PUBLIC',
      syncToFeed: authorMeta?.syncToFeed !== false,
      ...(authorMeta?.mediaAssetId ? { mediaAssetId: authorMeta.mediaAssetId } : {}),
    }),
  });
  return data.item;
}

async function destroyMediaAndCollectAssetRefs(params: {
  ownerUid: string;
  candidates: Array<{ url?: string | null; resourceType: 'image' | 'video' }>;
  ignoreCollection: MediaLinkedCollection;
  ignoreRecordId: string;
}): Promise<{ assetRefsToDelete: Array<ReturnType<typeof doc>> }> {
  const seenUrls = new Set<string>();
  const uniqueCandidates: Array<{ url: string; resourceType: 'image' | 'video' }> = [];
  for (const c of params.candidates) {
    const cleanUrl = (c.url || '').trim();
    if (!cleanUrl || !isOurCloudinaryUrl(cleanUrl) || seenUrls.has(cleanUrl)) continue;
    seenUrls.add(cleanUrl);
    uniqueCandidates.push({ url: cleanUrl, resourceType: c.resourceType });
  }

  const destroyedUrls = new Set<string>();
  for (const cand of uniqueCandidates) {
    try {
      await destroyCloudinaryAsset({
        secureUrl: cand.url,
        resourceType: cand.resourceType,
        ignoreCollection: params.ignoreCollection,
        ignoreRecordId: params.ignoreRecordId,
      });
      destroyedUrls.add(cand.url);
    } catch (err) {
      if (err instanceof ApiResponseError && err.code === 'MEDIA_ASSET_IN_USE') {
        // Still referenced by another live record (e.g., feed post/repost/avatar): preserve asset & metadata
        continue;
      }
      throw err;
    }
  }

  const assetRefsToDelete: Array<ReturnType<typeof doc>> = [];
  if (destroyedUrls.size === 0) {
    return { assetRefsToDelete };
  }

  try {
    const isOwnerCaller = auth.currentUser?.uid === params.ownerUid;
    if (isOwnerCaller) {
      const snap = await getDocs(
        query(collection(db, 'media_assets'), where('ownerUid', '==', params.ownerUid), limit(150))
      );
      for (const d of snap.docs) {
        const asset = d.data() as MediaAsset;
        if (destroyedUrls.has((asset.secureUrl || '').trim())) {
          assetRefsToDelete.push(d.ref);
        }
      }
    } else {
      const purposes =
        params.ignoreCollection === 'videos'
          ? ['video', 'general']
          : params.ignoreCollection === 'posts'
          ? ['post', 'portfolio', 'general']
          : ['portfolio', 'general'];
      const snaps = await Promise.all(
        purposes.map((purpose) =>
          getDocs(query(collection(db, 'media_assets'), where('purpose', '==', purpose), limit(150))).catch(
            () => null
          )
        )
      );
      const seenDocIds = new Set<string>();
      for (const snap of snaps) {
        if (!snap) continue;
        for (const d of snap.docs) {
          if (seenDocIds.has(d.id)) continue;
          const asset = d.data() as MediaAsset;
          if (
            asset.ownerUid === params.ownerUid &&
            destroyedUrls.has((asset.secureUrl || '').trim())
          ) {
            seenDocIds.add(d.id);
            assetRefsToDelete.push(d.ref);
          }
        }
      }
    }
  } catch {
    // Non-fatal: Cloudinary is already destroyed; continue committing parent record & counter cleanup
  }

  return { assetRefsToDelete };
}

export async function deletePortfolioItem(
  item: PortfolioItem,
  adminVaultToken?: string | null
): Promise<void> {
  const path = `/api/studio/portfolio/${encodeURIComponent(item.id)}`;
  const headers = adminVaultToken
    ? await getAdminAuthHeaders(adminVaultToken)
    : await getAuthHeaders();
  await apiFetchJson<{ deleted: boolean }>(path, {
    method: 'DELETE',
    headers,
  });
}

// --- Multi-Image Posts, Likes, Comments & Replies ---

export async function fetchPosts(maxCount = 40): Promise<Post[]> {
  try {
    const q = query(collection(db, 'posts'), orderBy('createdAt', 'desc'), limit(maxCount));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as Post);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'posts');
  }
}

export async function createPost(params: {
  photographerId: string;
  photographerName: string;
  photographerAvatar?: string;
  caption: string;
  hashtags: string[];
  mediaUrls: string[];
  mediaAssetIds?: string[];
  currentPostsCount: number;
  adminVaultToken?: string | null;
}): Promise<Post> {
  const path = '/api/studio/posts';
  const headers = params.adminVaultToken
    ? await getAdminAuthHeaders(params.adminVaultToken)
    : await getAuthHeaders();
  const data = await apiFetchJson<{ post: Post }>(path, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      caption: params.caption,
      hashtags: params.hashtags.slice(0, 15),
      mediaUrls: params.mediaUrls.slice(0, 10),
      ...(params.mediaAssetIds?.length ? { mediaAssetIds: params.mediaAssetIds.slice(0, 10) } : {}),
    }),
  });
  return data.post;
}

export async function deleteOwnPost(postId: string): Promise<void> {
  const path = `/api/studio/posts/${encodeURIComponent(postId)}`;
  const headers = await getAuthHeaders();
  await apiFetchJson<{ deleted: boolean }>(path, {
    method: 'DELETE',
    headers,
  });
}

export async function hasUserLikedPost(postId: string, uid: string): Promise<boolean> {
  try {
    const snap = await getDoc(doc(db, 'posts', postId, 'likes', uid));
    return snap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `posts/${postId}/likes/${uid}`);
  }
}

export async function togglePostLike(
  post: Post,
  uid: string,
  actorName: string,
  _currentlyLiked: boolean
): Promise<boolean> {
  const now = new Date().toISOString();
  const likeRef = doc(db, 'posts', post.id, 'likes', uid);
  const postRef = doc(db, 'posts', post.id);
  try {
    return await runTransaction(db, async (tx) => {
      const [postSnap, likeSnap] = await Promise.all([tx.get(postRef), tx.get(likeRef)]);
      const liveLikes = postSnap.exists()
        ? Number((postSnap.data() as Post).likesCount || 0)
        : Number(post.likesCount || 0);
      if (likeSnap.exists()) {
        tx.delete(likeRef);
        tx.update(postRef, {
          likesCount: Math.max(0, liveLikes - 1),
          updatedAt: now,
        });
        return false;
      }
      tx.set(likeRef, { uid, createdAt: now });
      tx.update(postRef, {
        likesCount: liveLikes + 1,
        updatedAt: now,
      });
      if (post.photographerId !== uid) {
        const notifId = makeSafeId('notif');
        const notif: AppNotification = {
          id: notifId,
          recipientId: post.photographerId,
          type: 'like',
          titleAr: 'إعجاب جديد بمنشورك',
          titleEn: 'New like on your post',
          bodyAr: `أعجب ${actorName} بمنشورك`,
          bodyEn: `${actorName} liked your post`,
          linkView: 'posts',
          linkTargetId: post.id,
          isRead: false,
          createdAt: now,
        };
        tx.set(doc(db, 'notifications', notifId), notif);
      }
      return true;
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `posts/${post.id}/likes/${uid}`);
  }
}

export async function fetchPostComments(postId: string): Promise<PostComment[]> {
  try {
    const q = query(
      collection(db, 'posts', postId, 'comments'),
      orderBy('createdAt', 'asc'),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as PostComment);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `posts/${postId}/comments`);
  }
}

export async function addPostComment(params: {
  post: Post;
  authorId: string;
  authorName: string;
  authorAvatar?: string;
  text: string;
  parentCommentId?: string | null;
  parentAuthorId?: string;
}): Promise<PostComment> {
  const id = makeSafeId('cmt');
  const now = new Date().toISOString();
  const comment: PostComment = {
    id,
    postId: params.post.id,
    authorId: params.authorId,
    authorName: params.authorName,
    authorAvatar: params.authorAvatar || '',
    parentCommentId: params.parentCommentId || null,
    text: params.text,
    createdAt: now,
  };
  try {
    const postRef = doc(db, 'posts', params.post.id);
    const commentRef = doc(db, 'posts', params.post.id, 'comments', id);
    await runTransaction(db, async (tx) => {
      const postSnap = await tx.get(postRef);
      const liveCommentsCount = postSnap.exists()
        ? Number((postSnap.data() as Post).commentsCount || 0)
        : Number(params.post.commentsCount || 0);

      tx.set(commentRef, comment);
      tx.update(postRef, {
        commentsCount: liveCommentsCount + 1,
        lastCommentId: id,
        updatedAt: now,
      });

      const recipient = params.parentCommentId && params.parentAuthorId
        ? params.parentAuthorId
        : params.post.photographerId;

      if (recipient && recipient !== params.authorId) {
        const notifId = makeSafeId('notif');
        const isReply = Boolean(params.parentCommentId);
        const notif: AppNotification = {
          id: notifId,
          recipientId: recipient,
          type: isReply ? 'reply' : 'comment',
          titleAr: isReply ? 'رد جديد على تعليقك' : 'تعليق جديد على منشورك',
          titleEn: isReply ? 'New reply to your comment' : 'New comment on your post',
          bodyAr: `${params.authorName}: ${params.text.slice(0, 80)}`,
          bodyEn: `${params.authorName}: ${params.text.slice(0, 80)}`,
          linkView: 'posts',
          linkTargetId: params.post.id,
          isRead: false,
          createdAt: now,
        };
        tx.set(doc(db, 'notifications', notifId), notif);
      }
    });

    return comment;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `posts/${params.post.id}/comments/${id}`);
  }
}

export async function repostPost(params: {
  originalPost: Post;
  actorUid: string;
  actorName: string;
  actorAvatar?: string;
  caption?: string;
  currentPostsCount?: number;
  adminVaultToken?: string | null;
}): Promise<Post> {
  const path = '/api/studio/posts/repost';
  const headers = params.adminVaultToken
    ? await getAdminAuthHeaders(params.adminVaultToken)
    : await getAuthHeaders();
  const data = await apiFetchJson<{ post: Post }>(path, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      originalPostId: params.originalPost.id,
      ...(params.caption?.trim() ? { caption: params.caption.trim() } : {}),
    }),
  });
  return data.post;
}

export async function hasUserSharedContent(
  contentType: 'post' | 'video' | 'portfolio_item',
  contentId: string,
  uid: string
): Promise<boolean> {
  const collectionName =
    contentType === 'post'
      ? 'posts'
      : contentType === 'video'
      ? 'videos'
      : 'portfolio_items';
  try {
    const snap = await getDoc(doc(db, collectionName, contentId, 'shares', uid));
    return snap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `${collectionName}/${contentId}/shares/${uid}`);
  }
}

export async function shareContentOnce(params: {
  contentType: 'post' | 'video' | 'portfolio_item';
  contentId: string;
  currentSharesCount: number;
  actorUid?: string | null;
}): Promise<{ incremented: boolean; sharesCount: number }> {
  const { contentType, contentId, currentSharesCount, actorUid } = params;
  if (!actorUid) {
    return { incremented: false, sharesCount: currentSharesCount };
  }
  const collectionName =
    contentType === 'post'
      ? 'posts'
      : contentType === 'video'
      ? 'videos'
      : 'portfolio_items';
  const shareRef = doc(db, collectionName, contentId, 'shares', actorUid);
  const parentRef = doc(db, collectionName, contentId);

  try {
    return await runTransaction(db, async (tx) => {
      const [parentSnap, shareSnap] = await Promise.all([tx.get(parentRef), tx.get(shareRef)]);
      const liveShares = parentSnap.exists()
        ? Number((parentSnap.data() as { sharesCount?: number }).sharesCount || 0)
        : Number(currentSharesCount || 0);
      if (shareSnap.exists()) {
        return { incremented: false, sharesCount: liveShares };
      }
      const now = new Date().toISOString();
      const nextShares = liveShares + 1;
      tx.set(shareRef, { uid: actorUid, createdAt: now });
      if (contentType === 'post') {
        tx.update(parentRef, { sharesCount: nextShares, updatedAt: now });
      } else {
        tx.update(parentRef, { sharesCount: nextShares });
      }
      return { incremented: true, sharesCount: nextShares };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `${collectionName}/${contentId}/shares/${actorUid}`);
  }
}

export async function incrementPostShare(post: Post, actorUid?: string | null): Promise<boolean> {
  const res = await shareContentOnce({
    contentType: 'post',
    contentId: post.id,
    currentSharesCount: post.sharesCount || 0,
    actorUid,
  });
  return res.incremented;
}

// --- Short Videos ---

export async function fetchVideos(maxCount = 40): Promise<ShortVideo[]> {
  try {
    const q = query(collection(db, 'videos'), orderBy('createdAt', 'desc'), limit(maxCount));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as ShortVideo);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'videos');
  }
}

export async function createShortVideo(
  params: Omit<ShortVideo, 'id' | 'likesCount' | 'sharesCount' | 'isHidden' | 'createdAt'>,
  _currentVideosCount: number,
  opts?: { videoAssetId?: string; posterAssetId?: string; adminVaultToken?: string | null }
): Promise<ShortVideo> {
  const yt = parseYouTubeUrl(params.videoUrl);
  if (!yt) {
    throw new Error('يرجى إدخال رابط فيديو يوتيوب صحيح');
  }
  const path = '/api/studio/videos';
  const headers = opts?.adminVaultToken
    ? await getAdminAuthHeaders(opts.adminVaultToken)
    : await getAuthHeaders();
  const data = await apiFetchJson<{ video: ShortVideo }>(path, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      title: params.title.trim().slice(0, 160) || 'فيديو يوتيوب جديد',
      description: params.description?.trim() || '',
      videoUrl: yt.canonicalWatchUrl,
      posterUrl: params.posterUrl?.trim() || yt.thumbnailUrl,
      ...(opts?.posterAssetId ? { posterAssetId: opts.posterAssetId } : {}),
      visibility: params.visibility || 'PUBLIC',
    }),
  });
  return data.video;
}

export async function deleteOwnVideo(videoId: string): Promise<void> {
  const path = `/api/studio/videos/${encodeURIComponent(videoId)}`;
  const headers = await getAuthHeaders();
  await apiFetchJson<{ deleted: boolean }>(path, {
    method: 'DELETE',
    headers,
  });
}

export async function toggleVideoLike(
  video: ShortVideo,
  uid: string,
  _currentlyLiked: boolean
): Promise<boolean> {
  const now = new Date().toISOString();
  const likeRef = doc(db, 'videos', video.id, 'likes', uid);
  const vidRef = doc(db, 'videos', video.id);
  try {
    return await runTransaction(db, async (tx) => {
      const [vidSnap, likeSnap] = await Promise.all([tx.get(vidRef), tx.get(likeRef)]);
      const liveLikes = vidSnap.exists()
        ? Number((vidSnap.data() as ShortVideo).likesCount || 0)
        : Number(video.likesCount || 0);
      if (likeSnap.exists()) {
        tx.delete(likeRef);
        tx.update(vidRef, { likesCount: Math.max(0, liveLikes - 1) });
        return false;
      }
      tx.set(likeRef, { uid, createdAt: now });
      tx.update(vidRef, { likesCount: liveLikes + 1 });
      return true;
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `videos/${video.id}/likes/${uid}`);
  }
}

export async function incrementVideoShare(video: ShortVideo, actorUid?: string | null): Promise<boolean> {
  const res = await shareContentOnce({
    contentType: 'video',
    contentId: video.id,
    currentSharesCount: video.sharesCount || 0,
    actorUid,
  });
  return res.incremented;
}

// --- Conversations & Direct Messaging ---

export function buildConversationId(uidA: string, uidB: string): string {
  return [uidA, uidB].sort().join('__');
}

export async function getOrCreateConversation(params: {
  clientId: string;
  clientName: string;
  clientAvatar?: string;
  photographerId: string;
  photographerName: string;
  photographerAvatar?: string;
}): Promise<string> {
  const convId = buildConversationId(params.clientId, params.photographerId);
  const ref = doc(db, 'conversations', convId);
  let exists = false;
  try {
    const snap = await getDoc(ref);
    exists = snap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `conversations/${convId}`);
  }

  if (!exists) {
    const now = new Date().toISOString();
    try {
      await setDoc(ref, {
        id: convId,
        participantIds: [params.clientId, params.photographerId],
        clientId: params.clientId,
        clientName: (params.clientName || 'Client').slice(0, 120),
        clientAvatar: (params.clientAvatar || '').slice(0, 1000),
        photographerId: params.photographerId,
        photographerName: (params.photographerName || 'Photographer').slice(0, 120),
        photographerAvatar: (params.photographerAvatar || '').slice(0, 1000),
        lastMessageText: '',
        lastMessageAt: now,
        lastSenderId: params.clientId,
        clientUnreadCount: 0,
        photographerUnreadCount: 0,
        createdAt: now,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `conversations/${convId}`);
    }
  }
  return convId;
}

export async function markConversationRead(
  conversation: Pick<Conversation, 'id' | 'clientId' | 'photographerId'>,
  viewerUid: string
): Promise<void> {
  try {
    const field =
      viewerUid === conversation.clientId ? 'clientUnreadCount' : 'photographerUnreadCount';
    await updateDoc(doc(db, 'conversations', conversation.id), {
      [field]: 0,
    });
  } catch {
    // Best-effort read receipt
  }
}

export async function sendChatMessage(params: {
  conversationId: string;
  senderId: string;
  senderName: string;
  recipientId: string;
  text: string;
  mediaUrl?: string;
  mediaType?: 'image' | 'video';
  mediaAssetId?: string;
}): Promise<void> {
  const msgId = makeSafeId('msg');
  const now = new Date().toISOString();
  const cleanText = params.text.trim();
  const previewText =
    cleanText ||
    (params.mediaType === 'video' ? '🎬 فيديو مرفق' : params.mediaType === 'image' ? '📷 صورة مرفقة' : '');

  try {
    const convRef = doc(db, 'conversations', params.conversationId);
    const convSnap = await getDoc(convRef).catch(() => null);
    const convData = convSnap?.exists() ? (convSnap.data() as Conversation) : null;

    const batch = writeBatch(db);
    batch.set(
      doc(db, 'conversations', params.conversationId, 'messages', msgId),
      cleanObj({
        id: msgId,
        senderId: params.senderId,
        text: cleanText,
        mediaUrl: params.mediaUrl || undefined,
        mediaType: params.mediaType || undefined,
        status: 'sent',
        createdAt: now,
      })
    );

    const unreadPatch: Record<string, unknown> = {};
    if (convData) {
      if (params.recipientId === convData.clientId) {
        unreadPatch.clientUnreadCount = (convData.clientUnreadCount || 0) + 1;
      } else {
        unreadPatch.photographerUnreadCount = (convData.photographerUnreadCount || 0) + 1;
      }
    }

    batch.update(convRef, {
      lastMessageText: previewText.slice(0, 480),
      lastMessageAt: now,
      lastSenderId: params.senderId,
      ...unreadPatch,
    });

    const linkedIds = attachMediaAssetLinksToBatch(batch, {
      assetIds: [params.mediaAssetId],
      linkedCollection: 'messages',
      linkedRecordId: `${params.conversationId}/${msgId}`,
      now,
    });

    try {
      await batch.commit();
    } catch (commitError) {
      await handleRecordLinkFailure(
        commitError,
        linkedIds,
        'messages',
        OperationType.CREATE,
        `conversations/${params.conversationId}/messages/${msgId}`
      );
    }

    // Best-effort closed-browser Web Push dispatch to recipient's registered devices
    void getAuthHeaders()
      .then((headers) =>
        fetch(buildApiUrl('/api/notifications/push-dispatch'), {
          method: 'POST',
          headers,
          body: JSON.stringify({
            recipientId: params.recipientId,
            type: 'message',
            titleAr: 'يوجد لديك رسالة جديدة',
            titleEn: 'You have a new message',
            bodyAr: `${params.senderName}: ${previewText.slice(0, 120)}`,
            bodyEn: `${params.senderName}: ${previewText.slice(0, 120)}`,
            linkView: 'chat',
            linkTargetId: params.conversationId,
          }),
        })
      )
      .catch(() => {});
  } catch (error) {
    if (error instanceof MediaUploadError) throw error;
    handleFirestoreError(error, OperationType.WRITE, `conversations/${params.conversationId}/messages`);
  }
}

export async function sendPrivateReplyMessage(params: {
  senderId: string;
  senderName: string;
  senderAvatar?: string;
  recipientId: string;
  recipientName: string;
  recipientAvatar?: string;
  itemTitle: string;
  messageText: string;
}): Promise<string> {
  const convId = await getOrCreateConversation({
    clientId: params.senderId,
    clientName: params.senderName,
    clientAvatar: params.senderAvatar,
    photographerId: params.recipientId,
    photographerName: params.recipientName,
    photographerAvatar: params.recipientAvatar,
  });
  const composed = `↩️ رد خاص على (${params.itemTitle.slice(0, 80)}):\n${params.messageText.trim()}`;
  await sendChatMessage({
    conversationId: convId,
    senderId: params.senderId,
    senderName: params.senderName,
    recipientId: params.recipientId,
    text: composed,
  });
  return convId;
}

export async function markNotificationRead(id: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'notifications', id), { isRead: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `notifications/${id}`);
  }
}

export async function markAllNotificationsRead(ids: string[]): Promise<void> {
  if (!ids.length) return;
  try {
    const batch = writeBatch(db);
    for (const id of ids.slice(0, 50)) {
      batch.update(doc(db, 'notifications', id), { isRead: true });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'notifications');
  }
}

export async function deleteNotification(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'notifications', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `notifications/${id}`);
  }
}

export async function deleteAllNotifications(ids: string[]): Promise<void> {
  if (!ids.length) return;
  try {
    for (let i = 0; i < ids.length; i += 45) {
      const batch = writeBatch(db);
      for (const id of ids.slice(i, i + 45)) {
        batch.delete(doc(db, 'notifications', id));
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'notifications');
  }
}

export async function notifyAdmins(
  adminUids: string[] | undefined,
  notifData: Omit<AppNotification, 'id' | 'recipientId' | 'isRead' | 'createdAt'>
): Promise<void> {
  const uniqueUids = Array.from(new Set((adminUids || []).filter(Boolean))).slice(0, 25);
  if (uniqueUids.length === 0) return;
  const now = new Date().toISOString();
  try {
    const batch = writeBatch(db);
    for (const uid of uniqueUids) {
      const id = makeSafeId('notif');
      const docData: AppNotification = cleanObj<AppNotification>({
        ...notifData,
        id,
        recipientId: uid,
        isRead: false,
        createdAt: now,
      });
      batch.set(doc(db, 'notifications', id), docData);
    }
    await batch.commit();
  } catch {
    // Non-fatal fan-out
  }
}

// --- Batch Subscriptions ---

export async function joinBatchAtomic(params: {
  batchItem: SubscriptionBatch;
  photographer: PhotographerProfile;
  paymentMethod?: string;
  paymentReference?: string;
}): Promise<BatchSubscription> {
  const subId = makeSafeId('sub');
  const now = new Date().toISOString();
  const subscription: BatchSubscription = cleanObj<BatchSubscription>({
    id: subId,
    photographerId: params.photographer.uid,
    photographerName: params.photographer.displayName,
    batchId: params.batchItem.id,
    packageId: params.batchItem.packageId,
    packageNameEn: params.batchItem.packageNameEn || params.batchItem.titleEn,
    pricePaid: params.batchItem.priceSnapshot,
    currency: params.batchItem.currencySnapshot,
    paymentMode: 'direct',
    paymentMethod: params.paymentMethod || undefined,
    paymentReference: params.paymentReference || undefined,
    status: 'active',
    benefitStartsAt: params.batchItem.benefitStartsAt,
    benefitEndsAt: params.batchItem.benefitEndsAt,
    featuresSnapshot: params.batchItem.featuresSnapshot,
    limitsSnapshot: params.batchItem.limitsSnapshot,
    joinedAt: now,
  });

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'subscriptions', subId), subscription);
    batch.update(doc(db, 'batches', params.batchItem.id), {
      subscribersCount: (params.batchItem.subscribersCount || 0) + 1,
      lastSubscriptionId: subId,
      updatedAt: now,
    });
    batch.update(doc(db, 'photographers', params.photographer.uid), {
      currentPackageId: params.batchItem.packageId,
      activeBatchId: params.batchItem.id,
      subscriptionEndsAt: params.batchItem.benefitEndsAt,
      updatedAt: now,
    });
    const notifId = makeSafeId('notif');
    const notif: AppNotification = {
      id: notifId,
      recipientId: params.photographer.uid,
      type: 'subscription',
      titleAr: 'تم تأكيد اشتراكك في الدفعة',
      titleEn: 'Batch Subscription Confirmed',
      bodyAr: `تم انضمامك إلى ${params.batchItem.titleAr}. تنتهي الاستفادة في ${params.batchItem.benefitEndsAt.slice(0, 10)}.`,
      bodyEn: `You joined ${params.batchItem.titleEn}. Ends ${params.batchItem.benefitEndsAt.slice(0, 10)}.`,
      linkView: 'studio',
      linkTargetId: params.batchItem.id,
      isRead: false,
      createdAt: now,
    };
    batch.set(doc(db, 'notifications', notifId), notif);
    await batch.commit();
    return subscription;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `subscriptions/${subId}`);
  }
}

export async function fetchPhotographerSubscriptions(photographerId: string): Promise<BatchSubscription[]> {
  try {
    const q = query(
      collection(db, 'subscriptions'),
      where('photographerId', '==', photographerId),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as BatchSubscription)
      .sort((a, b) => b.joinedAt.localeCompare(a.joinedAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'subscriptions');
  }
}

// --- Reviews & Reports ---

export async function fetchPhotographerReviews(photographerId: string): Promise<Review[]> {
  try {
    const q = query(
      collection(db, 'reviews'),
      where('photographerId', '==', photographerId),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as Review)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'reviews');
  }
}

export async function submitReview(params: {
  photographer: PhotographerProfile;
  clientId: string;
  clientName: string;
  booking: BookingRequest;
  rating: number;
  comment: string;
}): Promise<Review> {
  const headers = await getAuthHeaders();
  await apiFetchJson('/api/reviews/validate', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      photographerId: params.photographer.uid,
      bookingId: params.booking.id,
      rating: params.rating,
      comment: params.comment,
    }),
  });

  const id = `rev_${params.booking.id}`;
  const now = new Date().toISOString();
  const review: Review = {
    id,
    photographerId: params.photographer.uid,
    clientId: params.clientId,
    clientName: params.clientName,
    rating: params.rating,
    comment: params.comment,
    bookingId: params.booking.id,
    verifiedBooking: true,
    isDemoSeed: false,
    createdAt: now,
  };
  try {
    const [allBookingReviews, allProfileRatings] = await Promise.all([
      fetchPhotographerReviews(params.photographer.uid).catch(() => []),
      fetchProfileRatings(params.photographer.uid).catch(() => []),
    ]);

    const reviewsMap = new Map<string, number>();
    allBookingReviews.forEach((r) => reviewsMap.set(r.id, r.rating));
    reviewsMap.set(review.id, review.rating);

    const allScores = [
      ...Array.from(reviewsMap.values()),
      ...allProfileRatings.map((r) => r.rating),
    ];
    const computedRating =
      allScores.length > 0
        ? Number((allScores.reduce((sum, v) => sum + v, 0) / allScores.length).toFixed(2))
        : params.rating;
    const clampedAvg = Math.max(1, Math.min(5, computedRating));

    const reviewRef = doc(db, 'reviews', id);
    const photogRef = doc(db, 'photographers', params.photographer.uid);

    await runTransaction(db, async (tx) => {
      const photogSnap = await tx.get(photogRef);
      const livePhotog = photogSnap.exists()
        ? (photogSnap.data() as PhotographerProfile)
        : params.photographer;
      const liveReviewsCount = Number(livePhotog.reviewsCount || 0);
      const liveProfileRatingsCount = Number(livePhotog.profileRatingsCount || 0);

      tx.set(reviewRef, review);
      tx.update(photogRef, {
        rating: clampedAvg,
        reviewsCount: liveReviewsCount + 1,
        profileRatingsCount: liveProfileRatingsCount,
        lastReviewId: id,
        updatedAt: now,
      });

      if (params.photographer.uid !== params.clientId) {
        const notifId = makeSafeId('notif');
        const notif: AppNotification = {
          id: notifId,
          recipientId: params.photographer.uid,
          type: 'rating',
          titleAr: `تقييم حجز مؤكد جديد (${params.rating}/5 نجوم)`,
          titleEn: `New verified booking review (${params.rating}/5 stars)`,
          bodyAr: `${params.clientName}: ${params.comment || 'أضاف تقييماً بعد إتمام الحجز'}`,
          bodyEn: `${params.clientName}: ${params.comment || 'Submitted a verified booking review'}`,
          linkView: 'profile',
          linkTargetId: params.photographer.uid,
          isRead: false,
          createdAt: now,
        };
        tx.set(doc(db, 'notifications', notifId), notif);
      }
    });

    return review;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `reviews/${id}`);
  }
}

export async function fetchProfileRatings(photographerId: string): Promise<ProfileRating[]> {
  try {
    const q = query(
      collection(db, 'profile_ratings'),
      where('photographerId', '==', photographerId),
      limit(60)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as ProfileRating)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'profile_ratings');
  }
}

export async function submitProfileRating(params: {
  photographer: PhotographerProfile;
  raterId: string;
  raterName: string;
  raterAvatar?: string;
  rating: number;
  comment?: string;
}): Promise<{
  ratingDoc: ProfileRating;
  averageRating: number;
  profileRatingsCount: number;
  reviewsCount: number;
}> {
  const id = `${params.photographer.uid}__${params.raterId}`;
  const now = new Date().toISOString();
  const clamped = Math.max(1, Math.min(5, Math.round(params.rating)));
  const ref = doc(db, 'profile_ratings', id);
  const photogRef = doc(db, 'photographers', params.photographer.uid);

  try {
    const [allProfileRatings, allBookingReviews] = await Promise.all([
      fetchProfileRatings(params.photographer.uid).catch(() => []),
      fetchPhotographerReviews(params.photographer.uid).catch(() => []),
    ]);

    return await runTransaction(db, async (tx) => {
      const [existingSnap, photogSnap] = await Promise.all([tx.get(ref), tx.get(photogRef)]);
      const existing = existingSnap.exists() ? (existingSnap.data() as ProfileRating) : null;
      const livePhotog = photogSnap.exists()
        ? (photogSnap.data() as PhotographerProfile)
        : params.photographer;

      const ratingDoc: ProfileRating = cleanObj<ProfileRating>({
        id,
        photographerId: params.photographer.uid,
        raterId: params.raterId,
        raterName: params.raterName.trim() || 'مستخدم',
        raterAvatar: params.raterAvatar || '',
        rating: clamped,
        comment: params.comment?.trim().slice(0, 800) || '',
        createdAt: existing?.createdAt || now,
        updatedAt: now,
      });

      const ratingsMap = new Map<string, number>();
      allProfileRatings.forEach((r) => ratingsMap.set(r.id, r.rating));
      ratingsMap.set(ratingDoc.id, ratingDoc.rating);

      const allScores = [
        ...Array.from(ratingsMap.values()),
        ...allBookingReviews.map((r) => r.rating),
      ];
      const computedAvg =
        allScores.length > 0
          ? Number((allScores.reduce((sum, v) => sum + v, 0) / allScores.length).toFixed(2))
          : clamped;
      const clampedAvg = Math.max(1, Math.min(5, computedAvg));

      const liveProfileCount = Number(livePhotog.profileRatingsCount || 0);
      const liveReviewsCount = Number(livePhotog.reviewsCount || 0);
      const nextProfileRatingsCount = existing ? liveProfileCount : liveProfileCount + 1;

      tx.set(ref, ratingDoc);
      tx.update(photogRef, {
        rating: clampedAvg,
        profileRatingsCount: nextProfileRatingsCount,
        reviewsCount: liveReviewsCount,
        updatedAt: now,
      });

      if (params.photographer.uid !== params.raterId) {
        const notifId = makeSafeId('notif');
        const notif: AppNotification = {
          id: notifId,
          recipientId: params.photographer.uid,
          type: 'rating',
          titleAr: `تقييم جديد لملفك (${clamped}/5 نجوم)`,
          titleEn: `New profile rating (${clamped}/5 stars)`,
          bodyAr: `${params.raterName}: ${ratingDoc.comment || 'قام بتقييم ملفك الشخصي'}`,
          bodyEn: `${params.raterName}: ${ratingDoc.comment || 'Rated your profile'}`,
          linkView: 'profile',
          linkTargetId: params.photographer.uid,
          isRead: false,
          createdAt: now,
        };
        tx.set(doc(db, 'notifications', notifId), notif);
      }

      return {
        ratingDoc,
        averageRating: clampedAvg,
        profileRatingsCount: nextProfileRatingsCount,
        reviewsCount: liveReviewsCount,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `profile_ratings/${id}`);
  }
}

export async function submitReport(params: {
  reporterId: string;
  reporterName: string;
  targetType: Report['targetType'];
  targetId: string;
  reason: string;
  details: string;
  adminNotifyUids?: string[];
}): Promise<void> {
  const id = makeSafeId('rep');
  const now = new Date().toISOString();
  const report: Report = {
    id,
    reporterId: params.reporterId,
    reporterName: params.reporterName,
    targetType: params.targetType,
    targetId: params.targetId,
    reason: params.reason,
    details: params.details,
    status: 'pending',
    createdAt: now,
    updatedAt: now,
  };
  try {
    await setDoc(doc(db, 'reports', id), report);
    await notifyAdmins(params.adminNotifyUids, {
      type: 'system',
      titleAr: 'بلاغ جديد يحتاج لمراجعة الإدارة',
      titleEn: 'New Report Requires Admin Review',
      bodyAr: `من ${params.reporterName}: ${params.reason}`,
      bodyEn: `From ${params.reporterName}: ${params.reason}`,
      linkView: 'admin',
      linkTargetId: id,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `reports/${id}`);
  }
}

// --- Admin Operations & Audit Log ---

export async function logAdminAction(params: {
  adminUid: string;
  adminEmail: string;
  action: string;
  targetType?: string;
  targetId?: string;
  summary: string;
}): Promise<void> {
  const id = makeSafeId('log');
  const log: AuditLog = {
    id,
    adminUid: params.adminUid,
    adminEmail: params.adminEmail,
    action: params.action,
    targetType: params.targetType || '',
    targetId: params.targetId || '',
    summary: params.summary,
    createdAt: new Date().toISOString(),
  };
  try {
    await setDoc(doc(db, 'audit_logs', id), log);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `audit_logs/${id}`);
  }
}

export async function savePackage(
  pkg: SubscriptionPackage,
  admin: { uid: string; email: string }
): Promise<void> {
  const now = new Date().toISOString();
  try {
    await setDoc(doc(db, 'packages', pkg.id), {
      ...pkg,
      updatedAt: now,
      createdAt: pkg.createdAt || now,
    });
    await logAdminAction({
      adminUid: admin.uid,
      adminEmail: admin.email,
      action: 'SAVE_PACKAGE',
      targetType: 'package',
      targetId: pkg.id,
      summary: `Updated package ${pkg.nameEn} (${pkg.price} ${pkg.currency})`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `packages/${pkg.id}`);
  }
}

export async function deletePackageById(
  packageId: string,
  admin: { uid: string; email: string }
): Promise<void> {
  try {
    await deleteDoc(doc(db, 'packages', packageId));
    await logAdminAction({
      adminUid: admin.uid,
      adminEmail: admin.email,
      action: 'DELETE_PACKAGE',
      targetType: 'package',
      targetId: packageId,
      summary: `Deleted package ${packageId}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `packages/${packageId}`);
  }
}

export async function saveFeatureDefinition(
  feature: FeatureDefinition,
  admin: { uid: string; email: string }
): Promise<void> {
  try {
    await setDoc(doc(db, 'feature_definitions', feature.key), {
      ...feature,
      createdAt: feature.createdAt || new Date().toISOString(),
    });
    await logAdminAction({
      adminUid: admin.uid,
      adminEmail: admin.email,
      action: 'SAVE_FEATURE_DEFINITION',
      targetType: 'feature_definition',
      targetId: feature.key,
      summary: `Updated feature ${feature.key} (global=${feature.isEnabledGlobally})`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `feature_definitions/${feature.key}`);
  }
}

export async function saveBatch(
  batchItem: SubscriptionBatch,
  admin: { uid: string; email: string }
): Promise<void> {
  const now = new Date().toISOString();
  try {
    await setDoc(doc(db, 'batches', batchItem.id), {
      ...batchItem,
      updatedAt: now,
      createdAt: batchItem.createdAt || now,
    });
    await logAdminAction({
      adminUid: admin.uid,
      adminEmail: admin.email,
      action: 'SAVE_BATCH',
      targetType: 'batch',
      targetId: batchItem.id,
      summary: `Saved batch ${batchItem.titleEn} (${batchItem.status})`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `batches/${batchItem.id}`);
  }
}

export async function savePlatformSettings(
  settings: PlatformSettings,
  admin: { uid: string; email: string }
): Promise<void> {
  try {
    await setDoc(doc(db, 'platform_settings', 'global'), {
      ...settings,
      updatedAt: new Date().toISOString(),
    });
    await logAdminAction({
      adminUid: admin.uid,
      adminEmail: admin.email,
      action: 'UPDATE_PLATFORM_SETTINGS',
      targetType: 'platform_settings',
      targetId: 'global',
      summary: `Updated global settings (ratings=${settings.enableRatings}, fallback=${settings.fallbackPackageId})`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'platform_settings/global');
  }
}

export async function fetchAllAdminUsersData(): Promise<{
  users: UserAccount[];
  subscriptions: BatchSubscription[];
  reports: Report[];
  auditLogs: AuditLog[];
  admins: AdminUser[];
  paymentRequests: PaymentRequest[];
}> {
  try {
    const [uSnap, sSnap, rSnap, lSnap, aSnap, pSnap] = await Promise.all([
      getDocs(query(collection(db, 'users'), limit(100))),
      getDocs(query(collection(db, 'subscriptions'), limit(100))),
      getDocs(query(collection(db, 'reports'), limit(100))),
      getDocs(query(collection(db, 'audit_logs'), orderBy('createdAt', 'desc'), limit(100))),
      getDocs(query(collection(db, 'admins'), limit(50))),
      getDocs(query(collection(db, 'payment_requests'), limit(100))),
    ]);
    return {
      users: uSnap.docs.map((d) => d.data() as UserAccount),
      subscriptions: sSnap.docs.map((d) => d.data() as BatchSubscription),
      reports: rSnap.docs.map((d) => d.data() as Report),
      auditLogs: lSnap.docs.map((d) => d.data() as AuditLog),
      admins: aSnap.docs.map((d) => d.data() as AdminUser),
      paymentRequests: pSnap.docs
        .map((d) => d.data() as PaymentRequest)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'admin_collections');
  }
}

// --- Promo / Discount Codes ---

export async function fetchPromoCodes(): Promise<PromoCode[]> {
  try {
    const q = query(collection(db, 'promo_codes'), limit(100));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as PromoCode)
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'promo_codes');
  }
}

export async function savePromoCode(
  promo: Omit<PromoCode, 'id' | 'createdAt' | 'usedCount'> & {
    id?: string;
    usedCount?: number;
    createdAt?: string;
  },
  admin: { uid: string; email: string }
): Promise<PromoCode> {
  const now = new Date().toISOString();
  const normalizedCode = promo.code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  if (normalizedCode.length < 2) {
    throw new Error('كود الخصم يجب أن يتكون من حرفين على الأقل / Promo code must be at least 2 characters');
  }
  const id = promo.id || makeSafeId('promo');
  const docPayload: PromoCode = cleanObj<PromoCode>({
    id,
    code: normalizedCode,
    titleAr: promo.titleAr.trim() || normalizedCode,
    titleEn: promo.titleEn.trim() || normalizedCode,
    appliesTo: promo.appliesTo,
    discountType: promo.discountType,
    discountValue: Number(promo.discountValue),
    maxDiscountAmount:
      typeof promo.maxDiscountAmount === 'number' && promo.maxDiscountAmount > 0
        ? promo.maxDiscountAmount
        : undefined,
    minOrderAmount:
      typeof promo.minOrderAmount === 'number' && promo.minOrderAmount > 0
        ? promo.minOrderAmount
        : undefined,
    maxUses: Math.max(0, Number(promo.maxUses) || 0),
    usedCount: Math.max(0, Number(promo.usedCount) || 0),
    expiresAt: promo.expiresAt?.trim() || undefined,
    isActive: Boolean(promo.isActive),
    createdBy: promo.createdBy || admin.uid,
    createdAt: promo.createdAt || now,
    updatedAt: now,
  });

  try {
    await setDoc(doc(db, 'promo_codes', id), docPayload);
    await logAdminAction({
      adminUid: admin.uid,
      adminEmail: admin.email,
      action: 'SAVE_PROMO_CODE',
      targetType: 'promo_code',
      targetId: id,
      summary: `Saved promo ${docPayload.code} (${docPayload.discountType}:${docPayload.discountValue}, scope=${docPayload.appliesTo})`,
    });
    return docPayload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `promo_codes/${id}`);
  }
}

export async function deletePromoCode(
  promoId: string,
  admin: { uid: string; email: string }
): Promise<void> {
  try {
    await deleteDoc(doc(db, 'promo_codes', promoId));
    await logAdminAction({
      adminUid: admin.uid,
      adminEmail: admin.email,
      action: 'DELETE_PROMO_CODE',
      targetType: 'promo_code',
      targetId: promoId,
      summary: `Deleted promo code ${promoId}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `promo_codes/${promoId}`);
  }
}

export async function validatePromoCodeForOrder(params: {
  code: string;
  context: Exclude<PromoAppliesTo, 'both'>;
  amount: number;
}): Promise<{
  promo: PromoCode;
  promoId: string;
  code: string;
  titleAr: string;
  titleEn: string;
  discountType: 'percent' | 'fixed';
  discountValue: number;
  originalAmount: number;
  discountAmount: number;
  finalAmount: number;
}> {
  const normalizedCode = params.code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  if (!normalizedCode || normalizedCode.length < 2) {
    throw new Error('يرجى إدخال كود خصم صالح / Please enter a valid promo code');
  }

  let matchedPromo: PromoCode | null = null;
  try {
    const q = query(
      collection(db, 'promo_codes'),
      where('code', '==', normalizedCode),
      limit(5)
    );
    const snap = await getDocs(q);
    if (!snap.empty) {
      matchedPromo = snap.docs[0].data() as PromoCode;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'promo_codes');
  }

  const headers = await getAuthHeaders();
  const json = await apiFetchJson<{
    promoId: string;
    code: string;
    titleAr: string;
    titleEn: string;
    discountType: 'percent' | 'fixed';
    discountValue: number;
    originalAmount: number;
    discountAmount: number;
    finalAmount: number;
  }>('/api/promos/validate', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      code: normalizedCode,
      context: params.context,
      amount: params.amount,
    }),
  });

  return {
    promo: matchedPromo!,
    ...json,
  };
}

// --- Payment / Transfer Requests (User Submits -> Admin Approves) ---

export async function createPaymentRequest(params: {
  userId: string;
  userEmail: string;
  userName: string;
  packageItem: SubscriptionPackage;
  batchItem?: SubscriptionBatch | null;
  paymentMethodKey: PaymentMethodKey;
  paymentMethodLabel: string;
  walletAccount: string;
  senderPhoneOrRef: string;
  notes?: string;
  appliedPromo?: {
    promo: PromoCode;
    originalAmount: number;
    discountAmount: number;
    finalAmount: number;
  } | null;
  adminNotifyUids?: string[];
}): Promise<PaymentRequest> {
  const id = makeSafeId('payreq');
  const now = new Date().toISOString();
  const baseAmount = params.batchItem
    ? params.batchItem.priceSnapshot
    : params.packageItem.discountPrice ?? params.packageItem.price;
  const currency = params.batchItem
    ? params.batchItem.currencySnapshot
    : params.packageItem.currency;

  const finalAmount = params.appliedPromo
    ? params.appliedPromo.finalAmount
    : baseAmount;

  const payload: PaymentRequest = cleanObj<PaymentRequest>({
    id,
    userId: params.userId,
    userEmail: params.userEmail || '',
    userName: params.userName || params.userEmail || 'User',
    packageId: params.packageItem.id,
    packageNameAr: params.packageItem.nameAr,
    packageNameEn: params.packageItem.nameEn,
    batchId: params.batchItem?.id || undefined,
    amount: finalAmount,
    originalAmount: params.appliedPromo ? params.appliedPromo.originalAmount : undefined,
    discountAmount: params.appliedPromo ? params.appliedPromo.discountAmount : undefined,
    promoCode: params.appliedPromo ? params.appliedPromo.promo.code : undefined,
    currency,
    paymentMethodKey: params.paymentMethodKey,
    paymentMethodLabel: params.paymentMethodLabel,
    walletAccount: params.walletAccount,
    senderPhoneOrRef: params.senderPhoneOrRef.trim(),
    notes: params.notes?.trim() || undefined,
    status: 'pending',
    createdAt: now,
  });

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'payment_requests', id), payload);
    if (params.appliedPromo) {
      batch.update(doc(db, 'promo_codes', params.appliedPromo.promo.id), {
        usedCount: (params.appliedPromo.promo.usedCount || 0) + 1,
        lastUsedCollection: 'payment_requests',
        lastUsedId: id,
        updatedAt: now,
      });
    }
    await batch.commit();

    await notifyAdmins(params.adminNotifyUids, {
      type: 'payment_request',
      titleAr: `طلب اشتراك وتحويل جديد من ${payload.userName}`,
      titleEn: `New Payment Request from ${payload.userName}`,
      bodyAr: `باقة ${payload.packageNameAr} · ${payload.amount} ${payload.currency} عبر ${payload.paymentMethodLabel}`,
      bodyEn: `${payload.packageNameEn} · ${payload.amount} ${payload.currency} via ${payload.paymentMethodLabel}`,
      linkView: 'admin',
      linkTargetId: id,
    });

    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `payment_requests/${id}`);
  }
}

export async function fetchUserPaymentRequests(userId: string): Promise<PaymentRequest[]> {
  try {
    const q = query(
      collection(db, 'payment_requests'),
      where('userId', '==', userId),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as PaymentRequest)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'payment_requests');
  }
}

export async function reviewPaymentRequest(params: {
  request: PaymentRequest;
  decision: 'approved' | 'rejected';
  packageItem?: SubscriptionPackage;
  admin: { uid: string; email: string };
}): Promise<void> {
  const now = new Date().toISOString();
  const { request, decision, packageItem, admin } = params;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'payment_requests', request.id), {
      status: decision,
      reviewedAt: now,
      reviewedBy: admin.email,
    });

    if (decision === 'approved') {
      const durationDays = packageItem?.durationDays || 30;
      const endsAt = new Date(Date.now() + durationDays * 86400 * 1000).toISOString();
      const photogRef = doc(db, 'photographers', request.userId);
      const photogSnap = await getDoc(photogRef);
      if (photogSnap.exists()) {
        const existingPhotog = photogSnap.data() as PhotographerProfile;
        batch.update(photogRef, {
          currentPackageId: request.packageId,
          activeBatchId: request.batchId || '',
          subscriptionEndsAt: endsAt,
          nameNeonGlow: true,
          neonColor: existingPhotog.neonColor || '#F59E0B',
          updatedAt: now,
        });
      } else {
        const userSnap = await getDoc(doc(db, 'users', request.userId));
        const uData = userSnap.exists() ? (userSnap.data() as UserAccount) : null;
        const newPhotog: PhotographerProfile = {
          uid: request.userId,
          displayName: request.userName || uData?.fullName || 'مصور محترف',
          avatarUrl: uData?.avatarUrl || GENERATED_ASSETS.avatarLead,
          coverUrl: GENERATED_ASSETS.heroStudio,
          bio: '',
          specialties: ['تصوير احترافي'],
          city: 'القاهرة',
          workAreas: ['القاهرة'],
          startingPrice: 1500,
          currency: request.currency || 'EGP',
          rating: 0,
          reviewsCount: 0,
          followersCount: 0,
          currentPackageId: request.packageId,
          activeBatchId: request.batchId || '',
          subscriptionEndsAt: endsAt,
          galleryCount: 0,
          videosCount: 0,
          postsCount: 0,
          storageUsedMb: 0,
          isActive: true,
          isFeatured: true,
          nameNeonGlow: true,
          neonColor: '#F59E0B',
          showPhone: false,
          businessPhone: uData?.phone || '',
          instagramUrl: '',
          websiteUrl: '',
          createdAt: now,
          updatedAt: now,
        };
        batch.set(photogRef, newPhotog);
      }

      if (request.batchId) {
        const batchRef = doc(db, 'batches', request.batchId);
        const batchSnap = await getDoc(batchRef);
        if (batchSnap.exists()) {
          const bData = batchSnap.data() as SubscriptionBatch;
          const subId = makeSafeId('sub');
          const subDoc: BatchSubscription = cleanObj<BatchSubscription>({
            id: subId,
            photographerId: request.userId,
            photographerName: request.userName,
            batchId: request.batchId,
            packageId: request.packageId,
            packageNameEn: request.packageNameEn,
            pricePaid: request.amount,
            currency: request.currency,
            paymentMode: 'prototype_test',
            paymentMethod: request.paymentMethodLabel,
            paymentReference: request.senderPhoneOrRef,
            status: 'active',
            benefitStartsAt: bData.benefitStartsAt || now,
            benefitEndsAt: bData.benefitEndsAt || endsAt,
            featuresSnapshot: bData.featuresSnapshot,
            limitsSnapshot: bData.limitsSnapshot,
            joinedAt: now,
          });
          batch.set(doc(db, 'subscriptions', subId), subDoc);
          batch.update(batchRef, {
            subscribersCount: (bData.subscribersCount || 0) + 1,
            updatedAt: now,
          });
        }
      }
    }

    const notifId = makeSafeId('notif');
    const notif: AppNotification = {
      id: notifId,
      recipientId: request.userId,
      type: 'subscription',
      titleAr:
        decision === 'approved'
          ? 'تم قبول طلب التحويل وتفعيل باقتك'
          : 'تم رفض طلب التحويل',
      titleEn:
        decision === 'approved'
          ? 'Transfer Request Approved & Plan Activated'
          : 'Transfer Request Rejected',
      bodyAr:
        decision === 'approved'
          ? `تمت الموافقة على طلب اشتراكك في ${request.packageNameAr} عبر ${request.paymentMethodLabel}. حدّث الصفحة للاستفادة من المميزات.`
          : `لم تتم الموافقة على طلب التحويل الخاص بباقة ${request.packageNameAr}. يرجى مراجعة الإدارة.`,
      bodyEn:
        decision === 'approved'
          ? `Your payment request for ${request.packageNameEn} via ${request.paymentMethodLabel} was approved.`
          : `Your payment request for ${request.packageNameEn} was rejected.`,
      linkView: 'plans',
      linkTargetId: request.id,
      isRead: false,
      createdAt: now,
    };
    batch.set(doc(db, 'notifications', notifId), notif);
    await batch.commit();

    await logAdminAction({
      adminUid: admin.uid,
      adminEmail: admin.email,
      action: decision === 'approved' ? 'APPROVE_PAYMENT_REQUEST' : 'REJECT_PAYMENT_REQUEST',
      targetType: 'payment_request',
      targetId: request.id,
      summary: `${decision.toUpperCase()} transfer request ${request.id} (${request.amount} ${request.currency} via ${request.paymentMethodLabel}) for ${request.userEmail}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `payment_requests/${request.id}`);
  }
}

export async function adminToggleUserStatus(
  user: UserAccount,
  admin: { uid: string; email: string }
): Promise<void> {
  const newStatus = user.status === 'active' ? 'suspended' : 'active';
  await adminSetUserStatus({
    user,
    status: newStatus,
    reason: newStatus === 'suspended' ? 'إيقاف من الإدارة' : '',
    admin,
  });
}

export async function adminSetUserStatus(params: {
  user: UserAccount;
  status: UserAccount['status'];
  reason?: string;
  admin: { uid: string; email: string };
}): Promise<void> {
  const { user, status, reason, admin } = params;
  const now = new Date().toISOString();
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', user.uid), {
      status,
      banReason: status === 'active' ? '' : reason || user.banReason || '',
      banExpiresAt: status === 'active' ? '' : user.banExpiresAt || '',
      banExpiresAtMs: status === 'active' ? 0 : user.banExpiresAtMs || 0,
      updatedAt: now,
    });
    const photogRef = doc(db, 'photographers', user.uid);
    const photogSnap = await getDoc(photogRef);
    if (photogSnap.exists()) {
      batch.update(photogRef, {
        isActive: status === 'active',
        updatedAt: now,
      });
    }
    const notifId = makeSafeId('notif');
    const notif: AppNotification = {
      id: notifId,
      recipientId: user.uid,
      type: 'system',
      titleAr: status === 'active' ? 'تم تفعيل حسابك' : 'تم إيقاف حسابك مؤقتاً من الإدارة',
      titleEn: status === 'active' ? 'Account Reactivated' : 'Account Suspended by Admin',
      bodyAr:
        status === 'active'
          ? 'تم إعادة تفعيل حسابك بالكامل في LINSORA.'
          : `تم تقييد حسابك من الإدارة.${reason ? ` السبب: ${reason}` : ''}`,
      bodyEn:
        status === 'active'
          ? 'Your LINSORA account is active again.'
          : `Your account was suspended.${reason ? ` Reason: ${reason}` : ''}`,
      isRead: false,
      createdAt: now,
    };
    batch.set(doc(db, 'notifications', notifId), notif);
    await batch.commit();
    await logAdminAction({
      adminUid: admin.uid,
      adminEmail: admin.email,
      action: 'SET_USER_STATUS',
      targetType: 'user',
      targetId: user.uid,
      summary: `Set ${user.email} status to ${status}${reason ? ` (${reason})` : ''}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${user.uid}`);
  }
}

export async function adminWarnUser(params: {
  user: UserAccount;
  message: string;
  admin: { uid: string; email: string };
}): Promise<void> {
  const { user, message, admin } = params;
  const now = new Date().toISOString();
  const nextCount = (user.warningCount || 0) + 1;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', user.uid), {
      warningCount: nextCount,
      lastWarningMessage: message.trim(),
      lastWarningAt: now,
      updatedAt: now,
    });
    const notifId = makeSafeId('notif');
    const notif: AppNotification = {
      id: notifId,
      recipientId: user.uid,
      type: 'system',
      titleAr: `تحذير إداري رقم (${nextCount})`,
      titleEn: `Official Admin Warning (#${nextCount})`,
      bodyAr: message.trim(),
      bodyEn: message.trim(),
      isRead: false,
      createdAt: now,
    };
    batch.set(doc(db, 'notifications', notifId), notif);
    await batch.commit();
    await logAdminAction({
      adminUid: admin.uid,
      adminEmail: admin.email,
      action: 'WARN_USER',
      targetType: 'user',
      targetId: user.uid,
      summary: `Warned ${user.email} (#${nextCount}): ${message.trim().slice(0, 80)}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${user.uid}`);
  }
}

export async function adminTempBanUser(params: {
  user: UserAccount;
  durationHours: number;
  reason: string;
  admin: { uid: string; email: string };
}): Promise<void> {
  const { user, durationHours, reason, admin } = params;
  const now = new Date();
  const nowIso = now.toISOString();
  const expiresMs = now.getTime() + Math.max(1, durationHours) * 3600 * 1000;
  const expiresIso = new Date(expiresMs).toISOString();
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', user.uid), {
      status: 'temp_banned',
      banExpiresAt: expiresIso,
      banExpiresAtMs: expiresMs,
      banReason: reason.trim() || 'مخالفة قواعد المنصة',
      updatedAt: nowIso,
    });
    const photogRef = doc(db, 'photographers', user.uid);
    const photogSnap = await getDoc(photogRef);
    if (photogSnap.exists()) {
      batch.update(photogRef, {
        isActive: false,
        updatedAt: nowIso,
      });
    }
    const notifId = makeSafeId('notif');
    const notif: AppNotification = {
      id: notifId,
      recipientId: user.uid,
      type: 'system',
      titleAr: 'حظر مؤقت على الحساب',
      titleEn: 'Temporary Account Ban',
      bodyAr: `تم حظر حسابك مؤقتاً لمدة ${durationHours} ساعة. السبب: ${reason.trim() || 'مخالفة القواعد'}. ينتهي في ${expiresIso.slice(0, 16).replace('T', ' ')}`,
      bodyEn: `Your account is temporarily banned for ${durationHours}h. Reason: ${reason.trim() || 'Policy violation'}.`,
      isRead: false,
      createdAt: nowIso,
    };
    batch.set(doc(db, 'notifications', notifId), notif);
    await batch.commit();
    await logAdminAction({
      adminUid: admin.uid,
      adminEmail: admin.email,
      action: 'TEMP_BAN_USER',
      targetType: 'user',
      targetId: user.uid,
      summary: `Temp-banned ${user.email} for ${durationHours}h (${reason.trim()})`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${user.uid}`);
  }
}

export async function adminReportUser(params: {
  targetUid: string;
  targetName: string;
  targetType?: Report['targetType'];
  reason: string;
  details: string;
  admin: { uid: string; email: string };
}): Promise<Report> {
  const id = makeSafeId('rep');
  const now = new Date().toISOString();
  const cleanReason =
    params.reason.trim().length >= 2 ? params.reason.trim().slice(0, 200) : 'بلاغ إداري';
  const cleanDetails = params.details.trim()
    ? `${params.targetName}: ${params.details.trim()}`.slice(0, 1000)
    : params.targetName.slice(0, 1000);
  const report: Report = {
    id,
    reporterId: params.admin.uid,
    reporterName: `الإدارة (${params.admin.email})`,
    targetType: params.targetType || 'user',
    targetId: params.targetUid,
    reason: cleanReason,
    details: cleanDetails,
    status: 'reviewed',
    adminNotes: 'تم فتح بلاغ إداري للمتابعة',
    createdAt: now,
    updatedAt: now,
  };
  try {
    await setDoc(doc(db, 'reports', id), report);
    await logAdminAction({
      adminUid: params.admin.uid,
      adminEmail: params.admin.email,
      action: 'ADMIN_REPORT_USER',
      targetType: 'user',
      targetId: params.targetUid,
      summary: `Filed admin report against ${params.targetName}: ${cleanReason}`,
    });
    return report;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `reports/${id}`);
  }
}

export async function adminUpdatePhotographerPlan(params: {
  uid: string;
  packageId: string;
  packageNameAr?: string;
  packageNameEn?: string;
  displayName?: string;
  phone?: string;
  city?: string;
  durationDays?: number;
  isFeatured?: boolean;
  nameNeonGlow?: boolean;
  neonColor?: string;
  admin: { uid: string; email: string };
}): Promise<void> {
  const now = new Date().toISOString();
  const days = Math.max(1, params.durationDays || 30);
  const endsAt =
    params.packageId === 'pkg_free'
      ? ''
      : new Date(Date.now() + days * 86400 * 1000).toISOString();
  try {
    const photogRef = doc(db, 'photographers', params.uid);
    const userRef = doc(db, 'users', params.uid);
    const [photogSnap, userSnap] = await Promise.all([getDoc(photogRef), getDoc(userRef)]);
    const userData = userSnap.exists() ? (userSnap.data() as UserAccount) : null;

    const batch = writeBatch(db);

    if (photogSnap.exists()) {
      const updates: Partial<PhotographerProfile> = {
        currentPackageId: params.packageId,
        subscriptionEndsAt: endsAt,
        isActive: true,
        updatedAt: now,
      };
      if (typeof params.isFeatured === 'boolean') updates.isFeatured = params.isFeatured;
      if (typeof params.nameNeonGlow === 'boolean') updates.nameNeonGlow = params.nameNeonGlow;
      if (params.neonColor) updates.neonColor = params.neonColor;
      batch.update(photogRef, cleanObj(updates));
    } else {
      const rawName = (params.displayName || userData?.fullName || 'عضو مفعّل').trim();
      const safeName = rawName.length >= 2 ? rawName.slice(0, 120) : `${rawName}_عضو`;
      const phoneVal = (params.phone || userData?.phone || '').trim();
      const cityVal = normalizeEgyptGovernorate(params.city, 'القاهرة');
      const newProfile: PhotographerProfile = cleanObj<PhotographerProfile>({
        uid: params.uid,
        displayName: safeName,
        avatarUrl: userData?.avatarUrl || '',
        bio: '',
        specialties: ['تصوير احترافي'],
        city: cityVal,
        workAreas: [cityVal],
        startingPrice: 0,
        currency: 'EGP',
        rating: 5,
        reviewsCount: 0,
        followersCount: 0,
        currentPackageId: params.packageId,
        activeBatchId: '',
        subscriptionEndsAt: endsAt,
        galleryCount: 0,
        videosCount: 0,
        postsCount: 0,
        storageUsedMb: 0,
        isActive: true,
        isFeatured: Boolean(params.isFeatured),
        nameNeonGlow: params.nameNeonGlow !== false,
        neonColor: params.neonColor || '#F59E0B',
        showPhone: Boolean(phoneVal),
        businessPhone: phoneVal,
        createdAt: now,
        updatedAt: now,
      });
      batch.set(photogRef, newProfile);
    }

    if (userSnap.exists() && userData?.role === 'client' && params.packageId !== 'pkg_free') {
      batch.update(userRef, {
        role: 'photographer',
        updatedAt: now,
      });
    }

    const notifId = makeSafeId('notif');
    const pkgLabelAr = params.packageNameAr || params.packageId;
    const pkgLabelEn = params.packageNameEn || params.packageId;
    const notif: AppNotification = {
      id: notifId,
      recipientId: params.uid,
      type: 'subscription',
      titleAr: `تم تفعيل باقة ${pkgLabelAr} لحسابك`,
      titleEn: `${pkgLabelEn} Package Activated`,
      bodyAr:
        params.packageId === 'pkg_free'
          ? 'تم ضبط باقتك على الباقة المجانية من قِبل الإدارة.'
          : `قامت الإدارة بتفعيل باقة ${pkgLabelAr} لك لمدة ${days} يوماً بكل مميزاتها.`,
      bodyEn:
        params.packageId === 'pkg_free'
          ? 'An administrator updated your plan to Free.'
          : `An administrator activated ${pkgLabelEn} for your account for ${days} days.`,
      linkView: 'studio',
      isRead: false,
      createdAt: now,
    };
    batch.set(doc(db, 'notifications', notifId), notif);

    await batch.commit();

    await logAdminAction({
      adminUid: params.admin.uid,
      adminEmail: params.admin.email,
      action: 'ADMIN_ASSIGN_PACKAGE',
      targetType: 'photographer',
      targetId: params.uid,
      summary: `Granted package ${pkgLabelEn} (${params.packageId}) for ${days}d to ${params.displayName || params.uid}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `photographers/${params.uid}`);
  }
}

export async function deleteMyAccount(): Promise<AccountDeletionJob> {
  const path = '/api/account';
  const headers = await getAuthHeaders();
  const data = await apiFetchJson<{ deleted: boolean; job: AccountDeletionJob }>(path, {
    method: 'DELETE',
    headers,
  });
  return data.job;
}

export async function adminDeleteUserAccount(params: {
  uid: string;
  email: string;
  admin: { uid: string; email: string };
  adminVaultToken?: string | null;
}): Promise<AccountDeletionJob> {
  const path = `/api/admin/users/${encodeURIComponent(params.uid)}`;
  const headers = await getAdminAuthHeaders(params.adminVaultToken);
  const data = await apiFetchJson<{ deleted: boolean; job: AccountDeletionJob }>(path, {
    method: 'DELETE',
    headers,
  });
  return data.job;
}

export async function fetchAccountDeletionJobs(
  adminVaultToken?: string | null
): Promise<AccountDeletionJob[]> {
  const path = '/api/admin/deletion-jobs';
  const headers = await getAdminAuthHeaders(adminVaultToken);
  const res = await fetch(buildApiUrl(path), { headers });
  const data = await parseApiJsonResponse<{ jobs: AccountDeletionJob[] }>(res, path);
  return data.jobs || [];
}

export async function adminDeletePost(
  postId: string,
  _admin: { uid: string; email: string },
  adminVaultToken?: string | null
): Promise<void> {
  const path = `/api/studio/posts/${encodeURIComponent(postId)}`;
  const headers = await getAdminAuthHeaders(adminVaultToken);
  await apiFetchJson<{ deleted: boolean }>(path, {
    method: 'DELETE',
    headers,
  });
}

export async function adminDeleteAllPosts(admin: {
  uid: string;
  email: string;
}): Promise<{ deletedCount: number; resetPhotographersCount: number }> {
  try {
    let deletedCount = 0;
    const now = new Date().toISOString();

    while (true) {
      const snap = await getDocs(query(collection(db, 'posts'), limit(200)));
      if (snap.empty) break;

      const refsToDelete = [...snap.docs.map((d) => d.ref)];

      const commentSnaps = await Promise.all(
        snap.docs
          .filter((d) => ((d.data() as Post).commentsCount || 0) > 0)
          .map((d) => getDocs(query(collection(db, 'posts', d.id, 'comments'), limit(200))).catch(() => null))
      );
      commentSnaps.forEach((cSnap) => {
        if (!cSnap || cSnap.empty) return;
        cSnap.docs.forEach((cd) => refsToDelete.push(cd.ref));
      });

      for (let i = 0; i < refsToDelete.length; i += 400) {
        const batch = writeBatch(db);
        refsToDelete.slice(i, i + 400).forEach((ref) => batch.delete(ref));
        await batch.commit();
      }

      deletedCount += snap.docs.length;
      if (snap.docs.length < 200) break;
    }

    let resetPhotographersCount = 0;
    const photogsSnap = await getDocs(query(collection(db, 'photographers'), limit(300)));
    const toReset = photogsSnap.docs.filter((d) => ((d.data() as PhotographerProfile).postsCount || 0) > 0);
    if (toReset.length > 0) {
      const results = await Promise.allSettled(
        toReset.map((d) =>
          updateDoc(d.ref, {
            postsCount: 0,
            updatedAt: now,
          })
        )
      );
      resetPhotographersCount = results.filter((r) => r.status === 'fulfilled').length;
    }

    if (deletedCount > 0 || resetPhotographersCount > 0) {
      await logAdminAction({
        adminUid: admin.uid,
        adminEmail: admin.email,
        action: 'DELETE_ALL_POSTS',
        targetType: 'post',
        targetId: 'all',
        summary: `Deleted all ${deletedCount} published posts and reset postsCount on ${resetPhotographersCount} photographers.`,
      });
    }

    return { deletedCount, resetPhotographersCount };
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'posts');
  }
}

export async function adminDeleteVideo(
  videoId: string,
  _admin: { uid: string; email: string },
  adminVaultToken?: string | null
): Promise<void> {
  const path = `/api/studio/videos/${encodeURIComponent(videoId)}`;
  const headers = await getAdminAuthHeaders(adminVaultToken);
  await apiFetchJson<{ deleted: boolean }>(path, {
    method: 'DELETE',
    headers,
  });
}

export async function adminDeleteReport(
  reportId: string,
  admin: { uid: string; email: string }
): Promise<void> {
  try {
    await deleteDoc(doc(db, 'reports', reportId));
    await logAdminAction({
      adminUid: admin.uid,
      adminEmail: admin.email,
      action: 'DELETE_REPORT',
      targetType: 'report',
      targetId: reportId,
      summary: `Deleted report ${reportId}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `reports/${reportId}`);
  }
}

export async function adminModeratePost(
  post: Post,
  isHidden: boolean,
  admin: { uid: string; email: string }
): Promise<void> {
  try {
    await updateDoc(doc(db, 'posts', post.id), {
      isHidden,
      updatedAt: new Date().toISOString(),
    });
    await logAdminAction({
      adminUid: admin.uid,
      adminEmail: admin.email,
      action: isHidden ? 'HIDE_POST' : 'UNHIDE_POST',
      targetType: 'post',
      targetId: post.id,
      summary: `${isHidden ? 'Hid' : 'Restored'} post ${post.id}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `posts/${post.id}`);
  }
}

export async function adminModerateVideo(
  video: ShortVideo,
  isHidden: boolean,
  admin: { uid: string; email: string }
): Promise<void> {
  try {
    await updateDoc(doc(db, 'videos', video.id), { isHidden });
    await logAdminAction({
      adminUid: admin.uid,
      adminEmail: admin.email,
      action: isHidden ? 'HIDE_VIDEO' : 'UNHIDE_VIDEO',
      targetType: 'video',
      targetId: video.id,
      summary: `${isHidden ? 'Hid' : 'Restored'} video ${video.id}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `videos/${video.id}`);
  }
}

export async function adminResolveReport(
  report: Report,
  status: Report['status'],
  adminNotes: string,
  admin: { uid: string; email: string }
): Promise<void> {
  try {
    await updateDoc(doc(db, 'reports', report.id), {
      status,
      adminNotes,
      updatedAt: new Date().toISOString(),
    });
    await logAdminAction({
      adminUid: admin.uid,
      adminEmail: admin.email,
      action: 'RESOLVE_REPORT',
      targetType: 'report',
      targetId: report.id,
      summary: `Updated report ${report.id} to ${status}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `reports/${report.id}`);
  }
}

export async function adminSaveSubAdmin(
  newAdmin: AdminUser,
  actor: { uid: string; email: string }
): Promise<void> {
  try {
    await setDoc(doc(db, 'admins', newAdmin.uid), newAdmin);
    await logAdminAction({
      adminUid: actor.uid,
      adminEmail: actor.email,
      action: 'ADD_ADMIN',
      targetType: 'admin',
      targetId: newAdmin.uid,
      summary: `Granted admin access to ${newAdmin.email}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `admins/${newAdmin.uid}`);
  }
}

export async function adminRemoveSubAdmin(
  uid: string,
  actor: { uid: string; email: string }
): Promise<void> {
  try {
    await deleteDoc(doc(db, 'admins', uid));
    await logAdminAction({
      adminUid: actor.uid,
      adminEmail: actor.email,
      action: 'REMOVE_ADMIN',
      targetType: 'admin',
      targetId: uid,
      summary: `Revoked admin access for ${uid}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `admins/${uid}`);
  }
}

// --- Automatic Live Starter Catalog Bootstrap (Real packages & feature definitions only, NO fake data) ---

export async function ensureLiveStarterCatalog(params: {
  writePackages: boolean;
  writeFeatures: boolean;
  writeSettings: boolean;
  existingSettings?: PlatformSettings | null;
}): Promise<void> {
  const starter = buildPrototypeDataset();
  const batch = writeBatch(db);
  let hasWrites = false;

  if (params.writeFeatures) {
    for (const fd of starter.featureDefinitions) {
      batch.set(doc(db, 'feature_definitions', fd.key), cleanObj(fd));
    }
    hasWrites = true;
  }

  if (params.writePackages) {
    for (const pkg of starter.packages) {
      batch.set(doc(db, 'packages', pkg.id), cleanObj(pkg));
    }
    hasWrites = true;
  }

  if (params.writeSettings) {
    const existing = params.existingSettings;
    const isLegacyDemoBannerAr = existing?.announcementAr?.startsWith('الوضع التجريبي مفعل');
    const isLegacyDemoBannerEn = existing?.announcementEn?.startsWith('Prototype Demo Mode');
    const cleanSettings: PlatformSettings = {
      ...starter.settings,
      ...(existing || {}),
      demoEnabled: false,
      announcementAr: isLegacyDemoBannerAr ? '' : existing?.announcementAr || '',
      announcementEn: isLegacyDemoBannerEn ? '' : existing?.announcementEn || '',
      updatedAt: new Date().toISOString(),
    };
    batch.set(doc(db, 'platform_settings', 'global'), cleanObj(cleanSettings));
    hasWrites = true;
  }

  if (hasWrites) {
    await batch.commit();
  }
}

// --- Explicit Admin Prototype Seeding (legacy helper retained for compatibility) ---

export async function seedPrototypeData(admin: { uid: string; email: string }): Promise<void> {
  if (import.meta.env.PROD) {
    throw new Error('DEMO_DISABLED_IN_PRODUCTION: البذور التجريبية معطلة في بيئة الإنتاج.');
  }
  const dataset = buildPrototypeDataset();

  try {
    const existingSettingsSnap = await getDoc(doc(db, 'platform_settings', 'global'));
    const existingSettings = existingSettingsSnap.exists()
      ? (existingSettingsSnap.data() as Partial<PlatformSettings>)
      : null;

    const mergedSettings: PlatformSettings = {
      ...dataset.settings,
      ...(existingSettings
        ? {
            fallbackPackageId: existingSettings.fallbackPackageId || dataset.settings.fallbackPackageId,
            enableRatings:
              typeof existingSettings.enableRatings === 'boolean'
                ? existingSettings.enableRatings
                : dataset.settings.enableRatings,
            siteTitleAr: existingSettings.siteTitleAr || dataset.settings.siteTitleAr,
            siteTitleEn: existingSettings.siteTitleEn || dataset.settings.siteTitleEn,
            announcementAr:
              existingSettings.announcementAr !== undefined
                ? existingSettings.announcementAr
                : dataset.settings.announcementAr,
            announcementEn:
              existingSettings.announcementEn !== undefined
                ? existingSettings.announcementEn
                : dataset.settings.announcementEn,
            paymentMethods: existingSettings.paymentMethods || dataset.settings.paymentMethods,
            homeShowcasePackageIds: Array.isArray(existingSettings.homeShowcasePackageIds)
              ? existingSettings.homeShowcasePackageIds
              : dataset.settings.homeShowcasePackageIds,
            homeShowcaseLimit:
              typeof existingSettings.homeShowcaseLimit === 'number'
                ? existingSettings.homeShowcaseLimit
                : dataset.settings.homeShowcaseLimit,
            searchConfig: existingSettings.searchConfig || dataset.settings.searchConfig,
            siteControls: existingSettings.siteControls || dataset.settings.siteControls,
          }
        : {}),
      updatedAt: new Date().toISOString(),
    };

    const batch = writeBatch(db);
    for (const fd of dataset.featureDefinitions) {
      batch.set(doc(db, 'feature_definitions', fd.key), cleanObj(fd));
    }
    for (const pkg of dataset.packages) {
      batch.set(doc(db, 'packages', pkg.id), cleanObj(pkg));
    }
    for (const b of dataset.batches) {
      batch.set(doc(db, 'batches', b.id), cleanObj(b));
    }
    for (const p of dataset.photographers) {
      batch.set(doc(db, 'photographers', p.uid), cleanObj(p));
    }
    for (const pi of dataset.portfolioItems) {
      batch.set(doc(db, 'portfolio_items', pi.id), cleanObj(pi));
    }
    for (const post of dataset.posts) {
      batch.set(doc(db, 'posts', post.id), cleanObj(post));
    }
    for (const cmt of dataset.comments) {
      batch.set(doc(db, 'posts', cmt.postId, 'comments', cmt.id), cleanObj(cmt));
    }
    for (const vid of dataset.videos) {
      batch.set(doc(db, 'videos', vid.id), cleanObj(vid));
    }
    for (const rev of dataset.reviews) {
      batch.set(doc(db, 'reviews', rev.id), cleanObj(rev));
    }
    batch.set(doc(db, 'platform_settings', 'global'), cleanObj(mergedSettings));
    await batch.commit();

    await logAdminAction({
      adminUid: admin.uid,
      adminEmail: admin.email,
      action: 'SEED_PROTOTYPE_DATA',
      targetType: 'system',
      targetId: 'global',
      summary: 'Initialized prototype packages, feature definitions, batches, 8 photographers, posts, reviews, and reels.',
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'seed_prototype');
  }
}

// --- Session Bookings & Inquiry Workflow ---

export async function fetchPhotographerBookings(photographerId: string): Promise<BookingRequest[]> {
  try {
    const q = query(
      collection(db, 'bookings'),
      where('photographerId', '==', photographerId),
      limit(60)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as BookingRequest)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'bookings');
  }
}

export async function fetchClientBookings(clientId: string): Promise<BookingRequest[]> {
  try {
    const q = query(
      collection(db, 'bookings'),
      where('clientId', '==', clientId),
      limit(60)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as BookingRequest)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'bookings');
  }
}

export interface BookingAvailabilityResult {
  available: boolean;
  normalizedEventDate: string;
  targetDay: string;
  reasonCode: string | null;
  reasonAr: string;
  reasonEn: string;
}

export async function checkBookingAvailabilityApi(params: {
  photographerId: string;
  eventDate: string;
}): Promise<BookingAvailabilityResult> {
  const headers = await getAuthHeaders();
  return apiFetchJson<BookingAvailabilityResult>('/api/bookings/availability', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      photographerId: params.photographerId,
      eventDate: params.eventDate,
    }),
  });
}

export interface BookingQuoteResult {
  valid: boolean;
  available: boolean;
  normalizedEventDate: string;
  targetDay: string;
  normalizedLocation: string;
  currency: string;
  originalAmount: number;
  discountAmount: number;
  finalAmount: number;
  appliedPromoCode?: string;
}

export async function getBookingQuoteApi(params: {
  photographerId: string;
  eventDate: string;
  location: string;
  budget?: number;
  currency?: string;
  promoCode?: string;
}): Promise<BookingQuoteResult> {
  const headers = await getAuthHeaders();
  return apiFetchJson<BookingQuoteResult>('/api/bookings/quote', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      photographerId: params.photographerId,
      eventDate: params.eventDate,
      location: params.location,
      budget: params.budget,
      currency: params.currency,
      promoCode: params.promoCode,
    }),
  });
}

export async function createBookingRequest(params: {
  clientId: string;
  clientName: string;
  clientEmail?: string;
  clientPhone?: string;
  photographerId: string;
  photographerName: string;
  serviceType: string;
  eventDate: string;
  location: string;
  budget?: number;
  currency?: string;
  notes?: string;
  appliedPromo?: {
    promo: PromoCode;
    originalAmount: number;
    discountAmount: number;
    finalAmount: number;
  } | null;
}): Promise<BookingRequest> {
  const matchedGov = tryMatchEgyptGovernorate(params.location);
  if (!matchedGov) {
    throw new Error('يرجى اختيار محافظة أو مدينة مصرية صالحة فقط / Only Egyptian locations are supported');
  }

  const photogRef = doc(db, 'photographers', params.photographerId);
  const photogSnap = await getDoc(photogRef).catch(() => null);
  const currentBusyDates =
    photogSnap && photogSnap.exists()
      ? ((photogSnap.data() as PhotographerProfile).busyDates || [])
      : [];

  const rawBaseBudget = params.appliedPromo
    ? params.appliedPromo.originalAmount
    : params.budget;

  // Server-authoritative validation, conflict detection & promo verification from Firestore
  const headers = await getAuthHeaders();
  const valJson = await apiFetchJson<{
    normalizedEventDate?: string;
    targetDay?: string;
    normalizedLocation?: string;
    originalAmount?: number;
    discountAmount?: number;
    finalAmount?: number;
    appliedPromoCode?: string;
  }>('/api/bookings/validate', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      photographerId: params.photographerId,
      photographerName: params.photographerName,
      serviceType: params.serviceType,
      eventDate: params.eventDate,
      location: matchedGov.ar,
      budget: rawBaseBudget,
      currency: params.currency || 'EGP',
      clientPhone: params.clientPhone,
      notes: params.notes,
      promoCode: params.appliedPromo ? params.appliedPromo.promo.code : undefined,
    }),
  });
  const finalLocation = valJson.normalizedLocation || matchedGov.ar;
  const normalizedEventDate = valJson.normalizedEventDate || new Date(params.eventDate).toISOString();
  const targetDay = valJson.targetDay || normalizedEventDate.slice(0, 10);
  const effectiveBudget =
    typeof valJson.finalAmount === 'number' && typeof rawBaseBudget === 'number'
      ? valJson.finalAmount
      : params.appliedPromo
      ? params.appliedPromo.finalAmount
      : params.budget;

  const id = makeSafeId('book');
  const now = new Date().toISOString();
  const booking: BookingRequest = cleanObj<BookingRequest>({
    id,
    clientId: params.clientId,
    clientName: params.clientName.trim(),
    clientEmail: params.clientEmail?.trim() || '',
    clientPhone: params.clientPhone?.trim() || '',
    photographerId: params.photographerId,
    photographerName: params.photographerName.trim(),
    serviceType: params.serviceType.trim(),
    eventDate: normalizedEventDate,
    location: finalLocation,
    budget: typeof effectiveBudget === 'number' ? effectiveBudget : undefined,
    originalAmount: params.appliedPromo
      ? valJson.originalAmount ?? params.appliedPromo.originalAmount
      : undefined,
    discountAmount: params.appliedPromo
      ? valJson.discountAmount ?? params.appliedPromo.discountAmount
      : undefined,
    promoCode: params.appliedPromo
      ? valJson.appliedPromoCode ?? params.appliedPromo.promo.code
      : undefined,
    currency: params.currency || 'EGP',
    notes: params.notes?.trim() || '',
    status: 'pending',
    createdAt: now,
    updatedAt: now,
  });

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'bookings', id), booking);
    if (photogSnap && photogSnap.exists()) {
      const nextBusyDates = Array.from(new Set([...currentBusyDates, targetDay])).slice(-200);
      batch.update(photogRef, {
        busyDates: nextBusyDates,
        lastBusyBookingId: id,
        updatedAt: now,
      });
    }
    if (params.appliedPromo) {
      batch.update(doc(db, 'promo_codes', params.appliedPromo.promo.id), {
        usedCount: (params.appliedPromo.promo.usedCount || 0) + 1,
        lastUsedCollection: 'bookings',
        lastUsedId: id,
        updatedAt: now,
      });
    }
    const notifId = makeSafeId('notif');
    const notif: AppNotification = {
      id: notifId,
      recipientId: params.photographerId,
      type: 'booking',
      titleAr: `طلب حجز جلسة جديد من ${params.clientName}`,
      titleEn: `New Session Booking Request from ${params.clientName}`,
      bodyAr: `${params.serviceType} · ${finalLocation} · ${targetDay}`,
      bodyEn: `${params.serviceType} · ${finalLocation} · ${targetDay}`,
      linkView: 'studio',
      linkTargetId: id,
      isRead: false,
      createdAt: now,
    };
    batch.set(doc(db, 'notifications', notifId), notif);
    await batch.commit();

    void fetch(buildApiUrl('/api/notifications/push-dispatch'), {
      method: 'POST',
      headers,
      body: JSON.stringify({
        recipientId: params.photographerId,
        type: 'booking',
        titleAr: notif.titleAr,
        titleEn: notif.titleEn,
        bodyAr: notif.bodyAr,
        bodyEn: notif.bodyEn,
        linkView: 'studio',
        linkTargetId: id,
      }),
    }).catch(() => undefined);

    return booking;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `bookings/${id}`);
  }
}

export async function transitionBookingStatus(params: {
  booking: BookingRequest;
  nextStatus: Exclude<BookingStatus, 'pending'>;
  statusReason?: string;
}): Promise<BookingRequest> {
  const { booking, nextStatus, statusReason } = params;
  const headers = await getAuthHeaders();
  await apiFetchJson('/api/bookings/validate-transition', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      bookingId: booking.id,
      status: nextStatus,
      statusReason,
    }),
  });

  const now = new Date().toISOString();
  const bookingDay = booking.eventDate.slice(0, 10);
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'bookings', booking.id), {
      status: nextStatus,
      statusReason: statusReason?.trim() || '',
      updatedAt: now,
    });

    const photogRef = doc(db, 'photographers', booking.photographerId);
    const photogSnap = await getDoc(photogRef).catch(() => null);
    if (photogSnap && photogSnap.exists()) {
      const pData = photogSnap.data() as PhotographerProfile;
      const prevBusy = pData.busyDates || [];
      const nextBusy =
        nextStatus === 'accepted'
          ? Array.from(new Set([...prevBusy, bookingDay])).slice(-200)
          : prevBusy.filter((d) => d.slice(0, 10) !== bookingDay);

      if (nextStatus === 'completed') {
        const currentCompleted = pData.completedBookingsCount || 0;
        batch.update(photogRef, {
          completedBookingsCount: currentCompleted + 1,
          busyDates: nextBusy,
          lastCompletedBookingId: booking.id,
          updatedAt: now,
        });
      } else {
        batch.update(photogRef, {
          busyDates: nextBusy,
          lastBusyBookingId: booking.id,
          updatedAt: now,
        });
      }
    }

    const recipientId =
      nextStatus === 'cancelled' && booking.clientId
        ? booking.photographerId
        : booking.clientId;
    const notifId = makeSafeId('notif');
    const notif: AppNotification = {
      id: notifId,
      recipientId,
      type: 'booking',
      titleAr:
        nextStatus === 'accepted'
          ? 'تم قبول طلب الحجز'
          : nextStatus === 'rejected'
          ? 'تم اعتذار المصور عن طلب الحجز'
          : nextStatus === 'completed'
          ? 'تم إكمال جلسة التصوير — قيّم تجربتك الآن'
          : 'تم إلغاء الحجز',
      titleEn:
        nextStatus === 'accepted'
          ? 'Booking Request Accepted'
          : nextStatus === 'rejected'
          ? 'Booking Request Declined'
          : nextStatus === 'completed'
          ? 'Session Completed — Rate Your Experience'
          : 'Booking Cancelled',
      bodyAr: `${booking.serviceType} (${bookingDay})${
        nextStatus === 'completed'
          ? ' · افتح ملف المصور أو حجوزاتك لتقييم المعاملة'
          : ''
      }${statusReason ? ` · ${statusReason}` : ''}`,
      bodyEn: `${booking.serviceType} (${bookingDay})${
        nextStatus === 'completed'
          ? ' · Open profile or My Bookings to rate this session'
          : ''
      }${statusReason ? ` · ${statusReason}` : ''}`,
      linkView: recipientId === booking.photographerId ? 'studio' : 'profile',
      linkTargetId: booking.photographerId,
      isRead: false,
      createdAt: now,
    };
    batch.set(doc(db, 'notifications', notifId), notif);
    await batch.commit();

    void fetch(buildApiUrl('/api/notifications/push-dispatch'), {
      method: 'POST',
      headers,
      body: JSON.stringify({
        recipientId,
        type: 'booking',
        titleAr: notif.titleAr,
        titleEn: notif.titleEn,
        bodyAr: notif.bodyAr,
        bodyEn: notif.bodyEn,
        linkView: notif.linkView || 'profile',
        linkTargetId: booking.id,
      }),
    }).catch(() => undefined);

    return {
      ...booking,
      status: nextStatus,
      statusReason: statusReason?.trim() || '',
      updatedAt: now,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `bookings/${booking.id}`);
  }
}

export interface LegacyMediaMigrationReport {
  scannedCollections: number;
  migratedAssets: number;
  updatedDocs: number;
  skippedMissing: number;
  errors: string[];
}

export async function migrateLegacyUploadsToFirebaseStorage(admin: {
  uid: string;
  email: string;
}): Promise<LegacyMediaMigrationReport> {
  const health = await checkFirebaseStorageHealth();
  if (!health.available) {
    throw new Error(
      'خدمة Firebase Storage غير مفعلة بعد في لوحة تحكم Firebase (404 Bucket Not Found). يرجى تفعيل Storage والضغط على Get Started أولاً.'
    );
  }

  const isLegacyLocalUrl = (val: unknown): val is string =>
    typeof val === 'string' && val.trim().startsWith('/uploads/');

  const migratedCache = new Map<string, string>();
  const report: LegacyMediaMigrationReport = {
    scannedCollections: 5,
    migratedAssets: 0,
    updatedDocs: 0,
    skippedMissing: 0,
    errors: [],
  };

  const migrateSingleUrl = async (
    rawUrl: string,
    colName: string,
    docId: string,
    fieldTag: string
  ): Promise<string | null> => {
    const cleanUrl = rawUrl.trim();
    const cached = migratedCache.get(cleanUrl);
    if (cached) return cached;

    try {
      const filename = cleanUrl.split('/').pop()?.replace(/[^a-zA-Z0-9._-]/g, '_') || 'asset.jpg';
      const objectPath = `migrated/${colName}/${docId}/${fieldTag}_${filename}`.slice(0, 220);
      const nextUrl = await migrateLocalUrlToFirebaseStorage({
        localUrl: cleanUrl,
        objectPath,
        ownerUid: admin.uid,
        visibility: 'PUBLIC',
      });
      migratedCache.set(cleanUrl, nextUrl);
      report.migratedAssets += 1;
      return nextUrl;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('HTTP 404')) {
        report.skippedMissing += 1;
      } else {
        report.errors.push(`${colName}/${docId}: ${msg}`);
      }
      return null;
    }
  };

  const now = new Date().toISOString();

  // 1. Posts
  const postsSnap = await getDocs(collection(db, 'posts'));
  for (const d of postsSnap.docs) {
    const data = d.data() as Post;
    const patch: Record<string, unknown> = {};
    if (isLegacyLocalUrl(data.photographerAvatar)) {
      const next = await migrateSingleUrl(data.photographerAvatar, 'posts', d.id, 'avatar');
      if (next) patch.photographerAvatar = next;
    }
    if (isLegacyLocalUrl(data.repostedFromAuthorAvatar)) {
      const next = await migrateSingleUrl(
        data.repostedFromAuthorAvatar,
        'posts',
        d.id,
        'repost_avatar'
      );
      if (next) patch.repostedFromAuthorAvatar = next;
    }
    if (Array.isArray(data.mediaUrls) && data.mediaUrls.some(isLegacyLocalUrl)) {
      const nextMedia: string[] = [];
      let mediaChanged = false;
      for (let i = 0; i < data.mediaUrls.length; i++) {
        const u = data.mediaUrls[i];
        if (isLegacyLocalUrl(u)) {
          const next = await migrateSingleUrl(u, 'posts', d.id, `media_${i}`);
          if (next) {
            nextMedia.push(next);
            mediaChanged = true;
            continue;
          }
        }
        nextMedia.push(u);
      }
      if (mediaChanged) patch.mediaUrls = nextMedia;
    }
    if (Object.keys(patch).length > 0) {
      await updateDoc(d.ref, { ...patch, updatedAt: now });
      report.updatedDocs += 1;
    }
  }

  // 2. Portfolio items
  const portSnap = await getDocs(collection(db, 'portfolio_items'));
  for (const d of portSnap.docs) {
    const data = d.data() as PortfolioItem;
    if (isLegacyLocalUrl(data.imageUrl)) {
      const next = await migrateSingleUrl(data.imageUrl, 'portfolio_items', d.id, 'image');
      if (next) {
        await updateDoc(d.ref, { imageUrl: next });
        report.updatedDocs += 1;
      }
    }
  }

  // 3. Videos
  const videosSnap = await getDocs(collection(db, 'videos'));
  for (const d of videosSnap.docs) {
    const data = d.data() as ShortVideo;
    const patch: Record<string, unknown> = {};
    if (isLegacyLocalUrl(data.videoUrl)) {
      const next = await migrateSingleUrl(data.videoUrl, 'videos', d.id, 'video');
      if (next) patch.videoUrl = next;
    }
    if (isLegacyLocalUrl(data.posterUrl)) {
      const next = await migrateSingleUrl(data.posterUrl, 'videos', d.id, 'poster');
      if (next) patch.posterUrl = next;
    }
    if (isLegacyLocalUrl(data.photographerAvatar)) {
      const next = await migrateSingleUrl(data.photographerAvatar, 'videos', d.id, 'avatar');
      if (next) patch.photographerAvatar = next;
    }
    if (Object.keys(patch).length > 0) {
      await updateDoc(d.ref, patch);
      report.updatedDocs += 1;
    }
  }

  // 4. Photographers
  const photogSnap = await getDocs(collection(db, 'photographers'));
  for (const d of photogSnap.docs) {
    const data = d.data() as PhotographerProfile;
    const patch: Record<string, unknown> = {};
    if (isLegacyLocalUrl(data.avatarUrl)) {
      const next = await migrateSingleUrl(data.avatarUrl, 'photographers', d.id, 'avatar');
      if (next) patch.avatarUrl = next;
    }
    if (isLegacyLocalUrl(data.coverUrl)) {
      const next = await migrateSingleUrl(data.coverUrl, 'photographers', d.id, 'cover');
      if (next) patch.coverUrl = next;
    }
    if (Object.keys(patch).length > 0) {
      await updateDoc(d.ref, { ...patch, updatedAt: now });
      report.updatedDocs += 1;
    }
  }

  // 5. Users
  const usersSnap = await getDocs(collection(db, 'users'));
  for (const d of usersSnap.docs) {
    const data = d.data() as UserAccount;
    const patch: Record<string, unknown> = {};
    if (isLegacyLocalUrl(data.avatarUrl)) {
      const next = await migrateSingleUrl(data.avatarUrl, 'users', d.id, 'avatar');
      if (next) patch.avatarUrl = next;
    }
    if (isLegacyLocalUrl(data.coverUrl)) {
      const next = await migrateSingleUrl(data.coverUrl, 'users', d.id, 'cover');
      if (next) patch.coverUrl = next;
    }
    if (Object.keys(patch).length > 0) {
      await updateDoc(d.ref, { ...patch, updatedAt: now });
      report.updatedDocs += 1;
    }
  }

  await logAdminAction({
    adminUid: admin.uid,
    adminEmail: admin.email,
    action: 'MIGRATE_LEGACY_MEDIA',
    targetType: 'storage',
    targetId: 'legacy_uploads',
    summary: `Migrated ${report.migratedAssets} assets across ${report.updatedDocs} docs (skipped missing: ${report.skippedMissing})`,
  });

  return report;
}

