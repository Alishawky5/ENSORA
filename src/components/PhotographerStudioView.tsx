import React, { useEffect, useState } from 'react';
import {
  Calendar,
  Camera,
  CheckCircle2,
  Crown,
  ExternalLink,
  Image as ImageIcon,
  Lock,
  Palette,
  Printer,
  Trash2,
  Youtube,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import {
  addPortfolioItem,
  createShortVideo,
  deletePortfolioItem,
  ensureAdminPhotographerProfile,
  fetchPhotographerBookings,
  fetchPhotographerPortfolio,
  fetchPhotographerPrivateData,
  fetchPhotographerSubscriptions,
  fetchUserPaymentRequests,
  isPublicIdAvailable,
  isUsernameAvailable,
  isValidPublicIdFormat,
  isValidUsernameFormat,
  normalizePublicId,
  normalizeUsername,
  transitionBookingStatus,
  updatePhotographerProfile,
} from '../lib/firestoreService';
import {
  filterEgyptGovernorates,
  normalizeEgyptGovernorate,
} from '../lib/egyptGovernorates';
import { CITIES, GENERATED_ASSETS, SPECIALTIES, t } from '../lib/i18n';
import {
  getNeonStyleVars,
  hasDynamicFeature,
  hasNeonEffect,
  isSubscribedPhotographer,
  NEON_COLOR_PRESETS,
  resolveNeonColor,
  resolvePhotographerEntitlements,
} from '../lib/permissions';
import { DEFAULT_PROFILE_MEDIA_STYLE } from '../lib/profileMedia';
import { getCloudinaryImageUrl } from '../lib/cloudinaryUrl';
import { parseYouTubeUrl } from '../lib/youtube';
import { BidiText } from './BidiText';
import { BookingAgreementModal } from './BookingAgreementModal';
import { ImageLightboxModal } from './ImageLightboxModal';
import { MediaDropzone } from './MediaDropzone';
import { PhotographerNameBadge } from './PhotographerNameBadge';
import { ProfileMediaCustomizer } from './ProfileMediaCustomizer';
import {
  BatchSubscription,
  BookingRequest,
  BookingStatus,
  PaymentRequest,
  PortfolioItem,
  ProfileMediaStyle,
  VisibilityLevel,
} from '../types/platform';

export const PhotographerStudioView: React.FC = () => {
  const {
    lang,
    firebaseUser,
    userProfile,
    isAdmin,
    adminVaultToken,
    refreshMyProfile,
    photographers,
    packages,
    featureDefinitions,
    platformSettings,
    navigateTo,
    openPlansWithReason,
    notifyToast,
  } = useApp();

  const myPhotographer = photographers.find((p) => p.uid === firebaseUser?.uid) || null;
  const [tab, setTab] = useState<'profile' | 'media' | 'bookings' | 'batches'>('profile');
  const [portfolio, setPortfolio] = useState<PortfolioItem[]>([]);
  const [subscriptions, setSubscriptions] = useState<BatchSubscription[]>([]);
  const [bookings, setBookings] = useState<BookingRequest[]>([]);
  const [updatingBookingId, setUpdatingBookingId] = useState<string | null>(null);

  // Profile form state
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [publicId, setPublicId] = useState('');
  const [usernameCheckState, setUsernameCheckState] = useState<'idle' | 'checking' | 'available' | 'taken' | 'invalid'>('idle');
  const [publicIdCheckState, setPublicIdCheckState] = useState<'idle' | 'checking' | 'available' | 'taken' | 'invalid'>('idle');
  const [city, setCity] = useState('القاهرة');
  const [bio, setBio] = useState('');
  const [selectedSpecs, setSelectedSpecs] = useState<string[]>([]);
  const [selectedWorkAreas, setSelectedWorkAreas] = useState<string[]>(['القاهرة']);
  const [startingPrice, setStartingPrice] = useState('1500');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [avatarAssetId, setAvatarAssetId] = useState('');
  const [coverUrl, setCoverUrl] = useState('');
  const [coverAssetId, setCoverAssetId] = useState('');
  const [mediaStyle, setMediaStyle] = useState<ProfileMediaStyle>({
    ...DEFAULT_PROFILE_MEDIA_STYLE,
  });
  const [businessPhone, setBusinessPhone] = useState('');
  const [showPhone, setShowPhone] = useState(false);
  const [visibility, setVisibility] = useState<VisibilityLevel>('PUBLIC');
  const [hideSocialLinks, setHideSocialLinks] = useState(false);
  const [hideStats, setHideStats] = useState(false);
  const [nameNeonGlow, setNameNeonGlow] = useState(true);
  const [neonColor, setNeonColor] = useState('#F59E0B');
  const [instagramUrl, setInstagramUrl] = useState('');
  const [websiteUrl, setWebsiteUrl] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  // Add photo form (Device MediaDropzone Only)
  const [photoTitle, setPhotoTitle] = useState('');
  const [albumTitle, setAlbumTitle] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');
  const [photoAssetId, setPhotoAssetId] = useState('');
  const [photoSizeMb, setPhotoSizeMb] = useState(1.5);
  const [cameraInfo, setCameraInfo] = useState('');
  const [addingPhoto, setAddingPhoto] = useState(false);

  // Add YouTube video link form
  const [videoTitle, setVideoTitle] = useState('');
  const [videoDesc, setVideoDesc] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const [posterUrl, setPosterUrl] = useState('');
  const [posterAssetId, setPosterAssetId] = useState('');
  const [addingVideo, setAddingVideo] = useState(false);
  const [myPaymentRequests, setMyPaymentRequests] = useState<PaymentRequest[]>([]);
  const [printingBooking, setPrintingBooking] = useState<BookingRequest | null>(null);
  const [previewImage, setPreviewImage] = useState<{
    src: string;
    title: string;
  } | null>(null);

  // Auto-provision photographer studio profile for Admin accounts if missing
  useEffect(() => {
    if (!firebaseUser || !isAdmin || myPhotographer) return;
    void ensureAdminPhotographerProfile({
      uid: firebaseUser.uid,
      userProfile,
      displayName: firebaseUser.displayName || undefined,
      avatarUrl: firebaseUser.photoURL || undefined,
      fallbackPackageId: platformSettings?.fallbackPackageId || 'pkg_vip',
    }).catch(() => {});
  }, [firebaseUser, isAdmin, myPhotographer, userProfile, platformSettings?.fallbackPackageId]);

  useEffect(() => {
    if (!myPhotographer) return;
    setDisplayName(myPhotographer.displayName || '');
    setUsername(myPhotographer.username || userProfile?.username || '');
    setPublicId(myPhotographer.publicId || userProfile?.publicId || '');
    const validEgyptCity = normalizeEgyptGovernorate(myPhotographer.city, 'القاهرة');
    setCity(validEgyptCity);
    setBio(myPhotographer.bio || '');
    setSelectedSpecs(myPhotographer.specialties || []);
    const validAreas = filterEgyptGovernorates(myPhotographer.workAreas, validEgyptCity);
    setSelectedWorkAreas(validAreas);
    setStartingPrice(String(myPhotographer.startingPrice || 1500));
    setAvatarUrl(myPhotographer.avatarUrl || GENERATED_ASSETS.avatarLead);
    setAvatarAssetId('');
    setCoverUrl(myPhotographer.coverUrl || GENERATED_ASSETS.heroStudio);
    setCoverAssetId('');
    setMediaStyle(myPhotographer.mediaStyle || { ...DEFAULT_PROFILE_MEDIA_STYLE });
    setBusinessPhone(myPhotographer.businessPhone || '');
    setShowPhone(Boolean(myPhotographer.showPhone));
    if (!myPhotographer.businessPhone) {
      void fetchPhotographerPrivateData(myPhotographer.uid).then((priv) => {
        if (priv?.privatePhone) {
          setBusinessPhone((curr) => curr || priv.privatePhone || '');
        }
      });
    }
    setVisibility(myPhotographer.visibility || 'PUBLIC');
    setHideSocialLinks(Boolean(myPhotographer.hideSocialLinks));
    setHideStats(Boolean(myPhotographer.hideStats));
    setNameNeonGlow(myPhotographer.nameNeonGlow !== false);
    setNeonColor(resolveNeonColor(myPhotographer, packages));
    setInstagramUrl(myPhotographer.instagramUrl || '');
    setWebsiteUrl(myPhotographer.websiteUrl || '');

    void fetchPhotographerPortfolio(myPhotographer.uid).then(setPortfolio);
    void fetchPhotographerSubscriptions(myPhotographer.uid).then(setSubscriptions);
    void fetchUserPaymentRequests(myPhotographer.uid).then(setMyPaymentRequests);
    void fetchPhotographerBookings(myPhotographer.uid).then(setBookings);
  }, [myPhotographer?.uid, userProfile?.username, userProfile?.publicId]);

  useEffect(() => {
    const raw = username.trim();
    if (!raw || !firebaseUser) {
      setUsernameCheckState('idle');
      return;
    }
    const norm = normalizeUsername(raw);
    if (!isValidUsernameFormat(norm)) {
      setUsernameCheckState('invalid');
      return;
    }
    setUsernameCheckState('checking');
    const timer = setTimeout(() => {
      void isUsernameAvailable(norm, firebaseUser.uid)
        .then((res) => setUsernameCheckState(res.available ? 'available' : 'taken'))
        .catch(() => setUsernameCheckState('idle'));
    }, 300);
    return () => clearTimeout(timer);
  }, [username, firebaseUser?.uid]);

  useEffect(() => {
    const raw = publicId.trim();
    if (!raw || !firebaseUser) {
      setPublicIdCheckState('idle');
      return;
    }
    const norm = normalizePublicId(raw);
    if (!isValidPublicIdFormat(norm)) {
      setPublicIdCheckState('invalid');
      return;
    }
    setPublicIdCheckState('checking');
    const timer = setTimeout(() => {
      void isPublicIdAvailable(norm, firebaseUser.uid)
        .then((res) => setPublicIdCheckState(res.available ? 'available' : 'taken'))
        .catch(() => setPublicIdCheckState('idle'));
    }, 300);
    return () => clearTimeout(timer);
  }, [publicId, firebaseUser?.uid]);

  if (!firebaseUser || !userProfile || (userProfile.role !== 'photographer' && !isAdmin)) {
    return (
      <main className="max-w-3xl mx-auto px-4 py-20 text-center text-sm text-zinc-500">
        {lang === 'ar'
          ? 'هذه الصفحة مخصصة لحسابات المصورين المسجلين.'
          : 'This workspace is available for registered Photographer accounts.'}
      </main>
    );
  }

  if (!myPhotographer) {
    return (
      <main className="max-w-3xl mx-auto px-4 py-20 text-center text-sm text-zinc-500">
        {lang === 'ar' ? 'جاري تجهيز استوديو الإدارة...' : 'Preparing Studio Workspace...'}
      </main>
    );
  }

  const activeSub =
    subscriptions.find(
      (s) =>
        s.status === 'active' &&
        s.benefitEndsAt &&
        new Date(s.benefitEndsAt).getTime() > Date.now()
    ) || null;

  const entitlements = resolvePhotographerEntitlements(
    myPhotographer,
    packages,
    featureDefinitions,
    activeSub,
    platformSettings,
    isAdmin
  );

  const canUploadPhotos = Boolean(isAdmin || hasDynamicFeature(entitlements, 'upload_photos'));
  const canUploadVideos = Boolean(isAdmin || hasDynamicFeature(entitlements, 'upload_videos'));
  const canAppearInVideosFeed = Boolean(
    isAdmin || hasDynamicFeature(entitlements, 'appear_in_videos_feed')
  );
  const canShowPhone = Boolean(isAdmin || hasDynamicFeature(entitlements, 'show_phone'));
  const canAddLinks = Boolean(isAdmin || hasDynamicFeature(entitlements, 'add_contact_links'));
  const isSubscribed = Boolean(
    isAdmin || isSubscribedPhotographer(myPhotographer, packages, platformSettings)
  );

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (usernameCheckState === 'taken' || usernameCheckState === 'invalid') {
      notifyToast(
        lang === 'ar'
          ? 'يرجى اختيار اسم مستخدم (Username) صالح وغير مستخدم'
          : 'Please choose a valid, available username',
        'error'
      );
      return;
    }
    if (publicIdCheckState === 'taken' || publicIdCheckState === 'invalid') {
      notifyToast(
        lang === 'ar'
          ? 'يرجى اختيار معرف (ID) صالح وغير مستخدم'
          : 'Please choose a valid, available ID',
        'error'
      );
      return;
    }
    setSavingProfile(true);
    try {
      const normalizedCity = normalizeEgyptGovernorate(city, 'القاهرة');
      const workAreas = filterEgyptGovernorates(selectedWorkAreas, normalizedCity).slice(0, 12);
      await updatePhotographerProfile(
        myPhotographer.uid,
        {
          displayName: displayName.trim(),
          username: username.trim() ? normalizeUsername(username) : undefined,
          publicId: publicId.trim() ? normalizePublicId(publicId) : undefined,
          city: normalizedCity,
          bio: bio.trim(),
          specialties: selectedSpecs.length ? selectedSpecs : ['تصوير الأعراس'],
          workAreas,
          startingPrice: Number(startingPrice) || 0,
          avatarUrl: avatarUrl.trim(),
          coverUrl: coverUrl.trim(),
          mediaStyle,
          businessPhone: businessPhone.trim(),
          showPhone: canShowPhone ? showPhone : false,
          visibility,
          hideSocialLinks,
          hideStats,
          nameNeonGlow: isSubscribed ? nameNeonGlow : false,
          neonColor: isSubscribed ? neonColor : myPhotographer.neonColor,
          instagramUrl: canAddLinks ? instagramUrl.trim() : myPhotographer.instagramUrl,
          websiteUrl: canAddLinks ? websiteUrl.trim() : myPhotographer.websiteUrl,
        },
        {
          previousProfile: myPhotographer,
          previousUser: userProfile,
          publishProfileUpdate: true,
          avatarAssetId: avatarAssetId || undefined,
          coverAssetId: coverAssetId || undefined,
        }
      );
      setAvatarAssetId('');
      setCoverAssetId('');
      await refreshMyProfile();
      notifyToast(
        lang === 'ar'
          ? 'تم حفظ ونشر بيانات الاستوديو عند الجميع بنجاح'
          : 'Studio profile saved and synced globally',
        'success'
      );
    } catch (err: unknown) {
      notifyToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleBookingTransition = async (
    booking: BookingRequest,
    nextStatus: Exclude<BookingStatus, 'pending'>
  ) => {
    setUpdatingBookingId(booking.id);
    try {
      const updated = await transitionBookingStatus({ booking, nextStatus });
      setBookings((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
      notifyToast(
        lang === 'ar' ? 'تم تحديث حالة الحجز بنجاح' : 'Booking status updated',
        'success'
      );
    } catch (err: unknown) {
      notifyToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setUpdatingBookingId(null);
    }
  };

  const handleAddPhoto = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canUploadPhotos) {
      openPlansWithReason({
        ar: 'ميزة رفع الصور للمعرض غير متاحة في باقتك الحالية — اختر باقة للترقية.',
        en: 'Gallery photo upload requires a plan upgrade — choose a plan below.',
      });
      return;
    }
    if (!photoUrl) {
      notifyToast(lang === 'ar' ? 'يرجى اختيار صورة من جهازك أولاً' : 'Choose an image first', 'error');
      return;
    }
    if (!isAdmin && (myPhotographer.galleryCount || 0) >= entitlements.limits.maxPhotos) {
      openPlansWithReason({
        ar: `وصلت للحد الأقصى للصور (${entitlements.limits.maxPhotos}) في باقتك — اختر باقة أعلى لإضافة المزيد.`,
        en: `Reached max photos limit (${entitlements.limits.maxPhotos}) — upgrade your plan to add more.`,
      });
      return;
    }
    if (!isAdmin && (myPhotographer.storageUsedMb || 0) + photoSizeMb > entitlements.limits.maxStorageMb) {
      openPlansWithReason({
        ar: `تجاوزت مساحة التخزين المتاحة (${entitlements.limits.maxStorageMb} MB) — اختر باقة بمساحة أكبر.`,
        en: `Storage quota (${entitlements.limits.maxStorageMb} MB) exceeded — upgrade for more space.`,
      });
      return;
    }
    setAddingPhoto(true);
    try {
      const created = await addPortfolioItem(
        {
          photographerId: myPhotographer.uid,
          albumTitle: albumTitle.trim() || (lang === 'ar' ? 'ألبوم عام' : 'General Album'),
          title: photoTitle.trim(),
          imageUrl: photoUrl.trim(),
          cameraInfo: cameraInfo.trim(),
          sizeMb: photoSizeMb,
        },
        {
          galleryCount: myPhotographer.galleryCount || 0,
          storageUsedMb: myPhotographer.storageUsedMb || 0,
        },
        {
          displayName: myPhotographer.displayName,
          avatarUrl: myPhotographer.avatarUrl,
          currentPostsCount: myPhotographer.postsCount || 0,
          syncToFeed: true,
          mediaAssetId: photoAssetId || undefined,
          adminVaultToken,
        }
      );
      setPortfolio((prev) => [created, ...prev]);
      setPhotoTitle('');
      setPhotoUrl('');
      setPhotoAssetId('');
      setCameraInfo('');
      notifyToast(lang === 'ar' ? 'تمت إضافة الصورة للمعرض' : 'Photo added to gallery', 'success');
    } catch (err: unknown) {
      notifyToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setAddingPhoto(false);
    }
  };

  const handleAddVideo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canUploadVideos) {
      openPlansWithReason({
        ar: 'ميزة إضافة فيديوهات يوتيوب غير مفعلة في باقتك الحالية — اختر خطتك المناسبة الآن.',
        en: 'YouTube video showcase requires a plan upgrade — pick a plan below.',
      });
      return;
    }
    const yt = parseYouTubeUrl(videoUrl);
    if (!yt) {
      notifyToast(
        lang === 'ar'
          ? 'يرجى إدخال رابط فيديو يوتيوب صحيح (مثل youtube.com/watch?v=... أو youtu.be/...)'
          : 'Please enter a valid YouTube video URL',
        'error'
      );
      return;
    }
    if (!isAdmin && (myPhotographer.videosCount || 0) >= entitlements.limits.maxVideos) {
      openPlansWithReason({
        ar: `وصلت للحد الأقصى لفيديوهات يوتيوب (${entitlements.limits.maxVideos}) في باقتك — اختر باقة أعلى للمتابعة.`,
        en: `Reached max videos limit (${entitlements.limits.maxVideos}) — upgrade your plan to add more.`,
      });
      return;
    }
    setAddingVideo(true);
    try {
      await createShortVideo(
        {
          photographerId: myPhotographer.uid,
          photographerName: myPhotographer.displayName,
          photographerAvatar: myPhotographer.avatarUrl,
          title: videoTitle.trim(),
          description: videoDesc.trim(),
          videoUrl: yt.canonicalWatchUrl,
          posterUrl: posterUrl.trim() || yt.thumbnailUrl,
          durationSec: 0,
          isPublicInFeed: canAppearInVideosFeed,
        },
        myPhotographer.videosCount || 0,
        {
          posterAssetId: posterAssetId || undefined,
          adminVaultToken,
        }
      );
      setVideoTitle('');
      setVideoDesc('');
      setVideoUrl('');
      setPosterUrl('');
      setPosterAssetId('');
      notifyToast(
        canAppearInVideosFeed
          ? lang === 'ar'
            ? 'تمت إضافة فيديو يوتيوب في ملفك وقسم الفيديوهات العام'
            : 'YouTube video published to profile & public Reels'
          : lang === 'ar'
          ? 'تمت إضافة فيديو يوتيوب في ملفك الشخصي (الظهور العام يتطلب صلاحية الباقة)'
          : 'YouTube video saved to your profile (public feed requires permission)',
        'success'
      );
    } catch (err: unknown) {
      notifyToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setAddingVideo(false);
    }
  };

  return (
    <main className="max-w-6xl mx-auto px-4 sm:px-6 py-8 pb-20 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-200 dark:border-zinc-800 pb-4">
        <div>
          <h1 className="text-2xl font-bold text-zinc-900 dark:text-zinc-50">
            {t(lang, 'studioTitle')}
          </h1>
          <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-1.5 flex flex-wrap items-center gap-2">
            <span>{lang === 'ar' ? 'الباقة الحالية:' : 'Current Plan:'}</span>
            <span
              style={
                getNeonStyleVars(
                  myPhotographer,
                  packages,
                  platformSettings
                ) as React.CSSProperties | undefined
              }
              className={
                hasNeonEffect(myPhotographer, packages, platformSettings)
                  ? 'kadr-neon-tier text-zinc-900 dark:text-zinc-50 font-bold tracking-wide'
                  : 'font-semibold text-amber-700 dark:text-amber-400'
              }
            >
              {lang === 'ar' ? entitlements.packageNameAr : entitlements.packageNameEn}
            </span>
            {entitlements.daysRemaining ? <span>· {entitlements.daysRemaining}d</span> : null}
          </div>
        </div>

        <button
          onClick={() => navigateTo('profile', { photographerId: myPhotographer.uid })}
          className="px-4 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-zinc-50 dark:hover:bg-zinc-800 cursor-pointer"
        >
          <ExternalLink className="w-3.5 h-3.5" />
          <span>{t(lang, 'viewProfile')}</span>
        </button>
      </div>

      {/* Segmented Navigation */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl w-fit">
        {(['profile', 'media', 'bookings', 'batches'] as const).map((k) => (
          <button
            key={k}
            onClick={() => setTab(k)}
            className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
              tab === k
                ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-sm'
                : 'text-zinc-600 dark:text-zinc-400'
            }`}
          >
            {k === 'profile'
              ? t(lang, 'studioProfile')
              : k === 'media'
              ? t(lang, 'studioMedia')
              : k === 'bookings'
              ? `${lang === 'ar' ? 'الحجوزات' : 'Bookings'} (${bookings.length})`
              : lang === 'ar'
              ? 'خطتي والاشتراكات'
              : 'My Plan & History'}
          </button>
        ))}
      </div>

      {tab === 'profile' ? (
        <form
          onSubmit={handleSaveProfile}
          className="border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 rounded-2xl p-6 space-y-5"
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">
                {lang === 'ar' ? 'اسم العرض المهني' : 'Display Name'}
              </label>
              <input
                type="text"
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full px-3.5 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-sm"
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
                <div>
                  <label className="block text-xs font-medium mb-1">
                    {lang === 'ar' ? 'اليوزر نيم الفريد (@username)' : 'Unique Username'}
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="studio_name"
                    className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs font-mono-num"
                  />
                  {usernameCheckState !== 'idle' && (
                    <div
                      className={`text-[11px] mt-1 ${
                        usernameCheckState === 'available'
                          ? 'text-emerald-600'
                          : usernameCheckState === 'checking'
                          ? 'text-zinc-500'
                          : 'text-red-600'
                      }`}
                    >
                      {usernameCheckState === 'checking'
                        ? '...'
                        : usernameCheckState === 'available'
                        ? lang === 'ar'
                          ? 'متاح'
                          : 'Available'
                        : usernameCheckState === 'taken'
                        ? lang === 'ar'
                          ? 'اليوزر نيم مستخدم بالفعل'
                          : 'Already taken'
                        : lang === 'ar'
                        ? '3-32 حرف إنجليزي صغير أو رقم أو _'
                        : '3-32 lowercase/numbers/_'}
                    </div>
                  )}
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">
                    {lang === 'ar' ? 'الـ ID الخاص بك' : 'Public ID'}
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={publicId}
                    onChange={(e) => setPublicId(e.target.value)}
                    placeholder="LN-102030"
                    className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs font-mono-num uppercase"
                  />
                  {publicIdCheckState !== 'idle' && (
                    <div
                      className={`text-[11px] mt-1 ${
                        publicIdCheckState === 'available'
                          ? 'text-emerald-600'
                          : publicIdCheckState === 'checking'
                          ? 'text-zinc-500'
                          : 'text-red-600'
                      }`}
                    >
                      {publicIdCheckState === 'checking'
                        ? '...'
                        : publicIdCheckState === 'available'
                        ? lang === 'ar'
                          ? 'متاح'
                          : 'Available'
                        : publicIdCheckState === 'taken'
                        ? lang === 'ar'
                          ? 'هذا الـ ID مستخدم بالفعل'
                          : 'ID already taken'
                        : lang === 'ar'
                        ? '4-32 حرف أو رقم أو - أو _'
                        : 'Invalid ID format'}
                    </div>
                  )}
                </div>
              </div>
              <div
                style={
                  isSubscribed && nameNeonGlow
                    ? (getNeonStyleVars(
                        {
                          currentPackageId: myPhotographer.currentPackageId,
                          subscriptionEndsAt: myPhotographer.subscriptionEndsAt,
                          nameNeonGlow,
                          neonColor,
                        },
                        packages,
                        platformSettings
                      ) as React.CSSProperties)
                    : undefined
                }
                className={`mt-2.5 p-3.5 rounded-2xl border bg-zinc-50/70 dark:bg-zinc-950/60 space-y-3 ${
                  isSubscribed && nameNeonGlow
                    ? 'kadr-neon-card'
                    : 'border-zinc-200 dark:border-zinc-800'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-zinc-900 dark:text-zinc-100">
                      <Palette className="w-3.5 h-3.5 text-amber-600" />
                      <span>
                        {lang === 'ar'
                          ? 'توهج النيون للبطاقة والاسم + لونك المفضل'
                          : 'Neon Card & Name Glow + Preferred Color'}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500">
                      {isSubscribed && nameNeonGlow && (
                        <span className="kadr-neon-tier text-zinc-900 dark:text-zinc-50 font-bold text-[11px]">
                          {lang === 'ar' ? entitlements.packageNameAr : entitlements.packageNameEn}
                        </span>
                      )}
                      <PhotographerNameBadge
                        name={displayName || myPhotographer.displayName}
                        photographer={{
                          currentPackageId: myPhotographer.currentPackageId,
                          subscriptionEndsAt: myPhotographer.subscriptionEndsAt,
                          nameNeonGlow,
                          neonColor,
                        }}
                        packages={packages}
                        platformSettings={platformSettings}
                        lang={lang}
                        size="sm"
                        className="font-bold text-zinc-900 dark:text-zinc-50"
                      />
                    </div>
                  </div>
                  {isSubscribed ? (
                    <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer shrink-0">
                      <input
                        type="checkbox"
                        checked={nameNeonGlow}
                        onChange={(e) => setNameNeonGlow(e.target.checked)}
                        className="accent-amber-600"
                      />
                      <span>
                        {nameNeonGlow
                          ? lang === 'ar'
                            ? 'النيون مفعّل'
                            : 'Glow On'
                          : lang === 'ar'
                          ? 'النيون معطّل'
                          : 'Glow Off'}
                      </span>
                    </label>
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        openPlansWithReason({
                          ar: 'كاميرا التوثيق المتحركة وإفكت توهج النيون للبطاقة والاسم تُفعّل تلقائياً فور الاشتراك في أي باقة.',
                          en: 'The animated verification camera and neon card/name glow activate automatically when you subscribe.',
                        })
                      }
                      className="text-[11px] font-semibold text-amber-700 dark:text-amber-400 hover:underline cursor-pointer shrink-0"
                    >
                      {lang === 'ar' ? 'اشترك لتفعيل التوثيق والنيون' : 'Subscribe to unlock'}
                    </button>
                  )}
                </div>

                {isSubscribed && nameNeonGlow && (
                  <div className="pt-2 border-t border-zinc-200/70 dark:border-zinc-800 space-y-2">
                    <div className="text-[11px] text-zinc-600 dark:text-zinc-400">
                      {lang === 'ar'
                        ? 'اختر لون النيون المريح لعينك (ينعكس على بطاقتك واسمك فوراً):'
                        : 'Choose an eye-comfortable neon color for your card & name:'}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {NEON_COLOR_PRESETS.map((preset) => {
                        const active = neonColor.toUpperCase() === preset.hex.toUpperCase();
                        return (
                          <button
                            key={preset.hex}
                            type="button"
                            title={lang === 'ar' ? preset.labelAr : preset.labelEn}
                            aria-label={lang === 'ar' ? preset.labelAr : preset.labelEn}
                            onClick={() => setNeonColor(preset.hex)}
                            style={{ backgroundColor: preset.hex }}
                            className={`w-6 h-6 rounded-full cursor-pointer transition-transform ${
                              active
                                ? 'ring-2 ring-offset-2 ring-zinc-900 dark:ring-white scale-110'
                                : 'opacity-80 hover:opacity-100 hover:scale-105'
                            }`}
                          />
                        );
                      })}
                      <label className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg border border-zinc-200 dark:border-zinc-700 text-[11px] font-medium cursor-pointer bg-white dark:bg-zinc-900">
                        <span>{lang === 'ar' ? 'لون مخصص:' : 'Custom:'}</span>
                        <input
                          type="color"
                          value={neonColor}
                          onChange={(e) => setNeonColor(e.target.value)}
                          className="w-5 h-5 p-0 border-0 bg-transparent cursor-pointer"
                        />
                      </label>
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">
                {lang === 'ar' ? 'المحافظة' : 'Governorate'}
              </label>
              <select
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full px-3.5 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-sm"
              >
                {CITIES.map((c) => (
                  <option key={c.ar} value={c.ar}>
                    {lang === 'ar' ? c.ar : c.en}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">
                {lang === 'ar' ? 'السعر الابتدائي (ج.م / EGP)' : 'Starting Price (EGP)'}
              </label>
              <input
                type="number"
                min="0"
                value={startingPrice}
                onChange={(e) => setStartingPrice(e.target.value)}
                className="w-full px-3.5 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-sm font-mono-num"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium mb-1.5">
                {t(lang, 'workAreas')} ({lang === 'ar' ? 'محافظات مصر فقط' : 'Egyptian Governorates Only'})
              </label>
              <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto p-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50/50 dark:bg-zinc-950/50">
                {CITIES.map((c) => {
                  const active = selectedWorkAreas.includes(c.ar);
                  return (
                    <button
                      type="button"
                      key={c.ar}
                      onClick={() =>
                        setSelectedWorkAreas((prev) =>
                          active ? prev.filter((x) => x !== c.ar) : [...prev, c.ar].slice(0, 12)
                        )
                      }
                      className={`px-2.5 py-1 rounded-md border text-[11px] font-medium cursor-pointer transition-colors ${
                        active
                          ? 'border-zinc-900 dark:border-amber-400 bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950'
                          : 'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400 hover:border-zinc-400'
                      }`}
                    >
                      {lang === 'ar' ? c.ar : c.en}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium mb-2">
              {lang === 'ar' ? 'التخصصات' : 'Specialties'}
            </label>
            <div className="flex flex-wrap gap-2">
              {SPECIALTIES.map((s) => {
                const active = selectedSpecs.includes(s.ar);
                return (
                  <button
                    type="button"
                    key={s.ar}
                    onClick={() =>
                      setSelectedSpecs((prev) =>
                        active ? prev.filter((x) => x !== s.ar) : [...prev, s.ar]
                      )
                    }
                    className={`px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${
                      active
                        ? 'border-zinc-900 dark:border-amber-400 bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950'
                        : 'border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300'
                    }`}
                  >
                    {lang === 'ar' ? s.ar : s.en}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">
              {lang === 'ar' ? 'نبذة تعريفية' : 'Biography'}
            </label>
            <textarea
              rows={3}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              className="w-full px-3.5 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-sm"
            />
          </div>

          <ProfileMediaCustomizer
            lang={lang}
            displayName={displayName || myPhotographer.displayName}
            subtitle={city}
            avatarUrl={avatarUrl}
            coverUrl={coverUrl}
            mediaStyle={mediaStyle}
            onChangeAvatarUrl={(url, assetId) => {
              setAvatarUrl(url);
              setAvatarAssetId(assetId || '');
            }}
            onChangeCoverUrl={(url, assetId) => {
              setCoverUrl(url);
              setCoverAssetId(assetId || '');
            }}
            onChangeMediaStyle={setMediaStyle}
            onPreviewImage={(img) => setPreviewImage(img)}
            onToast={notifyToast}
          />

          {/* Package-Gated Contact Fields */}
          <div className="pt-4 border-t border-zinc-100 dark:border-zinc-800 grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label className="flex items-center gap-1.5 text-xs font-medium">
                  {!canShowPhone && <Lock className="w-3.5 h-3.5 text-zinc-400" />}
                  <span>{lang === 'ar' ? 'رقم العمل' : 'Business Phone'}</span>
                </label>
                {!canShowPhone && (
                  <button
                    type="button"
                    onClick={() =>
                      openPlansWithReason({
                        ar: 'إظهار رقم الهاتف للعملاء يتطلب ترقية الباقة — اختر خطتك المناسبة.',
                        en: 'Showing phone number requires a plan upgrade — pick your plan.',
                      })
                    }
                    className="text-[11px] font-semibold text-amber-700 dark:text-amber-400 hover:underline cursor-pointer"
                  >
                    {lang === 'ar' ? 'ترقية لفتح الميزة' : 'Upgrade to unlock'}
                  </button>
                )}
              </div>
              <input
                type="tel"
                dir="ltr"
                readOnly={!canShowPhone}
                onClick={() => {
                  if (!canShowPhone) {
                    openPlansWithReason({
                      ar: 'إظهار رقم الهاتف للعملاء يتطلب ترقية الباقة — اختر خطتك المناسبة.',
                      en: 'Showing phone number requires a plan upgrade — pick your plan.',
                    });
                  }
                }}
                value={businessPhone}
                onChange={(e) => canShowPhone && setBusinessPhone(e.target.value)}
                className={`w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs ${
                  !canShowPhone ? 'opacity-60 cursor-pointer' : ''
                }`}
              />
              <label className="mt-1.5 flex items-center gap-2 text-xs text-zinc-500 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showPhone}
                  onChange={(e) => {
                    if (!canShowPhone) {
                      openPlansWithReason({
                        ar: 'إظهار رقم الهاتف للعملاء يتطلب ترقية الباقة — اختر خطتك المناسبة.',
                        en: 'Showing phone number requires a plan upgrade — pick your plan.',
                      });
                      return;
                    }
                    setShowPhone(e.target.checked);
                  }}
                />
                <span>{lang === 'ar' ? 'إظهار الرقم في الملف العام' : 'Show phone publicly'}</span>
              </label>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label className="flex items-center gap-1.5 text-xs font-medium">
                  {!canAddLinks && <Lock className="w-3.5 h-3.5 text-zinc-400" />}
                  <span>Instagram</span>
                </label>
                {!canAddLinks && (
                  <button
                    type="button"
                    onClick={() =>
                      openPlansWithReason({
                        ar: 'إظهار روابط التواصل والموقع يتطلب الترقية — اختر خطتك المناسبة.',
                        en: 'Adding external links requires a plan upgrade — pick your plan.',
                      })
                    }
                    className="text-[11px] font-semibold text-amber-700 dark:text-amber-400 hover:underline cursor-pointer"
                  >
                    {lang === 'ar' ? 'ترقية لفتح الميزة' : 'Upgrade to unlock'}
                  </button>
                )}
              </div>
              <input
                type="url"
                dir="ltr"
                readOnly={!canAddLinks}
                onClick={() => {
                  if (!canAddLinks) {
                    openPlansWithReason({
                      ar: 'إظهار روابط التواصل والموقع يتطلب الترقية — اختر خطتك المناسبة.',
                      en: 'Adding external links requires a plan upgrade — pick your plan.',
                    });
                  }
                }}
                value={instagramUrl}
                onChange={(e) => canAddLinks && setInstagramUrl(e.target.value)}
                className={`w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs ${
                  !canAddLinks ? 'opacity-60 cursor-pointer' : ''
                }`}
              />
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label className="flex items-center gap-1.5 text-xs font-medium">
                  {!canAddLinks && <Lock className="w-3.5 h-3.5 text-zinc-400" />}
                  <span>Website</span>
                </label>
                {!canAddLinks && (
                  <button
                    type="button"
                    onClick={() =>
                      openPlansWithReason({
                        ar: 'إظهار روابط التواصل والموقع يتطلب الترقية — اختر خطتك المناسبة.',
                        en: 'Adding external links requires a plan upgrade — pick your plan.',
                      })
                    }
                    className="text-[11px] font-semibold text-amber-700 dark:text-amber-400 hover:underline cursor-pointer"
                  >
                    {lang === 'ar' ? 'ترقية لفتح الميزة' : 'Upgrade to unlock'}
                  </button>
                )}
              </div>
              <input
                type="url"
                dir="ltr"
                readOnly={!canAddLinks}
                onClick={() => {
                  if (!canAddLinks) {
                    openPlansWithReason({
                      ar: 'إظهار روابط التواصل والموقع يتطلب الترقية — اختر خطتك المناسبة.',
                      en: 'Adding external links requires a plan upgrade — pick your plan.',
                    });
                  }
                }}
                value={websiteUrl}
                onChange={(e) => canAddLinks && setWebsiteUrl(e.target.value)}
                className={`w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs ${
                  !canAddLinks ? 'opacity-60 cursor-pointer' : ''
                }`}
              />
            </div>
          </div>

          {/* Privacy & Visibility Controls (PUBLIC / UNLISTED / PRIVATE) */}
          <div className="pt-4 border-t border-zinc-100 dark:border-zinc-800 grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">
                {lang === 'ar' ? 'ظهور الملف الشخصي (Privacy)' : 'Profile Visibility'}
              </label>
              <select
                value={visibility}
                onChange={(e) => setVisibility(e.target.value as VisibilityLevel)}
                className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs"
              >
                <option value="PUBLIC">{lang === 'ar' ? 'عام (PUBLIC) — ظاهر في البحث' : 'PUBLIC — Listed in directory'}</option>
                <option value="UNLISTED">{lang === 'ar' ? 'غير مدرج (UNLISTED) — بالرابط فقط' : 'UNLISTED — Direct link only'}</option>
                <option value="PRIVATE">{lang === 'ar' ? 'خاص (PRIVATE) — مخفي عن الجميع' : 'PRIVATE — Owner & Admin only'}</option>
              </select>
            </div>
            <label className="flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-300 cursor-pointer pt-5">
              <input
                type="checkbox"
                checked={hideSocialLinks}
                onChange={(e) => setHideSocialLinks(e.target.checked)}
              />
              <span>{lang === 'ar' ? 'إخفاء الروابط الخارجية عن العامة' : 'Hide external links publicly'}</span>
            </label>
            <label className="flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-300 cursor-pointer pt-5">
              <input
                type="checkbox"
                checked={hideStats}
                onChange={(e) => setHideStats(e.target.checked)}
              />
              <span>{lang === 'ar' ? 'إخفاء إحصائيات المتابعين والتقييم' : 'Hide public stats counters'}</span>
            </label>
          </div>

          <button
            type="submit"
            disabled={savingProfile}
            className="px-6 py-2.5 rounded-lg bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 text-xs font-semibold cursor-pointer"
          >
            {savingProfile ? '...' : t(lang, 'saveProfile')}
          </button>
        </form>
      ) : tab === 'bookings' ? (
        <div className="border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold flex items-center gap-2">
              <Calendar className="w-5 h-5 text-amber-600" />
              <span>{lang === 'ar' ? 'إدارة طلبات حجز الجلسات' : 'Session Booking Requests'}</span>
            </h2>
          </div>
          {bookings.length === 0 ? (
            <div className="py-12 text-center text-sm text-zinc-500 border border-dashed border-zinc-200 dark:border-zinc-800 rounded-xl">
              {lang === 'ar' ? 'لا توجد طلبات حجز حتى الآن.' : 'No session booking requests yet.'}
            </div>
          ) : (
            <div className="divide-y divide-zinc-100 dark:divide-zinc-800 text-xs">
              {bookings.map((b) => (
                <div key={b.id} className="py-4 flex flex-wrap items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="font-bold text-sm text-zinc-900 dark:text-zinc-100 flex flex-wrap items-center gap-2">
                      <span>{b.clientName}</span>
                      <span>·</span>
                      <span className="text-amber-700 dark:text-amber-400">{b.serviceType}</span>
                      {b.promoCode && (
                        <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 text-[10px] font-mono-num">
                          {b.promoCode} (-{b.discountAmount || 0} {b.currency || 'EGP'})
                        </span>
                      )}
                    </div>
                    <div className="text-zinc-500">
                      {b.eventDate.slice(0, 10)} · {b.location}
                      {typeof b.budget === 'number' ? ` · ${b.budget} ${b.currency || 'EGP'}` : ''}
                    </div>
                    {b.notes && <div className="text-zinc-600 dark:text-zinc-300">{b.notes}</div>}
                    {(b.status === 'accepted' || b.status === 'completed') && b.clientPhone && (
                      <div className="font-mono-num text-emerald-700 dark:text-emerald-400">
                        {lang === 'ar' ? 'هاتف العميل:' : 'Client Phone:'} {b.clientPhone}
                      </div>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2.5 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-800 font-semibold">
                      {b.status}
                    </span>
                    <button
                      type="button"
                      onClick={() => setPrintingBooking(b)}
                      className="px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 inline-flex items-center gap-1 font-semibold cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5 text-amber-600" />
                      <span>{lang === 'ar' ? 'إيصال الاتفاق / طباعة' : 'Print Agreement'}</span>
                    </button>
                    {b.status === 'pending' && (
                      <>
                        <button
                          type="button"
                          disabled={updatingBookingId === b.id}
                          onClick={() => void handleBookingTransition(b, 'accepted')}
                          className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold cursor-pointer"
                        >
                          {lang === 'ar' ? 'قبول' : 'Accept'}
                        </button>
                        <button
                          type="button"
                          disabled={updatingBookingId === b.id}
                          onClick={() => void handleBookingTransition(b, 'rejected')}
                          className="px-3 py-1.5 rounded-lg border border-red-300 text-red-600 font-semibold cursor-pointer"
                        >
                          {lang === 'ar' ? 'رفض' : 'Decline'}
                        </button>
                      </>
                    )}
                    {b.status === 'accepted' && (
                      <>
                        <button
                          type="button"
                          disabled={updatingBookingId === b.id}
                          onClick={() => void handleBookingTransition(b, 'completed')}
                          className="px-3 py-1.5 rounded-lg bg-amber-500 text-zinc-950 font-semibold cursor-pointer"
                        >
                          {lang === 'ar' ? 'تحديد كمكتمل' : 'Mark Completed'}
                        </button>
                        <button
                          type="button"
                          disabled={updatingBookingId === b.id}
                          onClick={() => void handleBookingTransition(b, 'cancelled')}
                          className="px-3 py-1.5 rounded-lg border border-zinc-300 text-zinc-600 dark:text-zinc-300 cursor-pointer"
                        >
                          {lang === 'ar' ? 'إلغاء' : 'Cancel'}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : tab === 'media' ? (
        <div className="space-y-6">
          {/* Dynamic Quotas Bar */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 rounded-2xl p-4">
            <div>
              <div className="text-xs text-zinc-500">{lang === 'ar' ? 'الصور' : 'Photos'}</div>
              <div className="text-lg font-bold font-mono-num">
                <BidiText>
                  {myPhotographer.galleryCount || 0} / {isAdmin ? '∞' : entitlements.limits.maxPhotos}
                </BidiText>
              </div>
            </div>
            <div>
              <div className="text-xs text-zinc-500">{lang === 'ar' ? 'الفيديوهات' : 'Videos'}</div>
              <div className="text-lg font-bold font-mono-num">
                <BidiText>
                  {myPhotographer.videosCount || 0} / {isAdmin ? '∞' : entitlements.limits.maxVideos}
                </BidiText>
              </div>
            </div>
            <div>
              <div className="text-xs text-zinc-500">{lang === 'ar' ? 'المنشورات' : 'Posts'}</div>
              <div className="text-lg font-bold font-mono-num">
                <BidiText>
                  {myPhotographer.postsCount || 0} / {isAdmin ? '∞' : entitlements.limits.maxPosts}
                </BidiText>
              </div>
            </div>
            <div>
              <div className="text-xs text-zinc-500">{lang === 'ar' ? 'التخزين' : 'Storage'}</div>
              <div className="text-lg font-bold font-mono-num">
                <BidiText>
                  {myPhotographer.storageUsedMb || 0} /{' '}
                  {isAdmin
                    ? '∞'
                    : entitlements.limits.maxStorageMb >= 1024
                    ? `${(entitlements.limits.maxStorageMb / 1024).toFixed(1)} GB`
                    : `${entitlements.limits.maxStorageMb} MB`}
                </BidiText>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Add Photo (Device File Manager Only) */}
            <form
              onSubmit={handleAddPhoto}
              className="border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 rounded-2xl p-5 space-y-3"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold flex items-center gap-2">
                  <ImageIcon className="w-4 h-4" />
                  <span>{t(lang, 'addPhoto')}</span>
                </h3>
                {!canUploadPhotos && <Lock className="w-4 h-4 text-zinc-400" />}
              </div>
              <input
                type="text"
                required
                disabled={!canUploadPhotos}
                value={photoTitle}
                onChange={(e) => setPhotoTitle(e.target.value)}
                placeholder={lang === 'ar' ? 'عنوان الصورة' : 'Photo Title'}
                className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs"
              />
              <input
                type="text"
                disabled={!canUploadPhotos}
                value={albumTitle}
                onChange={(e) => setAlbumTitle(e.target.value)}
                placeholder={lang === 'ar' ? 'اسم الألبوم' : 'Album Name'}
                className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs"
              />
              <MediaDropzone
                accept="image"
                purpose="portfolio"
                disabled={!canUploadPhotos}
                value={photoUrl}
                onUploaded={(res) => {
                  setPhotoUrl(res.url);
                  setPhotoAssetId(res.assetId || '');
                  setPhotoSizeMb(Number((res.sizeBytes / (1024 * 1024)).toFixed(2)) || 1);
                }}
                onClear={() => {
                  setPhotoUrl('');
                  setPhotoAssetId('');
                }}
              />
              <input
                type="text"
                disabled={!canUploadPhotos}
                value={cameraInfo}
                onChange={(e) => setCameraInfo(e.target.value)}
                placeholder="Sony A7R V · 50mm f/1.2"
                className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs"
              />
              <button
                type="submit"
                disabled={!canUploadPhotos || addingPhoto || !photoUrl}
                className="px-4 py-2 rounded-lg bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 text-xs font-semibold disabled:opacity-40 cursor-pointer"
              >
                {addingPhoto ? '...' : t(lang, 'addPhoto')}
              </button>
            </form>

            {/* Add YouTube Video Link */}
            <form
              onSubmit={handleAddVideo}
              className="border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 rounded-2xl p-5 space-y-3"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold flex items-center gap-2">
                  <Youtube className="w-4 h-4 text-red-500" />
                  <span>{t(lang, 'newVideo')}</span>
                </h3>
                {!canUploadVideos && <Lock className="w-4 h-4 text-zinc-400" />}
              </div>
              {!canUploadVideos ? (
                <div className="space-y-3 py-2">
                  <p className="text-xs text-zinc-500">
                    {lang === 'ar'
                      ? 'إضافة فيديوهات يوتيوب غير مفعلة في باقتك الحالية. قم بالترقية لاستخدام هذه الميزة.'
                      : 'Adding YouTube videos is not enabled in your current package. Upgrade to use this feature.'}
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      openPlansWithReason({
                        ar: 'ميزة إضافة فيديوهات يوتيوب تتطلب الترقية — اختر خطتك المناسبة الآن.',
                        en: 'YouTube video showcase requires a plan upgrade — pick a plan below.',
                      })
                    }
                    className="px-4 py-2 rounded-lg bg-amber-500 text-zinc-950 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer hover:opacity-95"
                  >
                    <Crown className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'ترقية الباقة لفتح الميزة' : 'Upgrade Plan to Unlock'}</span>
                  </button>
                </div>
              ) : (
                <>
                  <input
                    type="text"
                    required
                    value={videoTitle}
                    onChange={(e) => setVideoTitle(e.target.value)}
                    placeholder={lang === 'ar' ? 'عنوان الفيديو' : 'Video Title'}
                    className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs"
                  />
                  <input
                    type="text"
                    value={videoDesc}
                    onChange={(e) => setVideoDesc(e.target.value)}
                    placeholder={lang === 'ar' ? 'وصف قصير' : 'Short description'}
                    className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs"
                  />
                  <div className="space-y-2">
                    <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-300">
                      {lang === 'ar' ? 'رابط فيديو يوتيوب (يُشغَّل داخل المنصة)' : 'YouTube Video Link (Embedded in-app)'}
                    </label>
                    <input
                      type="url"
                      required
                      dir="ltr"
                      value={videoUrl}
                      onChange={(e) => setVideoUrl(e.target.value)}
                      placeholder="https://www.youtube.com/watch?v=... or https://youtu.be/..."
                      className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs font-mono"
                    />
                    {(() => {
                      const parsed = parseYouTubeUrl(videoUrl);
                      if (videoUrl.trim() && !parsed) {
                        return (
                          <p className="text-[11px] text-red-600 dark:text-red-400">
                            {lang === 'ar'
                              ? 'الرابط غير صالح — استخدم رابط يوتيوب رسمي (watch أو youtu.be أو shorts)'
                              : 'Invalid link — paste an official YouTube watch, youtu.be, or shorts URL'}
                          </p>
                        );
                      }
                      if (parsed) {
                        return (
                          <div className="rounded-xl overflow-hidden border border-zinc-200 dark:border-zinc-700 bg-black aspect-video relative">
                            <iframe
                              src={parsed.embedUrl}
                              title={videoTitle || 'YouTube preview'}
                              allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                              referrerPolicy="strict-origin-when-cross-origin"
                              allowFullScreen
                              className="w-full h-full border-0"
                            />
                          </div>
                        );
                      }
                      return null;
                    })()}
                  </div>
                  <MediaDropzone
                    accept="image"
                    purpose="cover"
                    compact
                    label={
                      lang === 'ar'
                        ? 'صورة غلاف مخصصة (اختياري — تُجلب صورة يوتيوب تلقائياً)'
                        : 'Custom Cover Poster (Optional — defaults to YouTube thumbnail)'
                    }
                    value={posterUrl}
                    onUploaded={(res) => {
                      setPosterUrl(res.url);
                      setPosterAssetId(res.assetId || '');
                    }}
                    onClear={() => {
                      setPosterUrl('');
                      setPosterAssetId('');
                    }}
                  />
                  <p className="text-[11px] text-zinc-500">
                    {canAppearInVideosFeed
                      ? lang === 'ar'
                        ? 'سيظهر الفيديو في ملفك وقسم الفيديوهات العام دون استهلاك مساحة تخزين.'
                        : 'Will appear on your profile AND public Reels feed with zero storage cost.'
                      : lang === 'ar'
                      ? 'سيظهر الفيديو في ملفك فقط (الظهور العام يتطلب صلاحية الباقة).'
                      : 'Profile-only visibility (public Reels feed requires package permission).'}
                  </p>
                  <button
                    type="submit"
                    disabled={addingVideo || !parseYouTubeUrl(videoUrl)}
                    className="px-4 py-2 rounded-lg bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 text-xs font-semibold disabled:opacity-45 cursor-pointer"
                  >
                    {addingVideo ? '...' : t(lang, 'newVideo')}
                  </button>
                </>
              )}
            </form>
          </div>

          {/* Existing Portfolio List */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            {portfolio.map((item) => (
              <div
                key={item.id}
                className="border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 rounded-xl overflow-hidden"
              >
                <img
                  src={getCloudinaryImageUrl(item.imageUrl, 'thumb')}
                  alt={item.title}
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  className="w-full aspect-[4/3] object-cover"
                />
                <div className="p-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold truncate">{item.title}</div>
                    <div className="text-[10px] text-zinc-500 truncate">{item.albumTitle}</div>
                  </div>
                  <button
                    onClick={async () => {
                      try {
                        await deletePortfolioItem(item, adminVaultToken);
                        setPortfolio((prev) => prev.filter((x) => x.id !== item.id));
                        notifyToast(
                          lang === 'ar'
                            ? 'تم حذف الصورة وتحديث مساحة المعرض بنجاح'
                            : 'Portfolio photo removed cleanly',
                          'info'
                        );
                      } catch (err) {
                        notifyToast(
                          err instanceof Error
                            ? err.message
                            : lang === 'ar'
                            ? 'تعذر حذف الصورة من التخزين السحابي — لم يتم الحذف'
                            : 'Failed to delete media asset; item preserved',
                          'error'
                        );
                      }
                    }}
                    aria-label="Delete"
                    className="p-1.5 text-zinc-400 hover:text-red-600 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        /* Batches & Subscriptions Tab */
        <div className="space-y-8">
          {/* Active Package Permissions Summary */}
          <div className="border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 rounded-2xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Camera className="w-5 h-5 text-amber-600" />
                <h2 className="text-base font-bold">
                  {lang === 'ar' ? entitlements.packageNameAr : entitlements.packageNameEn}
                </h2>
              </div>
              {entitlements.batchExpiresAt && (
                <span className="text-xs font-mono-num text-zinc-500">
                  {lang === 'ar' ? 'تنتهي الاستفادة:' : 'Expires:'}{' '}
                  {entitlements.batchExpiresAt.slice(0, 10)}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {featureDefinitions.map((fd) => {
                const enabled = hasDynamicFeature(entitlements, fd.key);
                return (
                  <div
                    key={fd.key}
                    className="flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300"
                  >
                    {enabled ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : (
                      <Lock className="w-4 h-4 text-zinc-400 shrink-0" />
                    )}
                    <span className={!enabled ? 'opacity-50' : ''}>
                      {lang === 'ar' ? fd.labelAr : fd.labelEn}
                    </span>
                  </div>
                );
              })}
            </div>
            <div className="pt-2 border-t border-zinc-100 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-zinc-500">
                {lang === 'ar'
                  ? 'يمكنك ترقية باقتك في أي وقت لزيادة عدد الصور والفيديوهات والمنشورات وفتح المميزات المغلقة.'
                  : 'Upgrade your plan anytime to increase media quotas and unlock gated features.'}
              </p>
              <button
                type="button"
                onClick={() => navigateTo('plans')}
                className="px-4 py-2 rounded-lg bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer hover:opacity-95"
              >
                <Crown className="w-3.5 h-3.5" />
                <span>{lang === 'ar' ? 'عرض الخطط والترقية' : 'View Plans & Upgrade'}</span>
              </button>
            </div>
          </div>

          {/* Subscription History */}
          {subscriptions.length > 0 && (
            <div className="border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 rounded-2xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-zinc-200 dark:border-zinc-800 font-bold text-sm">
                {lang === 'ar' ? 'سجل اشتراكاتي السابقة والحالية' : 'My Batch Subscription History'}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-start">
                  <thead className="bg-zinc-50 dark:bg-zinc-950 text-zinc-500">
                    <tr>
                      <th className="p-3 text-start">{lang === 'ar' ? 'الباقة' : 'Package'}</th>
                      <th className="p-3 text-start">{lang === 'ar' ? 'الدفعة' : 'Batch'}</th>
                      <th className="p-3 text-start">{lang === 'ar' ? 'السعر' : 'Price'}</th>
                      <th className="p-3 text-start">{lang === 'ar' ? 'طريقة الدفع' : 'Payment'}</th>
                      <th className="p-3 text-start">{lang === 'ar' ? 'الانتهاء' : 'Ends'}</th>
                      <th className="p-3 text-start">{lang === 'ar' ? 'الحالة' : 'Status'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                    {subscriptions.map((s) => (
                      <tr key={s.id}>
                        <td className="p-3 font-semibold">{s.packageNameEn || s.packageId}</td>
                        <td className="p-3 font-mono-num">{s.batchId}</td>
                        <td className="p-3 font-mono-num">
                          {s.pricePaid} {s.currency}
                        </td>
                        <td className="p-3 text-zinc-600 dark:text-zinc-300">
                          {s.paymentMethod || '—'}
                          {s.paymentReference ? ` (${s.paymentReference})` : ''}
                        </td>
                        <td className="p-3 font-mono-num">{(s.benefitEndsAt || '').slice(0, 10)}</td>
                        <td className="p-3 font-semibold">{s.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
          {/* Pending / Reviewed Payment Transfer Requests */}
          {myPaymentRequests.length > 0 && (
            <div className="border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 rounded-2xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-zinc-200 dark:border-zinc-800 font-bold text-sm">
                {lang === 'ar' ? 'طلبات التحويل والدفع الخاصة بي' : 'My Payment Transfer Requests'}
              </div>
              <div className="divide-y divide-zinc-100 dark:divide-zinc-800 text-xs">
                {myPaymentRequests.map((req) => (
                  <div key={req.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="font-bold">
                        {lang === 'ar' ? req.packageNameAr : req.packageNameEn} ·{' '}
                        <span className="font-mono-num">
                          {req.amount} {req.currency}
                        </span>
                      </div>
                      <div className="text-zinc-500">
                        {req.paymentMethodLabel} ({req.walletAccount}) ·{' '}
                        <span className="font-mono-num">{req.senderPhoneOrRef}</span>
                      </div>
                    </div>
                    <span
                      className={`px-2.5 py-1 rounded-lg font-semibold ${
                        req.status === 'approved'
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                          : req.status === 'rejected'
                          ? 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300'
                          : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                      }`}
                    >
                      {req.status === 'approved'
                        ? lang === 'ar'
                          ? 'تم القبول والتفعيل'
                          : 'Approved'
                        : req.status === 'rejected'
                        ? lang === 'ar'
                          ? 'مرفوض'
                          : 'Rejected'
                        : lang === 'ar'
                        ? 'بانتظار قبول الإدارة'
                        : 'Pending Admin Approval'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {printingBooking && (
        <BookingAgreementModal
          booking={printingBooking}
          photographer={myPhotographer}
          viewerRole="photographer"
          lang={lang}
          onClose={() => setPrintingBooking(null)}
        />
      )}

      <ImageLightboxModal
        open={Boolean(previewImage)}
        src={previewImage?.src || ''}
        title={previewImage?.title}
        onClose={() => setPreviewImage(null)}
      />
    </main>
  );
};
