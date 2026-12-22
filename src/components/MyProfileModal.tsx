import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  AtSign,
  Check,
  CheckCircle2,
  Hash,
  Loader2,
  RefreshCw,
  Trash2,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import {
  deleteMyAccount,
  generateUniquePublicId,
  isPublicIdAvailable,
  isUsernameAvailable,
  isValidPublicIdFormat,
  isValidUsernameFormat,
  normalizePublicId,
  normalizeUsername,
  updateUserProfile,
} from '../lib/firestoreService';
import { GENERATED_ASSETS } from '../lib/i18n';
import { DEFAULT_PROFILE_MEDIA_STYLE } from '../lib/profileMedia';
import type { ProfileMediaStyle } from '../types/platform';
import { BidiText } from './BidiText';
import { ImageLightboxModal } from './ImageLightboxModal';
import { ProfileMediaCustomizer } from './ProfileMediaCustomizer';

export const MyProfileModal: React.FC<{
  open: boolean;
  onClose: () => void;
}> = ({ open, onClose }) => {
  const {
    lang,
    firebaseUser,
    userProfile,
    setUserProfile,
    photographers,
    signOut,
    navigateTo,
    notifyToast,
  } = useApp();

  const myPhotographer = photographers.find((p) => p.uid === firebaseUser?.uid) || null;

  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [publicId, setPublicId] = useState('');
  const [phone, setPhone] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [avatarAssetId, setAvatarAssetId] = useState('');
  const [coverUrl, setCoverUrl] = useState('');
  const [coverAssetId, setCoverAssetId] = useState('');
  const [mediaStyle, setMediaStyle] = useState<ProfileMediaStyle>({
    ...DEFAULT_PROFILE_MEDIA_STYLE,
  });
  const [saving, setSaving] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [previewImg, setPreviewImg] = useState<{ src: string; title: string } | null>(null);
  const [usernameStatus, setUsernameStatus] = useState<'idle' | 'checking' | 'available' | 'taken' | 'invalid'>('idle');
  const [publicIdStatus, setPublicIdStatus] = useState<'idle' | 'checking' | 'available' | 'taken' | 'invalid'>('idle');

  useEffect(() => {
    if (!open || !userProfile) return;
    setFullName(userProfile.fullName || '');
    setUsername(userProfile.username || myPhotographer?.username || '');
    setPublicId(userProfile.publicId || myPhotographer?.publicId || '');
    setPhone(userProfile.phone || '');
    setAvatarUrl(userProfile.avatarUrl || myPhotographer?.avatarUrl || GENERATED_ASSETS.avatarLead);
    setAvatarAssetId('');
    setCoverUrl(userProfile.coverUrl || myPhotographer?.coverUrl || GENERATED_ASSETS.heroStudio);
    setCoverAssetId('');
    setMediaStyle(
      userProfile.mediaStyle ||
        myPhotographer?.mediaStyle || {
          ...DEFAULT_PROFILE_MEDIA_STYLE,
          avatarShape: userProfile.role === 'client' ? 'circle' : 'rounded',
        }
    );
  }, [open, userProfile?.uid]);

  useEffect(() => {
    if (!open || !firebaseUser) return;
    const norm = normalizeUsername(username);
    if (!norm) {
      setUsernameStatus('idle');
      return;
    }
    if (!isValidUsernameFormat(norm)) {
      setUsernameStatus('invalid');
      return;
    }
    if (norm === userProfile?.username) {
      setUsernameStatus('available');
      return;
    }
    let cancelled = false;
    setUsernameStatus('checking');
    const timer = setTimeout(() => {
      void isUsernameAvailable(norm, firebaseUser.uid)
        .then((res) => {
          if (!cancelled) setUsernameStatus(res.available ? 'available' : 'taken');
        })
        .catch(() => {
          if (!cancelled) setUsernameStatus('idle');
        });
    }, 280);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, username, userProfile?.username, firebaseUser?.uid]);

  useEffect(() => {
    if (!open || !firebaseUser) return;
    const norm = normalizePublicId(publicId);
    if (!norm) {
      setPublicIdStatus('idle');
      return;
    }
    if (!isValidPublicIdFormat(norm)) {
      setPublicIdStatus('invalid');
      return;
    }
    if (norm === userProfile?.publicId) {
      setPublicIdStatus('available');
      return;
    }
    let cancelled = false;
    setPublicIdStatus('checking');
    const timer = setTimeout(() => {
      void isPublicIdAvailable(norm, firebaseUser.uid)
        .then((res) => {
          if (!cancelled) setPublicIdStatus(res.available ? 'available' : 'taken');
        })
        .catch(() => {
          if (!cancelled) setPublicIdStatus('idle');
        });
    }, 280);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, publicId, userProfile?.publicId, firebaseUser?.uid]);

  if (!open || !firebaseUser || !userProfile) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = fullName.trim();
    if (cleanName.length < 2) {
      notifyToast(
        lang === 'ar' ? 'يرجى إدخال اسم من حرفين على الأقل' : 'Name must be at least 2 characters',
        'error'
      );
      return;
    }
    if (username.trim() && (usernameStatus === 'taken' || usernameStatus === 'invalid')) {
      notifyToast(
        lang === 'ar'
          ? 'يرجى اختيار يوزر نيم إنجليزي صحيح وغير مستخدم'
          : 'Please choose a valid, available username',
        'error'
      );
      return;
    }
    if (publicId.trim() && (publicIdStatus === 'taken' || publicIdStatus === 'invalid')) {
      notifyToast(
        lang === 'ar' ? 'رقم الـ ID غير متاح أو غير صالح' : 'Public ID is invalid or taken',
        'error'
      );
      return;
    }

    setSaving(true);
    try {
      const updates = {
        fullName: cleanName,
        username: username.trim() ? normalizeUsername(username) : undefined,
        publicId: publicId.trim() ? normalizePublicId(publicId) : undefined,
        phone: phone.trim(),
        avatarUrl: avatarUrl.trim(),
        coverUrl: coverUrl.trim(),
        avatarAssetId: avatarAssetId || undefined,
        coverAssetId: coverAssetId || undefined,
        mediaStyle,
      };
      const savedIds = await updateUserProfile(firebaseUser.uid, updates, {
        previousUser: userProfile,
        publishProfileUpdate: false,
        currentPostsCount: myPhotographer?.postsCount ?? 0,
      });

      setUserProfile((prev) =>
        prev
          ? {
              ...prev,
              ...updates,
              username: savedIds.username ?? prev.username,
              publicId: savedIds.publicId ?? prev.publicId,
              updatedAt: new Date().toISOString(),
            }
          : prev
      );
      notifyToast(
        lang === 'ar' ? 'تم حفظ وتحديث البروفايل بنجاح' : 'Profile updated & synced!',
        'success'
      );
      onClose();
    } catch (err: unknown) {
      notifyToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteAccount = async () => {
    const normalized = deleteConfirmText.trim().toUpperCase();
    if (normalized !== 'DELETE' && deleteConfirmText.trim() !== 'حذف') {
      notifyToast(
        lang === 'ar'
          ? 'اكتب "حذف" أو "DELETE" لتأكيد حذف الحساب نهائياً.'
          : 'Type DELETE to confirm permanent account removal.',
        'error'
      );
      return;
    }
    setDeletingAccount(true);
    try {
      const job = await deleteMyAccount();
      notifyToast(
        lang === 'ar'
          ? `تم حذف الحساب (${job.status === 'completed' ? 'مكتمل' : 'جاري استكمال تنظيف بعض المرفقات'})`
          : `Account deleted (${job.status})`,
        'info'
      );
      setDeleteConfirmOpen(false);
      setDeleteConfirmText('');
      onClose();
      await signOut().catch(() => undefined);
      navigateTo('home');
    } catch (err: unknown) {
      notifyToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setDeletingAccount(false);
    }
  };

  return (
    <>
      <div
        className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
        onClick={onClose}
      >
        <form
          onSubmit={handleSave}
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl shadow-2xl overflow-hidden my-auto"
        >
          <div className="px-6 py-4 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
            <div className="flex items-center gap-2 font-bold text-sm text-zinc-900 dark:text-zinc-50">
              <UserCheck className="w-4 h-4 text-amber-600" />
              <span>
                {lang === 'ar'
                  ? 'حسابي · تخصيص البروفايل والهوية'
                  : 'My Account · Profile & Identity'}
              </span>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-6 space-y-5 max-h-[78vh] overflow-y-auto">
            <ProfileMediaCustomizer
              lang={lang}
              displayName={fullName || userProfile.fullName}
              subtitle={
                <span className="inline-flex items-center gap-2 flex-wrap">
                  <span>
                    {userProfile.role === 'photographer'
                      ? lang === 'ar'
                        ? 'حساب مصور'
                        : 'Photographer Account'
                      : lang === 'ar'
                      ? 'حساب عميل · LINSORA'
                      : 'Client Account · LINSORA'}
                  </span>
                  {username && (
                    <BidiText className="text-amber-600 dark:text-amber-400 font-mono-num">
                      @{normalizeUsername(username)}
                    </BidiText>
                  )}
                  {publicId && (
                    <BidiText className="text-zinc-400 font-mono-num">
                      #{normalizePublicId(publicId)}
                    </BidiText>
                  )}
                </span> as unknown as string
              }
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
              onPreviewImage={(img) => setPreviewImg(img)}
              onToast={notifyToast}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium mb-1">
                  {lang === 'ar' ? 'الاسم الكامل (اسم الحساب)' : 'Full Name'}
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={120}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">
                  {lang === 'ar' ? 'اليوزر نيم الفريد (Username)' : 'Unique Username'}
                </label>
                <div className="relative">
                  <AtSign className="w-3.5 h-3.5 text-zinc-400 absolute top-1/2 -translate-y-1/2 start-2.5" />
                  <input
                    type="text"
                    dir="ltr"
                    value={username}
                    onChange={(e) => setUsername(normalizeUsername(e.target.value))}
                    placeholder="username"
                    className="w-full ps-8 pe-8 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-sm font-mono-num"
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
                    {lang === 'ar' ? 'هذا اليوزر نيم مستخدم بالفعل!' : 'Username already taken'}
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">
                  {lang === 'ar' ? 'رقم الـ ID الخاص بك' : 'Public ID'}
                </label>
                <div className="flex items-center gap-1.5">
                  <div className="relative flex-1">
                    <Hash className="w-3.5 h-3.5 text-zinc-400 absolute top-1/2 -translate-y-1/2 start-2.5" />
                    <input
                      type="text"
                      dir="ltr"
                      value={publicId}
                      onChange={(e) => setPublicId(normalizePublicId(e.target.value))}
                      placeholder="LN-482910"
                      className="w-full ps-8 pe-8 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-sm font-mono-num"
                    />
                    <span className="absolute top-1/2 -translate-y-1/2 end-2">
                      {publicIdStatus === 'available' && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />}
                      {publicIdStatus === 'taken' && <XCircle className="w-3.5 h-3.5 text-rose-500" />}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void generateUniquePublicId(firebaseUser.uid).then(setPublicId)
                    }
                    title={lang === 'ar' ? 'توليد ID عشوائي' : 'Generate random ID'}
                    className="p-2 rounded-lg border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">
                  {lang === 'ar' ? 'رقم الهاتف' : 'Phone Number'}
                </label>
                <input
                  type="tel"
                  dir="ltr"
                  maxLength={32}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="010xxxxxxxx"
                  className="w-full px-3.5 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-sm font-mono-num"
                />
              </div>
            </div>

            {/* Danger Zone: Traceable Permanent Account Deletion */}
            <div className="pt-4 border-t border-red-200/70 dark:border-red-900/50 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <div className="text-xs font-bold text-red-700 dark:text-red-400 flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'منطقة الخطر · حذف الحساب نهائياً' : 'Danger Zone · Delete Account'}</span>
                  </div>
                  <p className="text-[11px] text-zinc-500">
                    {lang === 'ar'
                      ? 'يحذف بياناتك الشخصية ومنشوراتك وصورك من Cloudinary وحساب الدخول نهائياً.'
                      : 'Permanently removes your account, personal profile data, media assets, and sign-in access.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDeleteConfirmOpen((prev) => !prev)}
                  className="px-3 py-1.5 rounded-lg border border-red-300 dark:border-red-800 text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/30 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{lang === 'ar' ? 'حذف الحساب نهائياً' : 'Delete Account'}</span>
                </button>
              </div>

              {deleteConfirmOpen && (
                <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 space-y-2.5 text-xs">
                  <p className="text-red-800 dark:text-red-200 font-medium">
                    {lang === 'ar'
                      ? 'لتأكيد الحذف النهائي وغير القابل للاسترجاع، اكتب كلمة "حذف" أو "DELETE" في الخانة أدناه:'
                      : 'To confirm irreversible account deletion, type DELETE below:'}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={deleteConfirmText}
                      onChange={(e) => setDeleteConfirmText(e.target.value)}
                      placeholder={lang === 'ar' ? 'اكتب: حذف أو DELETE' : 'Type DELETE'}
                      className="flex-1 min-w-[160px] px-3 py-1.5 rounded-lg border border-red-300 dark:border-red-800 bg-white dark:bg-zinc-900 text-xs"
                    />
                    <button
                      type="button"
                      disabled={deletingAccount}
                      onClick={() => void handleDeleteAccount()}
                      className="px-4 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white font-bold cursor-pointer disabled:opacity-50"
                    >
                      {deletingAccount
                        ? lang === 'ar'
                          ? 'جاري الحذف...'
                          : 'Deleting...'
                        : lang === 'ar'
                        ? 'تأكيد الحذف النهائي'
                        : 'Confirm Permanent Delete'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="px-6 py-4 border-t border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950/50 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg text-xs font-medium text-zinc-600 dark:text-zinc-300 cursor-pointer"
            >
              {lang === 'ar' ? 'إلغاء' : 'Cancel'}
            </button>
            <button
              type="submit"
              disabled={saving || usernameStatus === 'taken' || publicIdStatus === 'taken'}
              className="px-5 py-2 rounded-lg bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Check className="w-3.5 h-3.5" />
              <span>{saving ? '...' : lang === 'ar' ? 'حفظ التخصيص ونشره' : 'Save & Publish'}</span>
            </button>
          </div>
        </form>
      </div>

      <ImageLightboxModal
        open={Boolean(previewImg)}
        src={previewImg?.src || ''}
        title={previewImg?.title}
        onClose={() => setPreviewImg(null)}
      />
    </>
  );
};
