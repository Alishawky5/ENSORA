import type {
  BatchStatus,
  BatchSubscription,
  FeatureDefinition,
  PackageLimits,
  PhotographerProfile,
  PlatformSettings,
  SubscriptionBatch,
  SubscriptionPackage,
} from '../types/platform.ts';

export interface EffectiveEntitlements {
  packageId: string;
  packageNameAr: string;
  packageNameEn: string;
  isBatchActive: boolean;
  batchExpiresAt?: string;
  daysRemaining?: number;
  features: Record<string, boolean>;
  limits: PackageLimits;
}

const DEFAULT_LIMITS: PackageLimits = {
  maxPhotos: 6,
  maxVideos: 0,
  maxPosts: 3,
  maxStorageMb: 50,
};

/**
 * Computes real-time batch lifecycle status from timestamps.
 */
export function computeBatchStatus(batch: SubscriptionBatch, now = new Date()): BatchStatus {
  if (batch.status === 'cancelled') return 'cancelled';
  const regOpen = new Date(batch.registrationOpensAt).getTime();
  const regClose = new Date(batch.registrationClosesAt).getTime();
  const benStart = new Date(batch.benefitStartsAt).getTime();
  const benEnd = new Date(batch.benefitEndsAt).getTime();
  const ts = now.getTime();

  if (ts > benEnd) return 'expired';
  if (ts >= regOpen && ts <= regClose) return 'open';
  if (ts >= benStart && ts <= benEnd) return 'active';
  if (ts < regOpen) return 'upcoming';
  return 'active';
}

/**
 * Resolves a photographer's effective permissions dynamically from their active batch subscription
 * or fallback/current package — NEVER hardcoding package names or tiers!
 */
export function resolvePhotographerEntitlements(
  photographer: PhotographerProfile | null | undefined,
  packages: SubscriptionPackage[],
  featureDefinitions: FeatureDefinition[],
  activeSubscription?: BatchSubscription | null,
  settings?: PlatformSettings | null,
  isAdmin = false
): EffectiveEntitlements {
  const now = Date.now();
  const globalDisabled = new Set(
    featureDefinitions.filter((f) => !f.isEnabledGlobally).map((f) => f.key)
  );

  const applyGlobalMask = (features: Record<string, boolean>) => {
    const out: Record<string, boolean> = {};
    for (const [key, val] of Object.entries(features)) {
      out[key] = Boolean(val) && !globalDisabled.has(key);
    }
    return out;
  };

  if (isAdmin) {
    const adminFeatures: Record<string, boolean> = {
      allow_albums: true,
      allow_video_upload: true,
      allow_video_public: true,
      allow_social_links: true,
      allow_phone_display: true,
      allow_posts: true,
      allow_vip_badge: true,
    };
    for (const fd of featureDefinitions) {
      adminFeatures[fd.key] = true;
    }
    return {
      packageId: 'pkg_vip',
      packageNameAr: 'صلاحية الإدارة الكاملة',
      packageNameEn: 'Full Admin Access',
      isBatchActive: true,
      daysRemaining: 9999,
      features: adminFeatures,
      limits: {
        maxPhotos: 999999,
        maxVideos: 999999,
        maxPosts: 999999,
        maxStorageMb: 999999,
      },
    };
  }

  // 1. Check active batch subscription snapshot first
  if (
    activeSubscription &&
    activeSubscription.status === 'active' &&
    activeSubscription.benefitEndsAt &&
    new Date(activeSubscription.benefitEndsAt).getTime() > now
  ) {
    const pkg = packages.find((p) => p.id === activeSubscription.packageId);
    const msLeft = new Date(activeSubscription.benefitEndsAt).getTime() - now;
    const rawLimits = activeSubscription.limitsSnapshot || pkg?.limits || DEFAULT_LIMITS;
    return {
      packageId: activeSubscription.packageId,
      packageNameAr: pkg?.nameAr || activeSubscription.packageNameEn || 'باقة نشطة',
      packageNameEn: pkg?.nameEn || activeSubscription.packageNameEn || 'Active Plan',
      isBatchActive: true,
      batchExpiresAt: activeSubscription.benefitEndsAt,
      daysRemaining: Math.max(1, Math.ceil(msLeft / (1000 * 60 * 60 * 24))),
      features: applyGlobalMask(activeSubscription.featuresSnapshot || pkg?.features || {}),
      limits: {
        ...DEFAULT_LIMITS,
        ...rawLimits,
      },
    };
  }

  // 2. Check if photographer has a valid unexpired subscriptionEndsAt on their profile
  const fallbackId = settings?.fallbackPackageId || packages[packages.length - 1]?.id || 'pkg_free';
  const hasValidProfileSub =
    photographer?.subscriptionEndsAt && new Date(photographer.subscriptionEndsAt).getTime() > now;

  const targetPkgId = hasValidProfileSub
    ? photographer?.currentPackageId || fallbackId
    : fallbackId;

  const matchedPkg =
    packages.find((p) => p.id === targetPkgId) ||
    packages.find((p) => p.id === fallbackId) ||
    packages[0];

  if (matchedPkg) {
    const msLeft =
      hasValidProfileSub && photographer?.subscriptionEndsAt
        ? new Date(photographer.subscriptionEndsAt).getTime() - now
        : 0;
    const rawLimits = matchedPkg.limits || DEFAULT_LIMITS;
    return {
      packageId: matchedPkg.id,
      packageNameAr: matchedPkg.nameAr,
      packageNameEn: matchedPkg.nameEn,
      isBatchActive: Boolean(hasValidProfileSub),
      batchExpiresAt: hasValidProfileSub ? photographer?.subscriptionEndsAt : undefined,
      daysRemaining: msLeft > 0 ? Math.max(1, Math.ceil(msLeft / (1000 * 60 * 60 * 24))) : undefined,
      features: applyGlobalMask(matchedPkg.features || {}),
      limits: {
        ...DEFAULT_LIMITS,
        ...rawLimits,
      },
    };
  }

  return {
    packageId: fallbackId,
    packageNameAr: 'أساسي',
    packageNameEn: 'Base',
    isBatchActive: false,
    features: {},
    limits: DEFAULT_LIMITS,
  };
}

