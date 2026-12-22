import {
  filterEgyptGovernorates,
  normalizeEgyptGovernorate,
} from '../../src/lib/egyptGovernorates.ts';
import type { BookingRequest, PhotographerProfile, VisibilityLevel } from '../../src/types/platform.ts';

export interface PublicPhotographerDTO {
  uid: string;
  displayName: string;
  handle?: string;
  avatarUrl?: string;
  coverUrl?: string;
  bio?: string;
  specialties: string[];
  city: string;
  workAreas?: string[];
  startingPrice?: number;
  currency?: string;
  rating: number | null;
  reviewsCount: number;
  verifiedReviewsMetThreshold: boolean;
  followersCount?: number;
  completedBookingsCount?: number;
  currentPackageId: string;
  subscriptionEndsAt?: string;
  isFeatured?: boolean;
  featuredTierSlot?: 'basic_50' | 'pro_20' | '';
  visibility: VisibilityLevel;
  nameNeonGlow?: boolean;
  neonColor?: string;
  businessPhone?: string;
  instagramUrl?: string;
  websiteUrl?: string;
  createdAt: string;
  updatedAt: string;
}

export function canViewProfile(
  profile: Pick<PhotographerProfile, 'uid' | 'isActive' | 'visibility'>,
  opts: { viewerUid?: string | null; isAdmin?: boolean; isDirectLookup?: boolean }
): boolean {
  if (opts.isAdmin) return true;
  if (opts.viewerUid && opts.viewerUid === profile.uid) return true;
  if (!profile.isActive) return false;

  const vis: VisibilityLevel = profile.visibility || 'PUBLIC';
  if (vis === 'PRIVATE') return false;
  if (vis === 'UNLISTED') return Boolean(opts.isDirectLookup);
  return true;
}

export function serializePhotographerPublic(
  profile: PhotographerProfile,
  opts: {
    viewerUid?: string | null;
    isAdmin?: boolean;
    minVerifiedReviews?: number;
    enableRatings?: boolean;
  }
): PublicPhotographerDTO {
  const isOwnerOrAdmin = Boolean(opts.isAdmin || (opts.viewerUid && opts.viewerUid === profile.uid));
  const minReviews = opts.minVerifiedReviews ?? 3;
  const reviewsCount = Math.max(0, profile.reviewsCount || 0);
  const meetsThreshold = reviewsCount >= minReviews;
  const ratingsEnabled = opts.enableRatings !== false;

  const showStats = isOwnerOrAdmin || !profile.hideStats;
  const showLinks = isOwnerOrAdmin || !profile.hideSocialLinks;
  const normalizedCity = normalizeEgyptGovernorate(profile.city, 'القاهرة');

  return {
    uid: profile.uid,
    displayName: profile.displayName,
    handle: profile.handle,
    avatarUrl: profile.avatarUrl,
    coverUrl: profile.coverUrl,
    bio: profile.bio,
    specialties: profile.specialties,
    city: normalizedCity,
    workAreas: filterEgyptGovernorates(profile.workAreas, normalizedCity),
    startingPrice: profile.startingPrice,
    currency: profile.currency || 'EGP',
    rating:
      ratingsEnabled && (meetsThreshold || isOwnerOrAdmin)
        ? Number((profile.rating || 0).toFixed(2))
        : null,
    reviewsCount,
    verifiedReviewsMetThreshold: meetsThreshold,
    followersCount: showStats ? profile.followersCount || 0 : undefined,
    completedBookingsCount: showStats ? profile.completedBookingsCount || 0 : undefined,
    currentPackageId: profile.currentPackageId,
    subscriptionEndsAt: profile.subscriptionEndsAt,
    isFeatured: profile.isFeatured,
    featuredTierSlot: profile.featuredTierSlot,
    visibility: profile.visibility || 'PUBLIC',
    nameNeonGlow: profile.nameNeonGlow,
    neonColor: profile.neonColor,
    businessPhone: profile.showPhone || isOwnerOrAdmin ? profile.businessPhone : undefined,
    instagramUrl: showLinks ? profile.instagramUrl : undefined,
    websiteUrl: showLinks ? profile.websiteUrl : undefined,
    createdAt: profile.createdAt,
    updatedAt: profile.updatedAt,
  };
}

export function serializeBookingForViewer(
  booking: BookingRequest,
  opts: { viewerUid: string; isAdmin?: boolean }
): BookingRequest {
  if (opts.isAdmin || opts.viewerUid === booking.clientId) {
    return booking;
  }
  if (opts.viewerUid === booking.photographerId) {
    // Only share client direct phone/email once photographer accepted (or allow inquiry review without leaking sensitive email before accept)
    const allowDirectContact = booking.status === 'accepted' || booking.status === 'completed';
    return {
      ...booking,
      clientEmail: allowDirectContact ? booking.clientEmail : undefined,
      clientPhone: allowDirectContact ? booking.clientPhone : undefined,
    };
  }
  throw new Error('FORBIDDEN_BOOKING_ACCESS');
}
