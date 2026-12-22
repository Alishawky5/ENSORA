import React, { useState } from 'react';
import { Download, PlusSquare, Share, Smartphone, WifiOff, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import type { Lang } from '../types/platform';

export const PWAInstallButton: React.FC<{
  lang: Lang;
  variant?: 'navbar' | 'menu';
  onAfterAction?: () => void;
}> = ({ lang, variant = 'navbar', onAfterAction }) => {
  const { canInstallNatively, isIOS, isInstalled, promptInstall } = usePWAInstall();
  const [showInstructions, setShowInstructions] = useState(false);

  if (isInstalled) return null;

  const handleClick = async () => {
    if (canInstallNatively) {
      await promptInstall();
      onAfterAction?.();
      return;
    }
    setShowInstructions(true);
  };

  return (
    <>
      {variant === 'navbar' ? (
        <button
          type="button"
          onClick={() => void handleClick()}
          title={lang === 'ar' ? 'تثبيت تطبيق LINSORA على الموبايل' : 'Install LINSORA App'}
          aria-label={lang === 'ar' ? 'تثبيت التطبيق' : 'Install App'}
          className="hidden sm:inline-flex items-center gap-1.5 px-2.5 h-9 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-200 hover:border-amber-500/70 hover:text-amber-700 dark:hover:text-amber-400 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          <span className="hidden xl:inline">
            {lang === 'ar' ? 'تثبيت التطبيق' : 'Install App'}
          </span>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => void handleClick()}
          className="w-full px-3 py-2.5 rounded-lg text-start text-sm font-semibold text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/30 flex items-center gap-2 cursor-pointer"
        >
          <Smartphone className="w-4 h-4 shrink-0" />
          <span>{lang === 'ar' ? 'تثبيت تطبيق LINSORA على جهازك' : 'Install LINSORA App'}</span>
        </button>
      )}

      {showInstructions && (
        <div
          className="fixed inset-0 z-[70] bg-black/65 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowInstructions(false)}
        >
          <div
            className="w-full max-w-md bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-6 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <img
                  src="/pwa-192x192.png"
                  alt="LINSORA App Icon"
                  className="w-12 h-12 rounded-xl border border-zinc-200 dark:border-zinc-700 object-cover"
                />
                <div>
                  <h3 className="text-base font-bold text-zinc-900 dark:text-zinc-50">
                    {lang === 'ar' ? 'تثبيت تطبيق LINSORA' : 'Install LINSORA App'}
                  </h3>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    {lang === 'ar'
                      ? 'يعمل كتطبيق مستقل مع وصول سريع وإشعارات فورية'
                      : 'Fast standalone experience with push notifications'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowInstructions(false)}
                aria-label="Close"
                className="p-1.5 rounded-lg text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="space-y-2.5 text-xs text-zinc-700 dark:text-zinc-300 bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-xl p-4">
                <li className="flex items-center gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-amber-500 text-zinc-950 font-bold flex items-center justify-center shrink-0">
                    1
                  </span>
                  <span className="flex items-center gap-1.5 flex-wrap">
                    {lang === 'ar' ? 'افتح الصفحة في Safari ثم اضغط زر المشاركة' : 'Open in Safari and tap the Share button'}
                    <Share className="w-3.5 h-3.5 text-amber-600 inline" />
                  </span>
                </li>
                <li className="flex items-center gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-amber-500 text-zinc-950 font-bold flex items-center justify-center shrink-0">
                    2
                  </span>
                  <span className="flex items-center gap-1.5 flex-wrap">
                    {lang === 'ar'
                      ? 'اختر "إضافة إلى الشاشة الرئيسية"'
                      : 'Select "Add to Home Screen"'}
                    <PlusSquare className="w-3.5 h-3.5 text-amber-600 inline" />
                  </span>
                </li>
                <li className="flex items-center gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-amber-500 text-zinc-950 font-bold flex items-center justify-center shrink-0">
                    3
                  </span>
                  <span>
                    {lang === 'ar'
                      ? 'اضغط "إضافة" ثم فعّل الإشعارات من داخل التطبيق'
                      : 'Tap "Add" and enable notifications inside the app'}
                  </span>
                </li>
              </ol>
            ) : (
              <div className="space-y-2.5 text-xs text-zinc-700 dark:text-zinc-300 bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 leading-relaxed">
                <p>
                  {lang === 'ar'
                    ? 'على أندرويد أو سطح المكتب: افتح قائمة المتصفح (⋮) ثم اختر "تثبيت التطبيق" أو "الإضافة إلى الشاشة الرئيسية".'
                    : 'On Android or Desktop: open browser menu (⋮) and choose "Install app" or "Add to Home screen".'}
                </p>
                <p className="text-[11px] text-zinc-500">
                  {lang === 'ar'
                    ? 'تأكد من عدم التصفح في الوضع الخفي (Incognito) لتفعيل التثبيت والإشعارات الخلفية.'
                    : 'Ensure you are not browsing in private/incognito mode for full install and push alerts.'}
                </p>
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowInstructions(false)}
              className="w-full py-2.5 rounded-xl bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 text-xs font-bold cursor-pointer"
            >
              {lang === 'ar' ? 'حسناً، فهمت' : 'Got it'}
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC<{ lang: Lang }> = ({ lang }) => {
  const online = useOnlineStatus();
  if (online) return null;
  return (
    <div
      role="status"
      className="fixed bottom-4 start-1/2 -translate-x-1/2 z-[65] inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 text-xs font-semibold shadow-xl border border-amber-500/40"
    >
      <WifiOff className="w-3.5 h-3.5 text-amber-400 dark:text-amber-600" />
      <span>
        {lang === 'ar'
          ? 'لا يوجد اتصال بالإنترنت — وضع التصفح المحفوظ نشط'
          : 'Offline — Cached app mode active'}
      </span>
    </div>
  );
};
