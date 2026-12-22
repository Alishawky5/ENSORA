import { parseYouTubeUrl } from './youtube.ts';

export type CloudinaryImageVariant = 'avatar' | 'thumb' | 'preview' | 'full';

const VARIANT_TRANSFORMS: Record<CloudinaryImageVariant, string> = {
  avatar: 'w_160,h_160,c_fill,g_auto,f_auto,q_auto:good',
  thumb: 'w_480,c_limit,f_auto,q_auto:good',
  preview: 'w_960,c_limit,f_auto,q_auto:good',
  full: 'w_1600,c_limit,f_auto,q_auto:best',
};

const CLOUDINARY_IMAGE_UPLOAD_RE =
  /^(https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/)(.+)$/i;

function hasExistingCloudinaryTransform(restPath: string): boolean {
  const firstSegment = restPath.split('/')[0] || '';
  if (!firstSegment || /^v\d+$/i.test(firstSegment)) {
    return false;
  }
  return /(?:^|,)(?:w_|h_|c_|f_|q_|g_|dpr_|ar_|e_|t_)/.test(firstSegment);
}

export const CLOUDINARY_FREE_PLAN_DEFAULTS = {
  maxImageMb: 10,
  maxImageEdgePx: 1600,
  maxAvatarEdgePx: 720,
  canonicalVariants: ['avatar', 'thumb', 'preview', 'full'] as const,
};

/**
 * Returns an optimized Cloudinary delivery URL (`f_auto`, `q_auto`, canonical width)
 * without mutating the underlying asset URL stored in Firestore.
 */
export function getCloudinaryImageUrl(
  url?: string | null,
  variant: CloudinaryImageVariant = 'preview'
): string {
  if (!url) return '';
  let trimmed = url.trim();
  if (!trimmed) return '';

  if (trimmed.startsWith('/src/assets/images/')) {
    trimmed = `/assets/images/${trimmed.slice('/src/assets/images/'.length)}`;
  }

  const match = CLOUDINARY_IMAGE_UPLOAD_RE.exec(trimmed);
  if (!match) {
    return trimmed;
  }

  const [, prefix, rest] = match;
  if (!rest || hasExistingCloudinaryTransform(rest)) {
    return trimmed;
  }

  const transform = VARIANT_TRANSFORMS[variant] || VARIANT_TRANSFORMS.preview;
  return `${prefix}${transform}/${rest}`;
}

/**
 * Derives a lightweight poster image for YouTube links
 * when no custom image poster was uploaded (or when the poster is a static placeholder asset).
 */
export function getCloudinaryVideoPosterUrl(
  videoUrl?: string | null,
  explicitPosterUrl?: string | null
): string {
  let poster = (explicitPosterUrl || '').trim();
  if (poster.startsWith('/src/assets/images/')) {
    poster = `/assets/images/${poster.slice('/src/assets/images/'.length)}`;
  }
  const isStaticFallback = poster.startsWith('/assets/');
  if (poster && !isStaticFallback) {
    return getCloudinaryImageUrl(poster, 'preview');
  }

  const yt = parseYouTubeUrl(videoUrl);
  if (yt) {
    return yt.thumbnailUrl;
  }

  return poster || '';
}
