import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Ban,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Crown,
  Database,
  Eye,
  EyeOff,
  Flag,
  Globe,
  HardDrive,
  KeyRound,
  Layers,
  Lock,
  Package as PackageIcon,
  Plus,
  RefreshCw,
  Rocket,
  Search,
  Shield,
  ShieldCheck,
  ShieldOff,
  Sliders,
  Smartphone,
  Tag,
  Trash2,
  Unlock,
  Users,
  Wallet,
} from 'lucide-react';
import { doc, setDoc, writeBatch } from 'firebase/firestore';
import { useApp } from '../contexts/AppContext';
import {
  BOOTSTRAP_ADMIN_EMAIL,
  checkFirebaseStorageHealth,
  db,
  isAppCheckConfigured,
} from '../lib/firebase';
import { buildApiUrl, parseApiJsonResponse } from '../lib/apiClient';
import { BidiText } from './BidiText';
import {
  adminDeleteAllPosts,
  adminDeletePost,
  adminDeleteReport,
  adminDeleteUserAccount,
  adminDeleteVideo,
  adminModeratePost,
  adminModerateVideo,
  adminRemoveSubAdmin,
  adminReportUser,
  adminResolveReport,
  adminSaveSubAdmin,
  adminSetUserStatus,
  adminTempBanUser,
  adminUpdatePhotographerPlan,
  adminWarnUser,
  deletePackageById,
  deletePromoCode,
  fetchAccountDeletionJobs,
  fetchAllAdminUsersData,
  fetchPosts,
  fetchPromoCodes,
  fetchVideos,
  LegacyMediaMigrationReport,
  logAdminAction,
  makeSafeId,
  migrateLegacyUploadsToFirebaseStorage,
  reviewPaymentRequest,
  saveBatch,
  saveFeatureDefinition,
  savePackage,
  savePlatformSettings,
  savePromoCode,
} from '../lib/firestoreService';
import {
  filterEgyptGovernorates,
  normalizeEgyptGovernorate,
  tryMatchEgyptGovernorate,
} from '../lib/egyptGovernorates';
import { CITIES, PAYMENT_METHODS, SPECIALTIES, t } from '../lib/i18n';
import {
  CloudinaryPublicHealth,
  fetchCloudinaryHealth,
  getAdminAuthHeaders,
  getAuthHeaders,
} from '../lib/uploadMedia';
import { NEON_COLOR_PRESETS } from '../lib/permissions';
import {
  AccountDeletionJob,
  AdminUser,
  AppNotification,
  AuditLog,
  BatchSubscription,
  FeatureCategory,
  FeatureDefinition,
  PackageThemePreset,
  PaymentMethodKey,
  PaymentRequest,
  Post,
  PromoAppliesTo,
  PromoCode,
  PromoDiscountType,
  Report,
  SearchPageConfig,
  ShortVideo,
  SiteControlsConfig,
  SubscriptionBatch,
  SubscriptionPackage,
  UserAccount,
} from '../types/platform';

