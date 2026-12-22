import React, { useState } from 'react';
import {
  Camera,
  Image as ImageIcon,
  RotateCcw,
  Sliders,
  ZoomIn,
} from 'lucide-react';
import {
  AVATAR_FRAME_OPTIONS,
  AVATAR_PRESETS,
  AVATAR_SHAPE_OPTIONS,
  COVER_FILTER_OPTIONS,
  COVER_OVERLAY_OPTIONS,
  COVER_PRESETS,
  DEFAULT_PROFILE_MEDIA_STYLE,
  getAvatarFrameClass,
  getAvatarImageStyle,
  getAvatarShapeClass,
  getCoverImageStyle,
  getCoverOverlayClass,
  normalizeProfileMediaStyle,
} from '../lib/profileMedia';
import { GENERATED_ASSETS } from '../lib/i18n';
import { getCloudinaryImageUrl } from '../lib/cloudinaryUrl';
import type { Lang, ProfileMediaStyle } from '../types/platform';
import { MediaDropzone } from './MediaDropzone';

interface ProfileMediaCustomizerProps {
  lang: Lang;
  displayName: string;
  subtitle?: string;
  avatarUrl: string;
  coverUrl: string;
  mediaStyle: ProfileMediaStyle;
  onChangeAvatarUrl: (url: string, assetId?: string) => void;
  onChangeCoverUrl: (url: string, assetId?: string) => void;
  onChangeMediaStyle: (style: ProfileMediaStyle) => void;
  onPreviewImage?: (img: { src: string; title: string }) => void;
  onToast?: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

export const ProfileMediaCustomizer: React.FC<ProfileMediaCustomizerProps> = ({
  lang,
  displayName,
  subtitle,
  avatarUrl,
  coverUrl,
  mediaStyle,
  onChangeAvatarUrl,
  onChangeCoverUrl,
  onChangeMediaStyle,
  onPreviewImage,
  onToast,
}) => {
  const [activeLayer, setActiveLayer] = useState<'avatar' | 'cover'>('avatar');

  const normalized = normalizeProfileMediaStyle(mediaStyle);
  const resolvedAvatar = avatarUrl.trim() || GENERATED_ASSETS.avatarLead;
  const resolvedCover = coverUrl.trim() || GENERATED_ASSETS.heroStudio;

  const updateStyle = (patch: Partial<ProfileMediaStyle>) => {
    onChangeMediaStyle({
      ...normalized,
      ...patch,
    });
  };

  return (
    <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/60 overflow-hidden">
      {/* Header Bar */}
      <div className="px-4 py-3 border-b border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-zinc-900">
        <div className="flex items-center gap-2 text-xs font-bold text-zinc-900 dark:text-zinc-100">
          <Sliders className="w-4 h-4 text-amber-600" />
          <span>
            {lang === 'ar'
              ? 'تخصيص صورة البروفايل والغلاف الخلفي (معاينة حية)'
              : 'Customize Profile Photo & Background Cover (Live Preview)'}
          </span>
        </div>
        <button
          type="button"
          onClick={() => onChangeMediaStyle({ ...DEFAULT_PROFILE_MEDIA_STYLE })}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-zinc-200 dark:border-zinc-700 text-[11px] font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
        >
          <RotateCcw className="w-3 h-3" />
          <span>{lang === 'ar' ? 'إعادة ضبط التنسيق' : 'Reset Framing'}</span>
        </button>
      </div>

      {/* Live Interactive Hero Preview */}
      <div className="bg-white dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800">
        <div className="relative h-36 sm:h-44 overflow-hidden bg-zinc-200 dark:bg-zinc-800 group">
          <img
            src={getCloudinaryImageUrl(resolvedCover, 'preview')}
            alt="Cover preview"
            referrerPolicy="no-referrer"
            decoding="async"
            style={getCoverImageStyle(normalized)}
            className="w-full h-full object-cover transition-all duration-150"
          />
          <div className={`pointer-events-none absolute inset-0 ${getCoverOverlayClass(normalized.coverOverlay)}`} />
          <div className="absolute top-3 end-3 flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setActiveLayer('cover')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold backdrop-blur-md cursor-pointer transition-colors ${
                activeLayer === 'cover'
                  ? 'bg-amber-500 text-zinc-950'
                  : 'bg-black/55 text-white hover:bg-black/75'
              }`}
            >
              {lang === 'ar' ? 'تعديل الغلاف' : 'Edit Cover'}
            </button>
            {onPreviewImage && (
              <button
                type="button"
                onClick={() =>
                  onPreviewImage({
                    src: resolvedCover,
                    title: `${displayName} — ${lang === 'ar' ? 'الغلاف' : 'Cover'}`,
                  })
                }
                aria-label={lang === 'ar' ? 'تكبير الغلاف' : 'Zoom cover'}
                className="w-7 h-7 rounded-lg bg-black/55 text-white flex items-center justify-center hover:bg-black/75 cursor-pointer"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="px-5 pb-4 -mt-10 relative flex flex-wrap items-end justify-between gap-3">
          <div className="flex items-end gap-3.5">
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setActiveLayer('avatar');
                  onPreviewImage?.({
                    src: resolvedAvatar,
                    title: displayName,
                  });
                }}
                aria-label={lang === 'ar' ? 'معاينة الصورة الشخصية' : 'Preview profile photo'}
                className={`relative group/av w-20 h-20 overflow-hidden bg-white dark:bg-zinc-900 shrink-0 cursor-pointer ${getAvatarShapeClass(
                  normalized.avatarShape
                )} ${getAvatarFrameClass(normalized.avatarFrame)}`}
              >
                <img
                  src={getCloudinaryImageUrl(resolvedAvatar, 'avatar')}
                  alt={displayName}
                  referrerPolicy="no-referrer"
                  decoding="async"
                  style={getAvatarImageStyle(normalized)}
                  className="w-full h-full object-cover transition-all duration-150"
                />
                <span className="absolute inset-0 bg-black/0 group-hover/av:bg-black/25 transition-colors flex items-center justify-center">
                  <ZoomIn className="w-4 h-4 text-white opacity-0 group-hover/av:opacity-100" />
                </span>
              </button>
            </div>
            <div className="pb-1">
              <div className="text-sm font-bold text-zinc-900 dark:text-zinc-50">
                {displayName || (lang === 'ar' ? 'اسم الحساب' : 'Account Name')}
              </div>
              {subtitle && (
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400">{subtitle}</div>
              )}
            </div>
          </div>

          {/* Layer Selector */}
          <div className="flex items-center gap-1 p-1 rounded-xl bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700">
            <button
              type="button"
              onClick={() => setActiveLayer('avatar')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                activeLayer === 'avatar'
                  ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-white shadow-sm'
                  : 'text-zinc-600 dark:text-zinc-400'
              }`}
            >
              <Camera className="w-3.5 h-3.5 text-amber-600" />
              <span>{lang === 'ar' ? 'صورة البروفايل' : 'Profile Photo'}</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveLayer('cover')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                activeLayer === 'cover'
                  ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-white shadow-sm'
                  : 'text-zinc-600 dark:text-zinc-400'
              }`}
            >
              <ImageIcon className="w-3.5 h-3.5 text-amber-600" />
              <span>{lang === 'ar' ? 'الغلاف الخلفي' : 'Cover Photo'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Controls Body */}
      {activeLayer === 'avatar' ? (
        <div className="p-4 space-y-4 text-xs">
          <div className="space-y-1.5">
            <label className="block font-semibold text-zinc-700 dark:text-zinc-300">
              {lang === 'ar' ? 'اختيار الصورة الشخصية من جهازك' : 'Choose Profile Photo from Device'}
            </label>
            <MediaDropzone
              accept="image"
              purpose="avatar"
              compact
              value={avatarUrl}
              onUploaded={(res) => {
                onChangeAvatarUrl(res.url, res.assetId);
                onToast?.(
                  lang === 'ar' ? 'تم رفع الصورة وتطبيقها في المعاينة' : 'Image uploaded & applied',
                  'success'
                );
              }}
              label={lang === 'ar' ? 'اضغط لاختيار صورة أو اسحبها هنا' : 'Click or drag image here'}
            />
          </div>

          {/* Quick Avatar Presets */}
          <div className="space-y-1.5">
            <div className="text-[11px] font-medium text-zinc-500">
              {lang === 'ar' ? 'أو اختر صورة افتراضية سريعة:' : 'Or pick a quick preset:'}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {AVATAR_PRESETS.map((preset) => {
                const selected = avatarUrl === preset.url;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => onChangeAvatarUrl(preset.url, '')}
                    className={`flex items-center gap-2 ps-1.5 pe-2.5 py-1 rounded-xl border cursor-pointer transition-colors ${
                      selected
                        ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300'
                        : 'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300'
                    }`}
                  >
                    <img
                      src={getCloudinaryImageUrl(preset.url, 'avatar')}
                      alt={preset.labelEn}
                      loading="lazy"
                      decoding="async"
                      className="w-6 h-6 rounded-lg object-cover"
                    />
                    <span className="text-[11px] font-medium">
                      {lang === 'ar' ? preset.labelAr : preset.labelEn}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-zinc-200 dark:border-zinc-800">
            <div className="space-y-1.5">
              <div className="font-semibold text-zinc-700 dark:text-zinc-300">
                {lang === 'ar' ? 'شكل صورة البروفايل' : 'Avatar Frame Shape'}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {AVATAR_SHAPE_OPTIONS.map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => updateStyle({ avatarShape: opt.key })}
                    className={`px-3 py-1.5 rounded-lg border font-semibold cursor-pointer ${
                      normalized.avatarShape === opt.key
                        ? 'border-zinc-900 dark:border-amber-400 bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950'
                        : 'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300'
                    }`}
                  >
                    {lang === 'ar' ? opt.labelAr : opt.labelEn}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="font-semibold text-zinc-700 dark:text-zinc-300">
                {lang === 'ar' ? 'نمط الإطار حول الصورة' : 'Avatar Border Style'}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {AVATAR_FRAME_OPTIONS.map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => updateStyle({ avatarFrame: opt.key })}
                    className={`px-3 py-1.5 rounded-lg border font-semibold cursor-pointer ${
                      normalized.avatarFrame === opt.key
                        ? 'border-zinc-900 dark:border-amber-400 bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950'
                        : 'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300'
                    }`}
                  >
                    {lang === 'ar' ? opt.labelAr : opt.labelEn}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-zinc-200 dark:border-zinc-800">
            <label className="space-y-1 block">
              <div className="flex justify-between text-[11px] text-zinc-600 dark:text-zinc-400">
                <span>{lang === 'ar' ? 'الموضع الأفقي' : 'Horizontal X'}</span>
                <span className="font-mono-num">{normalized.avatarPosX}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={normalized.avatarPosX}
                onChange={(e) => updateStyle({ avatarPosX: Number(e.target.value) })}
                className="w-full accent-amber-600 cursor-pointer"
              />
            </label>
            <label className="space-y-1 block">
              <div className="flex justify-between text-[11px] text-zinc-600 dark:text-zinc-400">
                <span>{lang === 'ar' ? 'الموضع الرأسي' : 'Vertical Y'}</span>
                <span className="font-mono-num">{normalized.avatarPosY}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={normalized.avatarPosY}
                onChange={(e) => updateStyle({ avatarPosY: Number(e.target.value) })}
                className="w-full accent-amber-600 cursor-pointer"
              />
            </label>
            <label className="space-y-1 block">
              <div className="flex justify-between text-[11px] text-zinc-600 dark:text-zinc-400">
                <span>{lang === 'ar' ? 'تقريب / تكبير' : 'Zoom'}</span>
                <span className="font-mono-num">{normalized.avatarZoom.toFixed(2)}x</span>
              </div>
              <input
                type="range"
                min={1}
                max={1.8}
                step={0.05}
                value={normalized.avatarZoom}
                onChange={(e) => updateStyle({ avatarZoom: Number(e.target.value) })}
                className="w-full accent-amber-600 cursor-pointer"
              />
            </label>
          </div>
        </div>
      ) : (
        <div className="p-4 space-y-4 text-xs">
          <div className="space-y-1.5">
            <label className="block font-semibold text-zinc-700 dark:text-zinc-300">
              {lang === 'ar'
                ? 'اختيار صورة الغلاف الخلفي من جهازك'
                : 'Choose Cover Photo from Device'}
            </label>
            <MediaDropzone
              accept="image"
              purpose="cover"
              compact
              value={coverUrl}
              onUploaded={(res) => {
                onChangeCoverUrl(res.url, res.assetId);
                onToast?.(
                  lang === 'ar' ? 'تم رفع الغلاف وتطبيقه في المعاينة' : 'Cover uploaded & applied',
                  'success'
                );
              }}
              label={lang === 'ar' ? 'اضغط لاختيار صورة غلاف أو اسحبها هنا' : 'Click or drag cover here'}
            />
          </div>

          {/* Quick Cover Presets */}
          <div className="space-y-1.5">
            <div className="text-[11px] font-medium text-zinc-500">
              {lang === 'ar' ? 'اختر من خلفيات الغلاف الجاهزة:' : 'Choose a curated cover backdrop:'}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {COVER_PRESETS.map((preset) => {
                const selected = coverUrl === preset.url;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => onChangeCoverUrl(preset.url, '')}
                    className={`rounded-xl overflow-hidden border text-start cursor-pointer transition-all ${
                      selected
                        ? 'border-amber-500 ring-2 ring-amber-500/40'
                        : 'border-zinc-200 dark:border-zinc-700 opacity-85 hover:opacity-100'
                    }`}
                  >
                    <img
                      src={getCloudinaryImageUrl(preset.url, 'thumb')}
                      alt={preset.labelEn}
                      loading="lazy"
                      decoding="async"
                      className="w-full h-12 object-cover"
                    />
                    <div className="px-2 py-1 text-[10px] font-semibold bg-white dark:bg-zinc-900 truncate">
                      {lang === 'ar' ? preset.labelAr : preset.labelEn}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-zinc-200 dark:border-zinc-800">
            <div className="space-y-1.5">
              <div className="font-semibold text-zinc-700 dark:text-zinc-300">
                {lang === 'ar' ? 'طبقة التظليل والتدرج' : 'Cover Scrim Overlay'}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {COVER_OVERLAY_OPTIONS.map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => updateStyle({ coverOverlay: opt.key })}
                    className={`px-2.5 py-1.5 rounded-lg border font-semibold cursor-pointer ${
                      normalized.coverOverlay === opt.key
                        ? 'border-zinc-900 dark:border-amber-400 bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950'
                        : 'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300'
                    }`}
                  >
                    {lang === 'ar' ? opt.labelAr : opt.labelEn}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="font-semibold text-zinc-700 dark:text-zinc-300">
                {lang === 'ar' ? 'الفلتر اللوني للغلاف' : 'Cover Color Tone'}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {COVER_FILTER_OPTIONS.map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => updateStyle({ coverFilter: opt.key })}
                    className={`px-2.5 py-1.5 rounded-lg border font-semibold cursor-pointer ${
                      normalized.coverFilter === opt.key
                        ? 'border-zinc-900 dark:border-amber-400 bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950'
                        : 'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300'
                    }`}
                  >
                    {lang === 'ar' ? opt.labelAr : opt.labelEn}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-zinc-200 dark:border-zinc-800">
            <label className="space-y-1 block">
              <div className="flex justify-between text-[11px] text-zinc-600 dark:text-zinc-400">
                <span>{lang === 'ar' ? 'تركيز الغلاف أفقياً' : 'Cover X'}</span>
                <span className="font-mono-num">{normalized.coverPosX}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={normalized.coverPosX}
                onChange={(e) => updateStyle({ coverPosX: Number(e.target.value) })}
                className="w-full accent-amber-600 cursor-pointer"
              />
            </label>
            <label className="space-y-1 block">
              <div className="flex justify-between text-[11px] text-zinc-600 dark:text-zinc-400">
                <span>{lang === 'ar' ? 'تركيز الغلاف رأسياً' : 'Cover Y'}</span>
                <span className="font-mono-num">{normalized.coverPosY}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={normalized.coverPosY}
                onChange={(e) => updateStyle({ coverPosY: Number(e.target.value) })}
                className="w-full accent-amber-600 cursor-pointer"
              />
            </label>
            <label className="space-y-1 block">
              <div className="flex justify-between text-[11px] text-zinc-600 dark:text-zinc-400">
                <span>{lang === 'ar' ? 'تقريب الغلاف' : 'Cover Zoom'}</span>
                <span className="font-mono-num">{normalized.coverZoom.toFixed(2)}x</span>
              </div>
              <input
                type="range"
                min={1}
                max={1.6}
                step={0.05}
                value={normalized.coverZoom}
                onChange={(e) => updateStyle({ coverZoom: Number(e.target.value) })}
                className="w-full accent-amber-600 cursor-pointer"
              />
            </label>
          </div>
        </div>
      )}
    </div>
  );
};
