import React, { useState } from 'react';
import {
  Bell,
  Calendar,
  Camera,
  ChevronDown,
  Crown,
  Globe,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  Palette,
  Shield,
  Sun,
  X,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { GENERATED_ASSETS, t } from '../lib/i18n';
import { getCloudinaryImageUrl } from '../lib/cloudinaryUrl';
import {
  getAvatarImageStyle,
  getAvatarShapeClass,
  normalizeProfileMediaStyle,
} from '../lib/profileMedia';
import { ViewName } from '../types/platform';
import { BidiText, formatBadgeCount } from './BidiText';
import { NotificationsDrawer } from './NotificationsDrawer';
import { BrandLogo } from './BrandLogo';
import { MyBookingsModal } from './MyBookingsModal';
import { MyProfileModal } from './MyProfileModal';
import { PWAInstallButton } from './PWAInstallButton';
import { SupportButton } from './SupportButton';

export const Navbar: React.FC = () => {
  const {
    lang,
    setLang,
    theme,
    setTheme,
    firebaseUser,
    userProfile,
    isAdmin,
    currentView,
    navigateTo,
    openAuthModal,
    signOut,
    unreadNotificationsCount,
    unreadMessagesCount,
    platformSettings,
  } = useApp();

  const [notifOpen, setNotifOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [myProfileOpen, setMyProfileOpen] = useState(false);
  const [myBookingsOpen, setMyBookingsOpen] = useState(false);

  const userMediaStyle = normalizeProfileMediaStyle(userProfile?.mediaStyle, 'circle');
  const canUseStudio = userProfile?.role === 'photographer' || isAdmin;

  const siteCtrl = platformSettings?.siteControls;
  const allNavItems: { view: ViewName; label: string; enabled: boolean }[] = [
    { view: 'home', label: t(lang, 'navHome'), enabled: true },
    { view: 'search', label: t(lang, 'navSearch'), enabled: true },
    { view: 'posts', label: t(lang, 'navPosts'), enabled: siteCtrl?.enablePosts !== false },
    { view: 'videos', label: t(lang, 'navVideos'), enabled: siteCtrl?.enableVideos !== false },
    { view: 'chat', label: t(lang, 'navChat'), enabled: siteCtrl?.enableChat !== false },
  ];
  const navItems = allNavItems.filter((item) => item.enabled || isAdmin);

  const handleNavClick = (view: ViewName) => {
    if (view === 'chat' && !firebaseUser) {
      openAuthModal('signin');
      return;
    }
    navigateTo(view);
    setMobileNavOpen(false);
  };

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-zinc-200/80 dark:border-zinc-800/80 glass-surface">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4 sm:gap-8">
          {/* Zone 1: Animated LINSORA Brand Logo */}
          <button
            onClick={() => navigateTo('home')}
            className="whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-amber-600 rounded-xl"
          >
            <BrandLogo size="sm" />
          </button>

          {/* Zone 2: Concise single-line text nav links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
            {navItems.map((item) => {
              const active = currentView === item.view;
              const isChatLink = item.view === 'chat';
              return (
                <button
                  key={item.view}
                  onClick={() => handleNavClick(item.view)}
                  className={`relative whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                    active
                      ? 'border-zinc-900 dark:border-amber-400 text-zinc-900 dark:text-zinc-50 font-semibold'
                      : 'border-transparent text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                  }`}
                >
                  <span>{item.label}</span>
                  {isChatLink && firebaseUser && unreadMessagesCount > 0 && (
                    <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold font-mono-num flex items-center justify-center shadow-sm">
                      <BidiText>{formatBadgeCount(unreadMessagesCount)}</BidiText>
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Primary Action / User Control */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => handleNavClick('plans')}
              title={lang === 'ar' ? 'خطط الأسعار والباقات' : 'Plans & Pricing'}
              aria-label={lang === 'ar' ? 'خطط الأسعار والباقات' : 'Plans & Pricing'}
              className={`inline-flex items-center gap-1.5 px-2.5 h-9 rounded-lg border text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                currentView === 'plans'
                  ? 'border-amber-500 bg-amber-500 text-zinc-950'
                  : 'border-amber-300/80 dark:border-amber-700/60 bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-400 hover:bg-amber-100 dark:hover:bg-amber-900/40'
              }`}
            >
              <Crown className="w-4 h-4" />
              <span className="hidden lg:inline">
                {lang === 'ar' ? 'الخطط' : 'Plans'}
              </span>
            </button>

            <PWAInstallButton lang={lang} variant="navbar" />

            <SupportButton
              lang={lang}
              variant="navbar"
              userEmail={firebaseUser?.email}
              userName={userProfile?.fullName || firebaseUser?.displayName}
            />

            <button
              onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}
              aria-label="Toggle language"
              className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white rounded-lg border border-zinc-200 dark:border-zinc-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'EN' : 'AR'}</span>
            </button>

            <button
              onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}
              aria-label="Toggle theme"
              className="hidden sm:inline-flex items-center justify-center w-9 h-9 text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white rounded-lg border border-zinc-200 dark:border-zinc-800 shrink-0 cursor-pointer"
            >
              {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            </button>

            {firebaseUser ? (
              <div className="flex items-center gap-2 relative">
                {/* Dedicated Messages Icon with 1-9 / 9+ Badge */}
                <button
                  onClick={() => handleNavClick('chat')}
                  aria-label={t(lang, 'navChat')}
                  title={t(lang, 'navChat')}
                  className={`relative inline-flex items-center justify-center w-9 h-9 rounded-lg border transition-colors cursor-pointer ${
                    currentView === 'chat'
                      ? 'border-amber-500 bg-amber-500/15 text-amber-600 dark:text-amber-400'
                      : 'border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                  }`}
                >
                  <MessageSquare className="w-4 h-4" />
                  {unreadMessagesCount > 0 && (
                    <span className="absolute -top-1.5 -end-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold font-mono-num flex items-center justify-center shadow">
                      <BidiText>{formatBadgeCount(unreadMessagesCount)}</BidiText>
                    </span>
                  )}
                </button>

                {/* Notifications Bell (strictly non-message alerts) */}
                <button
                  onClick={() => setNotifOpen(true)}
                  aria-label={t(lang, 'notifications')}
                  title={t(lang, 'notifications')}
                  className="relative inline-flex items-center justify-center w-9 h-9 rounded-lg border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                >
                  <Bell className="w-4 h-4" />
                  {unreadNotificationsCount > 0 && (
                    <span className="absolute -top-1.5 -end-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-amber-600 text-white text-[10px] font-bold font-mono-num flex items-center justify-center shadow">
                      <BidiText>{formatBadgeCount(unreadNotificationsCount)}</BidiText>
                    </span>
                  )}
                </button>

                <button
                  onClick={() => setMenuOpen((o) => !o)}
                  className="inline-flex items-center gap-2 ps-1.5 pe-3 py-1 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-semibold whitespace-nowrap shrink-0 hover:opacity-90 transition-opacity cursor-pointer"
                >
                  <span
                    className={`w-6 h-6 overflow-hidden border border-white/30 dark:border-zinc-900/20 shrink-0 ${getAvatarShapeClass(
                      userMediaStyle.avatarShape
                    )}`}
                  >
                    <img
                      src={getCloudinaryImageUrl(userProfile?.avatarUrl || GENERATED_ASSETS.avatarLead, 'avatar')}
                      alt={userProfile?.fullName || 'Account'}
                      referrerPolicy="no-referrer"
                      decoding="async"
                      style={getAvatarImageStyle(userMediaStyle)}
                      className="w-full h-full object-cover"
                    />
                  </span>
                  <span className="max-w-24 truncate">
                    {userProfile?.fullName || firebaseUser.displayName || firebaseUser.email}
                  </span>
                  <ChevronDown className="w-3.5 h-3.5" />
                </button>

                {menuOpen && (
                  <div className="absolute top-11 end-0 w-64 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl shadow-lg py-1.5 z-50">
                    <button
                      onClick={() => {
                        setMyProfileOpen(true);
                        setMenuOpen(false);
                      }}
                      className="w-full px-4 py-2 text-start text-sm text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 flex items-center gap-2.5 cursor-pointer"
                    >
                      <Palette className="w-4 h-4 text-amber-600" />
                      <span>
                        {lang === 'ar'
                          ? 'تخصيص البروفايل والغلاف'
                          : 'Customize Photo & Cover'}
                      </span>
                    </button>

                    <button
                      onClick={() => {
                        setMyBookingsOpen(true);
                        setMenuOpen(false);
                      }}
                      className="w-full px-4 py-2 text-start text-sm text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 flex items-center gap-2.5 cursor-pointer"
                    >
                      <Calendar className="w-4 h-4 text-amber-600" />
                      <span>{lang === 'ar' ? 'حجوزاتي وطلباتي' : 'My Bookings'}</span>
                    </button>

                    {canUseStudio && (
                      <button
                        onClick={() => {
                          navigateTo('studio');
                          setMenuOpen(false);
                        }}
                        className="w-full px-4 py-2 text-start text-sm text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 flex items-center gap-2.5 cursor-pointer"
                      >
                        <Camera className="w-4 h-4" />
                        <span>{t(lang, 'navStudio')}</span>
                      </button>
                    )}

                    {isAdmin && (
                      <button
                        onClick={() => {
                          navigateTo('admin');
                          setMenuOpen(false);
                        }}
                        className="w-full px-4 py-2 text-start text-sm text-amber-700 dark:text-amber-400 font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-800 flex items-center gap-2.5 cursor-pointer"
                      >
                        <Shield className="w-4 h-4" />
                        <span>{t(lang, 'navAdmin')}</span>
                      </button>
                    )}

                    <div className="my-1 border-t border-zinc-200 dark:border-zinc-800 sm:hidden" />

                    <button
                      onClick={() => {
                        setLang(lang === 'ar' ? 'en' : 'ar');
                        setMenuOpen(false);
                      }}
                      className="w-full sm:hidden px-4 py-2 text-start text-sm text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 flex items-center gap-2.5 cursor-pointer"
                    >
                      <Globe className="w-4 h-4" />
                      <span>{lang === 'ar' ? 'English' : 'العربية'}</span>
                    </button>

                    <button
                      onClick={() => {
                        setTheme(theme === 'light' ? 'dark' : 'light');
                        setMenuOpen(false);
                      }}
                      className="w-full sm:hidden px-4 py-2 text-start text-sm text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 flex items-center gap-2.5 cursor-pointer"
                    >
                      {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
                      <span>{theme === 'light' ? (lang === 'ar' ? 'الوضع الداكن' : 'Dark Mode') : (lang === 'ar' ? 'الوضع الفاتح' : 'Light Mode')}</span>
                    </button>

                    <div className="my-1 border-t border-zinc-200 dark:border-zinc-800" />
                    <button
                      onClick={() => {
                        setMenuOpen(false);
                        void signOut();
                      }}
                      className="w-full px-4 py-2 text-start text-sm text-red-600 dark:text-red-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 flex items-center gap-2.5 cursor-pointer"
                    >
                      <LogOut className="w-4 h-4" />
                      <span>{t(lang, 'signOut')}</span>
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <button
                onClick={() => openAuthModal('signin')}
                className="px-4 py-2 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-semibold hover:opacity-90 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
              >
                {t(lang, 'signIn')}
              </button>
            )}

            <button
              onClick={() => setMobileNavOpen((o) => !o)}
              aria-label="Menu"
              className="md:hidden inline-flex items-center justify-center w-9 h-9 rounded-lg border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-200"
            >
              {mobileNavOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Mobile Dropdown Drawer */}
        {mobileNavOpen && (
          <div className="md:hidden border-t border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-4 py-3 space-y-1">
            {navItems.map((item) => (
              <button
                key={item.view}
                onClick={() => handleNavClick(item.view)}
                className={`flex items-center justify-between w-full text-start px-3 py-2.5 rounded-lg text-sm font-medium ${
                  currentView === item.view
                    ? 'bg-zinc-100 dark:bg-zinc-800 text-zinc-900 dark:text-white font-semibold'
                    : 'text-zinc-600 dark:text-zinc-400'
                }`}
              >
                <span>{item.label}</span>
                {item.view === 'chat' && unreadMessagesCount > 0 && (
                  <span className="min-w-[18px] h-[18px] px-1.5 rounded-full bg-rose-600 text-white text-[10px] font-bold font-mono-num inline-flex items-center justify-center">
                    <BidiText>{formatBadgeCount(unreadMessagesCount)}</BidiText>
                  </span>
                )}
              </button>
            ))}
            {firebaseUser && (
              <>
                <button
                  onClick={() => {
                    setMyProfileOpen(true);
                    setMobileNavOpen(false);
                  }}
                  className="block w-full text-start px-3 py-2.5 rounded-lg text-sm font-medium text-zinc-700 dark:text-zinc-200"
                >
                  {lang === 'ar' ? 'تخصيص البروفايل والغلاف' : 'Customize Photo & Cover'}
                </button>
                <button
                  onClick={() => {
                    setMyBookingsOpen(true);
                    setMobileNavOpen(false);
                  }}
                  className="block w-full text-start px-3 py-2.5 rounded-lg text-sm font-medium text-zinc-700 dark:text-zinc-200"
                >
                  {lang === 'ar' ? 'حجوزاتي وطلباتي' : 'My Bookings'}
                </button>
              </>
            )}
            {canUseStudio && (
              <button
                onClick={() => {
                  navigateTo('studio');
                  setMobileNavOpen(false);
                }}
                className="block w-full text-start px-3 py-2.5 rounded-lg text-sm font-medium text-zinc-700 dark:text-zinc-200"
              >
                {t(lang, 'navStudio')}
              </button>
            )}
            {isAdmin && (
              <button
                onClick={() => {
                  navigateTo('admin');
                  setMobileNavOpen(false);
                }}
                className="block w-full text-start px-3 py-2.5 rounded-lg text-sm font-semibold text-amber-600"
              >
                {t(lang, 'navAdmin')}
              </button>
            )}
            <PWAInstallButton
              lang={lang}
              variant="menu"
              onAfterAction={() => setMobileNavOpen(false)}
            />
            <SupportButton
              lang={lang}
              variant="menu"
              userEmail={firebaseUser?.email}
              userName={userProfile?.fullName || firebaseUser?.displayName}
              onAfterOpen={() => setMobileNavOpen(false)}
            />
          </div>
        )}
      </header>

      <NotificationsDrawer open={notifOpen} onClose={() => setNotifOpen(false)} />
      <MyProfileModal open={myProfileOpen} onClose={() => setMyProfileOpen(false)} />
      <MyBookingsModal open={myBookingsOpen} onClose={() => setMyBookingsOpen(false)} />
    </>
  );
};
