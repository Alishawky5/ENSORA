import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Crown,
  Minus,
  RefreshCw,
  Send,
  ShieldCheck,
  Tag,
  UserCheck,
  Wallet,
  X,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import {
  createPaymentRequest,
  fetchUserPaymentRequests,
  validatePromoCodeForOrder,
} from '../lib/firestoreService';
import { PAYMENT_METHODS, t } from '../lib/i18n';
import { BidiText } from './BidiText';
import {
  PackageThemePreset,
  PaymentMethodKey,
  PaymentRequest,
  PromoCode,
  SubscriptionPackage,
} from '../types/platform';

function getTierBadgeStyle(preset: PackageThemePreset | undefined) {
  switch (preset) {
    case 'obsidian_gold':
      return 'bg-zinc-900 text-amber-400 border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-300';
    case 'champagne_editorial':
      return 'bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-700/60';
    case 'platinum_studio':
      return 'bg-slate-100 text-slate-800 border-slate-300 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700';
    default:
      return 'bg-zinc-100 text-zinc-700 border-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700';
  }
}

export const PlansView: React.FC = () => {
  const {
    lang,
    firebaseUser,
    userProfile,
    photographers,
    packages,
    featureDefinitions,
    batches,
    platformSettings,
    plansGateReason,
    clearPlansGateReason,
    navigateTo,
    openAuthModal,
    notifyToast,
  } = useApp();

  const activePackages = useMemo(
    () => [...packages].filter((p) => p.isActive).sort((a, b) => a.homeOrder - b.homeOrder),
    [packages]
  );

  // Strict conditional filter: ONLY wallets that have an Admin-configured account/number appear
  const activePaymentMethods = useMemo(
    () =>
      PAYMENT_METHODS.map((pm) => ({
        ...pm,
        accountValue: (platformSettings?.paymentMethods?.[pm.key] || '').trim(),
      })).filter((pm) => pm.accountValue.length > 0),
    [platformSettings?.paymentMethods]
  );

  const myPhotographer = useMemo(
    () => (firebaseUser ? photographers.find((p) => p.uid === firebaseUser.uid) || null : null),
    [firebaseUser, photographers]
  );

  // Midasbuy-style Step 1 (Plan) & Step 2 (Payment Method) & Step 3 (Order Summary)
  const [selectedPkgId, setSelectedPkgId] = useState<string>('');
  const [selectedWalletKey, setSelectedWalletKey] = useState<PaymentMethodKey | ''>('');
  const [senderRefInput, setSenderRefInput] = useState('');
  const [notesInput, setNotesInput] = useState('');
  const [submittingReq, setSubmittingReq] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [myPaymentRequests, setMyPaymentRequests] = useState<PaymentRequest[]>([]);
  const [loadingReqs, setLoadingReqs] = useState(false);

  // Promo code state for package checkout
  const [promoCodeInput, setPromoCodeInput] = useState('');
  const [applyingPromo, setApplyingPromo] = useState(false);
  const [promoError, setPromoError] = useState<string | null>(null);
  const [appliedPromo, setAppliedPromo] = useState<{
    promo: PromoCode;
    originalAmount: number;
    discountAmount: number;
    finalAmount: number;
  } | null>(null);

  // Auto-select first paid plan (or first plan) for immediate Midasbuy checkout experience
  useEffect(() => {
    if (activePackages.length === 0) return;
    const exists = activePackages.some((p) => p.id === selectedPkgId);
    if (!exists) {
      const firstPaid =
        activePackages.find((p) => (p.discountPrice ?? p.price) > 0) || activePackages[0];
      setSelectedPkgId(firstPaid.id);
    }
  }, [activePackages, selectedPkgId]);

  // Auto-select first configured payment wallet when available
  useEffect(() => {
    if (activePaymentMethods.length === 0) {
      if (selectedWalletKey !== '') setSelectedWalletKey('');
      return;
    }
    const stillValid = activePaymentMethods.some((m) => m.key === selectedWalletKey);
    if (!stillValid) {
      setSelectedWalletKey(activePaymentMethods[0].key);
    }
  }, [activePaymentMethods, selectedWalletKey]);

  const loadMyRequests = useCallback(async () => {
    if (!firebaseUser) {
      setMyPaymentRequests([]);
      return;
    }
    setLoadingReqs(true);
    try {
      const list = await fetchUserPaymentRequests(firebaseUser.uid);
      setMyPaymentRequests(list);
    } finally {
      setLoadingReqs(false);
    }
  }, [firebaseUser]);

  useEffect(() => {
    void loadMyRequests();
  }, [loadMyRequests]);

  const selectedPkg: SubscriptionPackage | undefined =
    activePackages.find((p) => p.id === selectedPkgId) || activePackages[0];
  const selectedWallet =
    activePaymentMethods.find((m) => m.key === selectedWalletKey) || activePaymentMethods[0];

  const effectivePrice = selectedPkg ? selectedPkg.discountPrice ?? selectedPkg.price : 0;
  const finalPayableAmount = appliedPromo ? appliedPromo.finalAmount : effectivePrice;
  const hasDiscount = Boolean(
    selectedPkg &&
      typeof selectedPkg.discountPrice === 'number' &&
      selectedPkg.discountPrice < selectedPkg.price
  );
  const savingsAmount =
    selectedPkg && hasDiscount ? Math.max(0, selectedPkg.price - effectivePrice) : 0;

  useEffect(() => {
    setAppliedPromo(null);
    setPromoError(null);
  }, [selectedPkgId]);

  const handleApplyPackagePromo = async () => {
    if (!firebaseUser) {
      openAuthModal('signin');
      return;
    }
    if (!selectedPkg || effectivePrice <= 0) return;
    setPromoError(null);
    setApplyingPromo(true);
    try {
      const res = await validatePromoCodeForOrder({
        code: promoCodeInput,
        context: 'packages',
        amount: effectivePrice,
      });
      setAppliedPromo({
        promo: res.promo,
        originalAmount: res.originalAmount,
        discountAmount: res.discountAmount,
        finalAmount: res.finalAmount,
      });
      notifyToast(
        lang === 'ar'
          ? `تم تطبيق كود الخصم (${res.code}) وتوفير ${res.discountAmount} ${selectedPkg.currency}`
          : `Promo ${res.code} applied (-${res.discountAmount} ${selectedPkg.currency})`,
        'success'
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setAppliedPromo(null);
      setPromoError(msg);
    } finally {
      setApplyingPromo(false);
    }
  };

  const currentPkgObj = myPhotographer
    ? packages.find((p) => p.id === myPhotographer.currentPackageId)
    : undefined;

  const handleSubmitTransferRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) {
      openAuthModal('signup');
      return;
    }
    if (!selectedPkg) return;

    if (effectivePrice <= 0) {
      if (userProfile?.role === 'photographer') {
        navigateTo('studio');
      } else {
        notifyToast(
          lang === 'ar'
            ? 'الباقة المجانية متاحة تلقائياً عند تسجيل حساب مصور'
            : 'Free tier is active automatically for photographer accounts',
          'info'
        );
      }
      return;
    }

    if (!selectedWallet) {
      notifyToast(
        lang === 'ar'
          ? 'لا توجد وسيلة دفع مضافة من الإدارة حالياً'
          : 'No payment wallet configured by Admin yet',
        'error'
      );
      return;
    }

    if (!senderRefInput.trim()) {
      notifyToast(
        lang === 'ar'
          ? 'يرجى إدخال رقم الموبايل المحوّل منه أو رقم مرجع التحويل'
          : 'Please enter sender phone or transfer reference',
        'error'
      );
      return;
    }

    setSubmittingReq(true);
    try {
      const matchingBatch = batches.find(
        (b) => b.packageId === selectedPkg.id && b.status === 'open'
      );
      const created = await createPaymentRequest({
        userId: firebaseUser.uid,
        userEmail: firebaseUser.email || '',
        userName: userProfile?.fullName || firebaseUser.displayName || firebaseUser.email || 'User',
        packageItem: selectedPkg,
        batchItem: matchingBatch || null,
        paymentMethodKey: selectedWallet.key,
        paymentMethodLabel: lang === 'ar' ? selectedWallet.labelAr : selectedWallet.labelEn,
        walletAccount: selectedWallet.accountValue,
        senderPhoneOrRef: senderRefInput.trim(),
        notes: notesInput.trim() || undefined,
        appliedPromo,
        adminNotifyUids: platformSettings?.adminNotifyUids,
      });
      setMyPaymentRequests((prev) => [created, ...prev]);
      setSenderRefInput('');
      setNotesInput('');
      setPromoCodeInput('');
      setAppliedPromo(null);
      setPromoError(null);
      notifyToast(
        lang === 'ar'
          ? 'تم إرسال طلب التحويل بنجاح وبانتظار قبول الإدارة'
          : 'Transfer request submitted and pending Admin approval',
        'success'
      );
    } catch (err: unknown) {
      notifyToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setSubmittingReq(false);
    }
  };

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 py-8 pb-20 space-y-12">
      {plansGateReason && (
        <div className="rounded-2xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-5 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 text-xs sm:text-sm font-semibold text-amber-900 dark:text-amber-200">
            <AlertCircle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />
            <span>{lang === 'ar' ? plansGateReason.ar : plansGateReason.en}</span>
          </div>
          <button
            type="button"
            onClick={clearPlansGateReason}
            aria-label="Close"
            className="p-1 rounded-lg text-amber-700 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/50 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Midasbuy-Style Top Store Header & Account Bar */}
      <section className="rounded-2xl bg-zinc-950 text-zinc-50 border border-zinc-800 p-6 sm:p-7 flex flex-wrap items-center justify-between gap-5 shadow-lg">
        <div className="space-y-2 max-w-2xl">
          <div className="inline-flex items-center gap-2 text-xs font-semibold text-amber-400">
            <Crown className="w-4 h-4" />
            <span>
              {lang === 'ar'
                ? 'مركز الباقات والاشتراك الفوري'
                : 'LINSORA Plans & Top-Up Checkout'}
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
            {t(lang, 'plansTitle')}
          </h1>
          <p className="text-xs sm:text-sm text-zinc-400">
            {lang === 'ar'
              ? 'اختر الباقة المناسبة، ثم اختر وسيلة الدفع المتاحة وأرسل طلب التحويل ليتم تفعيله من الإدارة.'
              : 'Select your plan, pick a configured payment method, and send your transfer request for Admin approval.'}
          </p>
        </div>

        {/* Account Verification Strip */}
        <div className="rounded-xl bg-zinc-900 border border-zinc-800 px-4 py-3 min-w-[250px] space-y-1.5">
          {firebaseUser ? (
            <>
              <div className="flex items-center gap-2 text-xs text-emerald-400 font-semibold">
                <UserCheck className="w-4 h-4" />
                <span>
                  {userProfile?.fullName || firebaseUser.displayName || firebaseUser.email}
                </span>
              </div>
              <div className="text-[11px] text-zinc-400 font-mono-num truncate">
                {firebaseUser.email}
              </div>
              {currentPkgObj && (
                <div className="text-[11px] text-amber-400 font-semibold pt-0.5">
                  {lang === 'ar' ? 'الباقة الحالية:' : 'Current Plan:'}{' '}
                  {lang === 'ar' ? currentPkgObj.nameAr : currentPkgObj.nameEn}
                </div>
              )}
            </>
          ) : (
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-zinc-300">
                {lang === 'ar' ? 'سجّل دخولك للاشتراك' : 'Sign in to subscribe'}
              </span>
              <button
                type="button"
                onClick={() => openAuthModal('signin')}
                className="px-3 py-1.5 rounded-lg bg-amber-500 text-zinc-950 text-xs font-bold cursor-pointer"
              >
                {t(lang, 'signIn')}
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Midasbuy-Style 2-Column Interactive Checkout (Steps 1, 2, 3) */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left/Main Column: Step 1 (Plans Grid) + Step 2 (Payment Methods Grid) */}
        <div className="lg:col-span-8 space-y-6">
          {/* STEP 1: Select Package / Plan */}
          <div className="border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base sm:text-lg font-bold flex items-center gap-2.5">
                <span className="w-6 h-6 rounded-lg bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 text-xs font-mono-num font-bold inline-flex items-center justify-center">
                  1
                </span>
                <span>{lang === 'ar' ? 'اختر الخطة أو الباقة' : 'Select Your Plan'}</span>
              </h2>
              <span className="text-xs text-zinc-500 font-mono-num">
                {activePackages.length} {lang === 'ar' ? 'باقات' : 'plans'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {activePackages.map((pkg) => {
                const price = pkg.discountPrice ?? pkg.price;
                const discounted =
                  typeof pkg.discountPrice === 'number' && pkg.discountPrice < pkg.price;
                const pctOff =
                  discounted && pkg.price > 0
                    ? Math.round(((pkg.price - price) / pkg.price) * 100)
                    : 0;
                const isSelected = selectedPkg?.id === pkg.id;

                return (
                  <button
                    key={pkg.id}
                    type="button"
                    onClick={() => setSelectedPkgId(pkg.id)}
                    className={`relative text-start rounded-2xl border p-4 sm:p-5 transition-all cursor-pointer flex flex-col justify-between gap-3 ${
                      isSelected
                        ? 'border-amber-500 ring-2 ring-amber-500/25 bg-amber-50/40 dark:bg-amber-950/20 shadow-sm'
                        : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50/40 dark:bg-zinc-950/40 hover:border-zinc-300 dark:hover:border-zinc-700'
                    }`}
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold ${getTierBadgeStyle(
                            pkg.themePreset
                          )}`}
                        >
                          {lang === 'ar'
                            ? pkg.taglineAr || `${pkg.durationDays} يوم`
                            : pkg.taglineEn || `${pkg.durationDays} days`}
                        </span>

                        <div className="flex items-center gap-1.5">
                          {pctOff > 0 && (
                            <span className="px-2 py-0.5 rounded-md bg-emerald-600 text-white text-[10px] font-mono-num font-bold">
                              -{pctOff}%
                            </span>
                          )}
                          {isSelected && (
                            <CheckCircle2 className="w-5 h-5 text-amber-500 shrink-0" />
                          )}
                        </div>
                      </div>

                      <div>
                        <h3 className="text-base font-bold text-zinc-900 dark:text-zinc-50 flex items-center gap-1.5">
                          {pkg.themePreset === 'obsidian_gold' && (
                            <Crown className="w-4 h-4 text-amber-500 shrink-0" />
                          )}
                          <span>{lang === 'ar' ? pkg.nameAr : pkg.nameEn}</span>
                        </h3>
                        {(pkg.descriptionAr || pkg.descriptionEn) && (
                          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1 line-clamp-2">
                            {lang === 'ar' ? pkg.descriptionAr : pkg.descriptionEn}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="pt-3 border-t border-zinc-200/70 dark:border-zinc-800 space-y-2">
                      <div className="flex items-baseline justify-between gap-2">
                        <div className="flex items-baseline gap-2 font-mono-num">
                          <span className="text-xl font-bold text-zinc-900 dark:text-zinc-50">
                            {price === 0
                              ? lang === 'ar'
                                ? 'مجاناً'
                                : 'Free'
                              : `${price} ${pkg.currency}`}
                          </span>
                          {discounted && (
                            <span className="text-xs line-through text-zinc-400">
                              {pkg.price} {pkg.currency}
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] text-zinc-500 font-mono-num">
                          {pkg.durationDays} {lang === 'ar' ? 'يوم' : 'd'}
                        </span>
                      </div>

                      <div className="flex flex-wrap gap-2 text-[11px] text-zinc-600 dark:text-zinc-400 font-mono-num">
                        <span>
                          {lang === 'ar' ? 'صور:' : 'Photos:'} <BidiText>{pkg.limits.maxPhotos}</BidiText>
                        </span>
                        <span>·</span>
                        <span>
                          {lang === 'ar' ? 'يوتيوب:' : 'YouTube:'} <BidiText>{pkg.limits.maxVideos}</BidiText>
                        </span>
                        <span>·</span>
                        <BidiText>
                          {pkg.limits.maxStorageMb >= 1024
                            ? `${(pkg.limits.maxStorageMb / 1024).toFixed(1)} GB`
                            : `${pkg.limits.maxStorageMb} MB`}
                        </BidiText>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* STEP 2: Midasbuy-Style Active Payment Method Selector */}
          <div className="border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base sm:text-lg font-bold flex items-center gap-2.5">
                <span className="w-6 h-6 rounded-lg bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 text-xs font-mono-num font-bold inline-flex items-center justify-center">
                  2
                </span>
                <span>{lang === 'ar' ? 'اختر طريقة الدفع' : 'Select Payment Method'}</span>
              </h2>
              <span className="text-[11px] text-zinc-500">
                {lang === 'ar'
                  ? 'تظهر فقط الوسائل المضاف أرقامها في الإدارة'
                  : 'Showing only methods configured by Admin'}
              </span>
            </div>

            {effectivePrice <= 0 ? (
              <div className="p-4 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-600 dark:text-zinc-400">
                {lang === 'ar'
                  ? 'الباقة المختارة مجانية ولا تتطلب الدفع. يمكنك اختيار أي باقة مدفوعة بالأعلى لإظهار طرق الدفع المتاحة.'
                  : 'This selected plan is free and requires no transfer. Select a paid tier above to choose a payment wallet.'}
              </div>
            ) : activePaymentMethods.length === 0 ? (
              <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 space-y-1">
                <div className="font-bold">
                  {lang === 'ar'
                    ? 'لم يتم إضافة أرقام محافظ إلكترونية في الإدارة بعد'
                    : 'No payment wallet numbers configured in Admin yet'}
                </div>
                <p>
                  {lang === 'ar'
                    ? 'بمجرد إضافة أرقام فودافون كاش أو اتصالات كاش أو أورانج كاش أو وي باي أو إنستا باي أو فوري داخل الإدارة، ستظهر هنا تلقائياً.'
                    : 'Configured payment methods added inside Admin settings appear here automatically.'}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                {activePaymentMethods.map((pm) => {
                  const selected = selectedWallet?.key === pm.key;
                  return (
                    <button
                      key={pm.key}
                      type="button"
                      onClick={() => setSelectedWalletKey(pm.key)}
                      className={`p-3.5 rounded-xl border text-start transition-all cursor-pointer flex items-center justify-between gap-2.5 ${
                        selected
                          ? 'border-amber-500 ring-2 ring-amber-500/25 bg-amber-50/70 dark:bg-amber-950/30 shadow-sm'
                          : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-950/50 hover:border-zinc-300 dark:hover:border-zinc-700'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`w-9 h-9 rounded-lg border font-mono-num text-xs font-extrabold flex items-center justify-center shrink-0 ${pm.accentClass}`}
                        >
                          {pm.badge}
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-zinc-900 dark:text-zinc-100 truncate">
                            {lang === 'ar' ? pm.labelAr : pm.labelEn}
                          </div>
                          <div className="text-[10px] text-zinc-500">
                            {lang === 'ar' ? 'تحويل إلكتروني' : 'Direct Wallet'}
                          </div>
                        </div>
                      </div>
                      {selected && <CheckCircle2 className="w-4 h-4 text-amber-500 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Sticky Right Column: Step 3 (Midasbuy Order Summary & Transfer Submission) */}
        <form
          onSubmit={handleSubmitTransferRequest}
          className="lg:col-span-4 lg:sticky lg:top-20 border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 rounded-2xl p-5 sm:p-6 space-y-5 shadow-sm"
        >
          <div className="flex items-center justify-between border-b border-zinc-100 dark:border-zinc-800 pb-3.5">
            <h2 className="text-base font-bold flex items-center gap-2">
              <span className="w-6 h-6 rounded-lg bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 text-xs font-mono-num font-bold inline-flex items-center justify-center">
                3
              </span>
              <span>{lang === 'ar' ? 'ملخص الطلب والدفع' : 'Order Summary'}</span>
            </h2>
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
          </div>

          {selectedPkg ? (
            <div className="space-y-4 text-xs">
              {/* Selected Item Card */}
              <div className="p-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-zinc-500">{lang === 'ar' ? 'الباقة:' : 'Selected Plan:'}</span>
                  <span className="font-bold text-zinc-900 dark:text-zinc-50">
                    {lang === 'ar' ? selectedPkg.nameAr : selectedPkg.nameEn}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-zinc-500">{lang === 'ar' ? 'المدة:' : 'Duration:'}</span>
                  <span className="font-mono-num font-semibold">
                    {selectedPkg.durationDays} {lang === 'ar' ? 'يوم' : 'days'}
                  </span>
                </div>
                {savingsAmount > 0 && (
                  <div className="flex items-center justify-between text-emerald-600 dark:text-emerald-400">
                    <span>{lang === 'ar' ? 'خصم الباقة:' : 'Plan Savings:'}</span>
                    <span className="font-mono-num font-bold">
                      -{savingsAmount} {selectedPkg.currency}
                    </span>
                  </div>
                )}
                {appliedPromo && (
                  <div className="flex items-center justify-between text-emerald-600 dark:text-emerald-400">
                    <span className="inline-flex items-center gap-1 font-semibold">
                      <Tag className="w-3 h-3" />
                      <span>
                        {lang === 'ar' ? 'كود الخصم' : 'Promo'} ({appliedPromo.promo.code}):
                      </span>
                    </span>
                    <span className="font-mono-num font-bold">
                      -{appliedPromo.discountAmount} {selectedPkg.currency}
                    </span>
                  </div>
                )}
                <div className="pt-2 border-t border-zinc-200 dark:border-zinc-800 flex items-baseline justify-between">
                  <span className="font-semibold text-zinc-700 dark:text-zinc-300">
                    {lang === 'ar' ? 'الإجمالي المطلوب:' : 'Total Amount:'}
                  </span>
                  <div className="text-end">
                    {appliedPromo && appliedPromo.discountAmount > 0 && (
                      <div className="text-[11px] line-through text-zinc-400 font-mono-num">
                        {effectivePrice} {selectedPkg.currency}
                      </div>
                    )}
                    <span className="text-xl font-bold font-mono-num text-amber-700 dark:text-amber-400">
                      {finalPayableAmount === 0
                        ? lang === 'ar'
                          ? 'مجاناً'
                          : 'Free'
                        : `${finalPayableAmount} ${selectedPkg.currency}`}
                    </span>
                  </div>
                </div>
              </div>

              {/* Promo Discount Code Box */}
              {effectivePrice > 0 && (
                <div className="p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-950/60 space-y-2">
                  <label className="block text-[11px] font-bold text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
                    <Tag className="w-3.5 h-3.5 text-amber-600" />
                    <span>{lang === 'ar' ? 'هل لديك كود خصم؟' : 'Have a promo code?'}</span>
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      dir="ltr"
                      value={promoCodeInput}
                      onChange={(e) => setPromoCodeInput(e.target.value.toUpperCase())}
                      placeholder="LINSORA20"
                      disabled={Boolean(appliedPromo)}
                      className="flex-1 min-w-0 px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono-num uppercase"
                    />
                    {appliedPromo ? (
                      <button
                        type="button"
                        onClick={() => {
                          setAppliedPromo(null);
                          setPromoError(null);
                          setPromoCodeInput('');
                        }}
                        className="px-3 py-2 rounded-lg border border-red-200 dark:border-red-900 text-red-600 dark:text-red-400 text-[11px] font-semibold cursor-pointer shrink-0"
                      >
                        {lang === 'ar' ? 'إزالة' : 'Remove'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={applyingPromo || !promoCodeInput.trim()}
                        onClick={() => void handleApplyPackagePromo()}
                        className="px-3.5 py-2 rounded-lg bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 text-[11px] font-bold cursor-pointer disabled:opacity-45 shrink-0"
                      >
                        {applyingPromo ? '...' : lang === 'ar' ? 'تطبيق' : 'Apply'}
                      </button>
                    )}
                  </div>
                  {promoError && (
                    <p className="text-[11px] text-red-600 dark:text-red-400">{promoError}</p>
                  )}
                  {appliedPromo && (
                    <p className="text-[11px] text-emerald-700 dark:text-emerald-400 font-semibold">
                      {lang === 'ar' ? appliedPromo.promo.titleAr : appliedPromo.promo.titleEn} ·{' '}
                      {lang === 'ar' ? 'خصم مفعّل' : 'Active discount'}
                    </p>
                  )}
                </div>
              )}

              {/* Target Wallet Account & Transfer Form */}
              {finalPayableAmount > 0 && selectedWallet && (
                <>
                  <div className="p-3.5 rounded-xl border border-amber-300 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-amber-950 dark:text-amber-200 flex items-center gap-1.5">
                        <Wallet className="w-3.5 h-3.5" />
                        <span>{lang === 'ar' ? selectedWallet.labelAr : selectedWallet.labelEn}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard?.writeText(selectedWallet.accountValue);
                          setCopiedKey(selectedWallet.key);
                          notifyToast(
                            lang === 'ar' ? 'تم نسخ رقم التحويل' : 'Account copied',
                            'success'
                          );
                          setTimeout(() => setCopiedKey(null), 1800);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-white dark:bg-zinc-900 border border-amber-200 dark:border-amber-800 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Copy className="w-3 h-3" />
                        <span>
                          {copiedKey === selectedWallet.key
                            ? lang === 'ar'
                              ? 'تم النسخ'
                              : 'Copied'
                            : lang === 'ar'
                            ? 'نسخ'
                            : 'Copy'}
                        </span>
                      </button>
                    </div>
                    <div className="text-[11px] text-amber-900/80 dark:text-amber-300/80">
                      {lang === 'ar'
                        ? 'حوّل المبلغ على الرقم / الحساب التالي:'
                        : 'Transfer the total amount to:'}
                    </div>
                    <div
                      className="text-base font-bold font-mono-num text-zinc-900 dark:text-white select-all"
                      dir="ltr"
                    >
                      {selectedWallet.accountValue}
                    </div>
                  </div>

                  <div className="space-y-3">
                    <div>
                      <label className="block font-semibold mb-1 text-zinc-800 dark:text-zinc-200">
                        {lang === 'ar'
                          ? 'رقم الموبايل المحوّل منه أو رقم مرجع التحويل'
                          : 'Sender Mobile or Transfer Reference'}
                      </label>
                      <input
                        type="text"
                        dir="ltr"
                        required
                        value={senderRefInput}
                        onChange={(e) => setSenderRefInput(e.target.value)}
                        placeholder="010xxxxxxxx / TXN-12345"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs font-mono-num"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold mb-1 text-zinc-700 dark:text-zinc-300">
                        {lang === 'ar' ? 'ملاحظات (اختياري)' : 'Notes (Optional)'}
                      </label>
                      <input
                        type="text"
                        value={notesInput}
                        onChange={(e) => setNotesInput(e.target.value)}
                        placeholder={lang === 'ar' ? 'اسم المحوّل أو ملاحظة...' : 'Optional details...'}
                        className="w-full px-3.5 py-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs"
                      />
                    </div>
                  </div>
                </>
              )}

              <button
                type="submit"
                disabled={
                  submittingReq || (effectivePrice > 0 && activePaymentMethods.length === 0)
                }
                className="w-full py-3 px-4 rounded-xl bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 text-xs font-bold inline-flex items-center justify-center gap-2 hover:opacity-95 disabled:opacity-45 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>
                  {!firebaseUser
                    ? lang === 'ar'
                      ? 'سجّل الدخول للمتابعة'
                      : 'Sign In to Subscribe'
                    : effectivePrice <= 0
                    ? lang === 'ar'
                      ? 'فتح استوديو المصور'
                      : 'Open Studio'
                    : submittingReq
                    ? '...'
                    : lang === 'ar'
                    ? 'تأكيد وإرسال طلب التحويل'
                    : 'Confirm & Send Transfer Request'}
                </span>
              </button>

              {effectivePrice > 0 && (
                <p className="text-[11px] text-zinc-500 leading-relaxed text-center">
                  {lang === 'ar'
                    ? 'يصل الطلب فوراً للإدارة للمراجعة، وبمجرد القبول يتم تفعيل الباقة لحسابك عند تحديث الصفحة.'
                    : 'Your request goes to Admin for review. Refresh after approval to unlock features.'}
                </p>
              )}
            </div>
          ) : null}
        </form>
      </section>

      {/* Signed-in User Payment / Transfer Requests Status */}
      {firebaseUser && myPaymentRequests.length > 0 && (
        <section className="border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold flex items-center gap-2">
              <Send className="w-4 h-4 text-amber-600" />
              <span>
                {lang === 'ar'
                  ? 'حالة طلبات التحويل والاشتراك الخاصة بك'
                  : 'Your Payment Transfer Requests'}
              </span>
            </h2>
            <button
              type="button"
              onClick={() => void loadMyRequests()}
              className="px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingReqs ? 'animate-spin' : ''}`} />
              <span>{lang === 'ar' ? 'تحديث الحالة' : 'Refresh Status'}</span>
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {myPaymentRequests.slice(0, 6).map((req) => (
              <div
                key={req.id}
                className="p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/60 flex items-center justify-between gap-3 text-xs"
              >
                <div className="space-y-0.5 min-w-0">
                  <div className="font-bold text-zinc-900 dark:text-zinc-100 truncate flex flex-wrap items-center gap-1.5">
                    <span>{lang === 'ar' ? req.packageNameAr : req.packageNameEn}</span>
                    <span>·</span>
                    <span className="font-mono-num">
                      {req.amount} {req.currency}
                    </span>
                    {req.promoCode && (
                      <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 text-[10px] font-mono-num">
                        {req.promoCode}
                      </span>
                    )}
                  </div>
                  <div className="text-zinc-500 truncate">
                    {req.paymentMethodLabel} ({req.walletAccount}) ·{' '}
                    <span className="font-mono-num">{req.senderPhoneOrRef}</span>
                  </div>
                </div>
                <span
                  className={`px-2.5 py-1 rounded-lg font-semibold shrink-0 ${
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
                    ? 'قيد مراجعة الإدارة'
                    : 'Pending Review'}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Dynamic Comparison Table */}
      {activePackages.length > 0 && featureDefinitions.length > 0 && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xl font-bold text-zinc-900 dark:text-zinc-50">
              {t(lang, 'compareFeatures')}
            </h2>
            <span className="text-xs text-zinc-500">
              {lang === 'ar'
                ? 'تتحدث هذه المقارنة تلقائياً عند أي تعديل من لوحة الإدارة'
                : 'Auto-synced with Admin dynamic permissions'}
            </span>
          </div>

          <div className="border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-start">
                <thead className="bg-zinc-50 dark:bg-zinc-950 border-b border-zinc-200 dark:border-zinc-800">
                  <tr>
                    <th className="p-4 text-start font-semibold text-zinc-600 dark:text-zinc-300 min-w-[210px]">
                      {lang === 'ar' ? 'الصلاحية / الحد المتاح' : 'Capability / Quota'}
                    </th>
                    {activePackages.map((pkg) => (
                      <th
                        key={pkg.id}
                        className="p-4 text-center font-bold text-zinc-900 dark:text-zinc-100 whitespace-nowrap"
                      >
                        {lang === 'ar' ? pkg.nameAr : pkg.nameEn}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                  {featureDefinitions.map((fd) => (
                    <tr key={fd.key}>
                      <td className="p-3.5 font-medium text-zinc-800 dark:text-zinc-200">
                        {lang === 'ar' ? fd.labelAr : fd.labelEn}
                      </td>
                      {activePackages.map((pkg) => {
                        const on = fd.isEnabledGlobally && Boolean(pkg.features?.[fd.key]);
                        return (
                          <td key={pkg.id} className="p-3.5 text-center">
                            {on ? (
                              <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 mx-auto" />
                            ) : (
                              <Minus className="w-4 h-4 text-zinc-300 dark:text-zinc-700 mx-auto" />
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                  <tr>
                    <td className="p-3.5 font-medium text-zinc-800 dark:text-zinc-200">
                      {lang === 'ar' ? 'الحد الأقصى للصور' : 'Max Photos'}
                    </td>
                    {activePackages.map((pkg) => (
                      <td key={pkg.id} className="p-3.5 text-center font-mono-num font-semibold">
                        {pkg.limits.maxPhotos}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="p-3.5 font-medium text-zinc-800 dark:text-zinc-200">
                      {lang === 'ar' ? 'الحد الأقصى لفيديوهات يوتيوب' : 'Max YouTube Videos'}
                    </td>
                    {activePackages.map((pkg) => (
                      <td key={pkg.id} className="p-3.5 text-center font-mono-num font-semibold">
                        {pkg.limits.maxVideos}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="p-3.5 font-medium text-zinc-800 dark:text-zinc-200">
                      {lang === 'ar' ? 'مساحة التخزين للصور' : 'Photo Storage Allowance'}
                    </td>
                    {activePackages.map((pkg) => (
                      <td key={pkg.id} className="p-3.5 text-center font-mono-num font-semibold">
                        <BidiText>
                          {pkg.limits.maxStorageMb >= 1024
                            ? `${(pkg.limits.maxStorageMb / 1024).toFixed(1)} GB`
                            : `${pkg.limits.maxStorageMb} MB`}
                        </BidiText>
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}

    </main>
  );
};
