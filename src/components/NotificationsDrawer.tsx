import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Bell,
  BellRing,
  CheckCheck,
  Send,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import {
  deleteAllNotifications,
  deleteNotification,
  markAllNotificationsRead,
  markNotificationRead,
} from '../lib/firestoreService';
import { t } from '../lib/i18n';
import { BidiText } from './BidiText';

export const NotificationsDrawer: React.FC<{
  open: boolean;
  onClose: () => void;
}> = ({ open, onClose }) => {
  const {
    lang,
    notifications,
    navigateTo,
    browserNotifPermission,
    notifSoundEnabled,
    toggleNotifSound,
    enableDeviceNotifications,
    sendTestDeviceNotification,
    pushSubscribed,
    notifyToast,
  } = useApp();

  const [clearingAll, setClearingAll] = useState(false);

  const visibleNotifications = notifications.filter((n) => n.type !== 'message');
  const unreadIds = visibleNotifications.filter((n) => !n.isRead).map((n) => n.id);
  const allIds = visibleNotifications.map((n) => n.id);
  const slideOffset = lang === 'ar' ? '-100%' : '100%';

  const handleDeleteAll = async () => {
    if (!allIds.length || clearingAll) return;
    setClearingAll(true);
    try {
      await deleteAllNotifications(allIds);
      notifyToast(
        lang === 'ar' ? 'تم حذف سجل الإشعارات بالكامل' : 'Notification history cleared',
        'success'
      );
    } finally {
      setClearingAll(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="notifications-drawer-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          onClick={onClose}
          className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-xs"
        >
          <motion.div
            key="notifications-drawer-panel"
            initial={{ x: slideOffset, opacity: 0.85 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: slideOffset, opacity: 0.85 }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-white dark:bg-zinc-900 border-s border-zinc-200 dark:border-zinc-800 h-full flex flex-col shadow-2xl"
          >
            <div className="px-4 py-3.5 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-bold text-sm text-zinc-900 dark:text-zinc-50">
                <Bell className="w-4 h-4 text-amber-600" />
                <span>{t(lang, 'notifications')}</span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={toggleNotifSound}
                  title={
                    notifSoundEnabled
                      ? lang === 'ar'
                        ? 'كتم صوت التنبيهات'
                        : 'Mute notification chime'
                      : lang === 'ar'
                      ? 'تفعيل صوت التنبيهات'
                      : 'Enable notification chime'
                  }
                  aria-label="Toggle notification sound"
                  className="p-1.5 rounded-lg text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                >
                  {notifSoundEnabled ? (
                    <Volume2 className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                  ) : (
                    <VolumeX className="w-4 h-4 text-zinc-400" />
                  )}
                </button>
                {unreadIds.length > 0 && (
                  <button
                    onClick={() => void markAllNotificationsRead(unreadIds)}
                    title={t(lang, 'markAllRead')}
                    className="text-[11px] font-semibold text-amber-700 dark:text-amber-400 inline-flex items-center gap-1 hover:underline cursor-pointer px-1.5 py-1 rounded-lg hover:bg-amber-50 dark:hover:bg-amber-950/30"
                  >
                    <CheckCheck className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">{t(lang, 'markAllRead')}</span>
                  </button>
                )}
                {allIds.length > 0 && (
                  <button
                    onClick={() => void handleDeleteAll()}
                    disabled={clearingAll}
                    title={lang === 'ar' ? 'حذف السجل بالكامل' : 'Clear all history'}
                    className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 inline-flex items-center gap-1 hover:bg-rose-50 dark:hover:bg-rose-950/30 px-2 py-1 rounded-lg cursor-pointer disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'حذف السجل' : 'Clear'}</span>
                  </button>
                )}
                <button
                  onClick={onClose}
                  aria-label="Close"
                  className="p-1.5 rounded-lg text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Device & Browser Notification Control Bar */}
            <div className="px-4 py-3 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950/60 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                  <BellRing className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                  <span>
                    {lang === 'ar' ? 'إشعارات الأمان والطلبات' : 'Security & Activity Alerts'}
                  </span>
                </div>
                <span
                  className={`text-[10px] font-semibold px-2 py-0.5 rounded-md ${
                    browserNotifPermission === 'granted'
                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                      : browserNotifPermission === 'denied'
                      ? 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                      : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                  }`}
                >
                  {browserNotifPermission === 'granted'
                    ? lang === 'ar'
                      ? 'مفعلة'
                      : 'Active'
                    : browserNotifPermission === 'denied'
                    ? lang === 'ar'
                      ? 'محظورة'
                      : 'Blocked'
                    : browserNotifPermission === 'unsupported'
                    ? lang === 'ar'
                      ? 'غير مدعومة'
                      : 'Unsupported'
                    : lang === 'ar'
                    ? 'غير مفعلة'
                    : 'Off'}
                </span>
              </div>

              {browserNotifPermission === 'default' && (
                <button
                  onClick={() => void enableDeviceNotifications()}
                  className="w-full py-2 px-3 rounded-lg bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer hover:opacity-90"
                >
                  <BellRing className="w-3.5 h-3.5" />
                  <span>
                    {lang === 'ar'
                      ? 'تفعيل الإشعارات خارج المتصفح'
                      : 'Enable Background Device Notifications'}
                  </span>
                </button>
              )}

              {browserNotifPermission === 'granted' && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    {pushSubscribed
                      ? lang === 'ar'
                        ? 'متصل بخدمة التنبيهات الفورية'
                        : 'Background push synced'
                      : lang === 'ar'
                      ? 'تنبيهات المتصفح الفورية جاهزة'
                      : 'Live browser notifications ready'}
                  </span>
                  <button
                    onClick={() => void sendTestDeviceNotification()}
                    className="px-2.5 py-1 rounded-lg border border-zinc-200 dark:border-zinc-700 text-[11px] font-semibold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 inline-flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <Send className="w-3 h-3" />
                    <span>{lang === 'ar' ? 'تجربة إشعار' : 'Test Alert'}</span>
                  </button>
                </div>
              )}

              {browserNotifPermission === 'denied' && (
                <p className="text-[11px] text-red-600 dark:text-red-400">
                  {lang === 'ar'
                    ? 'تم رفض الإشعارات من المتصفح. افتح إعدادات الموقع واسمح بالإشعارات.'
                    : 'Notifications are blocked in browser site settings.'}
                </p>
              )}
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-zinc-100 dark:divide-zinc-800">
              {visibleNotifications.length === 0 ? (
                <div className="p-10 text-center text-xs text-zinc-500">
                  {t(lang, 'noNotifications')}
                </div>
              ) : (
                visibleNotifications.map((n) => (
                  <div
                    key={n.id}
                    className={`flex items-start gap-2 p-3.5 transition-colors ${
                      n.isRead
                        ? 'bg-transparent hover:bg-zinc-50 dark:hover:bg-zinc-800/40'
                        : 'bg-amber-50/60 dark:bg-amber-950/20 hover:bg-amber-50 dark:hover:bg-amber-950/30'
                    }`}
                  >
                    <button
                      onClick={() => {
                        if (!n.isRead) void markNotificationRead(n.id);
                        if (n.linkView) {
                          navigateTo(
                            n.linkView,
                            n.linkView === 'chat'
                              ? { conversationId: n.linkTargetId }
                              : n.linkView === 'profile'
                              ? { photographerId: n.linkTargetId }
                              : undefined
                          );
                        }
                        onClose();
                      }}
                      className="flex-1 min-w-0 text-start cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-zinc-900 dark:text-zinc-100 flex items-center gap-1.5 min-w-0">
                          {!n.isRead && (
                            <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
                          )}
                          <span className="truncate">{lang === 'ar' ? n.titleAr : n.titleEn}</span>
                        </span>
                        <BidiText className="text-[10px] font-mono-num text-zinc-400 shrink-0">
                          {n.createdAt.slice(11, 16)}
                        </BidiText>
                      </div>
                      {(n.bodyAr || n.bodyEn) && (
                        <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-1 line-clamp-2">
                          {lang === 'ar' ? n.bodyAr : n.bodyEn}
                        </p>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void deleteNotification(n.id);
                      }}
                      aria-label={lang === 'ar' ? 'حذف الإشعار' : 'Delete notification'}
                      title={lang === 'ar' ? 'حذف الإشعار' : 'Delete notification'}
                      className="p-1.5 rounded-lg text-zinc-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
