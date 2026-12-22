import React, { useEffect, useRef, useState } from 'react';
import {
  Image as ImageIcon,
  X,
  Loader2,
  CheckCircle2,
  AlertCircle,
  RotateCcw,
} from 'lucide-react';
import { isSupportedMediaKind, uploadMediaFile } from '../lib/uploadMedia';
import { getCloudinaryImageUrl } from '../lib/cloudinaryUrl';
import type { MediaPurpose } from '../types/platform';

export interface UploadedMediaResult {
  url: string;
  type: 'image';
  sizeBytes: number;
  mimeType: string;
  file: File;
  assetId?: string;
  publicId?: string;
  provider?: 'cloudinary';
  reused?: boolean;
  compressed?: boolean;
}

interface MediaDropzoneProps {
  accept?: 'image';
  purpose?: MediaPurpose;
  value?: string;
  onUploaded: (result: UploadedMediaResult) => void;
  onClear?: () => void;
  label?: string;
  hint?: string;
  compact?: boolean;
  maxSizeMb?: number;
  disabled?: boolean;
  className?: string;
}

export const MediaDropzone: React.FC<MediaDropzoneProps> = ({
  accept = 'image',
  purpose,
  value,
  onUploaded,
  onClear,
  label,
  hint,
  compact = false,
  maxSizeMb,
  disabled = false,
  className = '',
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [progressText, setProgressText] = useState('');
  const [storageWarning, setStorageWarning] = useState('');
  const [optimizationNote, setOptimizationNote] = useState('');
  const [error, setError] = useState('');
  const [failedFile, setFailedFile] = useState<File | null>(null);
  const [localPreview, setLocalPreview] = useState<{
    url: string;
  } | null>(null);

  useEffect(() => {
    return () => {
      if (localPreview?.url) {
        try {
          URL.revokeObjectURL(localPreview.url);
        } catch {
          // ignore
        }
      }
    };
  }, [localPreview?.url]);

  const acceptAttr = 'image/*';
  const defaultLabel = label || 'اختر صورة من جهازك أو اسحبها هنا';
  const defaultHint = hint || 'يدعم الصور فقط (JPG, PNG, WebP, GIF, HEIC, AVIF) — الفيديوهات عبر روابط YouTube فقط';

  const processFile = async (file: File) => {
    if (disabled || uploading) return;
    setError('');
    setStorageWarning('');
    setOptimizationNote('');
    setFailedFile(null);

    const mediaCheck = isSupportedMediaKind(file, accept);
    if (!mediaCheck.ok) {
      setError('رفع ملفات الفيديو معطّل — يرجى اختيار ملف صورة فقط (وللفيديو أضف رابط YouTube).');
      return;
    }

    let previewObjectUrl = '';
    try {
      previewObjectUrl = URL.createObjectURL(file);
      setLocalPreview({ url: previewObjectUrl });
    } catch {
      setLocalPreview(null);
    }

    setUploading(true);
    setUploadPct(5);
    setProgressText(`جارٍ رفع ${file.name}...`);
    try {
      const uploaded = await uploadMediaFile(file, {
        accept: 'image',
        purpose: purpose || 'general',
        maxSizeMb,
        onProgress: (pct) => setUploadPct(pct),
      });
      if (uploaded.reused) {
        setOptimizationNote('تمت مطابقة الصورة مسبقاً لتوفير حصة الرفع والتخزين.');
      } else if (uploaded.compressed) {
        setOptimizationNote('تم ضغط الصورة وتحسينها تلقائياً قبل الرفع.');
      }
      setFailedFile(null);
      onUploaded({
        url: uploaded.secureUrl || uploaded.url,
        type: 'image',
        sizeBytes: uploaded.bytes || file.size || Math.round((uploaded.sizeMb || 0) * 1024 * 1024),
        mimeType: uploaded.mimeType || mediaCheck.mimeType || file.type,
        file,
        assetId: uploaded.assetId,
        publicId: uploaded.publicId,
        provider: uploaded.provider,
        reused: uploaded.reused,
        compressed: uploaded.compressed,
      });
      setProgressText('');
      setUploadPct(0);
      setLocalPreview(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر رفع الصورة من الجهاز');
      setFailedFile(file);
      setProgressText('');
      setUploadPct(0);
    } finally {
      setUploading(false);
      if (inputRef.current) {
        inputRef.current.value = '';
      }
    }
  };

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0 || disabled || uploading) return;
    await processFile(files[0]);
  };

  return (
    <div className={`space-y-2 ${className}`}>
      <input
        ref={inputRef}
        type="file"
        accept={acceptAttr}
        disabled={disabled || uploading}
        onChange={(e) => void handleFiles(e.target.files)}
        className="hidden"
      />

      <div
        role="button"
        tabIndex={0}
        aria-busy={uploading}
        onClick={() => !disabled && !uploading && inputRef.current?.click()}
        onKeyDown={(e) => {
          if ((e.key === 'Enter' || e.key === ' ') && !disabled && !uploading) {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        onDragOver={(e) => {
          e.preventDefault();
          if (!disabled && !uploading) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          void handleFiles(e.dataTransfer.files);
        }}
        className={`relative rounded-xl border-2 border-dashed transition-all select-none ${
          uploading
            ? 'border-amber-500/50 bg-slate-950/75 cursor-wait'
            : dragging
              ? 'border-amber-400 bg-amber-500/10 cursor-pointer'
              : 'border-slate-700 bg-slate-950/60 hover:border-amber-500/60 hover:bg-slate-900/70 cursor-pointer'
        } ${disabled ? 'opacity-50 cursor-not-allowed' : ''} ${
          compact ? 'p-3' : 'p-5'
        }`}
      >
        {uploading ? (
          <div className="flex flex-col items-center justify-center gap-2 py-2 text-center w-full">
            {localPreview && (
              <div className="w-16 h-16 rounded-lg overflow-hidden bg-slate-900 border border-amber-500/40 shrink-0">
                <img
                  src={localPreview.url}
                  alt="uploading preview"
                  decoding="async"
                  className="w-full h-full object-cover opacity-80"
                />
              </div>
            )}
            <Loader2 className="w-6 h-6 text-amber-400 animate-spin" />
            <p className="text-xs font-semibold text-amber-300">
              {progressText || 'جارٍ الرفع...'} ({uploadPct}%)
            </p>
            <div className="w-full max-w-xs h-1.5 rounded-full bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-amber-400 transition-all duration-200"
                style={{ width: `${uploadPct}%` }}
              />
            </div>
          </div>
        ) : value ? (
          <div className="flex items-center gap-3">
            <div className="w-16 h-16 rounded-lg overflow-hidden bg-slate-900 border border-slate-700 shrink-0 flex items-center justify-center">
              <img
                src={getCloudinaryImageUrl(value, 'thumb')}
                alt="preview"
                loading="lazy"
                decoding="async"
                className="w-full h-full object-cover"
                referrerPolicy="no-referrer"
              />
            </div>
            <div className="flex-1 min-w-0 text-right">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-400">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>تم رفع الصورة بنجاح</span>
              </div>
              {optimizationNote && (
                <p className="text-[11px] text-amber-300 mt-0.5">{optimizationNote}</p>
              )}
              <p className="text-[11px] text-slate-400 mt-1">
                اضغط لاختيار صورة أخرى أو اسحبها هنا للاستبدال
              </p>
            </div>
            {onClear && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setStorageWarning('');
                  setOptimizationNote('');
                  setFailedFile(null);
                  setLocalPreview(null);
                  onClear();
                }}
                className="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-500/20 text-slate-400 hover:text-rose-400 transition-colors"
                title="إزالة"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center text-center gap-2">
            <div className="w-10 h-10 rounded-full bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400">
              <ImageIcon className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs sm:text-sm font-bold text-slate-200">{defaultLabel}</p>
              <p className="text-[11px] text-slate-400 mt-0.5">{defaultHint}</p>
            </div>
          </div>
        )}
      </div>

      {storageWarning && (
        <div className="flex items-start gap-1.5 text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg px-3 py-2">
          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>{storageWarning}</span>
        </div>
      )}

      {error && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-lg px-3 py-2">
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
          {failedFile && !uploading && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void processFile(failedFile);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 font-semibold shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>إعادة المحاولة</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
};
