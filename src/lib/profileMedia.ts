import type React from 'react';
import type {
  AvatarFrameStyle,
  AvatarShape,
  CoverOverlayStyle,
  CoverToneFilter,
  ProfileMediaStyle,
} from '../types/platform';
import { GENERATED_ASSETS } from './i18n';

export const DEFAULT_PROFILE_MEDIA_STYLE: Required<ProfileMediaStyle> = {
  avatarPosX: 50,
  avatarPosY: 50,
  avatarZoom: 1,
  avatarShape: 'rounded',
  avatarFrame: 'classic',
  coverPosX: 50,
  coverPosY: 50,
  coverZoom: 1,
  coverOverlay: 'dark',
  coverFilter: 'none',
};

export const AVATAR_PRESETS: { id: string; url: string; labelAr: string; labelEn: string }[] = [
  { id: 'lead', url: GENERATED_ASSETS.avatarLead, labelAr: 'بورتريه استوديو', labelEn: 'Studio Portrait' },
  { id: 'fashion', url: GENERATED_ASSETS.fashion, labelAr: 'أزياء وإضاءة', labelEn: 'Fashion Light' },
  { id: 'wedding', url: GENERATED_ASSETS.wedding, labelAr: 'توثيق احترافي', labelEn: 'Editorial Moment' },
  { id: 'brand', url: GENERATED_ASSETS.brandLogo, labelAr: 'شعار LINSORA', labelEn: 'LINSORA Mark' },
];

export const COVER_PRESETS: { id: string; url: string; labelAr: string; labelEn: string }[] = [
  { id: 'studio', url: GENERATED_ASSETS.heroStudio, labelAr: 'استوديو تحريري', labelEn: 'Editorial Studio' },
  { id: 'wedding', url: GENERATED_ASSETS.wedding, labelAr: 'زفاف وإضاءة دافئة', labelEn: 'Warm Wedding' },
  { id: 'arch', url: GENERATED_ASSETS.architecture, labelAr: 'معمار مينيمال', labelEn: 'Minimal Architecture' },
  { id: 'landscape', url: GENERATED_ASSETS.landscape, labelAr: 'طبيعة وآفاق', labelEn: 'Scenic Horizon' },
  { id: 'fashion', url: GENERATED_ASSETS.fashion, labelAr: 'أزياء وبورتريه', labelEn: 'Editorial Fashion' },
];

function clampNumber(val: unknown, min: number, max: number, fallback: number): number {
  if (typeof val !== 'number' || Number.isNaN(val)) return fallback;
  return Math.min(max, Math.max(min, val));
}

export function normalizeProfileMediaStyle(
  style?: ProfileMediaStyle | null,
  fallbackShape: AvatarShape = 'rounded'
): Required<ProfileMediaStyle> {
  return {
    avatarPosX: clampNumber(style?.avatarPosX, 0, 100, DEFAULT_PROFILE_MEDIA_STYLE.avatarPosX),
    avatarPosY: clampNumber(style?.avatarPosY, 0, 100, DEFAULT_PROFILE_MEDIA_STYLE.avatarPosY),
    avatarZoom: clampNumber(style?.avatarZoom, 1, 1.8, DEFAULT_PROFILE_MEDIA_STYLE.avatarZoom),
    avatarShape: style?.avatarShape || fallbackShape,
    avatarFrame: style?.avatarFrame || DEFAULT_PROFILE_MEDIA_STYLE.avatarFrame,
    coverPosX: clampNumber(style?.coverPosX, 0, 100, DEFAULT_PROFILE_MEDIA_STYLE.coverPosX),
    coverPosY: clampNumber(style?.coverPosY, 0, 100, DEFAULT_PROFILE_MEDIA_STYLE.coverPosY),
    coverZoom: clampNumber(style?.coverZoom, 1, 1.6, DEFAULT_PROFILE_MEDIA_STYLE.coverZoom),
    coverOverlay: style?.coverOverlay || DEFAULT_PROFILE_MEDIA_STYLE.coverOverlay,
    coverFilter: style?.coverFilter || DEFAULT_PROFILE_MEDIA_STYLE.coverFilter,
  };
}

export function getAvatarShapeClass(shape?: AvatarShape): string {
  switch (shape) {
    case 'circle':
      return 'rounded-full';
    case 'square':
      return 'rounded-md';
    case 'rounded':
    default:
      return 'rounded-2xl';
  }
}