export function hasDynamicFeature(
  entitlements: EffectiveEntitlements,
  featureKey: string
): boolean {
  return Boolean(entitlements.features[featureKey]);
}

/**
 * Returns true if the photographer is subscribed to any active paid/non-free subscription package.
 */
export function isSubscribedPhotographer(
  photographer: Pick<PhotographerProfile, 'currentPackageId' | 'subscriptionEndsAt'> | null | undefined,
  packages: SubscriptionPackage[],
  settings?: PlatformSettings | null
): boolean {
  if (!photographer || !photographer.currentPackageId) return false;
  const freePkgId = settings?.fallbackPackageId || 'pkg_free';
  if (photographer.currentPackageId === freePkgId || photographer.currentPackageId === 'pkg_free') {
    return false;
  }
  if (photographer.subscriptionEndsAt) {
    const endsAt = new Date(photographer.subscriptionEndsAt).getTime();
    if (!Number.isNaN(endsAt) && endsAt <= Date.now()) {
      return false;
    }
  }
  const pkg = packages.find((p) => p.id === photographer.currentPackageId);
  if (!pkg) return photographer.currentPackageId !== 'pkg_free';
  return pkg.id !== freePkgId && pkg.id !== 'pkg_free';
}

export interface NeonPresetOption {
  hex: string;
  labelAr: string;
  labelEn: string;
}

export const NEON_COLOR_PRESETS: NeonPresetOption[] = [
  { hex: '#F59E0B', labelAr: 'ذهبي ملكي', labelEn: 'Royal Gold' },
  { hex: '#38BDF8', labelAr: 'أزرق سماوي هادئ', labelEn: 'Calm Cyan' },
  { hex: '#34D399', labelAr: 'زمردي مريح', labelEn: 'Soft Emerald' },
  { hex: '#A78BFA', labelAr: 'بنفسجي ناعم', labelEn: 'Soft Violet' },
  { hex: '#FB7185', labelAr: 'وردي مرجاني', labelEn: 'Warm Rose' },
  { hex: '#2DD4BF', labelAr: 'تركواز', labelEn: 'Teal Mist' },
  { hex: '#FACC15', labelAr: 'شمس ذهبية', labelEn: 'Sunbeam' },
  { hex: '#818CF8', labelAr: 'نيلي هادئ', labelEn: 'Indigo Glow' },
];

export function normalizeHexColor(hex?: string | null): string | null {
  if (!hex || typeof hex !== 'string') return null;
  const trimmed = hex.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed;
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const r = trimmed[1];
    const g = trimmed[2];
    const b = trimmed[3];
    return `#${r}${r}${g}${g}${b}${b}`;
  }
  return null;
}

export function hexToRgba(hex: string, alpha: number): string {
  const norm = normalizeHexColor(hex) || '#F59E0B';
  const r = parseInt(norm.slice(1, 3), 16);
  const g = parseInt(norm.slice(3, 5), 16);
  const b = parseInt(norm.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function resolveNeonColor(
  photographer: Pick<
    PhotographerProfile,
    'currentPackageId' | 'subscriptionEndsAt' | 'neonColor'
  > | null | undefined,
  packages: SubscriptionPackage[]
): string {
  const custom = normalizeHexColor(photographer?.neonColor);
  if (custom) return custom;
  const pkg = packages.find((p) => p.id === photographer?.currentPackageId);
  if (pkg?.themePreset === 'obsidian_gold' || photographer?.currentPackageId === 'pkg_vip') {
    return '#F59E0B';
  }
  if (pkg?.themePreset === 'champagne_editorial' || photographer?.currentPackageId === 'pkg_gold') {
    return '#FBBF24';
  }
  if (pkg?.themePreset === 'platinum_studio' || photographer?.currentPackageId === 'pkg_silver') {
    return '#38BDF8';
  }
  return '#F59E0B';
}

export function hasNeonEffect(
  photographer: Pick<
    PhotographerProfile,
    'currentPackageId' | 'subscriptionEndsAt' | 'nameNeonGlow'
  > | null | undefined,
  packages: SubscriptionPackage[],
  settings?: PlatformSettings | null
): boolean {
  if (!isSubscribedPhotographer(photographer, packages, settings)) return false;
  return photographer?.nameNeonGlow !== false;
}

export function getNeonStyleVars(
  photographer: Pick<
    PhotographerProfile,
    'currentPackageId' | 'subscriptionEndsAt' | 'nameNeonGlow' | 'neonColor'
  > | null | undefined,
  packages: SubscriptionPackage[],
  settings?: PlatformSettings | null
): Record<string, string> | undefined {
  if (!hasNeonEffect(photographer, packages, settings)) return undefined;
  const hex = resolveNeonColor(photographer, packages);
  return {
    '--kadr-neon': hex,
    '--kadr-neon-border': hexToRgba(hex, 0.72),
    '--kadr-neon-glow-1': hexToRgba(hex, 0.42),
    '--kadr-neon-glow-2': hexToRgba(hex, 0.2),
    '--kadr-neon-soft': hexToRgba(hex, 0.12),
    '--kadr-neon-soft-2': hexToRgba(hex, 0.05),
    '--kadr-neon-text': hexToRgba(hex, 0.55),
  };
}