export const AdminDashboardView: React.FC = () => {
  const {
    lang,
    firebaseUser,
    isAdmin,
    adminVaultToken,
    setAdminVaultToken,
    lockAdminVault,
    packages,
    featureDefinitions,
    batches,
    photographers,
    platformSettings,
    navigateTo,
    notifyToast,
  } = useApp();

  const [tab, setTab] = useState<
    | 'overview'
    | 'payments'
    | 'promos'
    | 'packages'
    | 'batches'
    | 'home'
    | 'users'
    | 'reports'
    | 'content'
    | 'team'
  >('overview');

  const [users, setUsers] = useState<UserAccount[]>([]);
  const [subscriptions, setSubscriptions] = useState<BatchSubscription[]>([]);
  const [paymentRequests, setPaymentRequests] = useState<PaymentRequest[]>([]);
  const [promoCodes, setPromoCodes] = useState<PromoCode[]>([]);
  const [reviewingRequestId, setReviewingRequestId] = useState<string | null>(null);
  const [reports, setReports] = useState<Report[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [admins, setAdmins] = useState<AdminUser[]>([]);
  const [posts, setPosts] = useState<Post[]>([]);
  const [confirmClearAllPosts, setConfirmClearAllPosts] = useState(false);
  const [clearingAllPosts, setClearingAllPosts] = useState(false);
  const [storageHealth, setStorageHealth] = useState<{
    bucket: string;
    available: boolean;
    statusCode: number;
    reason?: string;
  } | null>(null);
  const [cloudinaryHealth, setCloudinaryHealth] = useState<CloudinaryPublicHealth | null>(null);
  const [checkingStorageHealth, setCheckingStorageHealth] = useState(false);
  const [migratingMedia, setMigratingMedia] = useState(false);
  const [migrationReport, setMigrationReport] = useState<LegacyMediaMigrationReport | null>(null);
  const [videos, setVideos] = useState<ShortVideo[]>([]);
  const [loading, setLoading] = useState(false);
  const [deletionJobs, setDeletionJobs] = useState<AccountDeletionJob[]>([]);
  const [runningMaintenance, setRunningMaintenance] = useState(false);
  const [readiness, setReadiness] = useState<{
    nodeEnv: string;
    firebaseProjectId: string;
    firestoreDatabaseId: string;
    demoEnabled: boolean;
    authConfigured?: boolean;
    passcodeConfigured?: boolean;
    sessionConfigured?: boolean;
    otpRecoveryAvailable?: boolean;
    isDefaultAdminPasscode: boolean;
    envManagedPasscode: boolean;
    hasRecoveryPhone: boolean;
    vapidConfigured: boolean;
    vapidPublicKey?: string;
    registeredPushDevices: number;
    storageProvider: string;
    webhookConfigured: boolean;
  } | null>(null);

  // Promo code management form state
  const [editingPromoId, setEditingPromoId] = useState<string | null>(null);
  const [promoCodeVal, setPromoCodeVal] = useState('');
  const [promoTitleAr, setPromoTitleAr] = useState('');
  const [promoTitleEn, setPromoTitleEn] = useState('');
  const [promoAppliesTo, setPromoAppliesTo] = useState<PromoAppliesTo>('both');
  const [promoDiscountType, setPromoDiscountType] = useState<PromoDiscountType>('percent');
  const [promoDiscountValue, setPromoDiscountValue] = useState('20');
  const [promoMaxDiscount, setPromoMaxDiscount] = useState('');
  const [promoMinOrder, setPromoMinOrder] = useState('');
  const [promoMaxUses, setPromoMaxUses] = useState('100');
  const [promoExpiresAt, setPromoExpiresAt] = useState('');
  const [promoIsActive, setPromoIsActive] = useState(true);
  const [savingPromo, setSavingPromo] = useState(false);

  // Admin Vault Security State
  const [vaultStatus, setVaultStatus] = useState<{
    isProduction?: boolean;
    authConfigured?: boolean;
    passcodeConfigured?: boolean;
    sessionConfigured?: boolean;
    otpRecoveryAvailable?: boolean;
    hasPasswordSet: boolean;
    envManaged: boolean;
    isDefaultPasscode: boolean;
    hasRecoveryPhone: boolean;
    recoveryPhoneMasked: string;
    isUnlocked: boolean;
    recoveryPhone?: string;
  } | null>(null);
  const [vaultPasswordInput, setVaultPasswordInput] = useState('');
  const [vaultError, setVaultError] = useState<string | null>(null);
  const [vaultSubmitting, setVaultSubmitting] = useState(false);

  // Forgot Password / Mobile OTP Recovery State
  const [forgotOpen, setForgotOpen] = useState(false);
  const [forgotPhoneInput, setForgotPhoneInput] = useState('');
  const [otpSentInfo, setOtpSentInfo] = useState<{
    maskedPhone: string;
    previewOtp?: string;
    deliveryMode?: string;
  } | null>(null);
  const [resetOtpInput, setResetOtpInput] = useState('');
  const [resetNewPass, setResetNewPass] = useState('');
  const [resetConfirmPass, setResetConfirmPass] = useState('');

  // Change Password Modal & Recovery Phone State
  const [changePassModalOpen, setChangePassModalOpen] = useState(false);
  const [curPassInput, setCurPassInput] = useState('');
  const [newPassInput, setNewPassInput] = useState('');
  const [confirmNewPassInput, setConfirmNewPassInput] = useState('');
  const [passModalError, setPassModalError] = useState<string | null>(null);
  const [recoveryPhoneInput, setRecoveryPhoneInput] = useState('');
  const [savingRecoveryPhone, setSavingRecoveryPhone] = useState(false);

  // New/Edit Package modal/form
  const [editingPkg, setEditingPkg] = useState<SubscriptionPackage | null>(null);
  const [pkgStorageUnit, setPkgStorageUnit] = useState<'MB' | 'GB'>('MB');
  const [adminTogglingUid, setAdminTogglingUid] = useState<string | null>(null);

  // New Feature Definition form
  const [newFeatKey, setNewFeatKey] = useState('');
  const [newFeatAr, setNewFeatAr] = useState('');
  const [newFeatEn, setNewFeatEn] = useState('');
  const [newFeatCat, setNewFeatCat] = useState<FeatureCategory>('media');

  // New Batch form
  const [batchPkgId, setBatchPkgId] = useState('');
  const [batchTitleAr, setBatchTitleAr] = useState('');
  const [batchTitleEn, setBatchTitleEn] = useState('');
  const [batchOpenDate, setBatchOpenDate] = useState(new Date().toISOString().slice(0, 16));
  const [batchRegHours, setBatchRegHours] = useState('24');
  const [batchBenefitStart, setBatchBenefitStart] = useState(
    new Date(Date.now() + 2 * 86400 * 1000).toISOString().slice(0, 10)
  );
  const [batchBenefitDays, setBatchBenefitDays] = useState('90');
  const [batchMaxSubs, setBatchMaxSubs] = useState('50');
  const [batchPriceOverride, setBatchPriceOverride] = useState('');

  // Platform settings & Payment wallets form
  const [fallbackPkgId, setFallbackPkgId] = useState(
    platformSettings?.fallbackPackageId || 'pkg_free'
  );
  const [enableRatings, setEnableRatings] = useState(platformSettings?.enableRatings !== false);
  const [announcementAr, setAnnouncementAr] = useState(platformSettings?.announcementAr || '');
  const [announcementEn, setAnnouncementEn] = useState(platformSettings?.announcementEn || '');
  const [paymentMethodsForm, setPaymentMethodsForm] = useState<
    Partial<Record<PaymentMethodKey, string>>
  >(platformSettings?.paymentMethods || {});
  const [homeShowcasePackageIdsForm, setHomeShowcasePackageIdsForm] = useState<string[]>(
    Array.isArray(platformSettings?.homeShowcasePackageIds)
      ? platformSettings.homeShowcasePackageIds
      : ['pkg_vip']
  );
  const [homeShowcaseLimitForm, setHomeShowcaseLimitForm] = useState<number>(
    typeof platformSettings?.homeShowcaseLimit === 'number'
      ? platformSettings.homeShowcaseLimit
      : 6
  );
  const defaultSearchConfig: Required<SearchPageConfig> = {
    titleAr: 'اكتشف المصورين المحترفين',
    titleEn: 'Discover Photographers',
    allowedPackageIds: [],
    showSearchInput: true,
    showSpecialtyFilter: true,
    showCityFilter: true,
    showPriceFilter: true,
    showRatingSort: true,
    showFollowersSort: true,
    showLocationSort: true,
    allowedSpecialties: [],
    allowedCities: [],
    defaultSort: 'rating',
    defaultCity: '',
    defaultSpecialty: '',
    defaultMinPrice: '',
    defaultMaxPrice: '',
    maxResults: 60,
  };
  const [searchConfigForm, setSearchConfigForm] = useState<Required<SearchPageConfig>>({
    ...defaultSearchConfig,
    ...(platformSettings?.searchConfig || {}),
  });
  const defaultSiteControls: Required<SiteControlsConfig> = {
    enablePosts: true,
    enableVideos: true,
    enableChat: true,
    enableRegistration: true,
    heroTitleAr: 'اكتشف نخبة المصورين المحترفين في مصر',
    heroTitleEn: 'Discover Egypt’s Premier Photographers',
    heroLeadAr: 'احجز جلسة التصوير القادمة مع نخبة المصورين في جميع محافظات مصر وتابع أعمالهم مباشرة.',
    heroLeadEn: 'Explore curated portfolios, reels, and verified talent across all Egyptian governorates.',
  };
  const [siteControlsForm, setSiteControlsForm] = useState<Required<SiteControlsConfig>>({
    ...defaultSiteControls,
    ...(platformSettings?.siteControls || {}),
  });
  const [savingSettings, setSavingSettings] = useState(false);

  // People Moderation & Reports Grouping State
  const [userSearchQuery, setUserSearchQuery] = useState('');
  const [userFilterMode, setUserFilterMode] = useState<
    'all' | 'photographer' | 'client' | 'restricted'
  >('all');
  const [reportsSearchQuery, setReportsSearchQuery] = useState('');
  const [reportsStatusFilter, setReportsStatusFilter] = useState<
    'all' | 'pending' | 'reviewed' | 'resolved' | 'dismissed'
  >('all');
  const [moderationModal, setModerationModal] = useState<
    | { type: 'warn'; user: UserAccount }
    | { type: 'report'; targetUid: string; targetName: string; targetType?: Report['targetType'] }
    | { type: 'temp_ban'; user: UserAccount }
    | { type: 'plan'; uid: string; name: string; phone?: string; city?: string }
    | { type: 'delete'; user: UserAccount }
    | null
  >(null);
  const [modReason, setModReason] = useState('');
  const [modDetails, setModDetails] = useState('');
  const [modBanHours, setModBanHours] = useState(24);
  const [modPkgId, setModPkgId] = useState('pkg_vip');
  const [modPkgDays, setModPkgDays] = useState(30);
  const [modIsFeatured, setModIsFeatured] = useState(true);
  const [modNeonGlow, setModNeonGlow] = useState(true);
  const [modNeonColor, setModNeonColor] = useState('#F59E0B');
  const [modSubmitting, setModSubmitting] = useState(false);

  // New Admin form
  const [newAdminUid, setNewAdminUid] = useState('');
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [newAdminName, setNewAdminName] = useState('');

  const refreshVaultStatus = useCallback(
    async (tokenOverride?: string | null) => {
      if (!isAdmin) return;
      const tokenToUse = tokenOverride !== undefined ? tokenOverride : adminVaultToken;
      try {
        const statusPath = '/api/admin/auth/status';
        const headers = await getAdminAuthHeaders(tokenToUse);
        const res = await fetch(buildApiUrl(statusPath), { headers });
        if (!res.ok) return;
        const data = await parseApiJsonResponse<{
          isUnlocked?: boolean;
          isDefaultPasscode?: boolean;
          hasRecoveryPhone?: boolean;
          recoveryPhoneMasked?: string | null;
          recoveryPhone?: string;
        }>(res, statusPath);
        setVaultStatus(data as typeof vaultStatus);
        if (tokenToUse && !data.isUnlocked) {
          setAdminVaultToken(null);
        }
        if (typeof data.recoveryPhone === 'string') {
          setRecoveryPhoneInput(data.recoveryPhone);
        }
      } catch {
        // Ignore transient status fetch failure
      }
    },
    [isAdmin, adminVaultToken, setAdminVaultToken]
  );

  useEffect(() => {
    void refreshVaultStatus();
  }, [refreshVaultStatus]);

  const loadAdminData = async () => {
    if (!isAdmin || !adminVaultToken) return;
    setLoading(true);
    try {
      const readinessHeaders = await getAdminAuthHeaders(adminVaultToken);
      const [adminData, allPosts, allVideos, allPromos, jobsList, readinessRes] = await Promise.all([
        fetchAllAdminUsersData(),
        fetchPosts(60),
        fetchVideos(60),
        fetchPromoCodes().catch(() => [] as PromoCode[]),
        fetchAccountDeletionJobs(adminVaultToken).catch(() => [] as AccountDeletionJob[]),
        fetch(buildApiUrl('/api/admin/readiness'), {
          headers: readinessHeaders,
        }).catch(() => null),
      ]);
      setUsers(adminData.users);
      setSubscriptions(adminData.subscriptions);
      setPaymentRequests(adminData.paymentRequests || []);
      setPromoCodes(allPromos);
      setReports(adminData.reports);
      setAuditLogs(adminData.auditLogs);
      setAdmins(adminData.admins);
      setPosts(allPosts);
      setVideos(allVideos);
      setDeletionJobs(jobsList);
      if (readinessRes && readinessRes.ok) {
        const readyPayload = await parseApiJsonResponse<typeof readiness>(
          readinessRes,
          '/api/admin/readiness'
        ).catch(() => null);
        if (readyPayload) setReadiness(readyPayload);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleRunMaintenanceJob = async () => {
    if (!adminVaultToken) return;
    setRunningMaintenance(true);
    try {
      const path = '/api/jobs/run';
      const headers = await getAdminAuthHeaders(adminVaultToken);
      const res = await fetch(buildApiUrl(path), { method: 'POST', headers });
      const data = await parseApiJsonResponse<{
        expiredSubscriptions: number;
        retriedDeletionJobs: number;
        completedDeletionJobs: number;
      }>(res, path);
      notifyToast(
        lang === 'ar'
          ? `تم فحص الصيانة: إنهاء ${data.expiredSubscriptions} اشتراك منتهي · استكمال ${data.completedDeletionJobs}/${data.retriedDeletionJobs} عملية حذف`
          : `Maintenance complete: ${data.expiredSubscriptions} expired subs · ${data.completedDeletionJobs}/${data.retriedDeletionJobs} cleanup jobs`,
        'success'
      );
      await loadAdminData();
    } catch (err) {
      notifyToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setRunningMaintenance(false);
    }
  };

  useEffect(() => {
    if (isAdmin && adminVaultToken) {
      void loadAdminData();
    }
  }, [isAdmin, adminVaultToken]);

  useEffect(() => {
    if (platformSettings) {
      setFallbackPkgId(platformSettings.fallbackPackageId || 'pkg_free');
      setEnableRatings(platformSettings.enableRatings !== false);
      setAnnouncementAr(platformSettings.announcementAr || '');
      setAnnouncementEn(platformSettings.announcementEn || '');
      setPaymentMethodsForm(platformSettings.paymentMethods || {});
      if (Array.isArray(platformSettings.homeShowcasePackageIds)) {
        setHomeShowcasePackageIdsForm(platformSettings.homeShowcasePackageIds);
      } else if (packages.length > 0) {
        setHomeShowcasePackageIdsForm(
          packages.filter((p) => p.isActive && p.showOnHome).map((p) => p.id)
        );
      }
      if (typeof platformSettings.homeShowcaseLimit === 'number') {
        setHomeShowcaseLimitForm(platformSettings.homeShowcaseLimit);
      }
      if (platformSettings.searchConfig) {
        setSearchConfigForm({
          ...defaultSearchConfig,
          ...platformSettings.searchConfig,
        });
      }
      if (platformSettings.siteControls) {
        setSiteControlsForm({
          ...defaultSiteControls,
          ...platformSettings.siteControls,
        });
      }
    }
  }, [platformSettings, packages]);

  useEffect(() => {
    if (!batchPkgId && packages.length > 0) {
      setBatchPkgId(packages[0].id);
    }
  }, [packages, batchPkgId]);

  const refreshStorageHealth = useCallback(async () => {
    setCheckingStorageHealth(true);
    try {
      const [status, cloudStatus] = await Promise.all([
        checkFirebaseStorageHealth(),
        fetchCloudinaryHealth().catch(() => null),
      ]);
      setStorageHealth(status);
      setCloudinaryHealth(cloudStatus);
    } finally {
      setCheckingStorageHealth(false);
    }
  }, []);

  useEffect(() => {
    if (isAdmin && adminVaultToken && tab === 'content' && !storageHealth) {
      void refreshStorageHealth();
    }
  }, [isAdmin, adminVaultToken, tab, storageHealth, refreshStorageHealth]);

  if (!firebaseUser || !isAdmin) {
    return (
      <main className="max-w-xl mx-auto px-4 py-20 text-center space-y-3">
        <Shield className="w-10 h-10 mx-auto text-red-600" />
        <h1 className="text-xl font-bold">
          {lang === 'ar' ? 'وصول محظور' : 'Access Restricted'}
        </h1>
        <p className="text-sm text-zinc-500">
          {lang === 'ar'
            ? 'لوحة الإدارة محمية على مستوى الخادم ومتاحة لمالك المنصة والمسؤولين المعتمدين فقط.'
            : 'The Admin Console is server-protected and restricted to authorized administrators.'}
        </p>
      </main>
    );
  }

  const handleVaultUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setVaultError(null);
    setVaultSubmitting(true);
    try {
      const loginPath = '/api/admin/auth/login';
      const headers = await getAuthHeaders();
      const res = await fetch(buildApiUrl(loginPath), {
        method: 'POST',
        headers,
        body: JSON.stringify({ password: vaultPasswordInput }),
      });
      const data = await parseApiJsonResponse<{ token: string }>(res, loginPath);
      setAdminVaultToken(data.token);
      setVaultPasswordInput('');
      await refreshVaultStatus(data.token);
      notifyToast(lang === 'ar' ? 'تم فتح لوحة الإدارة' : 'Admin console unlocked', 'success');
    } catch (err) {
      setVaultError(
        err instanceof Error
          ? err.message
          : lang === 'ar'
            ? 'تعذر الاتصال بالخادم'
            : 'Server connection failed'
      );
    } finally {
      setVaultSubmitting(false);
    }
  };

  const handleSendRecoveryOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setVaultError(null);
    setVaultSubmitting(true);
    try {
      const forgotPath = '/api/admin/auth/forgot';
      const headers = await getAuthHeaders();
      const res = await fetch(buildApiUrl(forgotPath), {
        method: 'POST',
        headers,
        body: JSON.stringify({ phone: forgotPhoneInput }),
      });
      const data = await parseApiJsonResponse<{
        maskedPhone?: string;
        previewOtp?: string;
        deliveryMode?: string;
      }>(res, forgotPath);
      setOtpSentInfo({
        maskedPhone: data.maskedPhone || '',
        previewOtp: data.previewOtp,
        deliveryMode: data.deliveryMode || '',
      });
      notifyToast(
        lang === 'ar' ? 'تم إصدار كود التحقق بنجاح' : 'Verification code generated',
        'success'
      );
    } catch (err) {
      setVaultError(
        err instanceof Error
          ? err.message
          : lang === 'ar'
            ? 'تعذر الاتصال بالخادم'
            : 'Server connection failed'
      );
    } finally {
      setVaultSubmitting(false);
    }
  };

  const handleResetPasswordWithOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setVaultError(null);
    if (resetNewPass.trim().length < 4) {
      setVaultError(
        lang === 'ar'
          ? 'كلمة المرور الجديدة يجب أن تكون 4 أحرف على الأقل'
          : 'Password must be at least 4 characters'
      );
      return;
    }
    if (resetNewPass !== resetConfirmPass) {
      setVaultError(lang === 'ar' ? 'كلمتا المرور غير متطابقتين' : 'Passwords do not match');
      return;
    }
    setVaultSubmitting(true);
    try {
      const resetPath = '/api/admin/auth/reset';
      const headers = await getAuthHeaders();
      const res = await fetch(buildApiUrl(resetPath), {
        method: 'POST',
        headers,
        body: JSON.stringify({ otp: resetOtpInput, newPassword: resetNewPass }),
      });
      const data = await parseApiJsonResponse<{ token: string }>(res, resetPath);
      setAdminVaultToken(data.token);
      setForgotOpen(false);
      setOtpSentInfo(null);
      setResetOtpInput('');
      setResetNewPass('');
      setResetConfirmPass('');
      await refreshVaultStatus(data.token);
      notifyToast(
        lang === 'ar' ? 'تم تغيير باسوورد الإدارة وفتح اللوحة' : 'Admin password reset & unlocked',
        'success'
      );
    } catch (err) {
      setVaultError(
        err instanceof Error
          ? err.message
          : lang === 'ar'
            ? 'تعذر الاتصال بالخادم'
            : 'Server connection failed'
      );
    } finally {
      setVaultSubmitting(false);
    }
  };

  if (!adminVaultToken) {
    return (
      <main className="max-w-md mx-auto px-4 py-14 pb-24">
        <div className="border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 rounded-2xl p-6 sm:p-7 shadow-sm space-y-5">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-amber-500/15 text-amber-700 dark:text-amber-400 flex items-center justify-center shrink-0">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-zinc-900 dark:text-zinc-50">
                {lang === 'ar' ? 'الإدارة مقفلة بكلمة مرور' : 'Admin Vault Locked'}
              </h1>
              <p className="text-xs text-zinc-500">
                {lang === 'ar'
                  ? 'أدخل باسوورد الإدارة للتحكم في الباقات والأسعار والمحافظ'
                  : 'Enter the Admin password to edit plans, prices, and wallets'}
              </p>
            </div>
          </div>

          {vaultStatus?.authConfigured === false && (
            <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 space-y-1 leading-relaxed">
              <div className="font-bold">
                {lang === 'ar'
                  ? 'دخول الإدارة معطّل مؤقتاً في بيئة الإنتاج'
                  : 'Admin login is disabled in production'}
              </div>
              <p>
                {lang === 'ar'
                  ? 'يجب ضبط متغيرات البيئة ADMIN_PASSCODE (بقيمة قوية غير 0000) وADMIN_SESSION_SECRET (16 حرفاً فأكثر) على الخادم لتفعيل تسجيل الدخول.'
                  : 'Configure ADMIN_PASSCODE (not 0000) and ADMIN_SESSION_SECRET (>= 16 chars) on the server to enable Admin login.'}
              </p>
            </div>
          )}

          {vaultError && (
            <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
              {vaultError}
            </div>
          )}

          {!forgotOpen ? (
            <form onSubmit={handleVaultUnlock} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                  {lang === 'ar' ? 'باسوورد الإدارة' : 'Admin Password'}
                </label>
                <input
                  type="password"
                  dir="ltr"
                  required
                  autoFocus
                  disabled={vaultStatus?.authConfigured === false}
                  value={vaultPasswordInput}
                  onChange={(e) => setVaultPasswordInput(e.target.value)}
                  placeholder="••••"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent text-sm font-mono-num disabled:opacity-50"
                />
              </div>

              <button
                type="submit"
                disabled={vaultSubmitting || vaultStatus?.authConfigured === false}
                className="w-full py-2.5 rounded-xl bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 text-xs font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                <Unlock className="w-4 h-4" />
                <span>
                  {vaultSubmitting
                    ? '...'
                    : lang === 'ar'
                    ? 'دخول إلى الإدارة'
                    : 'Unlock Admin Panel'}
                </span>
              </button>

              <div className="flex items-center justify-between pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setVaultError(null);
                    setForgotOpen(true);
                  }}
                  className="text-xs font-medium text-amber-700 dark:text-amber-400 hover:underline cursor-pointer"
                >
                  {lang === 'ar' ? 'نسيت الباسوورد؟' : 'Forgot Admin password?'}
                </button>
                {vaultStatus?.hasRecoveryPhone && (
                  <span className="text-[11px] text-zinc-500 font-mono-num">
                    {vaultStatus.recoveryPhoneMasked}
                  </span>
                )}
              </div>
            </form>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b border-zinc-100 dark:border-zinc-800 pb-2.5">
                <span className="text-xs font-bold flex items-center gap-1.5">
                  <Smartphone className="w-4 h-4 text-amber-600" />
                  <span>
                    {lang === 'ar'
                      ? 'استعادة الباسوورد برقم الموبايل'
                      : 'Mobile OTP Password Recovery'}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setForgotOpen(false);
                    setOtpSentInfo(null);
                    setVaultError(null);
                  }}
                  className="text-xs text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200 cursor-pointer"
                >
                  {lang === 'ar' ? 'رجوع' : 'Back'}
                </button>
              </div>

              {vaultStatus?.isProduction ||
              vaultStatus?.envManaged ||
              vaultStatus?.otpRecoveryAvailable === false ? (
                <div className="p-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-600 dark:text-zinc-400 space-y-1.5 leading-relaxed">
                  <p className="font-semibold text-zinc-800 dark:text-zinc-200">
                    {lang === 'ar'
                      ? 'استعادة كلمة المرور عبر OTP غير متاحة حالياً'
                      : 'OTP password recovery is disabled'}
                  </p>
                  <p>
                    {lang === 'ar'
                      ? 'في بيئة الإنتاج أو عند إدارة رمز الإدارة من الخادم، يتم تعطيل الاستعادة التلقائية لعدم ربط مزود SMS/WhatsApp فعلي. لتغيير الرمز، حدّث المتغير ADMIN_PASSCODE على الخادم.'
                      : 'In production or when ADMIN_PASSCODE is managed on the server, self-service OTP reset is disabled because no live SMS/WhatsApp gateway is configured. Update ADMIN_PASSCODE on the server.'}
                  </p>
                </div>
              ) : !vaultStatus?.hasRecoveryPhone ? (
                <div className="p-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-600 dark:text-zinc-400 space-y-1.5 leading-relaxed">
                  <p className="font-semibold text-zinc-800 dark:text-zinc-200">
                    {lang === 'ar'
                      ? 'لم يتم تسجيل رقم موبايل للاستعادة بعد'
                      : 'No recovery mobile phone configured yet'}
                  </p>
                  <p>
                    {lang === 'ar'
                      ? 'قم بالدخول أولاً ثم سجّل رقم الموبايل داخل تبويب الإعدادات لتفعيل كود التحقق في بيئة التطوير.'
                      : 'Unlock first, then register a recovery mobile number in Admin settings for local development OTP testing.'}
                  </p>
                </div>
              ) : !otpSentInfo ? (
                <form onSubmit={handleSendRecoveryOtp} className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold mb-1">
                      {lang === 'ar'
                        ? `أدخل رقم الموبايل المسجل (${vaultStatus.recoveryPhoneMasked})`
                        : `Enter registered mobile (${vaultStatus.recoveryPhoneMasked})`}
                    </label>
                    <input
                      type="tel"
                      dir="ltr"
                      required
                      value={forgotPhoneInput}
                      onChange={(e) => setForgotPhoneInput(e.target.value)}
                      placeholder="01xxxxxxxxx"
                      className="w-full px-3.5 py-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs font-mono-num"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={vaultSubmitting}
                    className="w-full py-2.5 rounded-xl bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 text-xs font-semibold cursor-pointer"
                  >
                    {vaultSubmitting
                      ? '...'
                      : lang === 'ar'
                      ? 'إرسال كود التحقق'
                      : 'Send Verification Code'}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleResetPasswordWithOtp} className="space-y-3">
                  {otpSentInfo.previewOtp && !vaultStatus?.isProduction && (
                    <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs space-y-1">
                      <div className="font-semibold text-amber-800 dark:text-amber-300">
                        {lang === 'ar'
                          ? `وضع معاينة محلي (بيئة التطوير فقط) — الرقم: ${otpSentInfo.maskedPhone}`
                          : `Local Dev Preview Only — ${otpSentInfo.maskedPhone}`}
                      </div>
                      <div className="font-mono-num text-sm font-bold text-zinc-900 dark:text-white">
                        {lang === 'ar' ? 'كود التحقق المؤقت:' : 'Verification Code:'}{' '}
                        {otpSentInfo.previewOtp}
                      </div>
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-semibold mb-1">
                      {lang === 'ar' ? 'كود التحقق (6 أرقام)' : 'Verification Code (6 digits)'}
                    </label>
                    <input
                      type="text"
                      dir="ltr"
                      required
                      value={resetOtpInput}
                      onChange={(e) => setResetOtpInput(e.target.value)}
                      placeholder="123456"
                      className="w-full px-3.5 py-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs font-mono-num"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold mb-1">
                      {lang === 'ar' ? 'الباسوورد الجديد' : 'New Password'}
                    </label>
                    <input
                      type="password"
                      dir="ltr"
                      required
                      minLength={4}
                      value={resetNewPass}
                      onChange={(e) => setResetNewPass(e.target.value)}
                      className="w-full px-3.5 py-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs font-mono-num"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold mb-1">
                      {lang === 'ar' ? 'تأكيد الباسوورد الجديد' : 'Confirm New Password'}
                    </label>
                    <input
                      type="password"
                      dir="ltr"
                      required
                      minLength={4}
                      value={resetConfirmPass}
                      onChange={(e) => setResetConfirmPass(e.target.value)}
                      className="w-full px-3.5 py-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs font-mono-num"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={vaultSubmitting}
                    className="w-full py-2.5 rounded-xl bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 text-xs font-semibold cursor-pointer"
                  >
                    {vaultSubmitting
                      ? '...'
                      : lang === 'ar'
                      ? 'تأكيد وتعيين الباسوورد الجديد'
                      : 'Reset Password & Unlock'}
                  </button>
                </form>
              )}
            </div>
          )}
        </div>
      </main>
    );
  }

  const handleChangeAdminPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPassModalError(null);
    if (newPassInput.trim().length < 4) {
      setPassModalError(
        lang === 'ar'
          ? 'كلمة المرور الجديدة يجب أن تكون 4 أحرف على الأقل'
          : 'New password must be at least 4 characters'
      );
      return;
    }
    if (newPassInput !== confirmNewPassInput) {
      setPassModalError(lang === 'ar' ? 'كلمتا المرور غير متطابقتين' : 'Passwords do not match');
      return;
    }
    try {
      const changePassPath = '/api/admin/auth/change-password';
      const headers = await getAdminAuthHeaders(adminVaultToken);
      const res = await fetch(buildApiUrl(changePassPath), {
        method: 'POST',
        headers,
        body: JSON.stringify({
          currentPassword: curPassInput,
          newPassword: newPassInput,
        }),
      });
      const data = await parseApiJsonResponse<{ token?: string }>(res, changePassPath);
      if (data.token) setAdminVaultToken(data.token);
      setChangePassModalOpen(false);
      setCurPassInput('');
      setNewPassInput('');
      setConfirmNewPassInput('');
      await refreshVaultStatus(data.token);
      notifyToast(lang === 'ar' ? 'تم تغيير باسوورد الإدارة بنجاح' : 'Admin password changed', 'success');
    } catch (err) {
      setPassModalError(
        err instanceof Error
          ? err.message
          : lang === 'ar'
            ? 'خطأ في الاتصال بالخادم'
            : 'Network error'
      );
    }
  };

  const handleSaveRecoveryPhone = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingRecoveryPhone(true);
    try {
      const recoveryPhonePath = '/api/admin/auth/recovery-phone';
      const headers = await getAdminAuthHeaders(adminVaultToken);
      const res = await fetch(buildApiUrl(recoveryPhonePath), {
        method: 'POST',
        headers,
        body: JSON.stringify({ phone: recoveryPhoneInput }),
      });
      await parseApiJsonResponse(res, recoveryPhonePath);
      await refreshVaultStatus();
      notifyToast(
        lang === 'ar' ? 'تم حفظ رقم استعادة باسوورد الإدارة' : 'Recovery mobile number saved',
        'success'
      );
    } catch (err) {
      notifyToast(
        err instanceof Error
          ? err.message
          : lang === 'ar'
            ? 'رقم موبايل غير صالح'
            : 'Invalid mobile number',
        'error'
      );
    } finally {
      setSavingRecoveryPhone(false);
    }
  };

  const handleSavePlatformSettings = async () => {
    setSavingSettings(true);
    try {
      const cleanPaymentMethods: Partial<Record<PaymentMethodKey, string>> = {};
      PAYMENT_METHODS.forEach((pm) => {
        const val = (paymentMethodsForm[pm.key] || '').trim();
        if (val) {
          cleanPaymentMethods[pm.key] = val;
        }
      });

      const cleanLimit = Math.min(100, Math.max(0, Math.floor(Number(homeShowcaseLimitForm) || 0)));
      const cleanSearchMax = Math.min(
        200,
        Math.max(1, Math.floor(Number(searchConfigForm.maxResults) || 60))
      );

      await savePlatformSettings(
        {
          fallbackPackageId: fallbackPkgId,
          enableRatings,
          announcementAr: announcementAr.trim(),
          announcementEn: announcementEn.trim(),
          siteTitleAr: 'LINSORA — لينسورا للتصوير الاحترافي',
          siteTitleEn: 'LINSORA — Photographers · Photoshoots · Creators',
          paymentMethods: cleanPaymentMethods,
          homeShowcasePackageIds: homeShowcasePackageIdsForm,
          homeShowcaseLimit: cleanLimit,
          adminNotifyUids: Array.from(
            new Set([
              ...(platformSettings?.adminNotifyUids || []),
              ...admins.map((a) => a.uid),
              firebaseUser.uid,
            ])
          ),
          searchConfig: {
            ...searchConfigForm,
            titleAr: (searchConfigForm.titleAr || 'اكتشف المصورين المحترفين').trim(),
            titleEn: (searchConfigForm.titleEn || 'Discover Photographers').trim(),
            allowedCities: filterEgyptGovernorates(searchConfigForm.allowedCities),
            defaultCity: searchConfigForm.defaultCity
              ? tryMatchEgyptGovernorate(searchConfigForm.defaultCity)?.ar || ''
              : '',
            maxResults: cleanSearchMax,
          },
          siteControls: {
            ...siteControlsForm,
            heroTitleAr: siteControlsForm.heroTitleAr.trim(),
            heroTitleEn: siteControlsForm.heroTitleEn.trim(),
            heroLeadAr: siteControlsForm.heroLeadAr.trim(),
            heroLeadEn: siteControlsForm.heroLeadEn.trim(),
          },
        },
        adminActor
      );
      notifyToast(
        lang === 'ar'
          ? 'تم حفظ جميع إعدادات الموقع والتحكم الكامل بنجاح'
          : 'All site settings & controls saved',
        'success'
      );
    } catch (err: unknown) {
      notifyToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setSavingSettings(false);
    }
  };

  const adminActor = { uid: firebaseUser.uid, email: firebaseUser.email || '' };

  const syncAdminNotifyUid = async (uid: string, action: 'add' | 'remove') => {
    try {
      const existing = platformSettings?.adminNotifyUids || [];
      const nextUids =
        action === 'add'
          ? Array.from(new Set([...existing, uid, firebaseUser.uid]))
          : existing.filter((x) => x !== uid);
      const baseSettings = platformSettings || {
        fallbackPackageId: fallbackPkgId || 'pkg_free',
        enableRatings: true,
        siteTitleAr: 'LINSORA — لينسورا للتصوير الاحترافي',
        siteTitleEn: 'LINSORA — Photographers · Photoshoots · Creators',
      };
      await setDoc(doc(db, 'platform_settings', 'global'), {
        ...baseSettings,
        adminNotifyUids: nextUids,
        updatedAt: new Date().toISOString(),
      });
    } catch {
      // Non-fatal
    }
  };

  const handleToggleRowAdmin = async (row: {
    uid: string;
    name: string;
    email: string;
    isAdminNow: boolean;
  }) => {
    setAdminTogglingUid(row.uid);
    try {
      if (row.isAdminNow) {
        await adminRemoveSubAdmin(row.uid, adminActor);
        await syncAdminNotifyUid(row.uid, 'remove');
        notifyToast(
          lang === 'ar'
            ? `تمت إزالة صلاحية الإدارة عن ${row.name}`
            : `Removed admin privileges from ${row.name}`,
          'info'
        );
      } else {
        await adminSaveSubAdmin(
          {
            uid: row.uid,
            email: row.email || `${row.uid}@linsora.app`,
            name: row.name,
            permissions: ['packages', 'batches', 'moderation'],
            createdBy: firebaseUser.uid,
            createdAt: new Date().toISOString(),
          },
          adminActor
        );
        await syncAdminNotifyUid(row.uid, 'add');
        notifyToast(
          lang === 'ar'
            ? `تم تعيين ${row.name} كمسؤول (إدارة) مع جميع المميزات بنجاح`
            : `${row.name} granted full Admin access`,
          'success'
        );
      }
      await loadAdminData();
    } catch (err: unknown) {
      notifyToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setAdminTogglingUid(null);
    }
  };

  const openPackageEditor = (pkg: SubscriptionPackage) => {
    const mb = pkg.limits?.maxStorageMb || 500;
    setPkgStorageUnit(mb >= 1024 && mb % 1024 === 0 ? 'GB' : 'MB');
    setEditingPkg({
      ...pkg,
      limits: {
        maxPhotos: pkg.limits?.maxPhotos ?? 30,
        maxVideos: pkg.limits?.maxVideos ?? 5,
        maxPosts: pkg.limits?.maxPosts ?? 15,
        maxStorageMb: mb,
      },
    });
  };

  const startNewPackage = () => {
    const defaultFeatures: Record<string, boolean> = {};
    featureDefinitions.forEach((f) => {
      defaultFeatures[f.key] = false;
    });
    setPkgStorageUnit('MB');
    setEditingPkg({
      id: makeSafeId('pkg'),
      nameAr: '',
      nameEn: '',
      taglineAr: '',
      taglineEn: '',
      descriptionAr: '',
      descriptionEn: '',
      themePreset: 'platinum_studio',
      price: 500,
      currency: 'EGP',
      durationDays: 30,
      isActive: true,
      showOnHome: true,
      homeOrder: packages.length + 1,
      homeDisplayLimit: 10,
      batchMaxSubscribers: 50,
      features: defaultFeatures,
      limits: {
        maxPhotos: 30,
        maxVideos: 5,
        maxPosts: 15,
        maxStorageMb: 500,
      },
    });
  };

  const handleSavePackage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPkg) return;
    await savePackage(editingPkg, adminActor);
    setEditingPkg(null);
    notifyToast(lang === 'ar' ? 'تم حفظ الباقة' : 'Package saved', 'success');
  };

  const handleAddFeature = async (e: React.FormEvent) => {
    e.preventDefault();
    const key = newFeatKey.trim().toLowerCase().replace(/[^a-z0-9_]/g, '_');
    if (!key || !newFeatAr.trim() || !newFeatEn.trim()) return;
    const feat: FeatureDefinition = {
      key,
      labelAr: newFeatAr.trim(),
      labelEn: newFeatEn.trim(),
      category: newFeatCat,
      isEnabledGlobally: true,
    };
    await saveFeatureDefinition(feat, adminActor);
    setNewFeatKey('');
    setNewFeatAr('');
    setNewFeatEn('');
    notifyToast(lang === 'ar' ? 'تمت إضافة الميزة الديناميكية' : 'Feature added', 'success');
  };

  const handleCreateBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    const pkg = packages.find((p) => p.id === batchPkgId);
    if (!pkg) return;

    const opens = new Date(batchOpenDate);
    const hours = Math.max(1, Number(batchRegHours) || 24);
    const closes = new Date(opens.getTime() + hours * 3600 * 1000);
    const benStart = new Date(batchBenefitStart);
    const days = Math.max(1, Number(batchBenefitDays) || pkg.durationDays || 90);
    const benEnd = new Date(benStart.getTime() + days * 86400 * 1000);

    const priceSnapshot =
      batchPriceOverride.trim() !== ''
        ? Number(batchPriceOverride)
        : pkg.discountPrice ?? pkg.price;

    const batchItem: SubscriptionBatch = {
      id: makeSafeId('batch'),
      packageId: pkg.id,
      packageNameAr: pkg.nameAr,
      packageNameEn: pkg.nameEn,
      titleAr: batchTitleAr.trim() || `${pkg.nameAr} - دفعة جديدة`,
      titleEn: batchTitleEn.trim() || `${pkg.nameEn} - Batch`,
      registrationOpensAt: opens.toISOString(),
      registrationDurationHours: hours,
      registrationClosesAt: closes.toISOString(),
      benefitStartsAt: benStart.toISOString(),
      benefitDurationDays: days,
      benefitEndsAt: benEnd.toISOString(),
      priceSnapshot,
      currencySnapshot: pkg.currency,
      featuresSnapshot: { ...pkg.features },
      limitsSnapshot: { ...pkg.limits },
      maxSubscribers: Number(batchMaxSubs) || pkg.batchMaxSubscribers || 50,
      subscribersCount: 0,
      status: opens.getTime() <= Date.now() && closes.getTime() >= Date.now() ? 'open' : 'upcoming',
    };

    await saveBatch(batchItem, adminActor);
    setBatchTitleAr('');
    setBatchTitleEn('');
    setBatchPriceOverride('');
    notifyToast(lang === 'ar' ? 'تم إنشاء الدفعة بنجاح' : 'Batch created', 'success');
  };

  const handleExpireEndedSubscriptions = async () => {
    const now = Date.now();
    const expiredSubs = subscriptions.filter(
      (s) =>
        s.status === 'active' &&
        s.benefitEndsAt &&
        new Date(s.benefitEndsAt).getTime() <= now
    );
    if (expiredSubs.length === 0) {
      notifyToast(
        lang === 'ar' ? 'لا توجد اشتراكات منتهية تحتاج تحديثاً الآن' : 'No newly expired subscriptions found',
        'info'
      );
      return;
    }

    const fbPkg = fallbackPkgId || 'pkg_free';
    const batch = writeBatch(db);
    const nowIso = new Date().toISOString();
    for (const sub of expiredSubs) {
      batch.update(doc(db, 'subscriptions', sub.id), { status: 'expired' });
      batch.update(doc(db, 'photographers', sub.photographerId), {
        currentPackageId: fbPkg,
        activeBatchId: '',
        subscriptionEndsAt: '',
        updatedAt: nowIso,
      });
      const nId = makeSafeId('notif');
      const notif: AppNotification = {
        id: nId,
        recipientId: sub.photographerId,
        type: 'expired',
        titleAr: 'انتهت مدة باقة الدفعة',
        titleEn: 'Batch Subscription Expired',
        bodyAr: 'تمت إعادتك تلقائياً إلى الباقة الافتراضية دون حذف حسابك أو أعمالك.',
        bodyEn: 'Your plan reverted to the fallback tier while preserving your profile and media.',
        linkView: 'studio',
        linkTargetId: sub.batchId,
        isRead: false,
        createdAt: nowIso,
      };
      batch.set(doc(db, 'notifications', nId), notif);
    }
    await batch.commit();
    await logAdminAction({
      adminUid: adminActor.uid,
      adminEmail: adminActor.email,
      action: 'PROCESS_EXPIRED_SUBSCRIPTIONS',
      summary: `Reverted ${expiredSubs.length} expired subscriptions to ${fbPkg}`,
    });
    void loadAdminData();
    notifyToast(
      lang === 'ar'
        ? `تم تحديث ${expiredSubs.length} اشتراك منتهي`
        : `Processed ${expiredSubs.length} expired subscriptions`,
      'success'
    );
  };

  const resetPromoForm = () => {
    setEditingPromoId(null);
    setPromoCodeVal('');
    setPromoTitleAr('');
    setPromoTitleEn('');
    setPromoAppliesTo('both');
    setPromoDiscountType('percent');
    setPromoDiscountValue('20');
    setPromoMaxDiscount('');
    setPromoMinOrder('');
    setPromoMaxUses('100');
    setPromoExpiresAt('');
    setPromoIsActive(true);
  };

  const handleSavePromo = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPromo(true);
    try {
      const existing = editingPromoId ? promoCodes.find((p) => p.id === editingPromoId) : undefined;
      const saved = await savePromoCode(
        {
          id: editingPromoId || undefined,
          code: promoCodeVal,
          titleAr: promoTitleAr.trim() || promoCodeVal,
          titleEn: promoTitleEn.trim() || promoCodeVal,
          appliesTo: promoAppliesTo,
          discountType: promoDiscountType,
          discountValue: Number(promoDiscountValue) || 10,
          maxDiscountAmount: promoMaxDiscount ? Number(promoMaxDiscount) : undefined,
          minOrderAmount: promoMinOrder ? Number(promoMinOrder) : undefined,
          maxUses: promoMaxUses ? Number(promoMaxUses) : 0,
          usedCount: existing?.usedCount || 0,
          expiresAt: promoExpiresAt ? new Date(promoExpiresAt).toISOString() : undefined,
          isActive: promoIsActive,
          createdAt: existing?.createdAt,
        },
        adminActor
      );
      setPromoCodes((prev) => [saved, ...prev.filter((p) => p.id !== saved.id)]);
      resetPromoForm();
      notifyToast(lang === 'ar' ? 'تم حفظ كود الخصم بنجاح' : 'Promo code saved', 'success');
    } catch (err: unknown) {
      notifyToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setSavingPromo(false);
    }
  };

  const handleTogglePromoActive = async (promo: PromoCode) => {
    try {
      const updated = await savePromoCode({ ...promo, isActive: !promo.isActive }, adminActor);
      setPromoCodes((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      notifyToast(
        updated.isActive
          ? lang === 'ar'
            ? 'تم تفعيل الكود'
            : 'Promo enabled'
          : lang === 'ar'
          ? 'تم إيقاف الكود'
          : 'Promo disabled',
        'info'
      );
    } catch (err: unknown) {
      notifyToast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const handleDeletePromo = async (promo: PromoCode) => {
    try {
      await deletePromoCode(promo.id, adminActor);
      setPromoCodes((prev) => prev.filter((p) => p.id !== promo.id));
      notifyToast(lang === 'ar' ? 'تم حذف كود الخصم' : 'Promo code deleted', 'info');
    } catch (err: unknown) {
      notifyToast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const activeSubsCount = subscriptions.filter((s) => s.status === 'active').length;
  const expiredSubsCount = subscriptions.filter((s) => s.status === 'expired').length;
  const pendingPaymentsCount = paymentRequests.filter((r) => r.status === 'pending').length;
  const openReportsCount = reports.filter((r) => r.status === 'pending' || r.status === 'reviewed').length;
  const prototypeRevenue = subscriptions.reduce((sum, s) => sum + (s.pricePaid || 0), 0);

  const handleReviewPaymentRequest = async (
    req: PaymentRequest,
    decision: 'approved' | 'rejected'
  ) => {
    setReviewingRequestId(req.id);
    try {
      const pkg = packages.find((p) => p.id === req.packageId);
      await reviewPaymentRequest({
        request: req,
        decision,
        packageItem: pkg,
        admin: adminActor,
      });
      await loadAdminData();
      notifyToast(
        decision === 'approved'
          ? lang === 'ar'
            ? 'تم قبول طلب التحويل وتفعيل الباقة للمشترك'
            : 'Payment request approved & plan activated'
          : lang === 'ar'
          ? 'تم رفض طلب التحويل'
          : 'Payment request rejected',
        decision === 'approved' ? 'success' : 'info'
      );
    } catch (err: unknown) {
      notifyToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setReviewingRequestId(null);
    }
  };

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 py-8 pb-20 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-200 dark:border-zinc-800 pb-4">
        <div>
          <h1 className="text-2xl font-bold text-zinc-900 dark:text-zinc-50">
            {t(lang, 'adminTitle')}
          </h1>
          <p className="text-xs text-zinc-500 font-mono-num mt-0.5">{firebaseUser.email}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={() => {
              setPassModalError(null);
              setChangePassModalOpen(true);
            }}
            disabled={vaultStatus?.envManaged}
            title={
              vaultStatus?.envManaged
                ? 'Managed by ADMIN_PASSCODE environment variable'
                : undefined
            }
            className="px-3.5 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:opacity-50 cursor-pointer"
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>{lang === 'ar' ? 'تغيير الباسوورد' : 'Change Password'}</span>
          </button>
          <button
            onClick={() => {
              lockAdminVault();
              notifyToast(lang === 'ar' ? 'تم قفل لوحة الإدارة' : 'Admin console locked', 'info');
            }}
            className="px-3.5 py-2 rounded-lg border border-red-200 dark:border-red-900/60 text-red-700 dark:text-red-400 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
          >
            <Lock className="w-3.5 h-3.5" />
            <span>{lang === 'ar' ? 'قفل الإدارة' : 'Lock Admin'}</span>
          </button>
          <button
            onClick={() => void loadAdminData()}
            className="px-3.5 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{lang === 'ar' ? 'تحديث' : 'Refresh'}</span>
          </button>
        </div>
      </div>

      {vaultStatus?.isDefaultPasscode && (
        <div className="px-4 py-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 flex flex-wrap items-center justify-between gap-3 text-xs">
          <span className="text-amber-900 dark:text-amber-200 font-medium">
            {lang === 'ar'
              ? 'أنت تستخدم كلمة المرور الأوتوماتيكية الأولية حالياً. يوصى بتغييرها وإضافة رقم موبايل للاستعادة.'
              : 'You are using the initial automatic Admin passcode. Change it and set a recovery phone.'}
          </span>
          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                setPassModalError(null);
                setChangePassModalOpen(true);
              }}
              className="px-3 py-1.5 rounded-lg bg-amber-600 text-white font-semibold cursor-pointer"
            >
              {lang === 'ar' ? 'تغيير الباسوورد الآن' : 'Change Password'}
            </button>
            <button
              onClick={() => setTab('home')}
              className="px-3 py-1.5 rounded-lg border border-amber-300 dark:border-amber-700 font-semibold cursor-pointer"
            >
              {lang === 'ar' ? 'إعداد رقم الموبايل والمحافظ' : 'Recovery & Wallets'}
            </button>
          </div>
        </div>
      )}

      {/* Admin Tabs */}
      <div className="flex flex-wrap gap-1 p-1 bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl w-fit">
        {(
          [
            ['overview', t(lang, 'adminOverview')],
            ['payments', lang === 'ar' ? 'طلبات التحويل والدفع' : 'Payment Requests'],
            ['promos', lang === 'ar' ? 'أكواد الخصم' : 'Promo Codes'],
            ['packages', t(lang, 'adminPackages')],
            ['batches', t(lang, 'adminBatches')],
            ['home', t(lang, 'adminHome')],
            ['users', lang === 'ar' ? 'الأشخاص وجهات الاتصال' : 'Contacts & People'],
            ['reports', lang === 'ar' ? 'قوائم البلاغات' : 'Reports by Person'],
            ['content', lang === 'ar' ? 'مراجعة المحتوى' : 'Content Moderation'],
            ['team', t(lang, 'adminTeam')],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            onClick={() => setTab(k)}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 cursor-pointer ${
              tab === k
                ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-sm'
                : 'text-zinc-600 dark:text-zinc-400'
            }`}
          >
            <span>{label}</span>
            {k === 'payments' && pendingPaymentsCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-amber-500 text-zinc-950 text-[10px] font-mono-num font-bold">
                <BidiText>{pendingPaymentsCount}</BidiText>
              </span>
            )}
            {k === 'promos' && promoCodes.filter((p) => p.isActive).length > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-mono-num font-bold">
                <BidiText>{promoCodes.filter((p) => p.isActive).length}</BidiText>
              </span>
            )}
            {k === 'reports' && reports.length > 0 && (
              <span
                className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono-num font-bold ${
                  openReportsCount > 0
                    ? 'bg-red-600 text-white'
                    : 'bg-zinc-300 dark:bg-zinc-700 text-zinc-900 dark:text-zinc-100'
                }`}
              >
                <BidiText>{openReportsCount > 0 ? openReportsCount : reports.length}</BidiText>
              </span>
            )}
          </button>
        ))}
      </div>

      {/* 1. OVERVIEW */}
      {tab === 'overview' && (
        <div className="space-y-6">
          {pendingPaymentsCount > 0 && (
            <div className="p-4 rounded-2xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-xs">
                <Wallet className="w-4 h-4 text-amber-600 shrink-0" />
                <span className="font-semibold text-amber-950 dark:text-amber-200">
                  {lang === 'ar' ? (
                    <>
                      يوجد <BidiText>{pendingPaymentsCount}</BidiText> طلب تحويل/دفع جديد بانتظار المراجعة والقبول.
                    </>
                  ) : (
                    `${pendingPaymentsCount} transfer payment request(s) pending your review.`
                  )}
                </span>
              </div>
              <button
                onClick={() => setTab('payments')}
                className="px-3.5 py-1.5 rounded-lg bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 text-xs font-semibold cursor-pointer"
              >
                {lang === 'ar' ? 'مراجعة طلبات التحويل' : 'Review Requests'}
              </button>
            </div>
          )}

          {openReportsCount > 0 && (
            <div className="p-4 rounded-2xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/30 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-xs">
                <Flag className="w-4 h-4 text-red-600 shrink-0" />
                <span className="font-semibold text-red-950 dark:text-red-200">
                  {lang === 'ar' ? (
                    <>
                      يوجد <BidiText>{openReportsCount}</BidiText> بلاغ مفتوح مصنّف في قوائم منفصلة حسب الشخص.
                    </>
                  ) : (
                    `${openReportsCount} open report(s) organized in per-person lists.`
                  )}
                </span>
              </div>
              <button
                onClick={() => setTab('reports')}
                className="px-3.5 py-1.5 rounded-lg bg-red-600 text-white text-xs font-semibold cursor-pointer"
              >
                {lang === 'ar' ? 'فتح قوائم البلاغات' : 'Open Reports Lists'}
              </button>
            </div>
          )}

          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
            {[
              [lang === 'ar' ? 'المصورون' : 'Photographers', photographers.length],
              [lang === 'ar' ? 'العملاء المسجلون' : 'Client Accounts', users.filter((u) => u.role === 'client').length],
              [lang === 'ar' ? 'اشتراكات نشطة' : 'Active Subs', activeSubsCount],
              [lang === 'ar' ? 'طلبات دفع معلقة' : 'Pending Transfers', pendingPaymentsCount],
              [lang === 'ar' ? 'المنشورات' : 'Posts', posts.length],
              [lang === 'ar' ? 'الفيديوهات' : 'Videos', videos.length],
            ].map(([label, val]) => (
              <div
                key={String(label)}
                className="border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 rounded-xl p-4"
              >
                <div className="text-xs text-zinc-500">{label}</div>
                <div className="text-2xl font-bold font-mono-num mt-1">
                  <BidiText>{val}</BidiText>
                </div>
              </div>
            ))}
          </div>

          <div className="border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 rounded-2xl p-6 flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="text-xs text-zinc-500">
                {lang === 'ar'
                  ? 'إيرادات الاشتراكات والتحويلات المعتمدة'
                  : 'Verified Subscriptions & Transfers Revenue'}
              </div>
              <div className="text-3xl font-bold font-mono-num mt-1">
                <BidiText>{prototypeRevenue} EGP</BidiText>
              </div>
            </div>
            <div className="text-xs text-zinc-500">
              {lang === 'ar'
                ? 'النظام يعمل بالوضع الحقيقي (Live Mode) بناءً على الاشتراكات وطلبات الدفع الفعلية.'
                : 'Platform is running in Live Mode using real Firestore subscriptions and transfers.'}
            </div>
          </div>

          {/* Launch Readiness Checklist */}
          <div className="border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 flex items-center justify-center shrink-0">
                  <Rocket className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm sm:text-base font-bold text-zinc-900 dark:text-zinc-50">
                    {lang === 'ar' ? 'جاهزية النشر والإطلاق (Launch Readiness)' : 'Launch Readiness Checklist'}
                  </h2>
                  <p className="text-[11px] text-zinc-500">
                    {lang === 'ar'
                      ? 'فحص فوري لإعدادات الأمان، التخزين السحابي، الإشعارات، والوضع الحقيقي.'
                      : 'Live inspection of security, cloud media storage, Web Push, and live production status.'}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={runningMaintenance}
                  onClick={() => void handleRunMaintenanceJob()}
                  className="px-3 py-1 rounded-lg border border-zinc-200 dark:border-zinc-700 text-[11px] font-semibold inline-flex items-center gap-1.5 hover:bg-zinc-50 dark:hover:bg-zinc-800 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3 h-3 ${runningMaintenance ? 'animate-spin' : ''}`} />
                  <span>{lang === 'ar' ? 'تشغيل صيانة الاشتراكات والحذف' : 'Run Maintenance Sweep'}</span>
                </button>
                {readiness && (
                  <span
                    className={`px-3 py-1 rounded-lg text-[11px] font-bold ${
                      !readiness.isDefaultAdminPasscode
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                        : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                    }`}
                  >
                    {!readiness.isDefaultAdminPasscode
                      ? lang === 'ar'
                        ? 'جاهز للإطلاق الحقيقي'
                        : 'Production Ready'
                      : lang === 'ar'
                      ? 'يحتاج إجراء بسيط أدناه'
                      : 'Action Recommended'}
                  </span>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              {/* 1. Database & Firestore Rules */}
              <div className="p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800 flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold text-zinc-900 dark:text-zinc-100">
                      {lang === 'ar' ? 'قاعدة البيانات وقواعد الأمان' : 'Firestore & Security Rules'}
                    </div>
                    <div className="text-[11px] text-zinc-500 font-mono-num mt-0.5">
                      {readiness?.firebaseProjectId || 'advance-ensign-w6tp2'} ·{' '}
                      {readiness?.firestoreDatabaseId || 'Firestore Active'}
                    </div>
                  </div>
                </div>
                <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 text-[10px] font-bold shrink-0">
                  {lang === 'ar' ? 'متصل ومؤمّن' : 'Active'}
                </span>
              </div>

              {/* 2. Admin Passcode & Recovery */}
              {(() => {
                const isDefault = readiness
                  ? readiness.isDefaultAdminPasscode
                  : Boolean(vaultStatus?.isDefaultPasscode);
                const isEnvAuthReady = readiness
                  ? readiness.authConfigured !== false
                  : vaultStatus?.authConfigured !== false;
                const isEnvManaged = readiness
                  ? readiness.envManagedPasscode
                  : Boolean(vaultStatus?.envManaged);
                const vaultSecured = isEnvAuthReady && !isDefault;
                return (
                  <div className="p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800 flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5">
                      {vaultSecured ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      )}
                      <div>
                        <div className="font-bold text-zinc-900 dark:text-zinc-100">
                          {lang === 'ar' ? 'حماية خزنة الإدارة (Admin Vault)' : 'Admin Vault Security'}
                        </div>
                        <div className="text-[11px] text-zinc-500 mt-0.5">
                          {!isEnvAuthReady
                            ? lang === 'ar'
                              ? 'يلزم ضبط ADMIN_PASSCODE وADMIN_SESSION_SECRET في بيئة الإنتاج'
                              : 'Set ADMIN_PASSCODE and ADMIN_SESSION_SECRET in production env'
                            : isDefault
                            ? lang === 'ar'
                              ? 'لا تزال تستخدم الرمز التطويري الافتراضي (غير مسموح في الإنتاج)'
                              : 'Using development default passcode (blocked in production)'
                            : isEnvManaged
                            ? lang === 'ar'
                              ? 'كلمة مرور الخادم مُدارة عبر متغيرات البيئة الآمنة'
                              : 'Passcode and signing secret managed via server env'
                            : lang === 'ar'
                            ? 'كلمة مرور مخصصة ومحفوظة بأمان'
                            : 'Custom passcode persisted'}
                          {(readiness?.hasRecoveryPhone ?? vaultStatus?.hasRecoveryPhone)
                            ? lang === 'ar'
                              ? ' · رقم استعادة مسجل'
                              : ' · Recovery phone set'
                            : ''}
                        </div>
                      </div>
                    </div>
                    {isDefault && !isEnvManaged ? (
                      <button
                        type="button"
                        onClick={() => {
                          setPassModalError(null);
                          setChangePassModalOpen(true);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-amber-500 text-zinc-950 text-[11px] font-bold cursor-pointer shrink-0"
                      >
                        {lang === 'ar' ? 'تغيير الآن' : 'Change Now'}
                      </button>
                    ) : vaultSecured ? (
                      <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 text-[10px] font-bold shrink-0">
                        {lang === 'ar' ? 'مؤمّن' : 'Secured'}
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 text-[10px] font-bold shrink-0">
                        {lang === 'ar' ? 'يتطلب إعداد الخادم' : 'Server Env Required'}
                      </span>
                    )}
                  </div>
                );
              })()}

              {/* 3. Live Operating Mode */}
              <div className="p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800 flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold text-zinc-900 dark:text-zinc-100">
                      {lang === 'ar' ? 'وضع التشغيل المباشر' : 'Operating Mode'}
                    </div>
                    <div className="text-[11px] text-zinc-500 mt-0.5">
                      {lang === 'ar'
                        ? 'وضع الإطلاق الحقيقي مفعّل (البيانات من Firestore فقط)'
                        : 'Live production mode active (real Firestore data only)'}
                    </div>
                  </div>
                </div>
                <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 text-[10px] font-bold shrink-0">
                  {lang === 'ar' ? 'حقيقي' : 'Live'}
                </span>
              </div>

              {/* 4. Cloud Storage & Persistent Uploads (Cloudinary Images-Only + YouTube) */}
              <div className="p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800 flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold text-zinc-900 dark:text-zinc-100">
                      {lang === 'ar' ? 'تخزين الصور السحابي (Cloudinary) + YouTube' : 'Cloudinary Images & YouTube'}
                    </div>
                    <div className="text-[11px] text-zinc-500 mt-0.5">
                      {lang === 'ar'
                        ? 'رفع الصور موقّع من الخادم عبر Cloudinary فقط، والفيديوهات عبر روابط YouTube المدمجة فقط'
                        : 'Server-signed Cloudinary image uploads & YouTube-only iframe embeds'}
                    </div>
                  </div>
                </div>
                <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 text-[10px] font-bold shrink-0">
                  CDN
                </span>
              </div>

              {/* 5. Web Push VAPID Device Notifications */}
              <div className="p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800 flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  {readiness?.vapidConfigured ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0">
                    <div className="font-bold text-zinc-900 dark:text-zinc-100">
                      {lang === 'ar' ? 'إشعارات الجهاز (Web Push VAPID)' : 'Web Push Device Alerts'}
                    </div>
                    <div className="text-[11px] text-zinc-500 mt-0.5">
                      {readiness?.vapidConfigured
                        ? lang === 'ar'
                          ? `مفاتيح VAPID جاهزة · الأجهزة المسجلة: ${readiness.registeredPushDevices}`
                          : `VAPID active · Registered devices: ${readiness.registeredPushDevices}`
                        : lang === 'ar'
                        ? 'أضف VAPID_PUBLIC_KEY و VAPID_PRIVATE_KEY لإرسال الإشعارات والصفحة مغلقة تماماً'
                        : 'Set VAPID_PUBLIC_KEY & VAPID_PRIVATE_KEY for background Web Push'}
                    </div>
                  </div>
                </div>
                {readiness?.vapidPublicKey && (
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(readiness.vapidPublicKey || '');
                      notifyToast(
                        lang === 'ar' ? 'تم نسخ مفتاح VAPID العام' : 'Copied VAPID public key',
                        'success'
                      );
                    }}
                    className="px-2.5 py-1 rounded-lg border border-zinc-200 dark:border-zinc-700 text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <Copy className="w-3 h-3" />
                    <span>{lang === 'ar' ? 'نسخ' : 'Copy'}</span>
                  </button>
                )}
              </div>

              {/* 6. Firebase Authorized Domain Helper */}
              <div className="p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800 flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  <Globe className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="font-bold text-zinc-900 dark:text-zinc-100">
                      {lang === 'ar' ? 'دومين تسجيل الدخول المعتمد' : 'Firebase Authorized Domain'}
                    </div>
                    <div className="text-[11px] text-zinc-500 font-mono-num truncate mt-0.5">
                      {typeof window !== 'undefined' ? window.location.hostname : 'linsora.app'}
                    </div>
                  </div>
                </div>
                {typeof window !== 'undefined' && (
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(window.location.hostname);
                      notifyToast(
                        lang === 'ar'
                          ? 'تم نسخ الدومين لإضافته في Firebase Auth'
                          : 'Copied domain for Firebase Auth whitelist',
                        'success'
                      );
                    }}
                    className="px-2.5 py-1 rounded-lg border border-zinc-200 dark:border-zinc-700 text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <Copy className="w-3 h-3" />
                    <span>{lang === 'ar' ? 'نسخ الدومين' : 'Copy Host'}</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Account Deletion & Cleanup Audit Log */}
          <div className="border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 rounded-2xl p-5 sm:p-6 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-bold text-zinc-900 dark:text-zinc-50">
                {lang === 'ar'
                  ? `سجل عمليات حذف الحسابات والتنظيف (${deletionJobs.length})`
                  : `Account Deletion & Cleanup Jobs (${deletionJobs.length})`}
              </div>
              <span className="text-[11px] text-zinc-500">
                {lang === 'ar'
                  ? 'يتتبع حذف Firebase Auth + Firestore + أصول Cloudinary مع إعادة المحاولة'
                  : 'Tracks Firebase Auth + Firestore + Cloudinary cleanup & retries'}
              </span>
            </div>
            {deletionJobs.length === 0 ? (
              <p className="text-xs text-zinc-500">
                {lang === 'ar' ? 'لا توجد عمليات حذف مسجلة بعد.' : 'No account deletion jobs recorded yet.'}
              </p>
            ) : (
              <div className="space-y-2 max-h-60 overflow-y-auto text-xs">
                {deletionJobs.slice(0, 20).map((job) => (
                  <div
                    key={`${job.uid}_${job.startedAt}`}
                    className="p-3 rounded-xl border border-zinc-100 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="font-mono-num font-semibold truncate">
                        {job.uid}
                      </div>
                      <div className="text-[11px] text-zinc-500">
                        Auth: {job.failedSteps?.includes('firebase_auth_delete') ? 'ERR' : 'OK'} · Collections: {job.deletedCollections?.length || 0} · Attempts: {job.attempts || 1} · Pending retries: {job.pendingCloudinaryAssets?.length || 0}
                      </div>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                        job.status === 'completed'
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                          : job.status === 'partial_retry_needed'
                          ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                          : 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300'
                      }`}
                    >
                      {job.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 1B. PAYMENT TRANSFER REQUESTS APPROVAL */}
      {tab === 'payments' && (
        <div className="border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-bold text-sm flex items-center gap-2">
                <Wallet className="w-4 h-4 text-amber-600" />
                <span>
                  {lang === 'ar'
                    ? `طلبات التحويل والدفع (${paymentRequests.length})`
                    : `Transfer & Payment Requests (${paymentRequests.length})`}
                </span>
              </h2>
              <p className="text-xs text-zinc-500 mt-0.5">
                {lang === 'ar'
                  ? 'راجع التحويلات الواردة واضغط «قبول الطلب» لتفعيل الباقة للمستخدم تلقائياً.'
                  : 'Verify incoming wallet transfers and click Approve to activate the user plan.'}
              </p>
            </div>
            <button
              onClick={() => void loadAdminData()}
              className="px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{lang === 'ar' ? 'تحديث الطلبات' : 'Refresh'}</span>
            </button>
          </div>

          {paymentRequests.length === 0 ? (
            <div className="p-10 text-center text-xs text-zinc-500">
              {lang === 'ar'
                ? 'لا توجد طلبات تحويل حالياً. ستظهر هنا فور قيام أي مشترك باختيار باقة وإرسال طلب تحويل.'
                : 'No payment transfer requests yet.'}
            </div>
          ) : (
            <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {paymentRequests.map((req) => (
                <div
                  key={req.id}
                  className="p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4 text-xs"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-sm text-zinc-900 dark:text-zinc-50">
                        {req.userName}
                      </span>
                      <span className="font-mono-num text-zinc-500">{req.userEmail}</span>
                      <span
                        className={`px-2 py-0.5 rounded font-semibold ${
                          req.status === 'approved'
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                            : req.status === 'rejected'
                            ? 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300'
                            : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                        }`}
                      >
                        {req.status === 'approved'
                          ? lang === 'ar'
                            ? 'مقبول ومفعل'
                            : 'Approved'
                          : req.status === 'rejected'
                          ? lang === 'ar'
                            ? 'مرفوض'
                            : 'Rejected'
                          : lang === 'ar'
                          ? 'بانتظار القبول'
                          : 'Pending'}
                      </span>
                    </div>
                    <div className="text-zinc-700 dark:text-zinc-300 flex flex-wrap items-center gap-2">
                      <span className="font-semibold">
                        {lang === 'ar' ? req.packageNameAr : req.packageNameEn}
                      </span>{' '}
                      ·{' '}
                      <span className="font-mono-num font-bold text-amber-700 dark:text-amber-400">
                        {req.amount} {req.currency}
                      </span>
                      {req.promoCode && (
                        <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 text-[10px] font-mono-num font-bold">
                          {req.promoCode} (-{req.discountAmount || 0} {req.currency})
                        </span>
                      )}
                    </div>
                    <div className="text-zinc-500 flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span>
                        {lang === 'ar' ? 'الوسيلة:' : 'Method:'}{' '}
                        <strong className="text-zinc-800 dark:text-zinc-200">
                          {req.paymentMethodLabel}
                        </strong>{' '}
                        (<span className="font-mono-num">{req.walletAccount}</span>)
                      </span>
                      <span>
                        {lang === 'ar' ? 'مرجع التحويل/المرسل:' : 'Sender/Ref:'}{' '}
                        <strong className="font-mono-num text-zinc-800 dark:text-zinc-200">
                          {req.senderPhoneOrRef}
                        </strong>
                      </span>
                      <span className="font-mono-num">
                        {req.createdAt.slice(0, 16).replace('T', ' ')}
                      </span>
                    </div>
                    {req.notes && (
                      <div className="text-zinc-500">
                        {lang === 'ar' ? 'ملاحظات:' : 'Notes:'} {req.notes}
                      </div>
                    )}
                  </div>

                  {req.status === 'pending' && (
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={reviewingRequestId === req.id}
                        onClick={() => void handleReviewPaymentRequest(req, 'approved')}
                        className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>
                          {reviewingRequestId === req.id
                            ? '...'
                            : lang === 'ar'
                            ? 'قبول الطلب'
                            : 'Approve Request'}
                        </span>
                      </button>
                      <button
                        type="button"
                        disabled={reviewingRequestId === req.id}
                        onClick={() => void handleReviewPaymentRequest(req, 'rejected')}
                        className="px-3.5 py-2 rounded-lg border border-red-200 dark:border-red-900 text-red-700 dark:text-red-400 font-semibold hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer disabled:opacity-50"
                      >
                        {lang === 'ar' ? 'رفض' : 'Reject'}
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 1C. PROMO & DISCOUNT CODES MANAGER */}
      {tab === 'promos' && (
        <div className="space-y-6">
          <form
            onSubmit={handleSavePromo}
            className="border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 rounded-2xl p-6 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold flex items-center gap-2">
                <Tag className="w-4 h-4 text-amber-600" />
                <span>
                  {editingPromoId
                    ? lang === 'ar'
                      ? 'تعديل كود الخصم'
                      : 'Edit Promo Code'
                    : lang === 'ar'
                    ? 'إنشاء كود خصم جديد للباقات أو الجلسات'
                    : 'Create Promo / Discount Code'}
                </span>
              </h2>
              {editingPromoId && (
                <button
                  type="button"
                  onClick={resetPromoForm}
                  className="px-3 py-1 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs cursor-pointer"
                >
                  {lang === 'ar' ? 'إلغاء التعديل' : 'Cancel Edit'}
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">
                  {lang === 'ar' ? 'الكود (بالإنجليزية)' : 'Promo Code'}
                </label>
                <input
                  type="text"
                  required
                  dir="ltr"
                  value={promoCodeVal}
                  onChange={(e) => setPromoCodeVal(e.target.value.toUpperCase())}
                  placeholder="LINSORA25"
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent font-mono-num uppercase"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">
                  {lang === 'ar' ? 'العنوان بالعربية' : 'Title (AR)'}
                </label>
                <input
                  type="text"
                  required
                  value={promoTitleAr}
                  onChange={(e) => setPromoTitleAr(e.target.value)}
                  placeholder="خصم افتتاح المنصة"
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">
                  {lang === 'ar' ? 'العنوان بالإنجليزية' : 'Title (EN)'}
                </label>
                <input
                  type="text"
                  required
                  value={promoTitleEn}
                  onChange={(e) => setPromoTitleEn(e.target.value)}
                  placeholder="Launch Special"
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">
                  {lang === 'ar' ? 'ينطبق على' : 'Applies To'}
                </label>
                <select
                  value={promoAppliesTo}
                  onChange={(e) => setPromoAppliesTo(e.target.value as PromoAppliesTo)}
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                >
                  <option value="both">{lang === 'ar' ? 'الباقات والجلسات معاً' : 'Packages & Bookings'}</option>
                  <option value="packages">{lang === 'ar' ? 'اشتراكات الباقات فقط' : 'Packages Only'}</option>
                  <option value="bookings">{lang === 'ar' ? 'حجوزات الجلسات فقط' : 'Session Bookings Only'}</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">
                  {lang === 'ar' ? 'نوع الخصم' : 'Discount Type'}
                </label>
                <select
                  value={promoDiscountType}
                  onChange={(e) => setPromoDiscountType(e.target.value as PromoDiscountType)}
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                >
                  <option value="percent">{lang === 'ar' ? 'نسبة مئوية (%)' : 'Percentage (%)'}</option>
                  <option value="fixed">{lang === 'ar' ? 'مبلغ ثابت (EGP)' : 'Fixed Amount (EGP)'}</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">
                  {lang === 'ar' ? 'قيمة الخصم' : 'Discount Value'}
                </label>
                <input
                  type="number"
                  min="1"
                  required
                  value={promoDiscountValue}
                  onChange={(e) => setPromoDiscountValue(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent font-mono-num"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">
                  {lang === 'ar' ? 'أقصى خصم (اختياري EGP)' : 'Max Discount Cap (Opt.)'}
                </label>
                <input
                  type="number"
                  min="0"
                  value={promoMaxDiscount}
                  onChange={(e) => setPromoMaxDiscount(e.target.value)}
                  placeholder="300"
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent font-mono-num"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">
                  {lang === 'ar' ? 'الحد الأدنى للطلب (اختياري)' : 'Min Order Amount (Opt.)'}
                </label>
                <input
                  type="number"
                  min="0"
                  value={promoMinOrder}
                  onChange={(e) => setPromoMinOrder(e.target.value)}
                  placeholder="200"
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent font-mono-num"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">
                  {lang === 'ar' ? 'عدد مرات الاستخدام (0 = مفتوح)' : 'Max Uses (0 = Unlimited)'}
                </label>
                <input
                  type="number"
                  min="0"
                  value={promoMaxUses}
                  onChange={(e) => setPromoMaxUses(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent font-mono-num"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">
                  {lang === 'ar' ? 'تاريخ الانتهاء (اختياري)' : 'Expires At (Optional)'}
                </label>
                <input
                  type="date"
                  value={promoExpiresAt}
                  onChange={(e) => setPromoExpiresAt(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent font-mono-num"
                />
              </div>
              <label className="flex items-center gap-2 pt-5 cursor-pointer font-semibold">
                <input
                  type="checkbox"
                  checked={promoIsActive}
                  onChange={(e) => setPromoIsActive(e.target.checked)}
                />
                <span>{lang === 'ar' ? 'مفعّل للاستخدام الآن' : 'Active'}</span>
              </label>
            </div>

            <button
              type="submit"
              disabled={savingPromo}
              className="px-5 py-2.5 rounded-xl bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>
                {savingPromo
                  ? '...'
                  : editingPromoId
                  ? lang === 'ar'
                    ? 'حفظ التعديلات'
                    : 'Update Promo'
                  : lang === 'ar'
                  ? 'حفظ وإصدار الكود'
                  : 'Create Promo Code'}
              </span>
            </button>
          </form>

          <div className="border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 rounded-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
              <h3 className="text-sm font-bold">
                {lang === 'ar'
                  ? `أكواد الخصم المسجلة (${promoCodes.length})`
                  : `Configured Promo Codes (${promoCodes.length})`}
              </h3>
            </div>
            {promoCodes.length === 0 ? (
              <div className="p-10 text-center text-xs text-zinc-500">
                {lang === 'ar'
                  ? 'لا توجد أكواد خصم بعد. أنشئ أول كود خصم من النموذج بالأعلى.'
                  : 'No promo codes created yet.'}
              </div>
            ) : (
              <div className="divide-y divide-zinc-100 dark:divide-zinc-800 text-xs">
                {promoCodes.map((p) => (
                  <div
                    key={p.id}
                    className="p-4 flex flex-wrap items-center justify-between gap-4"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-2.5 py-0.5 rounded-md bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 font-mono-num font-bold">
                          {p.code}
                        </span>
                        <span className="font-bold text-zinc-900 dark:text-zinc-100">
                          {lang === 'ar' ? p.titleAr : p.titleEn}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded font-semibold ${
                            p.isActive
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                              : 'bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-400'
                          }`}
                        >
                          {p.isActive
                            ? lang === 'ar'
                              ? 'مفعّل'
                              : 'Active'
                            : lang === 'ar'
                            ? 'متوقف'
                            : 'Paused'}
                        </span>
                      </div>
                      <div className="text-zinc-500 font-mono-num flex flex-wrap gap-x-3 gap-y-1">
                        <span>
                          {p.discountType === 'percent'
                            ? `${p.discountValue}% OFF`
                            : `${p.discountValue} EGP OFF`}
                        </span>
                        <span>·</span>
                        <span>
                          {p.appliesTo === 'both'
                            ? lang === 'ar'
                              ? 'الباقات والجلسات'
                              : 'Both'
                            : p.appliesTo === 'packages'
                            ? lang === 'ar'
                              ? 'الباقات فقط'
                              : 'Packages'
                            : lang === 'ar'
                            ? 'الجلسات فقط'
                            : 'Bookings'}
                        </span>
                        <span>·</span>
                        <span>
                          {lang === 'ar' ? 'الاستخدام:' : 'Uses:'} {p.usedCount} /{' '}
                          {p.maxUses === 0 ? '∞' : p.maxUses}
                        </span>
                        {p.expiresAt && (
                          <>
                            <span>·</span>
                            <span>
                              {lang === 'ar' ? 'ينتهي:' : 'Exp:'} {p.expiresAt.slice(0, 10)}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleTogglePromoActive(p)}
                        className="px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 font-semibold cursor-pointer"
                      >
                        {p.isActive
                          ? lang === 'ar'
                            ? 'إيقاف'
                            : 'Disable'
                          : lang === 'ar'
                          ? 'تفعيل'
                          : 'Enable'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingPromoId(p.id);
                          setPromoCodeVal(p.code);
                          setPromoTitleAr(p.titleAr);
                          setPromoTitleEn(p.titleEn);
                          setPromoAppliesTo(p.appliesTo);
                          setPromoDiscountType(p.discountType);
                          setPromoDiscountValue(String(p.discountValue));
                          setPromoMaxDiscount(
                            p.maxDiscountAmount ? String(p.maxDiscountAmount) : ''
                          );
                          setPromoMinOrder(p.minOrderAmount ? String(p.minOrderAmount) : '');
                          setPromoMaxUses(String(p.maxUses));
                          setPromoExpiresAt(p.expiresAt ? p.expiresAt.slice(0, 10) : '');
                          setPromoIsActive(p.isActive);
                        }}
                        className="px-3 py-1.5 rounded-lg border border-amber-300 text-amber-700 dark:text-amber-400 font-semibold cursor-pointer"
                      >
                        {lang === 'ar' ? 'تعديل' : 'Edit'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeletePromo(p)}
                        className="p-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 cursor-pointer"
                        aria-label="Delete promo"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 2. DYNAMIC PACKAGES & FEATURES MATRIX */}
      {tab === 'packages' && (
        <div className="space-y-8">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold flex items-center gap-2">
              <PackageIcon className="w-4 h-4" />
              <span>{t(lang, 'adminPackages')}</span>
            </h2>
            <button
              onClick={startNewPackage}
              className="px-4 py-2 rounded-lg bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{lang === 'ar' ? 'باقة جديدة' : 'New Package'}</span>
            </button>
          </div>

          {/* Packages List */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {packages.map((pkg) => (
              <div
                key={pkg.id}
                className="border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 rounded-2xl p-5 space-y-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-xs text-zinc-500 font-mono-num">
                      #{pkg.homeOrder} · {pkg.id} · {pkg.isActive ? 'ACTIVE' : 'PAUSED'}
                    </div>
                    <h3 className="text-lg font-bold">
                      {pkg.nameAr} / {pkg.nameEn}
                    </h3>
                    <p className="text-xs text-zinc-500 mt-0.5">
                      {lang === 'ar' ? pkg.descriptionAr : pkg.descriptionEn}
                    </p>
                  </div>
                  <div className="text-end font-mono-num">
                    <div className="text-lg font-bold">
                      {pkg.discountPrice ?? pkg.price} {pkg.currency}
                    </div>
                    <div className="text-[11px] text-zinc-500">{pkg.durationDays}d</div>
                  </div>
                </div>

                {/* Dynamic Feature Toggles right on package card */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-3 border-t border-zinc-100 dark:border-zinc-800">
                  {featureDefinitions.map((fd) => {
                    const checked = Boolean(pkg.features?.[fd.key]);
                    return (
                      <label
                        key={fd.key}
                        className="flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {
                            const updated: SubscriptionPackage = {
                              ...pkg,
                              features: { ...pkg.features, [fd.key]: !checked },
                            };
                            void savePackage(updated, adminActor);
                          }}
                        />
                        <span>{lang === 'ar' ? fd.labelAr : fd.labelEn}</span>
                      </label>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-zinc-100 dark:border-zinc-800 text-xs">
                  <div className="font-mono-num text-zinc-500 flex flex-wrap items-center gap-x-2 gap-y-1">
                    <BidiText>
                      {lang === 'ar' ? 'صور' : 'Photos'}: {pkg.limits.maxPhotos}
                    </BidiText>
                    <span>·</span>
                    <BidiText>
                      {lang === 'ar' ? 'يوتيوب' : 'YouTube'}: {pkg.limits.maxVideos}
                    </BidiText>
                    <span>·</span>
                    <BidiText>
                      {lang === 'ar' ? 'منشورات' : 'Posts'}: {pkg.limits.maxPosts}
                    </BidiText>
                    <span>·</span>
                    <BidiText>
                      {pkg.limits.maxStorageMb >= 1024
                        ? `${Number((pkg.limits.maxStorageMb / 1024).toFixed(1))} GB`
                        : `${pkg.limits.maxStorageMb} MB`}
                    </BidiText>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => openPackageEditor(pkg)}
                      className="px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 font-semibold cursor-pointer"
                    >
                      {lang === 'ar' ? 'تعديل' : 'Edit'}
                    </button>
                    <button
                      onClick={async () => {
                        await deletePackageById(pkg.id, adminActor);
                        notifyToast(lang === 'ar' ? 'تم حذف الباقة' : 'Package deleted', 'info');
                      }}
                      className="p-1.5 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Dynamic Feature Definitions Manager */}
          <div className="border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 rounded-2xl p-5 space-y-4">
            <h3 className="text-sm font-bold flex items-center gap-2">
              <Sliders className="w-4 h-4" />
              <span>
                {lang === 'ar'
                  ? 'إدارة الصلاحيات والميزات المستقلة (Feature Definitions)'
                  : 'Independent Features & Permissions Registry'}
              </span>
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {featureDefinitions.map((fd) => (
                <div
                  key={fd.key}
                  className="p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold truncate">
                      {lang === 'ar' ? fd.labelAr : fd.labelEn}
                    </div>
                    <div className="text-[10px] font-mono-num text-zinc-500">{fd.key}</div>
                  </div>
                  <button
                    onClick={() =>
                      void saveFeatureDefinition(
                        { ...fd, isEnabledGlobally: !fd.isEnabledGlobally },
                        adminActor
                      )
                    }
                    className={`px-2.5 py-1 rounded text-[11px] font-semibold cursor-pointer ${
                      fd.isEnabledGlobally
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                        : 'bg-zinc-200 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400'
                    }`}
                  >
                    {fd.isEnabledGlobally ? 'ON' : 'OFF'}
                  </button>
                </div>
              ))}
            </div>

            <form
              onSubmit={handleAddFeature}
              className="grid grid-cols-1 sm:grid-cols-5 gap-2 pt-3 border-t border-zinc-100 dark:border-zinc-800"
            >
              <input
                type="text"
                dir="ltr"
                required
                value={newFeatKey}
                onChange={(e) => setNewFeatKey(e.target.value)}
                placeholder="feature_key"
                className="px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs font-mono-num"
              />
              <input
                type="text"
                required
                value={newFeatAr}
                onChange={(e) => setNewFeatAr(e.target.value)}
                placeholder="الاسم بالعربية"
                className="px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs"
              />
              <input
                type="text"
                required
                value={newFeatEn}
                onChange={(e) => setNewFeatEn(e.target.value)}
                placeholder="English Label"
                className="px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs"
              />
              <select
                value={newFeatCat}
                onChange={(e) => setNewFeatCat(e.target.value as FeatureCategory)}
                className="px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs"
              >
                <option value="media">media</option>
                <option value="visibility">visibility</option>
                <option value="contact">contact</option>
                <option value="social">social</option>
              </select>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-semibold cursor-pointer"
              >
                {lang === 'ar' ? 'إضافة ميزة' : 'Add Feature'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* 3. BATCHES & SUBSCRIPTIONS */}
      {tab === 'batches' && (
        <div className="space-y-8">
          <form
            onSubmit={handleCreateBatch}
            className="border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 rounded-2xl p-6 space-y-4"
          >
            <h2 className="text-base font-bold flex items-center gap-2">
              <Layers className="w-4 h-4" />
              <span>{lang === 'ar' ? 'إنشاء دفعة اشتراك جديدة' : 'Create New Subscription Batch'}</span>
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs mb-1">{lang === 'ar' ? 'الباقة' : 'Package'}</label>
                <select
                  value={batchPkgId}
                  onChange={(e) => setBatchPkgId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs"
                >
                  {packages.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.nameAr} ({p.nameEn})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs mb-1">{lang === 'ar' ? 'عنوان الدفعة (AR)' : 'Title (AR)'}</label>
                <input
                  type="text"
                  value={batchTitleAr}
                  onChange={(e) => setBatchTitleAr(e.target.value)}
                  placeholder="دفعة ديسمبر - 24 ساعة"
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs"
                />
              </div>
              <div>
                <label className="block text-xs mb-1">{lang === 'ar' ? 'عنوان الدفعة (EN)' : 'Title (EN)'}</label>
                <input
                  type="text"
                  value={batchTitleEn}
                  onChange={(e) => setBatchTitleEn(e.target.value)}
                  placeholder="December Batch - 24h"
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs"
                />
              </div>
              <div>
                <label className="block text-xs mb-1">{lang === 'ar' ? 'موعد فتح التسجيل' : 'Reg Opens At'}</label>
                <input
                  type="datetime-local"
                  value={batchOpenDate}
                  onChange={(e) => setBatchOpenDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs mb-1">{lang === 'ar' ? 'مدة نافذة التسجيل (ساعات)' : 'Reg Window (Hours)'}</label>
                <input
                  type="number"
                  min="1"
                  value={batchRegHours}
                  onChange={(e) => setBatchRegHours(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs mb-1">{lang === 'ar' ? 'تاريخ بداية الاستفادة' : 'Benefit Starts At'}</label>
                <input
                  type="date"
                  value={batchBenefitStart}
                  onChange={(e) => setBatchBenefitStart(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs mb-1">{lang === 'ar' ? 'مدة الاستفادة (أيام)' : 'Benefit Days'}</label>
                <input
                  type="number"
                  min="1"
                  value={batchBenefitDays}
                  onChange={(e) => setBatchBenefitDays(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs mb-1">{lang === 'ar' ? 'الحد الأقصى للمشتركين' : 'Max Subscribers'}</label>
                <input
                  type="number"
                  min="1"
                  value={batchMaxSubs}
                  onChange={(e) => setBatchMaxSubs(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs mb-1">{lang === 'ar' ? 'سعر خاص للدفعة (اختياري)' : 'Price Override (optional)'}</label>
                <input
                  type="number"
                  min="0"
                  value={batchPriceOverride}
                  onChange={(e) => setBatchPriceOverride(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs font-mono-num"
                />
              </div>
            </div>
            <button
              type="submit"
              className="px-5 py-2.5 rounded-lg bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 text-xs font-semibold cursor-pointer"
            >
              {lang === 'ar' ? 'إطلاق الدفعة' : 'Create Batch'}
            </button>
          </form>

          {/* Batches Table */}
          <div className="border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 rounded-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
              <span className="font-bold text-sm">{lang === 'ar' ? 'سجل الدفعات' : 'Batch Registry'}</span>
              <button
                onClick={() => void handleExpireEndedSubscriptions()}
                className="px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-semibold cursor-pointer"
              >
                {lang === 'ar' ? 'فحص وإنهاء الاشتراكات المنتهية' : 'Process Expired Subs'}
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-start">
                <thead className="bg-zinc-50 dark:bg-zinc-950 text-zinc-500">
                  <tr>
                    <th className="p-3 text-start">{lang === 'ar' ? 'الدفعة' : 'Batch'}</th>
                    <th className="p-3 text-start">{lang === 'ar' ? 'الباقة' : 'Package'}</th>
                    <th className="p-3 text-start">{lang === 'ar' ? 'نافذة التسجيل' : 'Reg Window'}</th>
                    <th className="p-3 text-start">{lang === 'ar' ? 'فترة الاستفادة' : 'Benefit Window'}</th>
                    <th className="p-3 text-start">{lang === 'ar' ? 'المشتركون' : 'Subs'}</th>
                    <th className="p-3 text-start">{lang === 'ar' ? 'الحالة' : 'Status'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800 font-mono-num">
                  {batches.map((b) => (
                    <tr key={b.id}>
                      <td className="p-3 font-sans font-semibold">
                        {lang === 'ar' ? b.titleAr : b.titleEn}
                      </td>
                      <td className="p-3 font-sans">{b.packageNameEn}</td>
                      <td className="p-3">
                        {b.registrationOpensAt.slice(0, 10)} → {b.registrationClosesAt.slice(0, 10)}
                      </td>
                      <td className="p-3">
                        {b.benefitStartsAt.slice(0, 10)} → {b.benefitEndsAt.slice(0, 10)}
                      </td>
                      <td className="p-3">
                        {b.subscribersCount || 0} / {b.maxSubscribers || 50}
                      </td>
                      <td className="p-3">
                        <select
                          value={b.status}
                          onChange={(e) =>
                            void saveBatch(
                              { ...b, status: e.target.value as SubscriptionBatch['status'] },
                              adminActor
                            )
                          }
                          className="px-2 py-1 rounded border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs"
                        >
                          <option value="upcoming">upcoming</option>
                          <option value="open">open</option>
                          <option value="active">active</option>
                          <option value="expired">expired</option>
                          <option value="cancelled">cancelled</option>
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 4. HOME LAYOUT, SECURITY & WALLETS */}
      {tab === 'home' && (
        <div className="space-y-6">
          {/* Home Photographers Showcase Control (Below #1 Spotlight) */}
          <div className="border-2 border-amber-300/80 dark:border-amber-800/70 bg-white dark:bg-zinc-900 rounded-2xl p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-amber-600" />
                <h2 className="text-base font-bold">
                  {lang === 'ar'
                    ? 'إعدادات المصورين الظاهرين في الصفحة الرئيسية (تحت المركز الأول)'
                    : 'Home Showcase Photographers (Below #1)'}
                </h2>
              </div>
              <span className="text-xs font-mono-num text-amber-700 dark:text-amber-400 font-semibold">
                {(() => {
                  const qualified = photographers.filter(
                    (ph) => ph.isActive && homeShowcasePackageIdsForm.includes(ph.currentPackageId)
                  ).length;
                  const shown = Math.min(qualified, Math.max(0, homeShowcaseLimitForm || 0));
                  return lang === 'ar'
                    ? `سيظهر ${shown} من أصل ${qualified} مشترك`
                    : `Showing ${shown} of ${qualified} subscribers`;
                })()}
              </span>
            </div>

            <p className="text-xs text-zinc-500">
              {lang === 'ar'
                ? 'حدد الباقة أو الباقات التي يظهر مشتركوها أسفل المركز الأول (#1) في الصفحة الرئيسية، وحدد عدد الأشخاص المطلوب عرضهم.'
                : 'Select which package(s) subscribers appear below the #1 spotlight on the Home page, and set how many photographers to display.'}
            </p>

            {/* Package selector */}
            <div className="space-y-2">
              <label className="block text-xs font-bold text-zinc-800 dark:text-zinc-200">
                {lang === 'ar'
                  ? '1. اختر الباقة / الباقات التي يظهر مشتركوها في الرئيسية:'
                  : '1. Select package(s) to display on Home:'}
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {[...packages]
                  .sort((a, b) => a.homeOrder - b.homeOrder)
                  .map((p) => {
                    const checked = homeShowcasePackageIdsForm.includes(p.id);
                    const subCount = photographers.filter(
                      (ph) => ph.isActive && ph.currentPackageId === p.id
                    ).length;
                    return (
                      <label
                        key={p.id}
                        className={`p-3.5 rounded-xl border cursor-pointer transition-colors flex items-start gap-2.5 ${
                          checked
                            ? 'border-amber-500 bg-amber-50/70 dark:bg-amber-950/30'
                            : 'border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setHomeShowcasePackageIdsForm((prev) =>
                              prev.includes(p.id)
                                ? prev.filter((id) => id !== p.id)
                                : [...prev, p.id]
                            )
                          }
                          className="mt-0.5 accent-amber-600"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-bold text-zinc-900 dark:text-zinc-100 truncate">
                            {lang === 'ar' ? p.nameAr : p.nameEn}
                          </div>
                          <div className="text-[11px] text-zinc-500 font-mono-num mt-0.5">
                            {p.discountPrice ?? p.price} {p.currency} · {subCount}{' '}
                            {lang === 'ar' ? 'مشترك نشط' : 'active'}
                          </div>
                        </div>
                      </label>
                    );
                  })}
              </div>
            </div>

            {/* Count selector */}
            <div className="flex flex-wrap items-end gap-4">
              <div>
                <label className="block text-xs font-bold text-zinc-800 dark:text-zinc-200 mb-1.5">
                  {lang === 'ar'
                    ? '2. عدد الأشخاص الذين يظهرون في الصفحة الرئيسية:'
                    : '2. Number of photographers shown on Home:'}
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="number"
                    min={0}
                    max={100}
                    dir="ltr"
                    value={homeShowcaseLimitForm}
                    onChange={(e) =>
                      setHomeShowcaseLimitForm(
                        Math.min(100, Math.max(0, Math.floor(Number(e.target.value) || 0)))
                      )
                    }
                    className="w-24 px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-sm font-bold font-mono-num"
                  />
                  {[3, 6, 9, 12].map((presetCount) => (
                    <button
                      key={presetCount}
                      type="button"
                      onClick={() => setHomeShowcaseLimitForm(presetCount)}
                      className={`px-3 py-2 rounded-lg text-xs font-mono-num font-semibold border cursor-pointer ${
                        homeShowcaseLimitForm === presetCount
                          ? 'border-amber-500 bg-amber-500 text-zinc-950'
                          : 'border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300'
                      }`}
                    >
                      {presetCount}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                disabled={savingSettings}
                onClick={() => void handleSavePlatformSettings()}
                className="px-5 py-2.5 rounded-lg bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 text-xs font-bold cursor-pointer"
              >
                {savingSettings
                  ? '...'
                  : lang === 'ar'
                  ? 'حفظ إعدادات الظهور في الرئيسية'
                  : 'Save Home Showcase Settings'}
              </button>
            </div>
          </div>

          {/* Discover Professional Photographers ("اكتشف المصورين المحترفين") Admin Control */}
          <div className="border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 rounded-2xl p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sliders className="w-4 h-4 text-amber-600" />
                <h2 className="text-base font-bold">
                  {lang === 'ar'
                    ? 'إعدادات صفحة "اكتشف المصورين المحترفين" والفلاتر'
                    : 'Discover Photographers Page & Filters Control'}
                </h2>
              </div>
              <span className="text-[11px] text-zinc-500">
                {lang === 'ar'
                  ? 'تحكم كامل بالباقات الظاهرة والفلاتر المتاحة والترتيب الافتراضي'
                  : 'Control allowed packages, visible filters, and default sorting'}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">
                  {lang === 'ar' ? 'عنوان الصفحة (AR)' : 'Page Title (AR)'}
                </label>
                <input
                  type="text"
                  value={searchConfigForm.titleAr}
                  onChange={(e) =>
                    setSearchConfigForm((prev) => ({ ...prev, titleAr: e.target.value }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">
                  {lang === 'ar' ? 'عنوان الصفحة (EN)' : 'Page Title (EN)'}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={searchConfigForm.titleEn}
                  onChange={(e) =>
                    setSearchConfigForm((prev) => ({ ...prev, titleEn: e.target.value }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">
                  {lang === 'ar' ? 'الحد الأقصى للنتائج' : 'Max Results'}
                </label>
                <input
                  type="number"
                  min={1}
                  max={200}
                  dir="ltr"
                  value={searchConfigForm.maxResults}
                  onChange={(e) =>
                    setSearchConfigForm((prev) => ({
                      ...prev,
                      maxResults: Math.min(200, Math.max(1, Number(e.target.value) || 60)),
                    }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs font-mono-num"
                />
              </div>
            </div>

            {/* Allowed Packages on Discover Page */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-bold text-zinc-800 dark:text-zinc-200">
                  {lang === 'ar'
                    ? 'الباقات الظاهرة في "اكتشف المصورين" (اتركها غير محددة لإظهار الكل):'
                    : 'Packages shown on Discover (leave all unchecked to show all):'}
                </label>
                {searchConfigForm.allowedPackageIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setSearchConfigForm((prev) => ({ ...prev, allowedPackageIds: [] }))
                    }
                    className="text-[11px] text-amber-700 dark:text-amber-400 hover:underline cursor-pointer"
                  >
                    {lang === 'ar' ? 'إظهار الكل' : 'Show All'}
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {[...packages]
                  .sort((a, b) => a.homeOrder - b.homeOrder)
                  .map((p) => {
                    const checked = searchConfigForm.allowedPackageIds.includes(p.id);
                    return (
                      <label
                        key={p.id}
                        className={`p-2.5 rounded-xl border text-xs flex items-center gap-2 cursor-pointer ${
                          checked
                            ? 'border-amber-500 bg-amber-50/60 dark:bg-amber-950/30 font-semibold'
                            : 'border-zinc-200 dark:border-zinc-800'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setSearchConfigForm((prev) => ({
                              ...prev,
                              allowedPackageIds: prev.allowedPackageIds.includes(p.id)
                                ? prev.allowedPackageIds.filter((id) => id !== p.id)
                                : [...prev.allowedPackageIds, p.id],
                            }))
                          }
                          className="accent-amber-600"
                        />
                        <span className="truncate">{lang === 'ar' ? p.nameAr : p.nameEn}</span>
                      </label>
                    );
                  })}
              </div>
            </div>

            {/* Active Filter Toggles */}
            <div className="space-y-2">
              <label className="block text-xs font-bold text-zinc-800 dark:text-zinc-200">
                {lang === 'ar' ? 'الفلاتر وأزرار الترتيب المفعلة للزوار:' : 'Visible Filters & Sort Controls:'}
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5 text-xs">
                {(
                  [
                    ['showSearchInput', lang === 'ar' ? 'مربع البحث النصي' : 'Search Input'],
                    ['showSpecialtyFilter', lang === 'ar' ? 'فلتر التخصص' : 'Specialty Filter'],
                    ['showCityFilter', lang === 'ar' ? 'فلتر المدينة' : 'City Filter'],
                    ['showPriceFilter', lang === 'ar' ? 'فلتر السعر (من/إلى)' : 'Price Min/Max'],
                    ['showRatingSort', lang === 'ar' ? 'الترتيب بالتقييم' : 'Rating Sort'],
                    ['showFollowersSort', lang === 'ar' ? 'الترتيب بالمتابعين' : 'Followers Sort'],
                    ['showLocationSort', lang === 'ar' ? 'تحديد الموقع (الأقرب)' : 'Location Sort'],
                  ] as const
                ).map(([key, label]) => (
                  <label
                    key={key}
                    className="flex items-center gap-2 p-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(searchConfigForm[key])}
                      onChange={(e) =>
                        setSearchConfigForm((prev) => ({ ...prev, [key]: e.target.checked }))
                      }
                      className="accent-amber-600"
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
            </div>

            {/* Allowed Specialties & Cities */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-zinc-800 dark:text-zinc-200">
                    {lang === 'ar'
                      ? 'التخصصات المتاحة بالفلتر (فارغ = الكل):'
                      : 'Allowed Specialties (empty = all):'}
                  </label>
                  {searchConfigForm.allowedSpecialties.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setSearchConfigForm((prev) => ({ ...prev, allowedSpecialties: [] }))
                      }
                      className="text-[11px] text-amber-700 dark:text-amber-400 hover:underline cursor-pointer"
                    >
                      {lang === 'ar' ? 'إظهار الكل' : 'All'}
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {SPECIALTIES.map((s) => {
                    const active = searchConfigForm.allowedSpecialties.includes(s.ar);
                    return (
                      <button
                        key={s.ar}
                        type="button"
                        onClick={() =>
                          setSearchConfigForm((prev) => ({
                            ...prev,
                            allowedSpecialties: active
                              ? prev.allowedSpecialties.filter((x) => x !== s.ar)
                              : [...prev.allowedSpecialties, s.ar],
                          }))
                        }
                        className={`px-2.5 py-1 rounded-lg border text-[11px] cursor-pointer ${
                          active
                            ? 'border-amber-500 bg-amber-500 text-zinc-950 font-semibold'
                            : 'border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300'
                        }`}
                      >
                        {lang === 'ar' ? s.ar : s.en}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-zinc-800 dark:text-zinc-200">
                    {lang === 'ar'
                      ? 'المدن المتاحة بالفلتر (فارغ = الكل):'
                      : 'Allowed Cities (empty = all):'}
                  </label>
                  {searchConfigForm.allowedCities.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setSearchConfigForm((prev) => ({ ...prev, allowedCities: [] }))
                      }
                      className="text-[11px] text-amber-700 dark:text-amber-400 hover:underline cursor-pointer"
                    >
                      {lang === 'ar' ? 'إظهار الكل' : 'All'}
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {CITIES.map((c) => {
                    const active = searchConfigForm.allowedCities.includes(c.ar);
                    return (
                      <button
                        key={c.ar}
                        type="button"
                        onClick={() =>
                          setSearchConfigForm((prev) => ({
                            ...prev,
                            allowedCities: active
                              ? prev.allowedCities.filter((x) => x !== c.ar)
                              : [...prev.allowedCities, c.ar],
                          }))
                        }
                        className={`px-2.5 py-1 rounded-lg border text-[11px] cursor-pointer ${
                          active
                            ? 'border-amber-500 bg-amber-500 text-zinc-950 font-semibold'
                            : 'border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300'
                        }`}
                      >
                        {lang === 'ar' ? c.ar : c.en}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Default Filters & Sort Preset */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 pt-2 border-t border-zinc-100 dark:border-zinc-800">
              <div>
                <label className="block text-xs font-medium mb-1">
                  {lang === 'ar' ? 'الترتيب الافتراضي' : 'Default Sort'}
                </label>
                <select
                  value={searchConfigForm.defaultSort}
                  onChange={(e) =>
                    setSearchConfigForm((prev) => ({
                      ...prev,
                      defaultSort: e.target.value as 'rating' | 'price_asc' | 'followers',
                    }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs"
                >
                  <option value="rating">{lang === 'ar' ? 'الأعلى تقييماً' : 'Highest Rated'}</option>
                  <option value="followers">{lang === 'ar' ? 'الأكثر متابعة' : 'Most Followed'}</option>
                  <option value="price_asc">{lang === 'ar' ? 'الأقل سعراً' : 'Lowest Price'}</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">
                  {lang === 'ar' ? 'التخصص الافتراضي' : 'Default Specialty'}
                </label>
                <select
                  value={searchConfigForm.defaultSpecialty}
                  onChange={(e) =>
                    setSearchConfigForm((prev) => ({ ...prev, defaultSpecialty: e.target.value }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs"
                >
                  <option value="">{lang === 'ar' ? 'الكل' : 'All'}</option>
                  {SPECIALTIES.map((s) => (
                    <option key={s.ar} value={s.ar}>
                      {lang === 'ar' ? s.ar : s.en}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">
                  {lang === 'ar' ? 'المدينة الافتراضية' : 'Default City'}
                </label>
                <select
                  value={searchConfigForm.defaultCity}
                  onChange={(e) =>
                    setSearchConfigForm((prev) => ({ ...prev, defaultCity: e.target.value }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs"
                >
                  <option value="">{lang === 'ar' ? 'الكل' : 'All'}</option>
                  {CITIES.map((c) => (
                    <option key={c.ar} value={c.ar}>
                      {lang === 'ar' ? c.ar : c.en}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">
                  {lang === 'ar' ? 'الحد الأدنى للسعر (افتراضي)' : 'Default Min Price'}
                </label>
                <input
                  type="number"
                  min={0}
                  dir="ltr"
                  value={searchConfigForm.defaultMinPrice}
                  onChange={(e) =>
                    setSearchConfigForm((prev) => ({ ...prev, defaultMinPrice: e.target.value }))
                  }
                  placeholder="0"
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">
                  {lang === 'ar' ? 'الحد الأقصى للسعر (افتراضي)' : 'Default Max Price'}
                </label>
                <input
                  type="number"
                  min={0}
                  dir="ltr"
                  value={searchConfigForm.defaultMaxPrice}
                  onChange={(e) =>
                    setSearchConfigForm((prev) => ({ ...prev, defaultMaxPrice: e.target.value }))
                  }
                  placeholder="∞"
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs font-mono-num"
                />
              </div>
            </div>

            <div>
              <button
                type="button"
                disabled={savingSettings}
                onClick={() => void handleSavePlatformSettings()}
                className="px-5 py-2.5 rounded-lg bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 text-xs font-bold cursor-pointer"
              >
                {savingSettings
                  ? '...'
                  : lang === 'ar'
                  ? 'حفظ إعدادات "اكتشف المصورين"'
                  : 'Save Discover Settings'}
              </button>
            </div>
          </div>

          {/* Admin Security & Recovery Mobile Phone */}
          <form
            onSubmit={handleSaveRecoveryPhone}
            className="border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 rounded-2xl p-6 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Smartphone className="w-4 h-4 text-amber-600" />
                <h2 className="text-base font-bold">
                  {lang === 'ar'
                    ? 'أمان الإدارة ورقم موبايل استعادة الباسوورد'
                    : 'Admin Security & Recovery Mobile Number'}
                </h2>
              </div>
              <button
                type="button"
                disabled={vaultStatus?.envManaged}
                onClick={() => {
                  setPassModalError(null);
                  setChangePassModalOpen(true);
                }}
                className="px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>{lang === 'ar' ? 'تغيير الباسوورد' : 'Change Password'}</span>
              </button>
            </div>
            <p className="text-xs text-zinc-500">
              {vaultStatus?.otpRecoveryAvailable === false
                ? lang === 'ar'
                  ? 'ملاحظة: استعادة كلمة المرور عبر OTP معطّلة في بيئة الإنتاج أو عند إدارة الرمز عبر ADMIN_PASSCODE لعدم ربط بوابة SMS/WhatsApp فعلية.'
                  : 'Note: OTP password recovery is disabled in production or when ADMIN_PASSCODE is env-managed because no live SMS/WhatsApp gateway is connected.'
                : lang === 'ar'
                ? 'عند الضغط على "نسيت الباسوورد" في شاشة قفل الإدارة (بيئة التطوير فقط)، يتم التحقق من هذا الرقم.'
                : 'Used in local development when testing OTP verification codes.'}
            </p>
            <div className="flex flex-wrap items-end gap-3">
              <div className="flex-1 min-w-[240px]">
                <label className="block text-xs font-medium mb-1">
                  {lang === 'ar' ? 'رقم موبايل استعادة الإدارة' : 'Admin Recovery Mobile Number'}
                </label>
                <input
                  type="tel"
                  dir="ltr"
                  value={recoveryPhoneInput}
                  onChange={(e) => setRecoveryPhoneInput(e.target.value)}
                  placeholder="01xxxxxxxxx / +201xxxxxxxxx"
                  className="w-full px-3.5 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs font-mono-num"
                />
              </div>
              <button
                type="submit"
                disabled={savingRecoveryPhone}
                className="px-5 py-2 rounded-lg bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 text-xs font-semibold cursor-pointer"
              >
                {savingRecoveryPhone
                  ? '...'
                  : lang === 'ar'
                  ? 'حفظ رقم الاستعادة'
                  : 'Save Recovery Phone'}
              </button>
            </div>
          </form>

          {/* 6 Egyptian Electronic Wallets & Payment Methods */}
          <div className="border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 rounded-2xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Wallet className="w-4 h-4 text-amber-600" />
                <h2 className="text-base font-bold">
                  {lang === 'ar'
                    ? 'طرق الدفع وأرقام المحافظ الإلكترونية'
                    : 'Electronic Wallets & Payment Methods'}
                </h2>
              </div>
              <span className="text-[11px] text-zinc-500">
                {lang === 'ar'
                  ? 'أي طريقة بدون رقم/حساب تُخفى تلقائياً عند المشتركين'
                  : 'Empty methods are automatically hidden from subscribers'}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {PAYMENT_METHODS.map((pm) => {
                const val = paymentMethodsForm[pm.key] || '';
                const isConfigured = val.trim().length > 0;
                return (
                  <div
                    key={pm.key}
                    className="p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-bold text-zinc-800 dark:text-zinc-100">
                        {lang === 'ar' ? pm.labelAr : pm.labelEn}
                      </label>
                      <span
                        className={`text-[10px] font-semibold px-2 py-0.5 rounded ${
                          isConfigured
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                            : 'bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400'
                        }`}
                      >
                        {isConfigured
                          ? lang === 'ar'
                            ? 'ظاهرة للمشتركين'
                            : 'Visible'
                          : lang === 'ar'
                          ? 'مخفية (فارغة)'
                          : 'Hidden'}
                      </span>
                    </div>
                    <input
                      type="text"
                      dir="ltr"
                      value={val}
                      onChange={(e) =>
                        setPaymentMethodsForm((prev) => ({
                          ...prev,
                          [pm.key]: e.target.value,
                        }))
                      }
                      placeholder={lang === 'ar' ? pm.placeholderAr : pm.placeholderEn}
                      className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs font-mono-num"
                    />
                  </div>
                );
              })}
            </div>

            <div className="pt-1">
              <button
                type="button"
                disabled={savingSettings}
                onClick={() => void handleSavePlatformSettings()}
                className="px-5 py-2 rounded-lg bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 text-xs font-semibold cursor-pointer"
              >
                {savingSettings
                  ? '...'
                  : lang === 'ar'
                  ? 'حفظ أرقام المحافظ والإعدادات'
                  : 'Save Wallets & Settings'}
              </button>
            </div>
          </div>

          <div className="border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 rounded-2xl p-6 space-y-5">
            <div className="flex items-center gap-2">
              <Globe className="w-4 h-4 text-amber-600" />
              <h2 className="text-base font-bold">
                {lang === 'ar'
                  ? 'التحكم الكامل في أقسام الموقع والنصوص الرئيسية'
                  : 'Total Site Sections & Hero Controls'}
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium mb-1">
                  {lang === 'ar' ? 'العنوان الرئيسي للواجهة (AR)' : 'Hero Headline (AR)'}
                </label>
                <input
                  type="text"
                  value={siteControlsForm.heroTitleAr}
                  onChange={(e) =>
                    setSiteControlsForm((prev) => ({ ...prev, heroTitleAr: e.target.value }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">
                  {lang === 'ar' ? 'العنوان الرئيسي للواجهة (EN)' : 'Hero Headline (EN)'}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={siteControlsForm.heroTitleEn}
                  onChange={(e) =>
                    setSiteControlsForm((prev) => ({ ...prev, heroTitleEn: e.target.value }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">
                  {lang === 'ar' ? 'الوصف التعريفي (AR)' : 'Hero Subtitle (AR)'}
                </label>
                <input
                  type="text"
                  value={siteControlsForm.heroLeadAr}
                  onChange={(e) =>
                    setSiteControlsForm((prev) => ({ ...prev, heroLeadAr: e.target.value }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">
                  {lang === 'ar' ? 'الوصف التعريفي (EN)' : 'Hero Subtitle (EN)'}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={siteControlsForm.heroLeadEn}
                  onChange={(e) =>
                    setSiteControlsForm((prev) => ({ ...prev, heroLeadEn: e.target.value }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-4 text-xs">
              {(
                [
                  ['enablePosts', lang === 'ar' ? 'تفعيل قسم المنشورات' : 'Enable Posts'],
                  ['enableVideos', lang === 'ar' ? 'تفعيل قسم الفيديوهات' : 'Enable Videos'],
                  ['enableChat', lang === 'ar' ? 'تفعيل المحادثات' : 'Enable Chat'],
                  ['enableRegistration', lang === 'ar' ? 'فتح التسجيل الجديد' : 'Allow New Signups'],
                ] as const
              ).map(([key, label]) => (
                <label
                  key={key}
                  className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={siteControlsForm[key]}
                    onChange={(e) =>
                      setSiteControlsForm((prev) => ({ ...prev, [key]: e.target.checked }))
                    }
                    className="accent-amber-600"
                  />
                  <span className="font-semibold">{label}</span>
                </label>
              ))}
            </div>

            <div className="border-t border-zinc-100 dark:border-zinc-800 pt-4 space-y-4">
              <h3 className="text-sm font-bold">
                {lang === 'ar' ? 'إعدادات الباقة الافتراضية والتقييمات والإعلان' : 'Fallback Plan, Ratings & Banner'}
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium mb-1">
                    {lang === 'ar'
                      ? 'الباقة الافتراضية عند انتهاء الاشتراك'
                      : 'Fallback Package After Expiry'}
                  </label>
                  <select
                    value={fallbackPkgId}
                    onChange={(e) => setFallbackPkgId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs"
                  >
                    {packages.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.nameAr} ({p.nameEn})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex items-center gap-3 pt-5">
                  <input
                    id="enableRatingsChk"
                    type="checkbox"
                    checked={enableRatings}
                    onChange={(e) => setEnableRatings(e.target.checked)}
                  />
                  <label htmlFor="enableRatingsChk" className="text-xs font-medium cursor-pointer">
                    {lang === 'ar'
                      ? 'تفعيل عرض وتقديم التقييمات للعملاء'
                      : 'Enable Client Ratings & Reviews'}
                  </label>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">
                    {lang === 'ar' ? 'شريط الإعلان (AR)' : 'Announcement Banner (AR)'}
                  </label>
                  <input
                    type="text"
                    value={announcementAr}
                    onChange={(e) => setAnnouncementAr(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">
                    {lang === 'ar' ? 'شريط الإعلان (EN)' : 'Announcement Banner (EN)'}
                  </label>
                  <input
                    type="text"
                    value={announcementEn}
                    onChange={(e) => setAnnouncementEn(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs"
                  />
                </div>
              </div>
            </div>

            <button
              type="button"
              disabled={savingSettings}
              onClick={() => void handleSavePlatformSettings()}
              className="px-5 py-2.5 rounded-lg bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 text-xs font-semibold cursor-pointer"
            >
              {savingSettings ? '...' : lang === 'ar' ? 'حفظ إعدادات الموقع الكاملة' : 'Save Site Settings'}
            </button>
          </div>

          {/* Package Priority Order */}
          <div className="border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 rounded-2xl p-6 space-y-3">
            <h3 className="text-sm font-bold">
              {lang === 'ar' ? 'ترتيب أولوية الباقات' : 'Package Display Order'}
            </h3>
            <div className="space-y-2.5">
              {[...packages]
                .sort((a, b) => a.homeOrder - b.homeOrder)
                .map((p) => (
                  <div
                    key={p.id}
                    className="p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-3 text-xs"
                  >
                    <div className="font-semibold">
                      {p.nameAr} / {p.nameEn}
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                      <label className="flex items-center gap-1.5">
                        <span>{lang === 'ar' ? 'الترتيب:' : 'Order:'}</span>
                        <input
                          type="number"
                          className="w-16 px-2 py-1 rounded border border-zinc-200 dark:border-zinc-700 bg-transparent font-mono-num"
                          defaultValue={p.homeOrder}
                          onBlur={(e) =>
                            void savePackage(
                              { ...p, homeOrder: Number(e.target.value) || 1 },
                              adminActor
                            )
                          }
                        />
                      </label>
                    </div>
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}

      {/* 5. ALL PEOPLE, CONTACTS & FULL MODERATION CONSOLE */}
      {tab === 'users' && (() => {
        const userMap = new Map(users.map((u) => [u.uid, u]));
        const photogMap = new Map(photographers.map((p) => [p.uid, p]));
        const adminUidSet = new Set(admins.map((a) => a.uid));

        const reportCountByUid = new Map<string, number>();
        reports.forEach((r) => {
          if (r.targetType === 'photographer' || r.targetType === 'user') {
            reportCountByUid.set(r.targetId, (reportCountByUid.get(r.targetId) || 0) + 1);
          }
        });

        const mergedRows: Array<{
          uid: string;
          name: string;
          username?: string;
          publicId?: string;
          email: string;
          phone: string;
          role: 'client' | 'photographer' | 'admin';
          status: UserAccount['status'];
          banExpiresAt?: string;
          banReason?: string;
          warningCount: number;
          city?: string;
          packageId?: string;
          userDoc?: UserAccount;
          isDemoOnly: boolean;
          reportsCount: number;
        }> = [];
        const seenUids = new Set<string>();

        users.forEach((u) => {
          seenUids.add(u.uid);
          const ph = photogMap.get(u.uid);
          mergedRows.push({
            uid: u.uid,
            name: ph?.displayName || u.fullName,
            username: u.username || ph?.username || '',
            publicId: u.publicId || ph?.publicId || '',
            email: u.email,
            phone: u.phone || ph?.businessPhone || '',
            role: u.role,
            status: u.status,
            banExpiresAt: u.banExpiresAt,
            banReason: u.banReason,
            warningCount: u.warningCount || 0,
            city: ph?.city,
            packageId: ph?.currentPackageId,
            userDoc: u,
            isDemoOnly: false,
            reportsCount: reportCountByUid.get(u.uid) || 0,
          });
        });

        photographers.forEach((ph) => {
          if (!seenUids.has(ph.uid)) {
            seenUids.add(ph.uid);
            mergedRows.push({
              uid: ph.uid,
              name: ph.displayName,
              username: ph.username || '',
              publicId: ph.publicId || '',
              email: ph.uid.startsWith('demo_photog_') ? 'حساب تجريبي' : ph.uid,
              phone: ph.businessPhone || '',
              role: 'photographer',
              status: ph.isActive ? 'active' : 'suspended',
              warningCount: 0,
              city: ph.city,
              packageId: ph.currentPackageId,
              isDemoOnly: ph.uid.startsWith('demo_photog_'),
              reportsCount: reportCountByUid.get(ph.uid) || 0,
            });
          }
        });

        paymentRequests.forEach((pr) => {
          if (pr.userId && !seenUids.has(pr.userId)) {
            seenUids.add(pr.userId);
            mergedRows.push({
              uid: pr.userId,
              name: pr.userName || pr.userEmail || pr.userId,
              email: pr.userEmail || pr.userId,
              phone: pr.senderPhoneOrRef || '',
              role: 'client',
              status: 'active',
              warningCount: 0,
              packageId: pr.status === 'approved' ? pr.packageId : undefined,
              isDemoOnly: false,
              reportsCount: reportCountByUid.get(pr.userId) || 0,
            });
          }
        });

        const q = userSearchQuery.trim().toLowerCase();
        const filteredRows = mergedRows.filter((row) => {
          if (userFilterMode === 'photographer' && row.role !== 'photographer') return false;
          if (userFilterMode === 'client' && row.role !== 'client') return false;
          if (
            userFilterMode === 'restricted' &&
            row.status !== 'temp_banned' &&
            row.status !== 'suspended'
          ) {
            return false;
          }
          if (q) {
            const hay = `${row.name} ${row.username || ''} ${row.publicId || ''} ${row.email} ${row.phone} ${row.city || ''} ${row.uid}`.toLowerCase();
            if (!hay.includes(q)) return false;
          }
          return true;
        });

        return (
          <div className="space-y-4">
            <div className="border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 rounded-2xl p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2 font-bold text-sm">
                    <Users className="w-4 h-4 text-amber-600" />
                    <span>
                      {lang === 'ar' ? (
                        <>
                          جميع الأشخاص وجهات الاتصال (<BidiText>{mergedRows.length}</BidiText>)
                        </>
                      ) : (
                        <>
                          All People &amp; Contacts (<BidiText>{mergedRows.length}</BidiText>)
                        </>
                      )}
                    </span>
                  </div>
                  <p className="text-[11px] text-zinc-500">
                    {lang === 'ar'
                      ? 'يمكنك من هنا تعيين أي شخص كإدارة بضغطة زر دون كتابة بيانات، أو تفعيل أي باقة له فوراً، أو التحذير والحظر.'
                      : 'Promote any account to Admin in one click, activate any package on demand, or manage warnings and bans.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void loadAdminData()}
                  className="px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>{lang === 'ar' ? 'تحديث القائمة' : 'Refresh'}</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <div className="flex-1 min-w-[220px] flex items-center gap-2 px-3 py-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950">
                  <Search className="w-4 h-4 text-zinc-400 shrink-0" />
                  <input
                    type="text"
                    value={userSearchQuery}
                    onChange={(e) => setUserSearchQuery(e.target.value)}
                    placeholder={
                      lang === 'ar'
                        ? 'ابحث بالاسم، اليوزر نيم، الـ ID، البريد، رقم الهاتف، أو المحافظة...'
                        : 'Search by name, @username, ID, email, phone, or governorate...'
                    }
                    className="w-full bg-transparent text-xs focus:outline-none"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      ['all', lang === 'ar' ? 'الكل' : 'All'],
                      ['photographer', lang === 'ar' ? 'المصورون' : 'Photographers'],
                      ['client', lang === 'ar' ? 'العملاء وجهات الاتصال' : 'Clients & Contacts'],
                      ['restricted', lang === 'ar' ? 'المحظورون / الموقوفون' : 'Banned / Suspended'],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setUserFilterMode(key)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer border ${
                        userFilterMode === key
                          ? 'bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 border-zinc-900 dark:border-amber-500'
                          : 'border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="space-y-3">
              {filteredRows.length === 0 ? (
                <div className="border border-dashed border-zinc-200 dark:border-zinc-800 rounded-2xl p-10 text-center text-xs text-zinc-500">
                  {lang === 'ar' ? 'لا يوجد أشخاص مطابقون للبحث.' : 'No matching people found.'}
                </div>
              ) : (
                filteredRows.map((row) => {
                  const pkgObj = packages.find((p) => p.id === row.packageId);
                  const isRowOwner =
                    row.email.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase();
                  const isRowAdmin = isRowOwner || adminUidSet.has(row.uid);
                  return (
                    <div
                      key={row.uid}
                      className="border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 text-xs"
                    >
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-zinc-900 dark:text-zinc-50">
                            {row.name}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 font-semibold">
                            {row.role === 'photographer'
                              ? lang === 'ar'
                                ? 'مصور'
                                : 'Photographer'
                              : row.role === 'admin'
                              ? 'أدمن'
                              : lang === 'ar'
                              ? 'عميل / جهة اتصال'
                              : 'Client / Contact'}
                          </span>
                          {isRowAdmin && (
                            <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 font-bold inline-flex items-center gap-1">
                              <ShieldCheck className="w-3 h-3" />
                              <span>
                                {isRowOwner
                                  ? lang === 'ar'
                                    ? 'الحساب الرسمي (إدارة)'
                                    : 'Official Owner'
                                  : lang === 'ar'
                                  ? 'إدارة'
                                  : 'Admin'}
                              </span>
                            </span>
                          )}
                          {pkgObj && (
                            <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 font-semibold">
                              {lang === 'ar' ? pkgObj.nameAr : pkgObj.nameEn}
                            </span>
                          )}
                          <span
                            className={`px-2 py-0.5 rounded font-semibold ${
                              row.status === 'active'
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                                : row.status === 'temp_banned'
                                ? 'bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-300'
                                : 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300'
                            }`}
                          >
                            {row.status === 'active'
                              ? lang === 'ar'
                                ? 'نشط'
                                : 'Active'
                              : row.status === 'temp_banned'
                              ? lang === 'ar'
                                ? 'حظر مؤقت'
                                : 'Temp Banned'
                              : lang === 'ar'
                              ? 'موقوف'
                              : 'Suspended'}
                          </span>
                          {row.warningCount > 0 && (
                            <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 font-bold">
                              {lang === 'ar' ? (
                                <>
                                  تحذيرات: <BidiText>{row.warningCount}</BidiText>
                                </>
                              ) : (
                                <>
                                  Warnings: <BidiText>{row.warningCount}</BidiText>
                                </>
                              )}
                            </span>
                          )}
                          {row.reportsCount > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setReportsSearchQuery(row.name);
                                setReportsStatusFilter('all');
                                setTab('reports');
                              }}
                              className="px-2 py-0.5 rounded bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300 font-bold cursor-pointer hover:underline"
                            >
                              {lang === 'ar' ? (
                                <>
                                  عليه <BidiText>{row.reportsCount}</BidiText> بلاغ
                                </>
                              ) : (
                                <>
                                  <BidiText>{row.reportsCount}</BidiText> report(s)
                                </>
                              )}
                            </button>
                          )}
                          {row.isDemoOnly && (
                            <span className="px-2 py-0.5 rounded bg-zinc-200 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400">
                              {lang === 'ar' ? 'نموذج تجريبي' : 'Demo'}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-3 text-zinc-500 dark:text-zinc-400 font-mono-num">
                          <BidiText>{row.email}</BidiText>
                          {row.username && <BidiText>@{row.username}</BidiText>}
                          {row.publicId && <BidiText>ID: {row.publicId}</BidiText>}
                          {row.phone && (
                            <span>
                              · <BidiText>{row.phone}</BidiText>
                            </span>
                          )}
                          {row.city && <span>· {row.city}</span>}
                          {row.status === 'temp_banned' && row.banExpiresAt && (
                            <span className="text-orange-600 dark:text-orange-400">
                              · {lang === 'ar' ? 'ينتهي الحظر:' : 'Ends:'}{' '}
                              <BidiText>{row.banExpiresAt.slice(0, 16).replace('T', ' ')}</BidiText>
                            </span>
                          )}
                        </div>
                        {row.banReason && (
                          <div className="text-[11px] text-red-600 dark:text-red-400">
                            {lang === 'ar' ? 'سبب التقييد:' : 'Reason:'} {row.banReason}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {!row.isDemoOnly && !isRowOwner && row.uid !== firebaseUser.uid && (
                          <button
                            type="button"
                            disabled={adminTogglingUid === row.uid}
                            onClick={() =>
                              void handleToggleRowAdmin({
                                uid: row.uid,
                                name: row.name,
                                email: row.email,
                                isAdminNow: isRowAdmin,
                              })
                            }
                            className={`px-3 py-1.5 rounded-lg border font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 ${
                              isRowAdmin
                                ? 'border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300 hover:bg-red-100'
                                : 'border-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100'
                            }`}
                          >
                            {isRowAdmin ? (
                              <>
                                <ShieldOff className="w-3.5 h-3.5" />
                                <span>
                                  {adminTogglingUid === row.uid
                                    ? '...'
                                    : lang === 'ar'
                                    ? 'إزالة الإدارة'
                                    : 'Remove Admin'}
                                </span>
                              </>
                            ) : (
                              <>
                                <ShieldCheck className="w-3.5 h-3.5" />
                                <span>
                                  {adminTogglingUid === row.uid
                                    ? '...'
                                    : lang === 'ar'
                                    ? 'إضافة كإدارة'
                                    : 'Make Admin'}
                                </span>
                              </>
                            )}
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            const ph = photogMap.get(row.uid);
                            setModPkgId(ph?.currentPackageId || 'pkg_vip');
                            setModPkgDays(30);
                            setModIsFeatured(Boolean(ph?.isFeatured));
                            setModNeonGlow(ph?.nameNeonGlow !== false);
                            setModNeonColor(ph?.neonColor || '#F59E0B');
                            setModerationModal({
                              type: 'plan',
                              uid: row.uid,
                              name: row.name,
                              phone: row.phone,
                              city: row.city || 'القاهرة',
                            });
                          }}
                          className="px-3 py-1.5 rounded-lg border border-amber-400 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 font-bold inline-flex items-center gap-1 cursor-pointer hover:bg-amber-100 dark:hover:bg-amber-950/70"
                        >
                          <Crown className="w-3.5 h-3.5" />
                          <span>
                            {lang === 'ar' ? 'منح / تفعيل باقة' : 'Activate Package'}
                          </span>
                        </button>

                        {row.userDoc && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setModReason('');
                                setModerationModal({ type: 'warn', user: row.userDoc! });
                              }}
                              className="px-2.5 py-1.5 rounded-lg border border-amber-300 dark:border-amber-800 text-amber-700 dark:text-amber-300 font-semibold inline-flex items-center gap-1 cursor-pointer hover:bg-amber-50 dark:hover:bg-amber-950/30"
                            >
                              <AlertTriangle className="w-3.5 h-3.5" />
                              <span>{lang === 'ar' ? 'تحذير' : 'Warn'}</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                setModReason('');
                                setModBanHours(24);
                                setModerationModal({ type: 'temp_ban', user: row.userDoc! });
                              }}
                              className="px-2.5 py-1.5 rounded-lg border border-orange-300 dark:border-orange-800 text-orange-700 dark:text-orange-300 font-semibold inline-flex items-center gap-1 cursor-pointer hover:bg-orange-50 dark:hover:bg-orange-950/30"
                            >
                              <Clock className="w-3.5 h-3.5" />
                              <span>{lang === 'ar' ? 'حظر مؤقت' : 'Temp Ban'}</span>
                            </button>

                            <button
                              type="button"
                              onClick={async () => {
                                const nextStatus =
                                  row.status === 'active' ? 'suspended' : 'active';
                                await adminSetUserStatus({
                                  user: row.userDoc!,
                                  status: nextStatus,
                                  reason:
                                    nextStatus === 'suspended'
                                      ? lang === 'ar'
                                        ? 'إيقاف إداري'
                                        : 'Admin suspension'
                                      : '',
                                  admin: adminActor,
                                });
                                notifyToast(
                                  nextStatus === 'active'
                                    ? lang === 'ar'
                                      ? 'تم تفعيل الحساب وفك الحظر'
                                      : 'Account activated'
                                    : lang === 'ar'
                                    ? 'تم إيقاف الحساب'
                                    : 'Account suspended',
                                  'info'
                                );
                                void loadAdminData();
                              }}
                              className="px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 font-semibold inline-flex items-center gap-1 cursor-pointer hover:bg-zinc-50 dark:hover:bg-zinc-800"
                            >
                              <Ban className="w-3.5 h-3.5" />
                              <span>
                                {row.status === 'active'
                                  ? lang === 'ar'
                                    ? 'إيقاف'
                                    : 'Suspend'
                                  : lang === 'ar'
                                  ? 'فك الحظر'
                                  : 'Unban'}
                              </span>
                            </button>
                          </>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            setModReason('');
                            setModDetails('');
                            setModerationModal({
                              type: 'report',
                              targetUid: row.uid,
                              targetName: row.name,
                              targetType: row.role === 'photographer' ? 'photographer' : 'user',
                            });
                          }}
                          className="px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 font-semibold inline-flex items-center gap-1 cursor-pointer hover:bg-zinc-50 dark:hover:bg-zinc-800"
                        >
                          <Flag className="w-3.5 h-3.5" />
                          <span>{lang === 'ar' ? 'بلاغ' : 'Report'}</span>
                        </button>

                        {row.userDoc && row.uid !== firebaseUser.uid && (
                          <button
                            type="button"
                            onClick={() =>
                              setModerationModal({ type: 'delete', user: row.userDoc! })
                            }
                            className="px-2.5 py-1.5 rounded-lg border border-red-300 dark:border-red-900 text-red-600 dark:text-red-400 font-semibold inline-flex items-center gap-1 cursor-pointer hover:bg-red-50 dark:hover:bg-red-950/30"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>{lang === 'ar' ? 'حذف' : 'Delete'}</span>
                          </button>
                        )}

                        {row.role === 'photographer' && (
                          <button
                            type="button"
                            onClick={() => navigateTo('profile', { photographerId: row.uid })}
                            className="px-2.5 py-1.5 text-amber-700 dark:text-amber-400 font-semibold hover:underline cursor-pointer"
                          >
                            {t(lang, 'viewProfile')}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        );
      })()}

      {/* 6. ADMIN-ONLY SEPARATED PER-PERSON REPORTS LISTS */}
      {tab === 'reports' && (() => {
        const userMap = new Map(users.map((u) => [u.uid, u]));
        const photogMap = new Map(photographers.map((p) => [p.uid, p]));
        const postMap = new Map(posts.map((p) => [p.id, p]));
        const videoMap = new Map(videos.map((v) => [v.id, v]));

        const resolveTargetPerson = (rep: Report) => {
          if (rep.targetType === 'photographer' || rep.targetType === 'user') {
            const ph = photogMap.get(rep.targetId);
            const usr = userMap.get(rep.targetId);
            const parsedName = rep.details?.includes(':')
              ? rep.details.split(':')[0].trim()
              : '';
            return {
              personKey: rep.targetId,
              personName: ph?.displayName || usr?.fullName || parsedName || rep.targetId,
              personEmail: usr?.email || '',
              personPhone: usr?.phone || ph?.businessPhone || '',
              personCity: ph?.city || '',
              userDoc: usr,
              canGrantPlan: true,
              targetTypeForNew: rep.targetType,
            };
          }
          if (rep.targetType === 'post') {
            const post = postMap.get(rep.targetId);
            const uid = post?.photographerId || `post_${rep.targetId}`;
            const ph = post ? photogMap.get(post.photographerId) : undefined;
            const usr = post ? userMap.get(post.photographerId) : undefined;
            return {
              personKey: uid,
              personName:
                post?.photographerName ||
                ph?.displayName ||
                usr?.fullName ||
                (lang === 'ar' ? `صاحب منشور (${rep.targetId})` : `Post Owner (${rep.targetId})`),
              personEmail: usr?.email || '',
              personPhone: usr?.phone || ph?.businessPhone || '',
              personCity: ph?.city || '',
              userDoc: usr,
              canGrantPlan: Boolean(post?.photographerId),
              targetTypeForNew: 'photographer' as Report['targetType'],
            };
          }
          if (rep.targetType === 'video') {
            const vid = videoMap.get(rep.targetId);
            const uid = vid?.photographerId || `video_${rep.targetId}`;
            const ph = vid ? photogMap.get(vid.photographerId) : undefined;
            const usr = vid ? userMap.get(vid.photographerId) : undefined;
            return {
              personKey: uid,
              personName:
                vid?.photographerName ||
                ph?.displayName ||
                usr?.fullName ||
                (lang === 'ar' ? `صاحب فيديو (${rep.targetId})` : `Reel Owner (${rep.targetId})`),
              personEmail: usr?.email || '',
              personPhone: usr?.phone || ph?.businessPhone || '',
              personCity: ph?.city || '',
              userDoc: usr,
              canGrantPlan: Boolean(vid?.photographerId),
              targetTypeForNew: 'photographer' as Report['targetType'],
            };
          }
          // conversation
          const uidMatch = rep.details?.match(/\(UID:\s*([^)]+)\)/);
          const nameMatch = rep.details?.match(/محادثة مع\s+(.+?)\s+\(UID:/);
          const extractedUid = uidMatch?.[1]?.trim();
          const ph = extractedUid ? photogMap.get(extractedUid) : undefined;
          const usr = extractedUid ? userMap.get(extractedUid) : undefined;
          return {
            personKey: extractedUid || `conv_${rep.targetId}`,
            personName:
              ph?.displayName ||
              usr?.fullName ||
              nameMatch?.[1]?.trim() ||
              (lang === 'ar' ? `محادثة (${rep.targetId})` : `Conversation (${rep.targetId})`),
            personEmail: usr?.email || '',
            personPhone: usr?.phone || ph?.businessPhone || '',
            personCity: ph?.city || '',
            userDoc: usr,
            canGrantPlan: Boolean(extractedUid),
            targetTypeForNew: 'user' as Report['targetType'],
          };
        };

        type PersonReportGroup = {
          personKey: string;
          personName: string;
          personEmail: string;
          personPhone: string;
          personCity: string;
          userDoc?: UserAccount;
          canGrantPlan: boolean;
          targetTypeForNew: Report['targetType'];
          reports: Report[];
          pendingCount: number;
          latestAt: string;
        };

        const groupMap = new Map<string, PersonReportGroup>();
        const rq = reportsSearchQuery.trim().toLowerCase();

        reports.forEach((rep) => {
          if (reportsStatusFilter !== 'all' && rep.status !== reportsStatusFilter) return;
          const target = resolveTargetPerson(rep);
          if (rq) {
            const hay = `${target.personName} ${target.personEmail} ${target.personKey} ${rep.reporterName || ''} ${rep.reporterId} ${rep.reason} ${rep.details || ''}`.toLowerCase();
            if (!hay.includes(rq)) return;
          }
          const existing = groupMap.get(target.personKey);
          if (existing) {
            existing.reports.push(rep);
            if (rep.status === 'pending' || rep.status === 'reviewed') {
              existing.pendingCount += 1;
            }
            if (rep.createdAt > existing.latestAt) {
              existing.latestAt = rep.createdAt;
            }
          } else {
            groupMap.set(target.personKey, {
              ...target,
              reports: [rep],
              pendingCount: rep.status === 'pending' || rep.status === 'reviewed' ? 1 : 0,
              latestAt: rep.createdAt,
            });
          }
        });

        const groupedLists = Array.from(groupMap.values())
          .map((g) => ({
            ...g,
            reports: [...g.reports].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
          }))
          .sort((a, b) => {
            if (b.reports.length !== a.reports.length) {
              return b.reports.length - a.reports.length;
            }
            return b.latestAt.localeCompare(a.latestAt);
          });

        const targetTypeLabel = (tt: Report['targetType']) => {
          if (tt === 'photographer') return lang === 'ar' ? 'ملف مصور' : 'Photographer';
          if (tt === 'user') return lang === 'ar' ? 'حساب / جهة اتصال' : 'User / Contact';
          if (tt === 'post') return lang === 'ar' ? 'منشور' : 'Post';
          if (tt === 'video') return lang === 'ar' ? 'فيديو' : 'Reel';
          return lang === 'ar' ? 'محادثة' : 'Chat';
        };

        const statusBadge = (st: Report['status']) => {
          if (st === 'pending') {
            return {
              cls: 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300',
              label: lang === 'ar' ? 'قيد المراجعة' : 'Pending',
            };
          }
          if (st === 'reviewed') {
            return {
              cls: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
              label: lang === 'ar' ? 'بلاغ إداري' : 'Reviewed',
            };
          }
          if (st === 'resolved') {
            return {
              cls: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300',
              label: lang === 'ar' ? 'تمت المعالجة' : 'Resolved',
            };
          }
          return {
            cls: 'bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300',
            label: lang === 'ar' ? 'مرفوض' : 'Dismissed',
          };
        };

        return (
          <div className="space-y-5">
            {/* Private Admin Lock Notice + Search/Filter */}
            <div className="border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 font-bold text-sm text-zinc-900 dark:text-zinc-50">
                    <Shield className="w-4 h-4 text-red-600" />
                    <span>
                      {lang === 'ar'
                        ? `قوائم البلاغات المنفصلة حسب الشخص (${groupedLists.length} شخص · ${reports.length} بلاغ)`
                        : `Separated Per-Person Reports Lists (${groupedLists.length} people · ${reports.length} reports)`}
                    </span>
                  </div>
                  <p className="text-[11px] text-zinc-500 flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    <span>
                      {lang === 'ar'
                        ? 'قسم خاص بالمسؤول فقط: كل شخص تم الإبلاغ عنه يظهر في قائمة مستقلة بعدد البلاغات وأسماء المبلّغين عنه.'
                        : 'Admin-only view: each reported person appears in an isolated list showing total count and every reporter name.'}
                    </span>
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => void loadAdminData()}
                  className="px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>{lang === 'ar' ? 'تحديث البلاغات' : 'Refresh'}</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <div className="flex-1 min-w-[220px] flex items-center gap-2 px-3 py-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950">
                  <Search className="w-4 h-4 text-zinc-400 shrink-0" />
                  <input
                    type="text"
                    value={reportsSearchQuery}
                    onChange={(e) => setReportsSearchQuery(e.target.value)}
                    placeholder={
                      lang === 'ar'
                        ? 'ابحث باسم الشخص المبلّغ عنه أو اسم المبلّغ أو السبب...'
                        : 'Search by reported person, reporter name, or reason...'
                    }
                    className="w-full bg-transparent text-xs focus:outline-none"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      ['all', lang === 'ar' ? 'الكل' : 'All'],
                      ['pending', lang === 'ar' ? 'قيد المراجعة' : 'Pending'],
                      ['reviewed', lang === 'ar' ? 'إدارية' : 'Admin'],
                      ['resolved', lang === 'ar' ? 'تمت المعالجة' : 'Resolved'],
                      ['dismissed', lang === 'ar' ? 'مرفوضة' : 'Dismissed'],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setReportsStatusFilter(key)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer border ${
                        reportsStatusFilter === key
                          ? 'bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 border-zinc-900 dark:border-amber-500'
                          : 'border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {groupedLists.length === 0 ? (
              <div className="border border-dashed border-zinc-200 dark:border-zinc-800 rounded-2xl p-12 text-center text-xs text-zinc-500">
                {lang === 'ar'
                  ? 'لا توجد بلاغات مطابقة للبحث أو الفلتر الحالي.'
                  : 'No separated report lists match your current filter.'}
              </div>
            ) : (
              <div className="space-y-5">
                {groupedLists.map((group, groupIdx) => (
                  <section
                    key={group.personKey}
                    className="border-2 border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 rounded-2xl overflow-hidden shadow-sm"
                  >
                    {/* Separated Person List Header */}
                    <div className="px-5 py-4 bg-zinc-50 dark:bg-zinc-950 border-b border-zinc-200 dark:border-zinc-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="px-2.5 py-0.5 rounded-md bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-[11px] font-bold font-mono-num">
                            {lang === 'ar' ? `قائمة #${groupIdx + 1}` : `List #${groupIdx + 1}`}
                          </span>
                          <h3 className="text-base font-bold text-zinc-900 dark:text-zinc-50">
                            {group.personName}
                          </h3>
                          <span className="px-2.5 py-0.5 rounded-full bg-red-600 text-white text-xs font-bold font-mono-num">
                            {lang === 'ar'
                              ? `جاء عليه ${group.reports.length} ${group.reports.length === 1 ? 'بلاغ' : 'بلاغات'}`
                              : `${group.reports.length} report(s)`}
                          </span>
                          {group.pendingCount > 0 && (
                            <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 text-[11px] font-bold">
                              {lang === 'ar'
                                ? `${group.pendingCount} بانتظار المراجعة`
                                : `${group.pendingCount} open`}
                            </span>
                          )}
                          {group.userDoc && (
                            <span
                              className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                                group.userDoc.status === 'active'
                                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                                  : group.userDoc.status === 'temp_banned'
                                  ? 'bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-300'
                                  : 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300'
                              }`}
                            >
                              {group.userDoc.status === 'active'
                                ? lang === 'ar'
                                  ? 'حساب نشط'
                                  : 'Active'
                                : group.userDoc.status === 'temp_banned'
                                ? lang === 'ar'
                                  ? 'حظر مؤقت'
                                  : 'Temp Banned'
                                : lang === 'ar'
                                ? 'موقوف'
                                : 'Suspended'}
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-3 text-[11px] text-zinc-500 font-mono-num">
                          <span>ID: {group.personKey}</span>
                          {group.personEmail && <span>· {group.personEmail}</span>}
                          {group.personPhone && <span>· {group.personPhone}</span>}
                          {group.personCity && <span>· {group.personCity}</span>}
                        </div>
                      </div>

                      {/* Quick Admin Actions for this Person */}
                      <div className="flex flex-wrap items-center gap-2 shrink-0 text-xs">
                        {group.canGrantPlan && (
                          <button
                            type="button"
                            onClick={() => {
                              const ph = photogMap.get(group.personKey);
                              setModPkgId(ph?.currentPackageId || 'pkg_vip');
                              setModPkgDays(30);
                              setModIsFeatured(Boolean(ph?.isFeatured));
                              setModNeonGlow(ph?.nameNeonGlow !== false);
                              setModNeonColor(ph?.neonColor || '#F59E0B');
                              setModerationModal({
                                type: 'plan',
                                uid: group.personKey,
                                name: group.personName,
                                phone: group.personPhone,
                                city: group.personCity || 'القاهرة',
                              });
                            }}
                            className="px-2.5 py-1.5 rounded-lg border border-amber-400 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Crown className="w-3.5 h-3.5" />
                            <span>{lang === 'ar' ? 'منح باقة' : 'Activate Plan'}</span>
                          </button>
                        )}
                        {group.userDoc && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setModReason('');
                                setModerationModal({ type: 'warn', user: group.userDoc! });
                              }}
                              className="px-2.5 py-1.5 rounded-lg border border-amber-300 dark:border-amber-800 text-amber-700 dark:text-amber-300 font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <AlertTriangle className="w-3.5 h-3.5" />
                              <span>{lang === 'ar' ? 'تحذير' : 'Warn'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setModReason('');
                                setModBanHours(24);
                                setModerationModal({ type: 'temp_ban', user: group.userDoc! });
                              }}
                              className="px-2.5 py-1.5 rounded-lg border border-orange-300 dark:border-orange-800 text-orange-700 dark:text-orange-300 font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Clock className="w-3.5 h-3.5" />
                              <span>{lang === 'ar' ? 'حظر مؤقت' : 'Temp Ban'}</span>
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setModReason('');
                            setModDetails('');
                            setModerationModal({
                              type: 'report',
                              targetUid: group.personKey,
                              targetName: group.personName,
                              targetType: group.targetTypeForNew,
                            });
                          }}
                          className="px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 font-semibold inline-flex items-center gap-1 cursor-pointer hover:bg-zinc-100 dark:hover:bg-zinc-800"
                        >
                          <Flag className="w-3.5 h-3.5" />
                          <span>{lang === 'ar' ? '+ بلاغ إضافي' : '+ Add Report'}</span>
                        </button>
                      </div>
                    </div>

                    {/* Individual Reporters List for this Person */}
                    <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
                      {group.reports.map((rep, repIdx) => {
                        const sb = statusBadge(rep.status);
                        const reporterDisplay =
                          rep.reporterName ||
                          userMap.get(rep.reporterId)?.fullName ||
                          photogMap.get(rep.reporterId)?.displayName ||
                          rep.reporterId;
                        return (
                          <div
                            key={rep.id}
                            className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs hover:bg-zinc-50/70 dark:hover:bg-zinc-950/40"
                          >
                            <div className="space-y-1.5 min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono-num text-[11px] text-zinc-400">
                                  #{repIdx + 1}
                                </span>
                                <span className="px-2.5 py-0.5 rounded-md bg-zinc-100 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 font-bold inline-flex items-center gap-1.5">
                                  <Flag className="w-3 h-3 text-red-500" />
                                  <span>
                                    {lang === 'ar'
                                      ? `اسم المبلّغ: ${reporterDisplay}`
                                      : `Reporter: ${reporterDisplay}`}
                                  </span>
                                </span>
                                <span className="px-2 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300">
                                  {targetTypeLabel(rep.targetType)}
                                </span>
                                <span className={`px-2 py-0.5 rounded font-semibold ${sb.cls}`}>
                                  {sb.label}
                                </span>
                                <span className="text-[11px] text-zinc-400 font-mono-num">
                                  {rep.createdAt.slice(0, 16).replace('T', ' ')}
                                </span>
                              </div>
                              <div className="text-zinc-800 dark:text-zinc-200 font-semibold">
                                {lang === 'ar' ? 'سبب البلاغ:' : 'Reason:'} {rep.reason}
                              </div>
                              {rep.details && (
                                <div className="text-zinc-500 dark:text-zinc-400">
                                  {rep.details}
                                </div>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={async () => {
                                  await adminResolveReport(rep, 'resolved', 'Reviewed by Admin', adminActor);
                                  void loadAdminData();
                                }}
                                className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Check className="w-3.5 h-3.5" />
                                <span>{lang === 'ar' ? 'تمت المعالجة' : 'Resolve'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  await adminResolveReport(rep, 'dismissed', 'Dismissed', adminActor);
                                  void loadAdminData();
                                }}
                                className="px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 cursor-pointer"
                              >
                                {lang === 'ar' ? 'رفض' : 'Dismiss'}
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  await adminDeleteReport(rep.id, adminActor);
                                  void loadAdminData();
                                }}
                                className="px-2.5 py-1.5 rounded-lg border border-red-200 dark:border-red-900 text-red-600 inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>{lang === 'ar' ? 'حذف' : 'Delete'}</span>
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                ))}
              </div>
            )}
          </div>
        );
      })()}

      {/* 7. CONTENT MODERATION */}
      {tab === 'content' && (
        <div className="space-y-6">
          {/* Media Storage (Cloudinary active) & Firebase Services live health */}
          <div className="border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold flex items-center gap-2">
                  <HardDrive className="w-4 h-4 text-amber-600" />
                  <span>
                    {lang === 'ar'
                      ? 'حالة تخزين الوسائط وخدمات الأمان (Cloudinary & Firebase)'
                      : 'Media Storage & Security Services Health'}
                  </span>
                </h3>
                <p className="text-xs text-zinc-500 mt-1">
                  {lang === 'ar'
                    ? 'Cloudinary Signed Uploads هو المزوّد النشط للوسائط الدائمة؛ خدمة Firebase Storage غير مفعّلة في الخطة الحالية (HTTP 404).'
                    : 'Cloudinary Signed Uploads is active for permanent media; Firebase Storage is unavailable on the current Spark plan (HTTP 404).'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={checkingStorageHealth}
                  onClick={() => void refreshStorageHealth()}
                  className="px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${checkingStorageHealth ? 'animate-spin' : ''}`} />
                  <span>{lang === 'ar' ? 'تحديث الفحص' : 'Refresh Check'}</span>
                </button>
                {storageHealth?.available && (
                  <button
                    type="button"
                    disabled={migratingMedia}
                    onClick={async () => {
                      setMigratingMedia(true);
                      try {
                        const res = await migrateLegacyUploadsToFirebaseStorage(adminActor);
                        setMigrationReport(res);
                        notifyToast(
                          lang === 'ar'
                            ? `تم ترحيل ${res.migratedAssets} ملف وتحديث ${res.updatedDocs} سجل بنجاح`
                            : `Migrated ${res.migratedAssets} assets across ${res.updatedDocs} docs`,
                          'success'
                        );
                        void loadAdminData();
                      } catch (err: unknown) {
                        notifyToast(err instanceof Error ? err.message : String(err), 'error');
                      } finally {
                        setMigratingMedia(false);
                      }
                    }}
                    className="px-3.5 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Database className="w-3.5 h-3.5" />
                    <span>
                      {migratingMedia
                        ? lang === 'ar'
                          ? 'جاري الترحيل...'
                          : 'Migrating...'
                        : lang === 'ar'
                          ? 'ترحيل الصور القديمة إلى Firebase Storage'
                          : 'Migrate Legacy Media to Firebase Storage'}
                    </span>
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <div
                className={`rounded-xl border p-3.5 ${
                  cloudinaryHealth?.configured
                    ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/20'
                    : 'border-amber-300 dark:border-amber-900 bg-amber-50/80 dark:bg-amber-950/20'
                }`}
              >
                <div className="flex items-center justify-between gap-2 font-bold">
                  <span className="flex items-center gap-1.5">
                    {cloudinaryHealth?.configured ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-amber-600" />
                    )}
                    <span>Cloudinary Signed Uploads</span>
                  </span>
                  <span>
                    {checkingStorageHealth
                      ? lang === 'ar'
                        ? 'جاري الفحص...'
                        : 'Checking...'
                      : cloudinaryHealth?.configured
                        ? lang === 'ar'
                          ? 'مفعّل وجاهز'
                          : 'Active'
                        : lang === 'ar'
                          ? 'بانتظار المفاتيح'
                          : 'Needs Keys'}
                  </span>
                </div>
                <p className="text-[11px] text-zinc-600 dark:text-zinc-400 mt-1.5">
                  {cloudinaryHealth?.configured
                    ? lang === 'ar'
                      ? `متصل بالحساب (${cloudinaryHealth.cloudName}) · الحد الأقصى: ${cloudinaryHealth.maxImageMb}MB للصور (رفع الفيديو معطّل · يوتيوب فقط).`
                      : `Connected (${cloudinaryHealth.cloudName}) · Max ${cloudinaryHealth.maxImageMb}MB image (video uploads disabled · YouTube only).`
                    : lang === 'ar'
                      ? `يرجى إضافة المتغيرات (${cloudinaryHealth?.missingEnvVars?.join(', ') || 'CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET'}) على الخادم فقط.`
                      : `Missing server env vars: ${cloudinaryHealth?.missingEnvVars?.join(', ') || 'CLOUDINARY_*'}.`}
                </p>
              </div>

              <div
                className={`rounded-xl border p-3.5 ${
                  storageHealth?.available
                    ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/20'
                    : 'border-amber-300 dark:border-amber-900 bg-amber-50/80 dark:bg-amber-950/20'
                }`}
              >
                <div className="flex items-center justify-between gap-2 font-bold">
                  <span className="flex items-center gap-1.5">
                    {storageHealth?.available ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-amber-600" />
                    )}
                    <span>Firebase Storage</span>
                  </span>
                  <span>
                    {checkingStorageHealth
                      ? lang === 'ar'
                        ? 'جاري الفحص...'
                        : 'Checking...'
                      : storageHealth?.available
                        ? lang === 'ar'
                          ? 'مفعّل ويعمل'
                          : 'Active'
                        : `HTTP ${storageHealth?.statusCode ?? 404} · ${
                            lang === 'ar' ? 'غير مفعّل' : 'Not Initialized'
                          }`}
                  </span>
                </div>
                <p className="text-[11px] text-zinc-600 dark:text-zinc-400 mt-1.5">
                  {storageHealth?.available
                    ? `${storageHealth.bucket}`
                    : lang === 'ar'
                      ? `البكت (${storageHealth?.bucket || 'advance-ensign-w6tp2.firebasestorage.app'}) غير متاح في Starter Tier؛ التخزين الدائم الحالي يعمل عبر Cloudinary Signed Uploads.`
                      : `Bucket unavailable on Starter Tier; permanent uploads use Cloudinary Signed Uploads.`}
                </p>
              </div>

              <div
                className={`rounded-xl border p-3.5 ${
                  isAppCheckConfigured()
                    ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/20'
                    : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950/40'
                }`}
              >
                <div className="flex items-center justify-between gap-2 font-bold">
                  <span className="flex items-center gap-1.5">
                    <ShieldCheck
                      className={`w-4 h-4 ${
                        isAppCheckConfigured() ? 'text-emerald-600' : 'text-zinc-500'
                      }`}
                    />
                    <span>Firebase App Check</span>
                  </span>
                  <span>
                    {isAppCheckConfigured()
                      ? lang === 'ar'
                        ? 'مفعّل'
                        : 'Enabled'
                      : lang === 'ar'
                        ? 'اختياري · غير مضبوط'
                        : 'Not Configured'}
                  </span>
                </div>
                <p className="text-[11px] text-zinc-600 dark:text-zinc-400 mt-1.5">
                  {isAppCheckConfigured()
                    ? lang === 'ar'
                      ? 'حماية reCAPTCHA v3 نشطة على طلبات Firebase.'
                      : 'reCAPTCHA v3 protection is active.'
                    : lang === 'ar'
                      ? 'لتفعيله: أنشئ مفتاح reCAPTCHA v3 من Firebase App Check وأضف VITE_FIREBASE_APP_CHECK_SITE_KEY في متغيرات البيئة.'
                      : 'Add VITE_FIREBASE_APP_CHECK_SITE_KEY to enable reCAPTCHA v3 App Check.'}
                </p>
              </div>
            </div>

            {migrationReport && (
              <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 p-3 text-xs space-y-1">
                <div className="font-bold">
                  {lang === 'ar' ? 'نتيجة آخر عملية ترحيل:' : 'Last Migration Result:'}
                </div>
                <p className="text-zinc-600 dark:text-zinc-400">
                  {lang === 'ar'
                    ? `تم ترحيل ${migrationReport.migratedAssets} ملف، وتحديث ${migrationReport.updatedDocs} مستند، وتخطي ${migrationReport.skippedMissing} ملف غير موجود على الخادم الحالي.`
                    : `Migrated ${migrationReport.migratedAssets} assets, updated ${migrationReport.updatedDocs} docs, skipped ${migrationReport.skippedMissing} missing files.`}
                </p>
                {migrationReport.errors.length > 0 && (
                  <p className="text-red-600">{migrationReport.errors.slice(0, 3).join(' · ')}</p>
                )}
              </div>
            )}
          </div>

          <div className="border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2 font-bold text-zinc-900 dark:text-zinc-100">
              <Flag className="w-4 h-4 text-red-600" />
              <span>
                {lang === 'ar'
                  ? `قوائم البلاغات مصنفة ومنفصلة لكل شخص (${reports.length} بلاغ)`
                  : `Per-person separated reports lists (${reports.length} total)`}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setTab('reports')}
              className="px-3.5 py-1.5 rounded-lg bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 font-semibold cursor-pointer"
            >
              {lang === 'ar' ? 'عرض قوائم البلاغات حسب الشخص' : 'Open Reports by Person'}
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 rounded-2xl p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold">{t(lang, 'navPosts')} ({posts.length})</h3>
                {posts.length > 0 && (
                  <button
                    type="button"
                    disabled={clearingAllPosts}
                    onClick={() => setConfirmClearAllPosts((prev) => !prev)}
                    className="px-2.5 py-1 rounded-lg border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'حذف كل المنشورات' : 'Delete All Posts'}</span>
                  </button>
                )}
              </div>
              {confirmClearAllPosts && posts.length > 0 && (
                <div className="p-3 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-red-800 dark:text-red-200">
                    {lang === 'ar'
                      ? `تأكيد حذف كل المنشورات (${posts.length}) نهائياً؟`
                      : `Delete all ${posts.length} posts permanently?`}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={clearingAllPosts}
                      onClick={async () => {
                        setClearingAllPosts(true);
                        try {
                          const res = await adminDeleteAllPosts(adminActor);
                          setConfirmClearAllPosts(false);
                          setPosts([]);
                          notifyToast(
                            lang === 'ar'
                              ? `تم حذف ${res.deletedCount} منشور وتصفير العداد بنجاح`
                              : `Deleted ${res.deletedCount} posts`,
                            'success'
                          );
                          void loadAdminData();
                        } catch {
                          notifyToast(
                            lang === 'ar' ? 'تعذر حذف المنشورات' : 'Failed to delete posts',
                            'error'
                          );
                        } finally {
                          setClearingAllPosts(false);
                        }
                      }}
                      className="px-3 py-1 rounded-lg bg-red-600 text-white font-bold cursor-pointer disabled:opacity-50"
                    >
                      {clearingAllPosts
                        ? lang === 'ar'
                          ? 'جاري الحذف...'
                          : 'Deleting...'
                        : lang === 'ar'
                          ? 'نعم، احذف الكل'
                          : 'Confirm'}
                    </button>
                    <button
                      type="button"
                      disabled={clearingAllPosts}
                      onClick={() => setConfirmClearAllPosts(false)}
                      className="px-2.5 py-1 rounded-lg border border-zinc-300 dark:border-zinc-700 cursor-pointer"
                    >
                      {lang === 'ar' ? 'إلغاء' : 'Cancel'}
                    </button>
                  </div>
                </div>
              )}
              <div className="space-y-2 max-h-80 overflow-y-auto">
                {posts.map((p) => (
                  <div
                    key={p.id}
                    className="p-3 rounded-xl border border-zinc-100 dark:border-zinc-800 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold truncate">{p.photographerName}</div>
                      <div className="text-zinc-500 truncate">{p.caption}</div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        onClick={async () => {
                          await adminModeratePost(p, !p.isHidden, adminActor);
                          void loadAdminData();
                        }}
                        className="px-2.5 py-1 rounded border border-zinc-200 dark:border-zinc-700 inline-flex items-center gap-1 cursor-pointer"
                      >
                        {p.isHidden ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                        <span>{p.isHidden ? (lang === 'ar' ? 'إظهار' : 'Show') : (lang === 'ar' ? 'إخفاء' : 'Hide')}</span>
                      </button>
                      <button
                        onClick={async () => {
                          await adminDeletePost(p.id, adminActor, adminVaultToken);
                          void loadAdminData();
                        }}
                        aria-label={lang === 'ar' ? 'حذف المنشور' : 'Delete Post'}
                        className="p-1.5 rounded border border-red-200 dark:border-red-900 text-red-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 rounded-2xl p-5 space-y-3">
              <h3 className="text-sm font-bold">{t(lang, 'navVideos')} ({videos.length})</h3>
              <div className="space-y-2 max-h-80 overflow-y-auto">
                {videos.map((v) => (
                  <div
                    key={v.id}
                    className="p-3 rounded-xl border border-zinc-100 dark:border-zinc-800 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold truncate">{v.title}</div>
                      <div className="text-zinc-500 truncate">{v.photographerName}</div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        onClick={async () => {
                          await adminModerateVideo(v, !v.isHidden, adminActor);
                          void loadAdminData();
                        }}
                        className="px-2.5 py-1 rounded border border-zinc-200 dark:border-zinc-700 inline-flex items-center gap-1 cursor-pointer"
                      >
                        {v.isHidden ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                        <span>{v.isHidden ? (lang === 'ar' ? 'إظهار' : 'Show') : (lang === 'ar' ? 'إخفاء' : 'Hide')}</span>
                      </button>
                      <button
                        onClick={async () => {
                          await adminDeleteVideo(v.id, adminActor, adminVaultToken);
                          void loadAdminData();
                        }}
                        aria-label={lang === 'ar' ? 'حذف الفيديو' : 'Delete Video'}
                        className="p-1.5 rounded border border-red-200 dark:border-red-900 text-red-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 7. ADMINS & AUDIT LOG */}
      {tab === 'team' && (
        <div className="space-y-6">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!newAdminUid.trim() || !newAdminEmail.trim()) return;
              await adminSaveSubAdmin(
                {
                  uid: newAdminUid.trim(),
                  email: newAdminEmail.trim(),
                  name: newAdminName.trim() || newAdminEmail.trim(),
                  permissions: ['packages', 'batches', 'moderation'],
                  createdBy: firebaseUser.uid,
                  createdAt: new Date().toISOString(),
                },
                adminActor
              );
              await syncAdminNotifyUid(newAdminUid.trim(), 'add');
              setNewAdminUid('');
              setNewAdminEmail('');
              setNewAdminName('');
              void loadAdminData();
            }}
            className="border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 rounded-2xl p-5 space-y-3"
          >
            <h3 className="text-sm font-bold flex items-center gap-2">
              <Database className="w-4 h-4" />
              <span>{lang === 'ar' ? 'إضافة مسؤول (Admin)' : 'Add Platform Administrator'}</span>
            </h3>
            <p className="text-[11px] text-zinc-500">
              {lang === 'ar'
                ? 'يمكنك أيضاً تعيين أو إزالة أي شخص كإدارة بضغطة زر مباشرة من تبويب «الأشخاص وجهات الاتصال» بدون كتابة UID أو بريد.'
                : 'Tip: you can also promote/demote any user to Admin in 1 click directly from the People & Contacts tab.'}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
              <input
                type="text"
                dir="ltr"
                required
                value={newAdminUid}
                onChange={(e) => setNewAdminUid(e.target.value)}
                placeholder="Firebase User UID"
                className="px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs font-mono-num"
              />
              <input
                type="email"
                dir="ltr"
                required
                value={newAdminEmail}
                onChange={(e) => setNewAdminEmail(e.target.value)}
                placeholder="admin@email.com"
                className="px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs"
              />
              <input
                type="text"
                value={newAdminName}
                onChange={(e) => setNewAdminName(e.target.value)}
                placeholder={lang === 'ar' ? 'الاسم' : 'Name'}
                className="px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs"
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 text-xs font-semibold cursor-pointer"
              >
                {lang === 'ar' ? 'إضافة مسؤول' : 'Grant Admin'}
              </button>
            </div>
            {admins.length > 0 && (
              <div className="pt-2 space-y-1.5">
                {admins.map((a) => (
                  <div
                    key={a.uid}
                    className="flex items-center justify-between text-xs p-2 rounded-lg bg-zinc-50 dark:bg-zinc-950"
                  >
                    <span>
                      {a.name} · <span className="font-mono-num text-zinc-500">{a.email}</span>
                    </span>
                    {a.uid !== firebaseUser.uid && (
                      <button
                        type="button"
                        onClick={async () => {
                          await adminRemoveSubAdmin(a.uid, adminActor);
                          await syncAdminNotifyUid(a.uid, 'remove');
                          void loadAdminData();
                        }}
                        className="text-red-600 hover:underline cursor-pointer"
                      >
                        {lang === 'ar' ? 'إزالة' : 'Revoke'}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </form>

          <div className="border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 rounded-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-zinc-200 dark:border-zinc-800 font-bold text-sm flex items-center gap-2">
              <Activity className="w-4 h-4" />
              <span>{lang === 'ar' ? 'سجل العمليات الإدارية (Audit Log)' : 'Admin Audit Log'}</span>
            </div>
            <div className="divide-y divide-zinc-100 dark:divide-zinc-800 max-h-96 overflow-y-auto text-xs">
              {auditLogs.map((log) => (
                <div key={log.id} className="p-3.5 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-mono-num font-semibold text-amber-700 dark:text-amber-400 me-2">
                      {log.action}
                    </span>
                    <span className="text-zinc-700 dark:text-zinc-300">{log.summary}</span>
                  </div>
                  <div className="text-zinc-400 font-mono-num">
                    {log.adminEmail} · {log.createdAt.slice(0, 16).replace('T', ' ')}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Package Editor Modal */}
      {editingPkg && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 overflow-y-auto">
          <form
            onSubmit={handleSavePackage}
            className="w-full max-w-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-6 space-y-5 my-8 max-h-[90vh] overflow-y-auto"
          >
            <div>
              <h3 className="text-lg font-bold text-zinc-900 dark:text-zinc-50">
                {lang === 'ar' ? 'إعدادات الباقة وحدود الصلاحيات' : 'Configure Package & Quotas'}
              </h3>
              <p className="text-xs text-zinc-500 mt-0.5">
                {lang === 'ar'
                  ? 'كل حقل موضح بعنوان ثابت فوقه لسهولة التعديل دون الحاجة لتعديل الكود.'
                  : 'Every field has a permanent label so pricing, limits, and theme styling stay clear.'}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  {lang === 'ar' ? 'اسم الباقة (بالعربية)' : 'Package Name (Arabic)'}
                </label>
                <input
                  type="text"
                  required
                  value={editingPkg.nameAr}
                  onChange={(e) => setEditingPkg({ ...editingPkg, nameAr: e.target.value })}
                  placeholder={lang === 'ar' ? 'اسم الباقة (مثال: الماسية)' : 'e.g. الباقة الماسية'}
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent"
                />
              </div>

              <div>
                <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  {lang === 'ar' ? 'اسم الباقة (بالإنجليزية)' : 'Package Name (English)'}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  required
                  value={editingPkg.nameEn}
                  onChange={(e) => setEditingPkg({ ...editingPkg, nameEn: e.target.value })}
                  placeholder="e.g. Diamond Photographers"
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent"
                />
              </div>

              <div>
                <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  {lang === 'ar' ? 'الشعار المختصر (AR)' : 'Tagline (AR)'}
                </label>
                <input
                  type="text"
                  value={editingPkg.taglineAr || ''}
                  onChange={(e) => setEditingPkg({ ...editingPkg, taglineAr: e.target.value })}
                  placeholder={lang === 'ar' ? 'مثال: أعلى ظهور وتواصل كامل' : 'Short Arabic tagline'}
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent"
                />
              </div>

              <div>
                <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  {lang === 'ar' ? 'الشعار المختصر (EN)' : 'Tagline (EN)'}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={editingPkg.taglineEn || ''}
                  onChange={(e) => setEditingPkg({ ...editingPkg, taglineEn: e.target.value })}
                  placeholder="e.g. Top placement & direct phone"
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent"
                />
              </div>

              <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                    {lang === 'ar' ? 'الوصف (AR)' : 'Description (AR)'}
                  </label>
                  <textarea
                    rows={2}
                    value={editingPkg.descriptionAr || ''}
                    onChange={(e) => setEditingPkg({ ...editingPkg, descriptionAr: e.target.value })}
                    placeholder={lang === 'ar' ? 'اشرح مميزات الباقة للمصورين...' : 'Arabic description'}
                    className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                    {lang === 'ar' ? 'الوصف (EN)' : 'Description (EN)'}
                  </label>
                  <textarea
                    rows={2}
                    dir="ltr"
                    value={editingPkg.descriptionEn || ''}
                    onChange={(e) => setEditingPkg({ ...editingPkg, descriptionEn: e.target.value })}
                    placeholder="English summary for photographers..."
                    className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  {lang === 'ar' ? 'الشكل البصري لبطاقة الباقة' : 'Card Visual Theme Preset'}
                </label>
                <select
                  value={editingPkg.themePreset || 'platinum_studio'}
                  onChange={(e) =>
                    setEditingPkg({
                      ...editingPkg,
                      themePreset: e.target.value as PackageThemePreset,
                    })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                >
                  <option value="obsidian_gold">
                    {lang === 'ar' ? 'داكن فاخر بلمسات ذهبية (Obsidian Gold)' : 'Obsidian Gold (Dark Luxury)'}
                  </option>
                  <option value="champagne_editorial">
                    {lang === 'ar' ? 'عاجي تحريري دافئ (Champagne Editorial)' : 'Champagne Editorial (Warm Gold)'}
                  </option>
                  <option value="platinum_studio">
                    {lang === 'ar' ? 'بلاتيني استوديو عصري (Platinum Studio)' : 'Platinum Studio (Clean Slate)'}
                  </option>
                  <option value="minimal_slate">
                    {lang === 'ar' ? 'بسيط ومحايد (Minimal Slate)' : 'Minimal Slate (Starter)'}
                  </option>
                </select>
              </div>

              <div>
                <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  {lang === 'ar' ? 'ترتيب الظهور في الرئيسية' : 'Home Section Display Order'}
                </label>
                <input
                  type="number"
                  min="1"
                  required
                  value={editingPkg.homeOrder}
                  onChange={(e) =>
                    setEditingPkg({ ...editingPkg, homeOrder: Number(e.target.value) || 1 })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent font-mono-num"
                />
              </div>

              <div>
                <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  {lang === 'ar' ? 'السعر الأساسي (EGP)' : 'Base Price (EGP)'}
                </label>
                <input
                  type="number"
                  min="0"
                  required
                  value={editingPkg.price}
                  onChange={(e) => setEditingPkg({ ...editingPkg, price: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent font-mono-num"
                />
              </div>

              <div>
                <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  {lang === 'ar' ? 'سعر الخصم (اختياري)' : 'Discount Price (Optional)'}
                </label>
                <input
                  type="number"
                  min="0"
                  value={editingPkg.discountPrice ?? ''}
                  onChange={(e) =>
                    setEditingPkg({
                      ...editingPkg,
                      discountPrice: e.target.value === '' ? undefined : Number(e.target.value),
                    })
                  }
                  placeholder={lang === 'ar' ? 'اتركه فارغاً بدون خصم' : 'Leave blank for no discount'}
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent font-mono-num"
                />
              </div>

              <div>
                <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  {lang === 'ar' ? 'مدة الاشتراك الافتراضية (بالأيام)' : 'Default Duration (Days)'}
                </label>
                <input
                  type="number"
                  min="1"
                  required
                  value={editingPkg.durationDays}
                  onChange={(e) =>
                    setEditingPkg({ ...editingPkg, durationDays: Number(e.target.value) || 30 })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent font-mono-num"
                />
              </div>

              <div>
                <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  {lang === 'ar' ? 'عدد المصورين الظاهرين في الرئيسية' : 'Home Display Limit (Photographers)'}
                </label>
                <input
                  type="number"
                  min="1"
                  value={editingPkg.homeDisplayLimit || 10}
                  onChange={(e) =>
                    setEditingPkg({
                      ...editingPkg,
                      homeDisplayLimit: Number(e.target.value) || 10,
                    })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent font-mono-num"
                />
              </div>

              {/* Numeric Quotas Section with explicit Arabic/English labels */}
              <div>
                <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  {lang === 'ar' ? 'الحد الأقصى للصور في المعرض (Max Photos)' : 'Max Gallery Photos'}
                </label>
                <input
                  type="number"
                  min="0"
                  value={editingPkg.limits.maxPhotos}
                  onChange={(e) =>
                    setEditingPkg({
                      ...editingPkg,
                      limits: { ...editingPkg.limits, maxPhotos: Number(e.target.value) },
                    })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent font-mono-num"
                />
              </div>

              <div>
                <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  {lang === 'ar' ? 'الحد الأقصى لفيديوهات يوتيوب (Max YouTube Videos)' : 'Max YouTube Videos'}
                </label>
                <input
                  type="number"
                  min="0"
                  value={editingPkg.limits.maxVideos}
                  onChange={(e) =>
                    setEditingPkg({
                      ...editingPkg,
                      limits: { ...editingPkg.limits, maxVideos: Number(e.target.value) },
                    })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent font-mono-num"
                />
              </div>

              <div>
                <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  {lang === 'ar' ? 'الحد الأقصى للمنشورات (Max Posts)' : 'Max Posts Allowed'}
                </label>
                <input
                  type="number"
                  min="0"
                  value={editingPkg.limits.maxPosts}
                  onChange={(e) =>
                    setEditingPkg({
                      ...editingPkg,
                      limits: { ...editingPkg.limits, maxPosts: Number(e.target.value) },
                    })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent font-mono-num"
                />
              </div>

              <div>
                <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1 inline-flex items-center gap-1.5">
                  <HardDrive className="w-3.5 h-3.5 text-amber-500" />
                  <span>
                    {lang === 'ar'
                      ? 'مساحة التخزين القصوى (ميجا أو جيجا)'
                      : 'Max Storage Quota (MB / GB)'}
                  </span>
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={pkgStorageUnit === 'GB' ? 0.1 : 10}
                    step={pkgStorageUnit === 'GB' ? 0.5 : 10}
                    dir="ltr"
                    value={
                      pkgStorageUnit === 'GB'
                        ? Number((editingPkg.limits.maxStorageMb / 1024).toFixed(2))
                        : editingPkg.limits.maxStorageMb
                    }
                    onChange={(e) => {
                      const raw = Math.max(0.1, Number(e.target.value) || 0);
                      const nextMb =
                        pkgStorageUnit === 'GB'
                          ? Math.max(10, Math.round(raw * 1024))
                          : Math.max(10, Math.round(raw));
                      setEditingPkg({
                        ...editingPkg,
                        limits: { ...editingPkg.limits, maxStorageMb: nextMb },
                      });
                    }}
                    className="flex-1 px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent font-mono-num"
                  />
                  <select
                    value={pkgStorageUnit}
                    onChange={(e) => setPkgStorageUnit(e.target.value === 'GB' ? 'GB' : 'MB')}
                    className="px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 font-mono-num font-semibold"
                  >
                    <option value="MB">MB</option>
                    <option value="GB">GB</option>
                  </select>
                </div>
                <p className="text-[11px] text-zinc-400 mt-1">
                  <BidiText>
                    {editingPkg.limits.maxStorageMb} MB ({Number((editingPkg.limits.maxStorageMb / 1024).toFixed(2))} GB)
                  </BidiText>
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-6 text-xs pt-2 border-t border-zinc-100 dark:border-zinc-800">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editingPkg.isActive}
                  onChange={(e) => setEditingPkg({ ...editingPkg, isActive: e.target.checked })}
                />
                <span>{lang === 'ar' ? 'الباقة مفعلة ومتاحة للاشتراك' : 'Active Package'}</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editingPkg.showOnHome}
                  onChange={(e) => setEditingPkg({ ...editingPkg, showOnHome: e.target.checked })}
                />
                <span>{lang === 'ar' ? 'إظهار قسم الباقة في الصفحة الرئيسية' : 'Show Section on Home'}</span>
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingPkg(null)}
                className="px-4 py-2 text-xs text-zinc-500 cursor-pointer"
              >
                {lang === 'ar' ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-lg bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 text-xs font-semibold cursor-pointer"
              >
                {lang === 'ar' ? 'حفظ الباقة' : 'Save Package'}
              </button>
            </div>
          </form>
        </div>
      )}
      {/* Change Admin Password Modal */}
      {changePassModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form
            onSubmit={handleChangeAdminPassword}
            className="w-full max-w-md bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-6 space-y-4"
          >
            <div className="flex items-center gap-2">
              <KeyRound className="w-5 h-5 text-amber-600" />
              <h3 className="text-base font-bold text-zinc-900 dark:text-zinc-50">
                {lang === 'ar' ? 'تغيير باسوورد الإدارة' : 'Change Admin Password'}
              </h3>
            </div>

            {passModalError && (
              <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
                {passModalError}
              </div>
            )}

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">
                  {lang === 'ar' ? 'الباسوورد الحالي' : 'Current Password'}
                </label>
                <input
                  type="password"
                  dir="ltr"
                  required
                  value={curPassInput}
                  onChange={(e) => setCurPassInput(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent font-mono-num"
                />
              </div>

              <div>
                <label className="block font-semibold mb-1">
                  {lang === 'ar' ? 'الباسوورد الجديد' : 'New Password'}
                </label>
                <input
                  type="password"
                  dir="ltr"
                  required
                  minLength={4}
                  value={newPassInput}
                  onChange={(e) => setNewPassInput(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent font-mono-num"
                />
              </div>

              <div>
                <label className="block font-semibold mb-1">
                  {lang === 'ar' ? 'تأكيد الباسوورد الجديد' : 'Confirm New Password'}
                </label>
                <input
                  type="password"
                  dir="ltr"
                  required
                  minLength={4}
                  value={confirmNewPassInput}
                  onChange={(e) => setConfirmNewPassInput(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent font-mono-num"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setChangePassModalOpen(false)}
                className="px-4 py-2 text-xs text-zinc-500 cursor-pointer"
              >
                {lang === 'ar' ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-lg bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 text-xs font-semibold cursor-pointer"
              >
                {lang === 'ar' ? 'حفظ الباسوورد' : 'Update Password'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* People Moderation Action Modal */}
      {moderationModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setModSubmitting(true);
              try {
                if (moderationModal.type === 'warn') {
                  await adminWarnUser({
                    user: moderationModal.user,
                    message: modReason.trim(),
                    admin: adminActor,
                  });
                  notifyToast(
                    lang === 'ar' ? 'تم إرسال التحذير للمستخدم بنجاح' : 'Warning sent',
                    'success'
                  );
                } else if (moderationModal.type === 'temp_ban') {
                  await adminTempBanUser({
                    user: moderationModal.user,
                    durationHours: modBanHours,
                    reason: modReason.trim(),
                    admin: adminActor,
                  });
                  notifyToast(
                    lang === 'ar' ? 'تم تنفيذ الحظر المؤقت بنجاح' : 'Temporary ban applied',
                    'info'
                  );
                } else if (moderationModal.type === 'report') {
                  await adminReportUser({
                    targetUid: moderationModal.targetUid,
                    targetName: moderationModal.targetName,
                    targetType: moderationModal.targetType,
                    reason: modReason.trim(),
                    details: modDetails.trim(),
                    admin: adminActor,
                  });
                  notifyToast(
                    lang === 'ar' ? 'تم تسجيل البلاغ الإداري بنجاح' : 'Admin report logged',
                    'success'
                  );
                } else if (moderationModal.type === 'plan') {
                  const chosenPkg = packages.find((p) => p.id === modPkgId);
                  await adminUpdatePhotographerPlan({
                    uid: moderationModal.uid,
                    packageId: modPkgId,
                    packageNameAr: chosenPkg?.nameAr,
                    packageNameEn: chosenPkg?.nameEn,
                    displayName: moderationModal.name,
                    phone: moderationModal.phone,
                    city: normalizeEgyptGovernorate(moderationModal.city, 'القاهرة'),
                    durationDays: modPkgDays,
                    isFeatured: modIsFeatured,
                    nameNeonGlow: modNeonGlow,
                    neonColor: modNeonColor,
                    admin: adminActor,
                  });
                  notifyToast(
                    lang === 'ar'
                      ? `تم تفعيل باقة ${chosenPkg?.nameAr || ''} لـ ${moderationModal.name} بنجاح`
                      : `Package activated for ${moderationModal.name}`,
                    'success'
                  );
                } else if (moderationModal.type === 'delete') {
                  const job = await adminDeleteUserAccount({
                    uid: moderationModal.user.uid,
                    email: moderationModal.user.email,
                    admin: adminActor,
                    adminVaultToken,
                  });
                  notifyToast(
                    lang === 'ar'
                      ? `تم حذف الحساب (${job.status}) · المجموعات المحذوفة: ${job.deletedCollections?.length || 0} · معلقات Cloudinary: ${job.pendingCloudinaryAssets?.length || 0}`
                      : `Account removed (${job.status})`,
                    'info'
                  );
                }
                setModerationModal(null);
                void loadAdminData();
              } catch (err: unknown) {
                notifyToast(err instanceof Error ? err.message : String(err), 'error');
              } finally {
                setModSubmitting(false);
              }
            }}
            className="w-full max-w-md bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-6 space-y-4 text-xs"
          >
            <h3 className="text-base font-bold text-zinc-900 dark:text-zinc-50">
              {moderationModal.type === 'warn' &&
                (lang === 'ar'
                  ? `إرسال تحذير رسمي إلى ${moderationModal.user.fullName}`
                  : `Warn ${moderationModal.user.fullName}`)}
              {moderationModal.type === 'temp_ban' &&
                (lang === 'ar'
                  ? `حظر مؤقت لـ ${moderationModal.user.fullName}`
                  : `Temp Ban ${moderationModal.user.fullName}`)}
              {moderationModal.type === 'report' &&
                (lang === 'ar'
                  ? `تسجيل بلاغ إداري على ${moderationModal.targetName}`
                  : `Report ${moderationModal.targetName}`)}
              {moderationModal.type === 'plan' &&
                (lang === 'ar'
                  ? `إدارة الباقة والنيون لـ ${moderationModal.name}`
                  : `Manage Plan & Neon: ${moderationModal.name}`)}
              {moderationModal.type === 'delete' &&
                (lang === 'ar'
                  ? `تأكيد حذف حساب ${moderationModal.user.fullName}`
                  : `Confirm Delete ${moderationModal.user.fullName}`)}
            </h3>

            {(moderationModal.type === 'warn' || moderationModal.type === 'temp_ban' || moderationModal.type === 'report') && (
              <div className="space-y-3">
                {moderationModal.type === 'temp_ban' && (
                  <div>
                    <label className="block font-semibold mb-1">
                      {lang === 'ar' ? 'مدة الحظر المؤقت' : 'Ban Duration'}
                    </label>
                    <select
                      value={modBanHours}
                      onChange={(e) => setModBanHours(Number(e.target.value))}
                      className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                    >
                      <option value={1}>{lang === 'ar' ? 'ساعة واحدة' : '1 Hour'}</option>
                      <option value={24}>{lang === 'ar' ? '24 ساعة (يوم واحد)' : '24 Hours (1 Day)'}</option>
                      <option value={72}>{lang === 'ar' ? '3 أيام' : '3 Days'}</option>
                      <option value={168}>{lang === 'ar' ? 'أسبوع كامل (7 أيام)' : '7 Days'}</option>
                      <option value={720}>{lang === 'ar' ? 'شهر كامل (30 يوماً)' : '30 Days'}</option>
                    </select>
                  </div>
                )}

                <div>
                  <label className="block font-semibold mb-1">
                    {moderationModal.type === 'warn'
                      ? lang === 'ar'
                        ? 'نص رسالة التحذير'
                        : 'Warning Message'
                      : lang === 'ar'
                      ? 'السبب / العنوان'
                      : 'Reason'}
                  </label>
                  <textarea
                    rows={3}
                    required
                    value={modReason}
                    onChange={(e) => setModReason(e.target.value)}
                    placeholder={
                      moderationModal.type === 'warn'
                        ? lang === 'ar'
                          ? 'مثال: يرجى الالتزام بسياسات النشر وعدم رفع صور مخالفة...'
                          : 'Please follow community guidelines...'
                        : lang === 'ar'
                        ? 'اذكر سبب الإجراء بوضوح...'
                        : 'Enter clear reason...'
                    }
                    className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent"
                  />
                </div>

                {moderationModal.type === 'report' && (
                  <div>
                    <label className="block font-semibold mb-1">
                      {lang === 'ar' ? 'تفاصيل إضافية (اختياري)' : 'Additional Details'}
                    </label>
                    <textarea
                      rows={2}
                      value={modDetails}
                      onChange={(e) => setModDetails(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent"
                    />
                  </div>
                )}
              </div>
            )}

            {moderationModal.type === 'plan' && (
              <div className="space-y-3">
                <div>
                  <label className="block font-semibold mb-1">
                    {lang === 'ar' ? 'اختر الباقة' : 'Package'}
                  </label>
                  <select
                    value={modPkgId}
                    onChange={(e) => setModPkgId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                  >
                    {packages.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.nameAr} ({p.nameEn})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold mb-1">
                    {lang === 'ar' ? 'مدة الاشتراك (بالأيام)' : 'Duration (Days)'}
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={modPkgDays}
                    onChange={(e) => setModPkgDays(Number(e.target.value) || 30)}
                    className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent font-mono-num"
                  />
                </div>
                <div className="flex flex-wrap gap-4 pt-1">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={modIsFeatured}
                      onChange={(e) => setModIsFeatured(e.target.checked)}
                    />
                    <span>{lang === 'ar' ? 'مصور مميز' : 'Featured'}</span>
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={modNeonGlow}
                      onChange={(e) => setModNeonGlow(e.target.checked)}
                    />
                    <span>{lang === 'ar' ? 'إفكت النيون' : 'Neon Glow'}</span>
                  </label>
                </div>
                <div>
                  <label className="block font-semibold mb-1.5">
                    {lang === 'ar' ? 'لون النيون' : 'Neon Color'}
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    {NEON_COLOR_PRESETS.map((c) => (
                      <button
                        key={c.hex}
                        type="button"
                        onClick={() => setModNeonColor(c.hex)}
                        style={{ backgroundColor: c.hex }}
                        className={`w-6 h-6 rounded-full cursor-pointer ${
                          modNeonColor.toUpperCase() === c.hex.toUpperCase()
                            ? 'ring-2 ring-offset-2 ring-zinc-900 dark:ring-white'
                            : ''
                        }`}
                      />
                    ))}
                    <input
                      type="color"
                      value={modNeonColor}
                      onChange={(e) => setModNeonColor(e.target.value)}
                      className="w-7 h-7 p-0 border-0 bg-transparent cursor-pointer"
                    />
                  </div>
                </div>
              </div>
            )}

            {moderationModal.type === 'delete' && (
              <p className="text-red-600 dark:text-red-400 leading-relaxed">
                {lang === 'ar'
                  ? `سيتم حذف ملف ${moderationModal.user.fullName} (${moderationModal.user.email}) وملف المصور المرتبط به نهائياً من قاعدة البيانات.`
                  : `This will permanently delete ${moderationModal.user.fullName} (${moderationModal.user.email}) and any linked photographer profile.`}
              </p>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModerationModal(null)}
                className="px-4 py-2 text-zinc-500 cursor-pointer"
              >
                {lang === 'ar' ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={modSubmitting}
                className={`px-5 py-2 rounded-lg text-xs font-bold cursor-pointer ${
                  moderationModal.type === 'delete' || moderationModal.type === 'temp_ban'
                    ? 'bg-red-600 text-white'
                    : 'bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950'
                }`}
              >
                {modSubmitting
                  ? '...'
                  : moderationModal.type === 'delete'
                  ? lang === 'ar'
                    ? 'تأكيد الحذف'
                    : 'Confirm Delete'
                  : lang === 'ar'
                  ? 'تنفيذ الإجراء'
                  : 'Apply Action'}
              </button>
            </div>
          </form>
        </div>
      )}
    </main>
  );
};
