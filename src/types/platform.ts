export type Lang = 'ar' | 'en';
export type ThemeMode = 'light' | 'dark';

export type UserRole = 'photographer' | 'client';
export type AccountStatus = 'active' | 'suspended' | 'temp_banned';

export type ViewName =
  | 'home'
  | 'search'
  | 'plans'
  | 'posts'
  | 'videos'
  | 'chat'
  | 'profile'
  | 'studio'
  | 'admin';

export interface AdminUser {
  uid: string;
  email: string;
  name: string;
  permissions: string[];
  createdBy?: string;
  createdAt: string;
}

export type AvatarShape = 'circle' | 'rounded' | 'square';
export type AvatarFrameStyle = 'classic' | 'amber' | 'neon' | 'minimal';
export type CoverOverlayStyle = 'dark' | 'warm' | 'light' | 'clear';
export type CoverToneFilter = 'none' | 'bw' | 'contrast' | 'vintage';

export interface ProfileMediaStyle {
  avatarPosX?: number;
  avatarPosY?: number;
  avatarZoom?: number;
  avatarShape?: AvatarShape;
  avatarFrame?: AvatarFrameStyle;
  coverPosX?: number;
  coverPosY?: number;
  coverZoom?: number;
  coverOverlay?: CoverOverlayStyle;
  coverFilter?: CoverToneFilter;
}

export interface UserAccount {
  uid: string;
  email: string;
  phone?: string;
  fullName: string;
  username?: string;
  publicId?: string;
  onboardingCompleted?: boolean;
  role: UserRole;
  status: AccountStatus;
  avatarUrl?: string;
  coverUrl?: string;
  mediaStyle?: ProfileMediaStyle;
  termsAccepted: boolean;
  banExpiresAt?: string;
  banExpiresAtMs?: number;
  banReason?: string;
  warningCount?: number;
  lastWarningMessage?: string;
  lastWarningAt?: string;
  createdAt: string;
  updatedAt: string;
}

export type VisibilityLevel = 'PUBLIC' | 'UNLISTED' | 'PRIVATE';

export interface PhotographerProfile {
  uid: string;
  displayName: string;
  handle?: string;
  username?: string;
  publicId?: string;
  avatarUrl?: string;
  coverUrl?: string;
  mediaStyle?: ProfileMediaStyle;
  busyDates?: string[];
  bio?: string;
  specialties: string[];
  city: string;
  workAreas?: string[];
  startingPrice?: number;
  currency?: string;
  rating?: number;
  reviewsCount?: number;
  profileRatingsCount?: number;
  followersCount?: number;
  completedBookingsCount?: number;
  currentPackageId: string;
  activeBatchId?: string;
  subscriptionEndsAt?: string;
  galleryCount?: number;
  videosCount?: number;
  postsCount?: number;
  storageUsedMb?: number;
  isActive: boolean;
  isFeatured?: boolean;
  featuredTierSlot?: 'basic_50' | 'pro_20' | '';
  visibility?: VisibilityLevel;
  hideEquipment?: boolean;
  hideSocialLinks?: boolean;
  hideStats?: boolean;
  nameNeonGlow?: boolean;
  neonColor?: string;
  showPhone?: boolean;
  businessPhone?: string;
  instagramUrl?: string;
  websiteUrl?: string;
  lastReviewId?: string;
  lastCompletedBookingId?: string;
  lastBusyBookingId?: string;
  createdAt: string;
  updatedAt: string;
}

export type FeatureCategory = 'media' | 'visibility' | 'contact' | 'social';

export interface FeatureDefinition {
  key: string;
  labelAr: string;
  labelEn: string;
  category: FeatureCategory;
  isEnabledGlobally: boolean;
  createdAt?: string;
}

export interface PackageLimits {
  maxPhotos: number;
  maxVideos: number;
  maxPosts: number;
  maxStorageMb: number;
  maxVideoDurationSec?: number;
}

export type PackageThemePreset =
  | 'obsidian_gold'
  | 'champagne_editorial'
  | 'platinum_studio'
  | 'minimal_slate';

export interface SubscriptionPackage {
  id: string;
  nameAr: string;
  nameEn: string;
  taglineAr?: string;
  taglineEn?: string;
  descriptionAr?: string;
  descriptionEn?: string;
  themePreset?: PackageThemePreset;
  price: number;
  discountPrice?: number;
  currency: string;
  durationDays: number;
  isActive: boolean;
  showOnHome: boolean;
  homeOrder: number;
  homeDisplayLimit?: number;
  batchMaxSubscribers?: number;
  features: Record<string, boolean>;
  limits: PackageLimits;
  createdAt?: string;
  updatedAt?: string;
}

export type BatchStatus = 'upcoming' | 'open' | 'active' | 'expired' | 'cancelled';

