import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Loader2, X, ZoomIn, ZoomOut } from 'lucide-react';
import { getCloudinaryImageUrl } from '../lib/cloudinaryUrl';

interface ImageLightboxModalProps {
  open: boolean;
  src: string;
  images?: string[];
  initialIndex?: number;
  title?: string;
  subtitle?: string;
  onClose: () => void;
}

export const ImageLightboxModal: React.FC<ImageLightboxModalProps> = ({
  open,
  src,
  images,
  initialIndex = 0,
  title,
  subtitle,
  onClose,
}) => {
  const gallery = images && images.length > 0 ? images.filter(Boolean) : src ? [src] : [];
  const [index, setIndex] = useState(Math.max(0, Math.min(initialIndex, Math.max(0, gallery.length - 1))));
  const [zoomed, setZoomed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);

  const activeSrc = gallery[index] || src || '';

  useEffect(() => {
    setZoomed(false);
    setIndex(Math.max(0, Math.min(initialIndex, Math.max(0, gallery.length - 1))));
  }, [open, src, initialIndex, gallery.length]);

  useEffect(() => {
    setLoading(true);
    setLoadFailed(false);
    setZoomed(false);
  }, [activeSrc]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight' && index + 1 < gallery.length) {
        setIndex((i) => Math.min(gallery.length - 1, i + 1));
      }
      if (e.key === 'ArrowLeft' && index > 0) {
        setIndex((i) => Math.max(0, i - 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose, index, gallery.length]);

  if (!open || !activeSrc || typeof document === 'undefined') return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title || 'Image Preview'}
      className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex flex-col items-center justify-center p-4 sm:p-6 animate-[fadeIn_160ms_ease-out]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl flex items-center justify-between gap-3 mb-3 text-white"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="min-w-0">
          {title && <div className="text-sm sm:text-base font-bold truncate">{title}</div>}
          {subtitle && <div className="text-xs text-zinc-300 truncate">{subtitle}</div>}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {gallery.length > 1 && (
            <span className="px-2.5 py-1 rounded-lg bg-white/10 text-xs font-mono-num">
              {index + 1} / {gallery.length}
            </span>
          )}
          <button
            type="button"
            onClick={() => setZoomed((z) => !z)}
            aria-label={zoomed ? 'Zoom out' : 'Zoom in'}
            className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
          >
            {zoomed ? <ZoomOut className="w-4 h-4" /> : <ZoomIn className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="relative w-full max-w-4xl flex items-center justify-center">
        {gallery.length > 1 && index > 0 && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setIndex((i) => Math.max(0, i - 1));
            }}
            aria-label="Previous image"
            className="absolute start-2 z-10 w-10 h-10 rounded-full bg-black/60 hover:bg-black/80 text-white flex items-center justify-center border border-white/15 cursor-pointer"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
        )}

        <div
          className="relative max-w-4xl max-h-[80vh] min-h-[160px] min-w-[200px] overflow-auto rounded-2xl border border-white/15 bg-zinc-950/90 shadow-2xl flex items-center justify-center"
          onClick={(e) => {
            e.stopPropagation();
            if (!loadFailed) setZoomed((z) => !z);
          }}
        >
          {loading && !loadFailed && (
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
              <Loader2 className="w-7 h-7 text-amber-400 animate-spin" />
            </div>
          )}
          {loadFailed ? (
            <div className="p-8 text-center text-xs text-zinc-300 space-y-2">
              <p>تعذر تحميل الصورة / Unable to load image</p>
            </div>
          ) : (
            <img
              src={getCloudinaryImageUrl(activeSrc, 'full')}
              alt={title || 'Image preview'}
              referrerPolicy="no-referrer"
              decoding="async"
              onLoad={() => setLoading(false)}
              onError={() => {
                setLoading(false);
                setLoadFailed(true);
              }}
              className={`transition-transform duration-200 select-none ${
                zoomed
                  ? 'max-w-none w-[92vw] sm:w-[860px] cursor-zoom-out'
                  : 'max-w-full max-h-[78vh] object-contain cursor-zoom-in'
              }`}
            />
          )}
        </div>

        {gallery.length > 1 && index + 1 < gallery.length && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setIndex((i) => Math.min(gallery.length - 1, i + 1));
            }}
            aria-label="Next image"
            className="absolute end-2 z-10 w-10 h-10 rounded-full bg-black/60 hover:bg-black/80 text-white flex items-center justify-center border border-white/15 cursor-pointer"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        )}
      </div>
    </div>,
    document.body
  );
};
