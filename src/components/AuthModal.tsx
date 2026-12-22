import React, { useEffect, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
} from 'firebase/auth';
import {
  AtSign,
  Camera,
  CheckCircle2,
  Hash,
  Loader2,
  RefreshCw,
  Sparkles,
  User as UserIcon,
  X,
  XCircle,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { auth, googleAuthProvider } from '../lib/firebase';
import {
  completeUserOnboarding,
  createUserAndOptionalPhotographer,
  generateUniquePublicId,
  getUserAccount,
  isPublicIdAvailable,
  isUsernameAvailable,
  isValidPublicIdFormat,
  isValidUsernameFormat,
  normalizePublicId,
  normalizeUsername,
} from '../lib/firestoreService';
import { GENERATED_ASSETS, t } from '../lib/i18n';
import { UserAccount, UserRole } from '../types/platform';
import { BidiText } from './BidiText';
import { MediaDropzone } from './MediaDropzone';

export const AuthModal: React.FC = () => {
  const {
    lang,
    firebaseUser,
    userProfile,
    authModalOpen,
    authModalInitialTab,
    closeAuthModal,
    onboardingModalOpen,
    closeOnboardingModal,
    platformSettings,
    setUserProfile,
    navigateTo,
    notifyToast,
  } = useApp();

  const [mode, setMode] = useState<'signin' | 'signup' | 'reset' | 'onboarding'>(
    authModalInitialTab
  );
  const [role, setRole] = useState<UserRole>('client');
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [publicId, setPublicId] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [avatarAssetId, setAvatarAssetId] = useState('');
  const [coverUrl, setCoverUrl] = useState('');
  const [coverAssetId, setCoverAssetId] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [error, setError] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [onboardingTargetUid, setOnboardingTargetUid] = useState<string>('');
  const [onboardingExistingUser, setOnboardingExistingUser] = useState<UserAccount | null>(null);

  const [usernameStatus, setUsernameStatus] = useState<'idle' | 'checking' | 'available' | 'taken' | 'invalid'>('idle');
  const [publicIdStatus, setPublicIdStatus] = useState<'idle' | 'checking' | 'available' | 'taken' | 'invalid'>('idle');

  const isOpen = authModalOpen || onboardingModalOpen;

  const initOnboardingState = async (params: {
    uid: string;
    email: string;
    displayName: string;
    photoURL?: string;
    existing?: UserAccount | null;
    preferredRole?: UserRole;
  }) => {
    setOnboardingTargetUid(params.uid);
    setOnboardingExistingUser(params.existing || null);
    setRole(params.existing?.role || params.preferredRole || 'client');
    setFullName(params.existing?.fullName || params.displayName || '');
    setEmail(params.existing?.email || params.email || '');
    setPhone(params.existing?.phone || '');
    setAvatarUrl(params.existing?.avatarUrl || params.photoURL || '');
    setAvatarAssetId('');
    setCoverUrl(params.existing?.coverUrl || '');
    setCoverAssetId('');

    const suggestedUser = normalizeUsername(
      params.existing?.username ||
        (params.email ? params.email.split('@')[0] : '') ||
        params.displayName ||
        ''
    );
    setUsername(suggestedUser);

    if (params.existing?.publicId) {
      setPublicId(params.existing.publicId);
    } else {
      const generatedId = await generateUniquePublicId(params.uid);
      setPublicId(generatedId);
    }

    setError('');
    setInfoMsg('');
    setMode('onboarding');
  };

  useEffect(() => {
    if (onboardingModalOpen && firebaseUser) {
      void initOnboardingState({
        uid: firebaseUser.uid,
        email: firebaseUser.email || '',
        displayName: firebaseUser.displayName || '',
        photoURL: firebaseUser.photoURL || '',
        existing: userProfile,
      });
      return;
    }
    if (authModalOpen) {
      setMode(authModalInitialTab);
      setError('');
      setInfoMsg('');
    }
  }, [authModalOpen, authModalInitialTab, onboardingModalOpen, firebaseUser?.uid]);

  // Debounced live username availability check
  useEffect(() => {
    if (mode !== 'onboarding' && mode !== 'signup') {
      setUsernameStatus('idle');
      return;
    }
    const norm = normalizeUsername(username);
    if (!norm) {
      setUsernameStatus('idle');
      return;
    }
    if (!isValidUsernameFormat(norm)) {
      setUsernameStatus('invalid');
      return;
    }
    let cancelled = false;
    setUsernameStatus('checking');
    const timer = setTimeout(() => {
      void isUsernameAvailable(norm, onboardingTargetUid || firebaseUser?.uid)
        .then((res) => {
          if (!cancelled) {
            setUsernameStatus(res.available ? 'available' : 'taken');
          }
        })
        .catch(() => {
          if (!cancelled) setUsernameStatus('idle');
        });
    }, 280);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [username, mode, onboardingTargetUid, firebaseUser?.uid]);

  // Debounced live publicId availability check
  useEffect(() => {
    if (mode !== 'onboarding') {
      setPublicIdStatus('idle');
      return;
    }
    const norm = normalizePublicId(publicId);
    if (!norm) {
      setPublicIdStatus('idle');
      return;
    }
    if (!isValidPublicIdFormat(norm)) {
      setPublicIdStatus('invalid');
      return;
    }
    let cancelled = false;
    setPublicIdStatus('checking');
    const timer = setTimeout(() => {
      void isPublicIdAvailable(norm, onboardingTargetUid || firebaseUser?.uid)
        .then((res) => {
          if (!cancelled) {
            setPublicIdStatus(res.available ? 'available' : 'taken');
          }
        })
        .catch(() => {
          if (!cancelled) setPublicIdStatus('idle');
        });
    }, 280);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [publicId, mode, onboardingTargetUid, firebaseUser?.uid]);

  if (!isOpen) return null;

  const validateEmail = (val: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val.trim());
  const validatePhone = (val: string) => /^\+?[0-9\s-]{8,18}$/.test(val.trim());
  const registrationDisabled = platformSettings?.siteControls?.enableRegistration === false;

  const handleCloseAll = () => {
    closeAuthModal();
    closeOnboardingModal();
  };

  const handleGoogleSignIn = async () => {
    setError('');
    setInfoMsg('');
    if (mode === 'signup' && registrationDisabled) {
      setError(
        lang === 'ar'
          ? 'تم إيقاف إنشاء الحسابات الجديدة مؤقتاً من الإدارة.'
          : 'New registrations are currently paused by Admin.'
      );
      return;
    }
    setSubmitting(true);
    try {
      const cred = await signInWithPopup(auth, googleAuthProvider);
      const existing = await getUserAccount(cred.user.uid);
      if (!existing && registrationDisabled) {
        setError(
          lang === 'ar'
            ? 'تم إيقاف إنشاء الحسابات الجديدة مؤقتاً من الإدارة.'
            : 'New registrations are currently paused by Admin.'
        );
        setSubmitting(false);
        return;
      }

      if (!existing || !existing.username || existing.onboardingCompleted === false) {
        await initOnboardingState({
          uid: cred.user.uid,
          email: cred.user.email || '',
          displayName: cred.user.displayName || '',
          photoURL: cred.user.photoURL || '',
          existing,
          preferredRole: mode === 'signup' ? role : 'client',
        });
        setSubmitting(false);
        return;
      }

      setUserProfile(existing);
      handleCloseAll();
      notifyToast(
        lang === 'ar' ? 'تم تسجيل الدخول بنجاح' : 'Signed in successfully',
        'success'
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCompleteOnboarding = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const uid = onboardingTargetUid || firebaseUser?.uid;
    if (!uid) {
      setError(lang === 'ar' ? 'انتهت الجلسة، يرجى تسجيل الدخول مجدداً.' : 'Session expired.');
      return;
    }

    const cleanName = fullName.trim();
    if (cleanName.length < 2) {
      setError(lang === 'ar' ? 'يرجى كتابة الاسم الكامل (حرفين على الأقل).' : 'Please enter full name.');
      return;
    }

    const normUser = normalizeUsername(username);
    if (!isValidUsernameFormat(normUser)) {
      setError(
        lang === 'ar'
          ? 'اسم المستخدم (Username) يجب أن يكون 3 إلى 32 حرفاً إنجليزياً صغيراً أو أرقاماً أو (_) فقط.'
          : 'Username must be 3-32 lowercase letters, numbers, or underscores.'
      );
      return;
    }
    if (usernameStatus === 'taken') {
      setError(
        lang === 'ar'
          ? 'اسم المستخدم (Username) مستخدم بالفعل من شخص آخر، اختر اسماً مختلفاً.'
          : 'This username is already taken.'
      );
      return;
    }
    if (publicId && publicIdStatus === 'taken') {
      setError(
        lang === 'ar'
          ? 'رقم الـ ID مستخدم بالفعل، اضغط توليد ID عشوائي.'
          : 'This ID is already taken.'
      );
      return;
    }

    const chosenAvatar = avatarUrl.trim() || firebaseUser?.photoURL || GENERATED_ASSETS.avatarLead;

    setSubmitting(true);
    try {
      const updated = await completeUserOnboarding({
        uid,
        email: email || firebaseUser?.email || '',
        fullName: cleanName,
        username: normUser,
        publicId: publicId.trim() || undefined,
        role,
        avatarUrl: chosenAvatar,
        coverUrl: coverUrl.trim(),
        avatarAssetId: avatarAssetId || undefined,
        coverAssetId: coverAssetId || undefined,
        phone: phone.trim(),
        existingUser: onboardingExistingUser,
        fallbackPackageId: platformSettings?.fallbackPackageId || 'pkg_free',
      });
      setUserProfile(updated);
      handleCloseAll();
      notifyToast(
        lang === 'ar'
          ? 'تم إكمال إعداد حسابك على LINSORA بنجاح!'
          : 'Your LINSORA profile is ready!',
        'success'
      );
      if (updated.role === 'photographer') {
        navigateTo('studio');
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfoMsg('');

    if (!validateEmail(email)) {
      setError(lang === 'ar' ? 'صيغة البريد الإلكتروني غير صحيحة.' : 'Invalid email address.');
      return;
    }

    if (mode === 'reset') {
      setSubmitting(true);
      try {
        await sendPasswordResetEmail(auth, email.trim());
        setInfoMsg(
          lang === 'ar'
            ? 'تم إرسال رابط استعادة كلمة المرور إلى بريدك الإلكتروني.'
            : 'Password reset email sent. Please check your inbox.'
        );
      } catch (err: unknown) {
        const code = (err as { code?: string })?.code || '';
        if (code === 'auth/operation-not-allowed') {
          setError(
            lang === 'ar'
              ? 'مزود البريد/كلمة المرور غير مفعل حالياً في Firebase Console. يمكنك المتابعة عبر Google.'
              : 'Email/Password provider is not enabled in Firebase Console. You can sign in with Google.'
          );
        } else {
          setError(err instanceof Error ? err.message : String(err));
        }
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (mode === 'signup') {
      if (registrationDisabled) {
        setError(
          lang === 'ar'
            ? 'تم إيقاف إنشاء الحسابات الجديدة مؤقتاً من الإدارة.'
            : 'New registrations are currently paused by Admin.'
        );
        return;
      }
      if (fullName.trim().length < 2) {
        setError(lang === 'ar' ? 'يرجى إدخال الاسم الكامل.' : 'Please enter your full name.');
        return;
      }
      const normUser = normalizeUsername(username);
      if (!isValidUsernameFormat(normUser)) {
        setError(
          lang === 'ar'
            ? 'يرجى إدخال يوزر نيم إنجليزي فريد (3-32 حرفاً/أرقام/_).'
            : 'Please choose a unique username (3-32 lowercase chars).'
        );
        return;
      }
      if (usernameStatus === 'taken') {
        setError(
          lang === 'ar'
            ? 'هذا اليوزر نيم مستخدم بالفعل.'
            : 'This username is already taken.'
        );
        return;
      }
      if (!validatePhone(phone)) {
        setError(
          lang === 'ar'
            ? 'يرجى إدخال رقم هاتف صحيح (8 إلى 18 رقماً).'
            : 'Please enter a valid phone number (8-18 digits).'
        );
        return;
      }
      if (password.length < 6) {
        setError(
          lang === 'ar'
            ? 'كلمة المرور يجب أن لا تقل عن 6 أحرف.'
            : 'Password must be at least 6 characters.'
        );
        return;
      }
      if (password !== confirmPassword) {
        setError(lang === 'ar' ? 'كلمتا المرور غير متطابقتين.' : 'Passwords do not match.');
        return;
      }
      if (!termsAccepted) {
        setError(
          lang === 'ar'
            ? 'يجب الموافقة على الشروط وسياسة الخصوصية.'
            : 'You must accept the Terms & Privacy Policy.'
        );
        return;
      }

      setSubmitting(true);
      try {
        const avail = await isUsernameAvailable(normUser);
        if (!avail.available) {
          setError(
            lang === 'ar'
              ? 'هذا اليوزر نيم مستخدم بالفعل، اختر اسماً آخر.'
              : 'Username already taken.'
          );
          setSubmitting(false);
          return;
        }
        const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
        await updateProfile(cred.user, { displayName: fullName.trim() });
        try {
          await sendEmailVerification(cred.user);
        } catch {
          // Non-blocking
        }
        const genId = await generateUniquePublicId(cred.user.uid);
        const created = await createUserAndOptionalPhotographer({
          uid: cred.user.uid,
          email: email.trim(),
          fullName: fullName.trim(),
          username: normUser,
          publicId: genId,
          onboardingCompleted: true,
          phone: phone.trim(),
          role,
          avatarUrl: avatarUrl.trim() || undefined,
          coverUrl: coverUrl.trim() || undefined,
          fallbackPackageId: platformSettings?.fallbackPackageId || 'pkg_free',
        });
        setUserProfile(created);
        handleCloseAll();
        notifyToast(
          lang === 'ar'
            ? 'تم إنشاء الحساب بنجاح!'
            : 'Account created successfully!',
          'success'
        );
        if (role === 'photographer') {
          navigateTo('studio');
        }
      } catch (err: unknown) {
        const code = (err as { code?: string })?.code || '';
        if (code === 'auth/email-already-in-use') {
          setError(
            lang === 'ar'
              ? 'هذا البريد الإلكتروني مسجل مسبقاً. يرجى تسجيل الدخول.'
              : 'This email is already registered. Please sign in.'
          );
        } else if (code === 'auth/operation-not-allowed') {
          setError(
            lang === 'ar'
              ? 'يمكنك التسجيل الفوري عبر زر Google ثم استكمال ملفك.'
              : 'Please continue with Google Sign-In.'
          );
        } else {
          setError(err instanceof Error ? err.message : String(err));
        }
      } finally {
        setSubmitting(false);
      }
      return;
    }

    // Sign In
    if (!password) {
      setError(lang === 'ar' ? 'يرجى إدخال كلمة المرور.' : 'Please enter your password.');
      return;
    }
    setSubmitting(true);
    try {
      const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
      const profile = await getUserAccount(cred.user.uid);
      if (!profile || !profile.username || profile.onboardingCompleted === false) {
        await initOnboardingState({
          uid: cred.user.uid,
          email: cred.user.email || '',
          displayName: cred.user.displayName || '',
          photoURL: cred.user.photoURL || '',
          existing: profile,
        });
        setSubmitting(false);
        return;
      }
      setUserProfile(profile);
      handleCloseAll();
      notifyToast(lang === 'ar' ? 'مرحباً بعودتك!' : 'Welcome back!', 'success');
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/invalid-credential' || code === 'auth/wrong-password') {
        setError(
          lang === 'ar' ? 'البريد الإلكتروني أو كلمة المرور غير صحيحة.' : 'Invalid email or password.'
        );
      } else if (code === 'auth/operation-not-allowed') {
        setError(
          lang === 'ar'
            ? 'الدخول بالبريد وكلمة المرور غير مفعل. استخدم Google للمتابعة.'
            : 'Use Google Sign-In.'
        );
      } else {
        setError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4 overflow-y-auto">
      <div className="relative w-full max-w-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-6 sm:p-7 shadow-2xl my-6 max-h-[92vh] overflow-y-auto">
        <button
          onClick={handleCloseAll}
          aria-label="Close"
          className="absolute top-4 end-4 w-8 h-8 rounded-lg flex items-center justify-center text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        {mode === 'onboarding' ? (
          <form onSubmit={handleCompleteOnboarding} className="space-y-4">
            <div>
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[11px] font-bold mb-2">
                <Sparkles className="w-3.5 h-3.5" />
                <span>
                  {lang === 'ar'
                    ? 'إعداد الحساب الرسمي لأول مرة'
                    : 'Complete Your Profile Setup'}
                </span>
              </div>
              <h2 className="text-lg font-bold text-zinc-900 dark:text-zinc-50">
                {lang === 'ar'
                  ? 'اختر نوع حسابك وأكمل بياناتك'
                  : 'Choose Account Role & Complete Details'}
              </h2>
            </div>

            {/* Top Role Switcher: Photographer vs Visitor/Client */}
            <div className="grid grid-cols-2 gap-2.5 p-1.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700">
              <button
                type="button"
                onClick={() => setRole('photographer')}
                className={`p-2.5 rounded-lg flex items-center justify-center gap-2 text-xs font-bold transition-all cursor-pointer ${
                  role === 'photographer'
                    ? 'bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 shadow-sm'
                    : 'text-zinc-600 dark:text-zinc-300 hover:text-zinc-900'
                }`}
              >
                <Camera className="w-4 h-4" />
                <span>{lang === 'ar' ? 'مصور محترف' : 'Photographer'}</span>
              </button>
              <button
                type="button"
                onClick={() => setRole('client')}
                className={`p-2.5 rounded-lg flex items-center justify-center gap-2 text-xs font-bold transition-all cursor-pointer ${
                  role === 'client'
                    ? 'bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 shadow-sm'
                    : 'text-zinc-600 dark:text-zinc-300 hover:text-zinc-900'
                }`}
              >
                <UserIcon className="w-4 h-4" />
                <span>{lang === 'ar' ? 'عميل / زائر' : 'Client / Visitor'}</span>
              </button>
            </div>

            {error && (
              <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
                {error}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  {lang === 'ar' ? 'الاسم الكامل (اسم الحساب) *' : 'Full Name *'}
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={80}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder={lang === 'ar' ? 'مثال: أحمد محمود' : 'Full Name'}
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  {lang === 'ar' ? 'اسم المستخدم الفريد (Username) *' : 'Unique Username *'}
                </label>
                <div className="relative">
                  <AtSign className="w-3.5 h-3.5 text-zinc-400 absolute top-1/2 -translate-y-1/2 start-2.5" />
                  <input
                    type="text"
                    required
                    dir="ltr"
                    value={username}
                    onChange={(e) => setUsername(normalizeUsername(e.target.value))}
                    placeholder="ahmed_lens"
                    className="w-full ps-8 pe-8 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-sm font-mono-num"
                  />
                  <span className="absolute top-1/2 -translate-y-1/2 end-2.5">
                    {usernameStatus === 'checking' && <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-500" />}
                    {usernameStatus === 'available' && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />}
                    {(usernameStatus === 'taken' || usernameStatus === 'invalid') && (
                      <XCircle className="w-3.5 h-3.5 text-rose-500" />
                    )}
                  </span>
                </div>
                {usernameStatus === 'taken' && (
                  <p className="text-[11px] text-rose-500 mt-1">
                    {lang === 'ar'
                      ? 'هذا اليوزر نيم مستخدم بالفعل — اختر اسماً آخر.'
                      : 'Username already taken.'}
                  </p>
                )}
                {usernameStatus === 'invalid' && (
                  <p className="text-[11px] text-amber-600 mt-1">
                    {lang === 'ar'
                      ? '3 إلى 32 حرفاً إنجليزياً صغيراً أو أرقاماً أو (_).'
                      : '3-32 lowercase chars, digits or _.'}
                  </p>
                )}
                {usernameStatus === 'available' && (
                  <p className="text-[11px] text-emerald-600 mt-1">
                    {lang === 'ar' ? 'اليوزر نيم متاح ✓' : 'Username available ✓'}
                  </p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  {lang === 'ar' ? 'رقم التعريف (ID العشوائي)' : 'Account Public ID'}
                </label>
                <div className="flex items-center gap-1.5">
                  <div className="relative flex-1">
                    <Hash className="w-3.5 h-3.5 text-zinc-400 absolute top-1/2 -translate-y-1/2 start-2.5" />
                    <input
                      type="text"
                      dir="ltr"
                      value={publicId}
                      onChange={(e) => setPublicId(normalizePublicId(e.target.value))}
                      className="w-full ps-8 pe-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs font-mono-num"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void generateUniquePublicId(onboardingTargetUid || firebaseUser?.uid).then(setPublicId)
                    }
                    title={lang === 'ar' ? 'توليد ID عشوائي جديد' : 'Generate random ID'}
                    className="p-2 rounded-lg border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                </div>
                {publicIdStatus === 'taken' && (
                  <p className="text-[11px] text-rose-500 mt-1">
                    {lang === 'ar' ? 'هذا الـ ID مستخدم بالفعل' : 'ID already taken'}
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  {lang === 'ar' ? 'رقم الهاتف (اختياري)' : 'Phone (Optional)'}
                </label>
                <input
                  type="tel"
                  dir="ltr"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="010xxxxxxxx"
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-sm font-mono-num"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                  {lang === 'ar'
                    ? 'الصورة الشخصية (يُفضل وضوح الوجه)'
                    : 'Profile Photo (Clear face preferred)'}
                </label>
                <MediaDropzone
                  accept="image"
                  purpose="avatar"
                  compact
                  value={avatarUrl}
                  onUploaded={(res) => {
                    setAvatarUrl(res.url);
                    setAvatarAssetId(res.assetId || '');
                  }}
                  onClear={() => {
                    setAvatarUrl('');
                    setAvatarAssetId('');
                  }}
                  label={lang === 'ar' ? 'رفع صورة شخصية' : 'Upload Profile Photo'}
                  hint={lang === 'ar' ? 'اختر من الجهاز أو اسحبها هنا' : 'Choose from device'}
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                  {lang === 'ar' ? 'صورة الغلاف الخلفي (اختياري)' : 'Cover Photo (Optional)'}
                </label>
                <MediaDropzone
                  accept="image"
                  purpose="cover"
                  compact
                  value={coverUrl}
                  onUploaded={(res) => {
                    setCoverUrl(res.url);
                    setCoverAssetId(res.assetId || '');
                  }}
                  onClear={() => {
                    setCoverUrl('');
                    setCoverAssetId('');
                  }}
                  label={lang === 'ar' ? 'رفع صورة الغلاف' : 'Upload Cover Photo'}
                  hint={lang === 'ar' ? 'صورة خلفية للملف الشخصي' : 'Profile banner image'}
                />
              </div>
            </div>

            {publicId && (
              <div className="text-[11px] text-zinc-500 flex items-center justify-between px-1">
                <span>
                  {lang === 'ar' ? 'معرّفك الظاهر في المنصة:' : 'Your public ID badge:'}
                </span>
                <BidiText className="font-mono-num font-bold text-amber-600 dark:text-amber-400">
                  #{publicId}
                </BidiText>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || usernameStatus === 'taken' || publicIdStatus === 'taken'}
              className="w-full py-2.5 px-4 rounded-xl bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 text-sm font-bold hover:opacity-90 disabled:opacity-50 cursor-pointer"
            >
              {submitting
                ? '...'
                : lang === 'ar'
                ? 'حفظ وإكمال الدخول'
                : 'Save & Enter Platform'}
            </button>
          </form>
        ) : (
          <>
            <div className="mb-5">
              <h2 className="text-xl font-bold text-zinc-900 dark:text-zinc-50">
                {mode === 'signin'
                  ? t(lang, 'authTitleSignIn')
                  : mode === 'signup'
                  ? t(lang, 'authTitleSignUp')
                  : t(lang, 'authTitleReset')}
              </h2>
              {mode !== 'reset' && (
                <div className="mt-4 flex gap-1 p-1 bg-zinc-100 dark:bg-zinc-800 rounded-lg">
                  <button
                    type="button"
                    onClick={() => {
                      setMode('signin');
                      setError('');
                    }}
                    className={`flex-1 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                      mode === 'signin'
                        ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-white shadow-sm'
                        : 'text-zinc-600 dark:text-zinc-400'
                    }`}
                  >
                    {t(lang, 'signIn')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('signup');
                      setError('');
                    }}
                    className={`flex-1 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                      mode === 'signup'
                        ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-white shadow-sm'
                        : 'text-zinc-600 dark:text-zinc-400'
                    }`}
                  >
                    {t(lang, 'signUp')}
                  </button>
                </div>
              )}
            </div>

            {mode === 'signup' && (
              <div className="mb-4">
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-2">
                  {t(lang, 'accountType')}
                </label>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setRole('photographer')}
                    className={`p-3 rounded-xl border text-start transition-colors cursor-pointer ${
                      role === 'photographer'
                        ? 'border-zinc-900 dark:border-amber-400 bg-zinc-50 dark:bg-zinc-800/80'
                        : 'border-zinc-200 dark:border-zinc-800 hover:border-zinc-300'
                    }`}
                  >
                    <Camera className="w-4 h-4 mb-1.5 text-amber-600 dark:text-amber-400" />
                    <div className="text-xs font-bold text-zinc-900 dark:text-zinc-100">
                      {t(lang, 'rolePhotographer')}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setRole('client')}
                    className={`p-3 rounded-xl border text-start transition-colors cursor-pointer ${
                      role === 'client'
                        ? 'border-zinc-900 dark:border-amber-400 bg-zinc-50 dark:bg-zinc-800/80'
                        : 'border-zinc-200 dark:border-zinc-800 hover:border-zinc-300'
                    }`}
                  >
                    <UserIcon className="w-4 h-4 mb-1.5 text-zinc-700 dark:text-zinc-300" />
                    <div className="text-xs font-bold text-zinc-900 dark:text-zinc-100">
                      {t(lang, 'roleClient')}
                    </div>
                  </button>
                </div>
              </div>
            )}

            {error && (
              <div className="mb-4 p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
                {error}
              </div>
            )}

            {infoMsg && (
              <div className="mb-4 p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{infoMsg}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-3">
              {mode === 'signup' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                      {t(lang, 'fullName')}
                    </label>
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                      {lang === 'ar' ? 'اسم المستخدم (Username)' : 'Username'}
                    </label>
                    <div className="relative">
                      <input
                        type="text"
                        required
                        dir="ltr"
                        value={username}
                        onChange={(e) => setUsername(normalizeUsername(e.target.value))}
                        placeholder="user_name"
                        className="w-full px-3 pe-7 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-sm font-mono-num"
                      />
                      <span className="absolute top-1/2 -translate-y-1/2 end-2">
                        {usernameStatus === 'available' && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />}
                        {usernameStatus === 'taken' && <XCircle className="w-3.5 h-3.5 text-rose-500" />}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  {t(lang, 'email')}
                </label>
                <input
                  type="email"
                  required
                  dir="ltr"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-zinc-900 dark:focus:border-amber-400"
                />
              </div>

              {mode === 'signup' && (
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    {t(lang, 'phone')}
                  </label>
                  <input
                    type="tel"
                    required
                    dir="ltr"
                    placeholder="+20 100 000 0000"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-sm text-zinc-900 dark:text-zinc-100"
                  />
                </div>
              )}

              {mode !== 'reset' && (
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    {t(lang, 'password')}
                  </label>
                  <input
                    type="password"
                    required
                    dir="ltr"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-sm"
                  />
                </div>
              )}

              {mode === 'signup' && (
                <>
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                      {t(lang, 'confirmPassword')}
                    </label>
                    <input
                      type="password"
                      required
                      dir="ltr"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-sm"
                    />
                  </div>

                  <label className="flex items-start gap-2.5 text-xs text-zinc-600 dark:text-zinc-400 cursor-pointer pt-1">
                    <input
                      type="checkbox"
                      checked={termsAccepted}
                      onChange={(e) => setTermsAccepted(e.target.checked)}
                      className="mt-0.5 rounded border-zinc-300 text-zinc-900 focus:ring-0"
                    />
                    <span>{t(lang, 'agreeTerms')}</span>
                  </label>
                </>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 rounded-lg bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 text-sm font-semibold hover:opacity-90 disabled:opacity-50 transition-opacity cursor-pointer"
              >
                {submitting
                  ? '...'
                  : mode === 'signin'
                  ? t(lang, 'signIn')
                  : mode === 'signup'
                  ? t(lang, 'signUp')
                  : t(lang, 'sendResetLink')}
              </button>
            </form>

            {mode === 'signin' && (
              <div className="mt-3 text-center">
                <button
                  type="button"
                  onClick={() => {
                    setMode('reset');
                    setError('');
                  }}
                  className="text-xs text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200 cursor-pointer"
                >
                  {t(lang, 'forgotPassword')}
                </button>
              </div>
            )}

            {mode === 'reset' && (
              <div className="mt-3 text-center">
                <button
                  type="button"
                  onClick={() => {
                    setMode('signin');
                    setError('');
                  }}
                  className="text-xs text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200 cursor-pointer"
                >
                  {t(lang, 'backToSignIn')}
                </button>
              </div>
            )}

            {mode !== 'reset' && (
              <>
                <div className="my-4 flex items-center gap-3">
                  <div className="flex-1 h-px bg-zinc-200 dark:bg-zinc-800" />
                  <span className="text-xs text-zinc-400">{lang === 'ar' ? 'أو' : 'OR'}</span>
                  <div className="flex-1 h-px bg-zinc-200 dark:bg-zinc-800" />
                </div>

                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleGoogleSignIn}
                  className="w-full py-2.5 px-4 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-sm font-semibold text-zinc-800 dark:text-zinc-100 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors flex items-center justify-center gap-2.5 cursor-pointer"
                >
                  <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                    />
                  </svg>
                  <span>{t(lang, 'continueWithGoogle')}</span>
                </button>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
};
