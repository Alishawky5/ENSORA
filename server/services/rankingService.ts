import {
  normalizeEgyptGovernorate,
  tryMatchEgyptGovernorate,
} from '../../src/lib/egyptGovernorates.ts';
import type { PhotographerProfile } from '../../src/types/platform.ts';
import { AppError } from '../middleware/security.ts';

export type RankingCohort = 'top10' | 'top20' | 'top50';
export type FeaturedSlotTier = 'basic_50' | 'pro_20';

export const FEATURED_TIER_CAPACITY: Record<FeaturedSlotTier, number> = {
  basic_50: 50,
  pro_20: 20,
};

export const COHORT_LIMITS: Record<RankingCohort, number> = {
  top10: 10,
  top20: 20,
  top50: 50,
};

export interface RankedPhotographerEntry {
  rank: number;
  uid: string;
  displayName: string;
  city: string;
  specialties: string[];
  organicScore: number;
  rating: number | null;
  reviewsCount: number;
  followersCount: number;
  completedBookingsCount: number;
  verifiedReviewsMetThreshold: boolean;
  isFeatured: boolean;
  featuredTierSlot?: string;
}

/**
 * Computes strictly organic quality & reputation score.
 * Paid packages, prices, or batch purchases NEVER influence organic ranking.
 */
export function calculateOrganicRankingScore(
  profile: PhotographerProfile,
  minVerifiedReviews = 3
): number {
  const reviewsCount = Math.max(0, profile.reviewsCount || 0);
  const rawRating = Math.max(0, Math.min(5, profile.rating || 0));
  const followers = Math.max(0, profile.followersCount || 0);
  const completedBookings = Math.max(0, profile.completedBookingsCount || 0);

  // Bayesian weighted rating so 1-review 5.0 doesn't beat established creators
  const priorMean = 4.0;
  const priorWeight = minVerifiedReviews;
  const bayesianRating =
    reviewsCount > 0
      ? (rawRating * reviewsCount + priorMean * priorWeight) / (reviewsCount + priorWeight)
      : 0;

  const reputationPoints = bayesianRating * 20; // up to 100
  const reviewVolumePoints = Math.min(40, Math.log10(reviewsCount + 1) * 28);
  const followerPoints = Math.min(30, Math.log10(followers + 1) * 10);
  const completionPoints = Math.min(30, completedBookings * 2.5);
  const verifiedPenalty = reviewsCount < minVerifiedReviews ? 0.55 : 1.0;

  return Number(
    ((reputationPoints + reviewVolumePoints + followerPoints + completionPoints) * verifiedPenalty).toFixed(2)
  );
}

export function buildOrganicRanking(
  profiles: PhotographerProfile[],
  opts: {
    cohort?: RankingCohort;
    city?: string;
    specialty?: string;
    minVerifiedReviews?: number;
  }
): RankedPhotographerEntry[] {
  const cohort = opts.cohort || 'top10';
  const minReviews = opts.minVerifiedReviews ?? 3;
  const cap = COHORT_LIMITS[cohort];
  let normalizedQueryCity = '';
  if (opts.city && opts.city.trim()) {
    const matched = tryMatchEgyptGovernorate(opts.city);
    if (!matched) {
      throw new AppError(
        400,
        'NON_EGYPT_LOCATION_FORBIDDEN',
        'Only Egyptian governorates and cities are supported for ranking filters.'
      );
    }
    normalizedQueryCity = matched.ar;
  }

  const eligible = profiles.filter((p) => {
    if (!p.isActive) return false;
    const vis = p.visibility || 'PUBLIC';
    if (vis !== 'PUBLIC') return false;
    const photogCity = normalizeEgyptGovernorate(p.city, 'القاهرة');
    if (normalizedQueryCity && photogCity !== normalizedQueryCity) return false;
    if (opts.specialty && !(p.specialties || []).includes(opts.specialty)) return false;
    return true;
  });

  const scored = eligible
    .map((p) => ({
      profile: p,
      score: calculateOrganicRankingScore(p, minReviews),
    }))
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      const rDiff = (b.profile.reviewsCount || 0) - (a.profile.reviewsCount || 0);
      if (rDiff !== 0) return rDiff;
      return (b.profile.followersCount || 0) - (a.profile.followersCount || 0);
    })
    .slice(0, cap);

  return scored.map(({ profile, score }, idx) => {
    const reviewsCount = Math.max(0, profile.reviewsCount || 0);
    const meetsThreshold = reviewsCount >= minReviews;
    return {
      rank: idx + 1,
      uid: profile.uid,
      displayName: profile.displayName,
      city: normalizeEgyptGovernorate(profile.city, 'القاهرة'),
      specialties: profile.specialties,
      organicScore: score,
      rating: meetsThreshold ? Number((profile.rating || 0).toFixed(2)) : null,
      reviewsCount,
      followersCount: profile.followersCount || 0,
      completedBookingsCount: profile.completedBookingsCount || 0,
      verifiedReviewsMetThreshold: meetsThreshold,
      isFeatured: Boolean(profile.isFeatured),
      featuredTierSlot: profile.featuredTierSlot || undefined,
    };
  });
}

export function validateFeaturedSlotCapacity(
  profiles: PhotographerProfile[],
  tier: FeaturedSlotTier,
  targetUid: string
) {
  const capacity = FEATURED_TIER_CAPACITY[tier];
  const currentOccupants = profiles.filter(
    (p) => p.isActive && p.featuredTierSlot === tier && p.uid !== targetUid
  );
  if (currentOccupants.length >= capacity) {
    throw new AppError(
      409,
      'FEATURED_SLOT_CAPACITY_REACHED',
      `Featured slot tier '${tier}' has reached its maximum capacity of ${capacity} creators.`
    );
  }
  return {
    tier,
    used: currentOccupants.length + 1,
    capacity,
    remaining: Math.max(0, capacity - (currentOccupants.length + 1)),
  };
}