export interface SubscriptionBatch {
  id: string;
  packageId: string;
  packageNameAr?: string;
  packageNameEn?: string;
  titleAr: string;
  titleEn: string;
  registrationOpensAt: string;
  registrationDurationHours?: number;
  registrationClosesAt: string;
  benefitStartsAt: string;
  benefitDurationDays?: number;
  benefitEndsAt: string;
  priceSnapshot: number;
  currencySnapshot: string;
  featuresSnapshot: Record<string, boolean>;
  limitsSnapshot: PackageLimits;
  maxSubscribers?: number;
  subscribersCount?: number;
  lastSubscriptionId?: string;
  status: BatchStatus;
  createdAt?: string;
  updatedAt?: string;
}

export interface BatchSubscription {
  id: string;
  photographerId: string;
  photographerName?: string;
  batchId: string;
  packageId: string;
  packageNameEn?: string;
  pricePaid: number;
  currency: string;
  paymentMode: 'direct' | 'prototype_test';
  paymentMethod?: string;
  paymentReference?: string;
  status: 'active' | 'expired' | 'cancelled';
  benefitStartsAt?: string;
  benefitEndsAt?: string;
  featuresSnapshot?: Record<string, boolean>;
  limitsSnapshot?: PackageLimits;
  joinedAt: string;
}

export interface PortfolioItem {
  id: string;
  photographerId: string;
  albumTitle: string;
  title: string;
  imageUrl: string;
  cameraInfo?: string;
  sizeMb?: number;
  sharesCount?: number;
  visibility?: VisibilityLevel;
  isHidden: boolean;
  createdAt: string;
}

