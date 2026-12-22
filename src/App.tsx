/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { Suspense, lazy, useCallback, useState } from 'react';
import { AnimatePresence, motion, MotionConfig } from 'motion/react';
import {
  AlertTriangle,
  Ban,
  Bell,
  BellRing,
  LogOut,
  MessageSquare,
  ShieldAlert,
  X,
} from 'lucide-react';
import { AppProvider, useApp } from './contexts/AppContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Navbar } from './components/Navbar';
import { AuthModal } from './components/AuthModal';
import { HomeView } from './components/HomeView';
import { SearchView } from './components/SearchView';
import { PlansView } from './components/PlansView';
import { PhotographerProfileView } from './components/PhotographerProfileView';
import { PostsView } from './components/PostsView';
import { VideosView } from './components/VideosView';
import { ChatView } from './components/ChatView';
import { OfflineIndicator } from './components/PWAInstallButton';
import { SupportButton } from './components/SupportButton';

const PhotographerStudioView = lazy(() =>
  import('./components/PhotographerStudioView').then((m) => ({
    default: m.PhotographerStudioView,
  }))
);
const AdminDashboardView = lazy(() =>
  import('./components/AdminDashboardView').then((m) => ({
    default: m.AdminDashboardView,
  }))
);
import {
  dismissNotificationPrompt,
  isNotificationPromptDismissed,
} from './lib/deviceNotifications';
import { t } from './lib/i18n';