export function getAvatarFrameClass(frame?: AvatarFrameStyle): string {
  switch (frame) {
    case 'amber':
      return 'border-4 border-amber-400 shadow-lg ring-2 ring-amber-500/30';
    case 'neon':
      return 'border-2 border-white dark:border-zinc-950 ring-2 ring-amber-400 shadow-[0_0_20px_rgba(245,158,11,0.45)]';
    case 'minimal':
      return 'border border-zinc-200 dark:border-zinc-700 shadow-sm';
    case 'classic':
    default:
      return 'border-4 border-white dark:border-zinc-900 shadow-md';
  }
}

export function getAvatarImageStyle(style?: ProfileMediaStyle | null): React.CSSProperties {
  const s = normalizeProfileMediaStyle(style);
  return {
    objectPosition: `${s.avatarPosX}% ${s.avatarPosY}%`,
    transform: s.avatarZoom > 1 ? `scale(${s.avatarZoom})` : undefined,
    transformOrigin: `${s.avatarPosX}% ${s.avatarPosY}%`,
  };
}

export function getCoverImageStyle(style?: ProfileMediaStyle | null): React.CSSProperties {
  const s = normalizeProfileMediaStyle(style);
  let filter: string | undefined;
  switch (s.coverFilter) {
    case 'bw':
      filter = 'grayscale(100%) contrast(1.08)';
      break;
    case 'contrast':
      filter = 'contrast(1.2) saturate(1.1)';
      break;
    case 'vintage':
      filter = 'sepia(0.32) saturate(1.15) contrast(1.04)';
      break;
    default:
      filter = undefined;
  }

  return {
    objectPosition: `${s.coverPosX}% ${s.coverPosY}%`,
    transform: s.coverZoom > 1 ? `scale(${s.coverZoom})` : undefined,
    transformOrigin: `${s.coverPosX}% ${s.coverPosY}%`,
    filter,
  };
}

export function getCoverOverlayClass(overlay?: CoverOverlayStyle): string {
  switch (overlay) {
    case 'warm':
      return 'bg-gradient-to-t from-amber-950/75 via-amber-900/20 to-black/15';
    case 'light':
      return 'bg-gradient-to-t from-black/45 via-black/10 to-transparent';
    case 'clear':
      return 'bg-transparent';
    case 'dark':
    default:
      return 'bg-gradient-to-t from-black/70 via-black/20 to-transparent';
  }
}

export const COVER_FILTER_OPTIONS: { key: CoverToneFilter; labelAr: string; labelEn: string }[] = [
  { key: 'none', labelAr: 'طبيعي', labelEn: 'Natural' },
  { key: 'contrast', labelAr: 'تباين حاد', labelEn: 'Crisp Contrast' },
  { key: 'vintage', labelAr: 'كلاسيكي دافئ', labelEn: 'Warm Vintage' },
  { key: 'bw', labelAr: 'أبيض وأسود', labelEn: 'Monochrome' },
];

export const COVER_OVERLAY_OPTIONS: { key: CoverOverlayStyle; labelAr: string; labelEn: string }[] = [
  { key: 'dark', labelAr: 'تدرج داكن', labelEn: 'Dark Scrim' },
  { key: 'warm', labelAr: 'تدرج ذهبي', labelEn: 'Warm Amber' },
  { key: 'light', labelAr: 'خفيف', labelEn: 'Light Scrim' },
  { key: 'clear', labelAr: 'شفاف كامل', labelEn: 'No Overlay' },
];

export const AVATAR_SHAPE_OPTIONS: { key: AvatarShape; labelAr: string; labelEn: string }[] = [
  { key: 'circle', labelAr: 'دائري', labelEn: 'Circle' },
  { key: 'rounded', labelAr: 'حواف ناعمة', labelEn: 'Rounded' },
  { key: 'square', labelAr: 'مربع', labelEn: 'Square' },
];

export const AVATAR_FRAME_OPTIONS: { key: AvatarFrameStyle; labelAr: string; labelEn: string }[] = [
  { key: 'classic', labelAr: 'كلاسيكي', labelEn: 'Classic' },
  { key: 'amber', labelAr: 'ذهبي مميز', labelEn: 'Amber Gold' },
  { key: 'neon', labelAr: 'توهج نيون', labelEn: 'Neon Glow' },
  { key: 'minimal', labelAr: 'بسيط', labelEn: 'Minimal' },
];