export interface Post {
  id: string;
  photographerId: string;
  photographerName: string;
  photographerAvatar?: string;
  caption: string;
  hashtags?: string[];
  mediaUrls: string[];
  likesCount: number;
  commentsCount: number;
  sharesCount: number;
  repostedFromPostId?: string;
  repostedFromAuthorId?: string;
  repostedFromAuthorName?: string;
  repostedFromAuthorAvatar?: string;
  repostedFromCaption?: string;
  visibility?: VisibilityLevel;
  isHidden: boolean;
  lastCommentId?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface PostComment {
  id: string;
  postId: string;
  authorId: string;
  authorName: string;
  authorAvatar?: string;
  parentCommentId?: string | null;
  text: string;
  createdAt: string;
}

export interface ShortVideo {
  id: string;
  photographerId: string;
  photographerName: string;
  photographerAvatar?: string;
  title: string;
  description?: string;
  videoUrl: string;
  posterUrl?: string;
  durationSec?: number;
  likesCount: number;
  sharesCount: number;
  isPublicInFeed: boolean;
  visibility?: VisibilityLevel;
  isHidden: boolean;
  createdAt: string;
}

export interface Conversation {
  id: string;
  participantIds: string[];
  clientId: string;
  clientName?: string;
  clientAvatar?: string;
  photographerId: string;
  photographerName?: string;
  photographerAvatar?: string;
  lastMessageText?: string;
  lastMessageAt?: string;
  lastSenderId?: string;
  clientUnreadCount?: number;
  photographerUnreadCount?: number;
  createdAt: string;
}

export interface ChatMessage {
  id: string;
  senderId: string;
  text: string;
  mediaUrl?: string;
  mediaType?: 'image';
  status: 'sent' | 'read';
  createdAt: string;
}

export type NotificationType =
  | 'message'
  | 'like'
  | 'comment'
  | 'reply'
  | 'repost'
  | 'rating'
  | 'payment_request'
  | 'subscription'
  | 'booking'
  | 'expiry_warning'
  | 'expired'
  | 'system';

export interface AppNotification {
  id: string;
  recipientId: string;
  type: NotificationType;
  titleAr: string;
  titleEn: string;
  bodyAr?: string;
  bodyEn?: string;
  linkView?: ViewName;
  linkTargetId?: string;
  isRead: boolean;
  createdAt: string;
}

export interface Report {
  id: string;
  reporterId: string;
  reporterName?: string;
  targetType: 'post' | 'video' | 'photographer' | 'conversation' | 'user';
  targetId: string;
  reason: string;
  details?: string;
  status: 'pending' | 'reviewed' | 'resolved' | 'dismissed';
  adminNotes?: string;
  createdAt: string;
  updatedAt?: string;
}

export type PaymentMethodKey =
  | 'vodafone_cash'
  | 'etisalat_cash'
  | 'orange_cash'
  | 'we_pay'
  | 'instapay'
  | 'fawry';

export type PaymentRequestStatus = 'pending' | 'approved' | 'rejected';

export interface PaymentRequest {
  id: string;
  userId: string;
  userEmail: string;
  userName: string;
  packageId: string;
  packageNameAr: string;
  packageNameEn: string;
  batchId?: string;
  amount: number;
  currency: string;
  paymentMethodKey: PaymentMethodKey;
  paymentMethodLabel: string;
  walletAccount: string;
  senderPhoneOrRef: string;
  notes?: string;
  promoCode?: string;
  originalAmount?: number;
  discountAmount?: number;
  status: PaymentRequestStatus;
  createdAt: string;
  reviewedAt?: string;
  reviewedBy?: string;
}

export type PromoDiscountType = 'percent' | 'fixed';
export type PromoAppliesTo = 'packages' | 'bookings' | 'both';

export interface PromoCode {
  id: string;
  code: string;
  titleAr: string;
  titleEn: string;
  appliesTo: PromoAppliesTo;
  discountType: PromoDiscountType;
  discountValue: number;
  maxDiscountAmount?: number;
  minOrderAmount?: number;
  maxUses: number;
  usedCount: number;
  expiresAt?: string;
  isActive: boolean;
  createdBy?: string;
  lastUsedCollection?: 'bookings' | 'payment_requests';
  lastUsedId?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface SearchPageConfig {
  titleAr?: string;
  titleEn?: string;
  allowedPackageIds?: string[];
  showSearchInput?: boolean;
  showSpecialtyFilter?: boolean;
  showCityFilter?: boolean;
  showPriceFilter?: boolean;
  showRatingSort?: boolean;
  showFollowersSort?: boolean;
  showLocationSort?: boolean;
  allowedSpecialties?: string[];
  allowedCities?: string[];
  defaultSort?: 'rating' | 'price_asc' | 'followers';
  defaultCity?: string;
  defaultSpecialty?: string;
  defaultMinPrice?: string;
  defaultMaxPrice?: string;
  maxResults?: number;
}

export interface SiteControlsConfig {
  enablePosts?: boolean;
  enableVideos?: boolean;
  enableChat?: boolean;
  enableRegistration?: boolean;
  heroTitleAr?: string;
  heroTitleEn?: string;
  heroLeadAr?: string;
  heroLeadEn?: string;
}

export interface PlatformSettings {
  fallbackPackageId: string;
  enableRatings: boolean;
  demoEnabled?: boolean;
  siteTitleAr?: string;
  siteTitleEn?: string;
  announcementAr?: string;
  announcementEn?: string;
  paymentMethods?: Partial<Record<PaymentMethodKey, string>>;
  homeShowcasePackageIds?: string[];
  homeShowcaseLimit?: number;
  adminNotifyUids?: string[];
  searchConfig?: SearchPageConfig;
  siteControls?: SiteControlsConfig;
  updatedAt?: string;
}

export interface AuditLog {
  id: string;
  adminUid: string;
  adminEmail: string;
  action: string;
  targetType?: string;
  targetId?: string;
  summary: string;
  createdAt: string;
}

export interface Review {
  id: string;
  photographerId: string;
  clientId: string;
  clientName: string;
  rating: number;
  comment?: string;
  bookingId?: string;
  verifiedBooking?: boolean;
  isDemoSeed?: boolean;
  createdAt: string;
}

export interface ProfileRating {
  id: string;
  photographerId: string;
  raterId: string;
  raterName: string;
  raterAvatar?: string;
  rating: number;
  comment?: string;
  createdAt: string;
  updatedAt: string;
}

export type BookingStatus = 'pending' | 'accepted' | 'rejected' | 'cancelled' | 'completed';

export interface BookingRequest {
  id: string;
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
  originalAmount?: number;
  discountAmount?: number;
  promoCode?: string;
  currency?: string;
  notes?: string;
  status: BookingStatus;
  statusReason?: string;
  createdAt: string;
  updatedAt: string;
}

export type MediaPurpose =
  | 'avatar'
  | 'cover'
  | 'post'
  | 'portfolio'
  | 'chat'
  | 'general';

export type MediaLinkStatus = 'uploaded' | 'linked' | 'link_failed';

export type MediaLinkedCollection =
  | ''
  | 'users'
  | 'photographers'
  | 'posts'
  | 'portfolio_items'
  | 'videos'
  | 'messages';

export interface MediaAsset {
  id: string;
  ownerUid: string;
  provider: 'cloudinary';
  secureUrl: string;
  publicId: string;
  resourceType: 'image';
  format?: string;
  mimeType: string;
  bytes: number;
  sizeMb: number;
  width?: number;
  height?: number;
  visibility: VisibilityLevel;
  purpose?: MediaPurpose;
  folder?: string;
  sha256?: string;
  linkedCollection?: MediaLinkedCollection;
  linkedRecordId?: string;
  linkError?: string;
  status: MediaLinkStatus;
  createdAt: string;
  updatedAt: string;
}

export interface AccountDeletionJob {
  uid: string;
  status: 'in_progress' | 'completed' | 'partial_retry_needed';
  startedAt: string;
  updatedAt: string;
  completedAt?: string;
  attempts: number;
  deletedCollections: string[];
  pendingCloudinaryAssets: Array<{ publicId: string; resourceType: 'image' | 'video' }>;
  failedSteps: string[];
  lastError?: string;
}