const AppShell: React.FC = () => {
  const {
    currentView,
    selectedPhotographerId,
    lang,
    toasts,
    popupAlerts,
    dismissPopupAlert,
    openPopupNotification,
    firebaseUser,
    browserNotifPermission,
    enableDeviceNotifications,
    userProfile,
    isAdmin,
    platformSettings,
    signOut,
  } = useApp();
  const [dismissedWarningAt, setDismissedWarningAt] = useState<string | null>(null);
  const [promptDismissed, setPromptDismissed] = useState<boolean>(() =>
    isNotificationPromptDismissed()
  );

  const handleTransitionExitComplete = useCallback(() => {
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    }
  }, []);

  const nowMs = Date.now();
  const isSuspended = !isAdmin && userProfile?.status === 'suspended';
  const banExpiresMs =
    typeof userProfile?.banExpiresAtMs === 'number' && userProfile.banExpiresAtMs > 0
      ? userProfile.banExpiresAtMs
      : userProfile?.banExpiresAt
      ? new Date(userProfile.banExpiresAt).getTime()
      : 0;
  const isTempBanned =
    !isAdmin &&
    userProfile?.status === 'temp_banned' &&
    (!banExpiresMs || banExpiresMs > nowMs);

  if (isSuspended || isTempBanned) {
    return (
      <div className="min-h-screen flex flex-col bg-zinc-50 dark:bg-[#050505] text-zinc-900 dark:text-zinc-100">
        <Navbar />
        <main className="flex-1 flex items-center justify-center p-4">
          <div className="max-w-md w-full border border-red-200 dark:border-red-900/60 bg-white dark:bg-zinc-900 rounded-2xl p-6 text-center space-y-4 shadow-lg">
            <div className="w-12 h-12 rounded-2xl bg-red-100 dark:bg-red-950/60 text-red-600 dark:text-red-400 flex items-center justify-center mx-auto">
              <Ban className="w-6 h-6" />
            </div>
            <h1 className="text-lg font-bold text-zinc-900 dark:text-zinc-50">
              {isTempBanned
                ? lang === 'ar'
                  ? 'حسابك محظور مؤقتاً'
                  : 'Account Temporarily Banned'
                : lang === 'ar'
                ? 'تم إيقاف هذا الحساب'
                : 'Account Suspended'}
            </h1>
            <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
              {userProfile?.banReason
                ? `${lang === 'ar' ? 'السبب:' : 'Reason:'} ${userProfile.banReason}`
                : lang === 'ar'
                ? 'تم تقييد الوصول لهذا الحساب بواسطة إدارة المنصة.'
                : 'Access to this account has been restricted by platform administration.'}
            </p>
            {isTempBanned && userProfile?.banExpiresAt && (
              <div className="p-3 rounded-xl bg-zinc-100 dark:bg-zinc-950 text-xs font-mono-num text-zinc-700 dark:text-zinc-300">
                {lang === 'ar' ? 'ينتهي الحظر في:' : 'Ban expires at:'}{' '}
                {userProfile.banExpiresAt.slice(0, 16).replace('T', ' ')}
              </div>
            )}
            <button
              onClick={() => void signOut()}
              className="w-full py-2.5 rounded-xl bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>{t(lang, 'signOut')}</span>
            </button>
            <SupportButton
              lang={lang}
              variant="pill"
              userEmail={firebaseUser?.email}
              userName={userProfile?.fullName || firebaseUser?.displayName}
            />
          </div>
        </main>
      </div>
    );
  }

  const showWarningBanner =
    !isAdmin &&
    Boolean(userProfile?.lastWarningMessage) &&
    userProfile?.lastWarningAt !== dismissedWarningAt;

  const siteCtrl = platformSettings?.siteControls;
  const postsBlocked = !isAdmin && currentView === 'posts' && siteCtrl?.enablePosts === false;
  const videosBlocked = !isAdmin && currentView === 'videos' && siteCtrl?.enableVideos === false;
  const chatBlocked = !isAdmin && currentView === 'chat' && siteCtrl?.enableChat === false;

  const pageTransitionKey =
    postsBlocked || videosBlocked || chatBlocked
      ? `blocked-${currentView}`
      : currentView === 'profile'
      ? `profile-${selectedPhotographerId || 'default'}`
      : currentView;

  return (
    <div className="min-h-screen flex flex-col bg-zinc-50 dark:bg-[#050505] text-zinc-900 dark:text-zinc-100">
      <Navbar />

      {showWarningBanner && userProfile?.lastWarningMessage && (
        <div className="bg-amber-50 dark:bg-amber-950/40 border-b border-amber-300/70 dark:border-amber-800/60 px-4 py-2.5">
          <div className="max-w-7xl mx-auto flex items-center justify-between gap-3 text-xs text-amber-950 dark:text-amber-200">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              <span className="font-bold">
                {lang === 'ar'
                  ? `تنبيه إداري (${userProfile.warningCount || 1}):`
                  : `Admin Warning (#${userProfile.warningCount || 1}):`}
              </span>
              <span>{userProfile.lastWarningMessage}</span>
            </div>
            <button
              onClick={() => setDismissedWarningAt(userProfile.lastWarningAt || 'seen')}
              aria-label="Dismiss warning"
              className="p-1 rounded hover:bg-amber-200/50 dark:hover:bg-amber-900/40 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      <div className="flex-1 overflow-x-clip">
        <AnimatePresence
          mode="wait"
          initial={false}
          onExitComplete={handleTransitionExitComplete}
        >
          <motion.div
            key={pageTransitionKey}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className="w-full"
          >
            {postsBlocked || videosBlocked || chatBlocked ? (
              <main className="max-w-xl mx-auto px-4 py-20 text-center space-y-3">
                <ShieldAlert className="w-10 h-10 mx-auto text-amber-600" />
                <h2 className="text-lg font-bold">
                  {lang === 'ar'
                    ? 'هذا القسم معطل مؤقتاً من الإدارة'
                    : 'This section is currently disabled by Admin'}
                </h2>
              </main>
            ) : (
              <>
                {currentView === 'home' && <HomeView />}
                {currentView === 'search' && <SearchView />}
                {currentView === 'plans' && <PlansView />}
                {currentView === 'profile' && <PhotographerProfileView />}
                {currentView === 'posts' && <PostsView />}
                {currentView === 'videos' && <VideosView />}
                {currentView === 'chat' && <ChatView />}
                {(currentView === 'studio' || currentView === 'admin') && (
                  <Suspense
                    fallback={
                      <div className="max-w-7xl mx-auto px-4 py-16 flex items-center justify-center">
                        <div className="w-7 h-7 rounded-full border-2 border-zinc-300 dark:border-zinc-700 border-t-zinc-900 dark:border-t-amber-500 animate-spin" />
                      </div>
                    }
                  >
                    {currentView === 'studio' && <PhotographerStudioView />}
                    {currentView === 'admin' && <AdminDashboardView />}
                  </Suspense>
                )}
              </>
            )}
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Minimal Quiet Footer */}
      {currentView !== 'videos' && (
        <footer className="border-t border-zinc-200 dark:border-zinc-800 py-8 px-4 sm:px-6 text-xs text-zinc-500 dark:text-zinc-400">
          <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="text-center sm:text-start">
              <div>
                {t(lang, 'brand')} · {t(lang, 'brandSub')}
              </div>
              <div className="mt-1 text-[11px] opacity-80">
                {lang === 'ar'
                  ? `© ${new Date().getFullYear()} LINSORA · منصة المصورين المحترفين وجلسات التصوير في جميع محافظات مصر`
                  : `© ${new Date().getFullYear()} LINSORA · Egypt's Premier Photography Booking & Portfolio Platform`}
              </div>
            </div>
            <SupportButton
              lang={lang}
              variant="footer"
              userEmail={firebaseUser?.email}
              userName={userProfile?.fullName || firebaseUser?.displayName}
            />
          </div>
        </footer>
      )}

      <AuthModal />

      {/* 1-Click Device Notifications Opt-In Banner (when signed in & permission default) */}
      <AnimatePresence>
        {firebaseUser && browserNotifPermission === 'default' && !promptDismissed && (
          <motion.div
            key="notif-optin-banner"
            initial={{ opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 14, scale: 0.96 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className="fixed bottom-5 start-5 z-40 max-w-sm bg-white dark:bg-zinc-900 border border-amber-300/80 dark:border-amber-700/60 rounded-2xl shadow-xl p-4 flex items-start gap-3"
          >
            <div className="w-9 h-9 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 flex items-center justify-center shrink-0">
              <BellRing className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1 space-y-2">
              <div className="text-xs font-bold text-zinc-900 dark:text-zinc-50">
                {lang === 'ar'
                  ? 'تفعيل إشعارات الرسائل على الجهاز'
                  : 'Enable Device Message Alerts'}
              </div>
              <p className="text-[11px] text-zinc-600 dark:text-zinc-400 leading-relaxed">
                {lang === 'ar'
                  ? 'احصل على إشعار فوري من المتصفح لجهازك عند وصول أي رسالة جديدة حتى لو كنت خارج الموقع.'
                  : 'Receive instant browser notifications on your device whenever a new message arrives.'}
              </p>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => void enableDeviceNotifications()}
                  className="px-3 py-1.5 rounded-lg bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 text-[11px] font-semibold cursor-pointer hover:opacity-90"
                >
                  {lang === 'ar' ? 'تفعيل الآن' : 'Enable Now'}
                </button>
                <button
                  onClick={() => {
                    dismissNotificationPrompt();
                    setPromptDismissed(true);
                  }}
                  className="px-2.5 py-1.5 rounded-lg text-[11px] text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                >
                  {lang === 'ar' ? 'لاحقاً' : 'Later'}
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Automatic Interactive Pop-up Notifications (In-App Live Alerts) */}
      <div
        aria-live="polite"
        className="fixed top-20 end-4 z-50 space-y-2.5 w-[calc(100vw-2rem)] max-w-sm pointer-events-none"
      >
        <AnimatePresence>
          {popupAlerts.map((alert) => {
            const n = alert.notification;
            const isMessage = n.type === 'message';
            const isAdminAlert =
              n.type === 'payment_request' || (n.type === 'system' && n.linkView === 'admin');
            const title = lang === 'ar' ? n.titleAr : n.titleEn;
            const body = lang === 'ar' ? n.bodyAr : n.bodyEn;
            return (
              <motion.div
                key={alert.id}
                layout
                initial={{ opacity: 0, y: -12, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -10, scale: 0.95 }}
                transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                className="pointer-events-auto bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-amber-500/40 rounded-2xl shadow-2xl p-3.5 flex items-start gap-3"
              >
                <div
                  className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                    isMessage
                      ? 'bg-amber-500 text-zinc-950'
                      : isAdminAlert
                      ? 'bg-rose-600 text-white'
                      : 'bg-zinc-900 dark:bg-zinc-800 text-white dark:text-amber-400'
                  }`}
                >
                  {isMessage ? (
                    <MessageSquare className="w-4 h-4" />
                  ) : isAdminAlert ? (
                    <ShieldAlert className="w-4 h-4" />
                  ) : (
                    <Bell className="w-4 h-4" />
                  )}
                </div>

                <button
                  onClick={() => openPopupNotification(alert)}
                  className="flex-1 min-w-0 text-start cursor-pointer group"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-zinc-900 dark:text-zinc-50 truncate group-hover:text-amber-600 dark:group-hover:text-amber-400 transition-colors">
                      {title}
                    </span>
                    <bdi dir="ltr" className="text-[10px] font-mono-num text-zinc-400 shrink-0">
                      {n.createdAt.slice(11, 16)}
                    </bdi>
                  </div>
                  {body && (
                    <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-0.5 line-clamp-2">
                      {body}
                    </p>
                  )}
                  <span className="inline-block mt-1.5 text-[11px] font-semibold text-amber-700 dark:text-amber-400">
                    {isMessage
                      ? lang === 'ar'
                        ? 'اضغط لفتح المحادثة والرد ←'
                        : 'Click to open chat →'
                      : isAdminAlert
                      ? lang === 'ar'
                        ? 'مراجعة في لوحة الإدارة ←'
                        : 'Review in Admin Console →'
                      : lang === 'ar'
                      ? 'عرض التفاصيل ←'
                      : 'View details →'}
                  </span>
                </button>

                <button
                  onClick={() => dismissPopupAlert(alert.id)}
                  aria-label="Dismiss notification"
                  className="p-1 rounded-lg text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>

      {/* Toast Stack */}
      <div className="fixed bottom-5 end-5 z-50 space-y-2 max-w-xs pointer-events-none">
        <AnimatePresence>
          {toasts.map((item) => (
            <motion.div
              key={item.id}
              layout
              initial={{ opacity: 0, y: 12, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.95 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              className={`pointer-events-auto px-4 py-3 rounded-xl border text-xs font-semibold shadow-lg ${
                item.tone === 'error'
                  ? 'bg-red-600 text-white border-red-700'
                  : item.tone === 'success'
                  ? 'bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 border-zinc-800'
                  : 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 border-zinc-200 dark:border-zinc-800'
              }`}
            >
              {item.text}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
      <OfflineIndicator lang={lang} />
    </div>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <MotionConfig reducedMotion="user">
        <AppProvider>
          <AppShell />
        </AppProvider>
      </MotionConfig>
    </ErrorBoundary>
  );
}
