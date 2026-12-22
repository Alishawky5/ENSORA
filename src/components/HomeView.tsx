import React, { useEffect, useMemo, useState } from 'react';
import {
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
} from 'firebase/firestore';
import {
  ArrowLeft,
  ArrowRight,
  Award,
  Camera,
  Heart,
  Image as ImageIcon,
  MapPin,
  MessageCircle,
  MessageSquare,
  Plus,
  Repeat2,
  Search,
  Send,
  Share2,
  Star,
  Users,
  X,
  Youtube,
  ZoomIn,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { db } from '../lib/firebase';
import {
  addPortfolioItem,
  addPostComment,
  createPost,
  createShortVideo,
  ensureAdminPhotographerProfile,
  ensureCreatorPhotographerProfile,
  fetchPostComments,
  hasUserLikedPost,
  incrementPostShare,
  repostPost,
  sendPrivateReplyMessage,
  togglePostLike,
} from '../lib/firestoreService';
import { GENERATED_ASSETS, t } from '../lib/i18n';
import { getCloudinaryImageUrl } from '../lib/cloudinaryUrl';
import {
  getNeonStyleVars,
  hasDynamicFeature,
  hasNeonEffect,
  isSubscribedPhotographer,
  resolvePhotographerEntitlements,
} from '../lib/permissions';
import {
  getAvatarImageStyle,
  getAvatarShapeClass,
  getCoverImageStyle,
  normalizeProfileMediaStyle,
} from '../lib/profileMedia';
import { parseYouTubeUrl } from '../lib/youtube';
import { PhotographerProfile, Post, PostComment } from '../types/platform';
import { BidiText } from './BidiText';
import { BrandLogo } from './BrandLogo';
import { ImageLightboxModal } from './ImageLightboxModal';
import { MediaDropzone } from './MediaDropzone';
import { PhotographerNameBadge } from './PhotographerNameBadge';

type QuickCreatorAction = 'photo' | 'post' | 'video' | null;

export const HomeView: React.FC = () => {
  const {
    lang,
    firebaseUser,
    userProfile,
    isAdmin,
    adminVaultToken,
    packages,
    featureDefinitions,
    photographers,
    platformSettings,
    loadingPublicData,
    navigateTo,
    openAuthModal,
    openPlansWithReason,
    setSearchInitialQuery,
    notifyToast,
  } = useApp();

  const [quickQuery, setQuickQuery] = useState('');
  const [previewAvatar, setPreviewAvatar] = useState<{
    src: string;
    images?: string[];
    initialIndex?: number;
    title: string;
    subtitle?: string;
  } | null>(null);

  // Latest posts feed on Home (includes profile/cover updates & reposts)
  const [latestPosts, setLatestPosts] = useState<Post[]>([]);
  const [firestorePostIds, setFirestorePostIds] = useState<Set<string>>(new Set());
  const [loadingPosts, setLoadingPosts] = useState(true);
  const [likedMap, setLikedMap] = useState<Record<string, boolean>>({});
  const [expandedComments, setExpandedComments] = useState<Record<string, boolean>>({});
  const [commentsMap, setCommentsMap] = useState<Record<string, PostComment[]>>({});
  const [commentInputs, setCommentInputs] = useState<Record<string, string>>({});

  // Repost & Private Reply Modals
  const [repostTarget, setRepostTarget] = useState<Post | null>(null);
  const [repostCaption, setRepostCaption] = useState('');
  const [reposting, setReposting] = useState(false);
  const [privateReplyTarget, setPrivateReplyTarget] = useState<{
    recipientId: string;
    recipientName: string;
    recipientAvatar?: string;
    itemTitle: string;
  } | null>(null);
  const [privateReplyText, setPrivateReplyText] = useState('');
  const [sendingPrivateReply, setSendingPrivateReply] = useState(false);

  // WhatsApp-style Creator FAB & Modals (Photographers & Admins only)
  const [fabMenuOpen, setFabMenuOpen] = useState(false);
  const [creatorModal, setCreatorModal] = useState<QuickCreatorAction>(null);

  // Quick Add Photo state
  const [qPhotoTitle, setQPhotoTitle] = useState('');
  const [qAlbumTitle, setQAlbumTitle] = useState('');
  const [qPhotoUrl, setQPhotoUrl] = useState('');
  const [qPhotoAssetId, setQPhotoAssetId] = useState('');
  const [qPhotoSizeMb, setQPhotoSizeMb] = useState(1.5);
  const [qCameraInfo, setQCameraInfo] = useState('');
  const [qSubmitting, setQSubmitting] = useState(false);

  // Quick New Post state
  const [qPostCaption, setQPostCaption] = useState('');
  const [qPostTags, setQPostTags] = useState('');
  const [qPostUrls, setQPostUrls] = useState<string[]>([]);
  const [qPostAssetIds, setQPostAssetIds] = useState<string[]>([]);

  // Quick New YouTube Video state
  const [qVideoTitle, setQVideoTitle] = useState('');
  const [qVideoDesc, setQVideoDesc] = useState('');
  const [qVideoUrl, setQVideoUrl] = useState('');
  const [qVideoPosterUrl, setQVideoPosterUrl] = useState('');
  const [qVideoPosterAssetId, setQVideoPosterAssetId] = useState('');

  useEffect(() => {
    setLoadingPosts(true);
    const q = query(collection(db, 'posts'), orderBy('createdAt', 'desc'), limit(16));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as Post).filter((p) => !p.isHidden);
        setFirestorePostIds(new Set(list.map((p) => p.id)));
        const slice = list.slice(0, 12);
        setLatestPosts(slice);
        setLoadingPosts(false);
        if (firebaseUser && slice.length > 0) {
          void Promise.all(
            slice.map(async (p) => ({
              id: p.id,
              liked: await hasUserLikedPost(p.id, firebaseUser.uid).catch(() => false),
            }))
          ).then((likes) => {
            const map: Record<string, boolean> = {};
            likes.forEach((l) => {
              map[l.id] = l.liked;
            });
            setLikedMap(map);
          });
        }
      },
      (err) => {
        console.error('Failed listening to home posts:', err);
        setLoadingPosts(false);
        notifyToast(
          lang === 'ar'
            ? 'تعذر تحميل المنشورات من قاعدة البيانات حالياً.'
            : 'Unable to load posts right now.',
          'error'
        );
      }
    );
    return unsub;
  }, [firebaseUser?.uid]);

  const handleQuickSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setSearchInitialQuery(quickQuery.trim());
    navigateTo('search');
  };

  const activePackages = [...packages]
    .filter((p) => p.isActive)
    .sort((a, b) => a.homeOrder - b.homeOrder);

  const orderedSections = activePackages.filter((p) => p.showOnHome);

  const activePhotographers = useMemo(
    () =>
      photographers.filter(
        (p) => p.isActive && (!p.visibility || p.visibility === 'PUBLIC')
      ),
    [photographers]
  );

  const enableRatings = platformSettings?.enableRatings !== false;
  const ArrowIcon = lang === 'ar' ? ArrowLeft : ArrowRight;

  // Real non-demo accounts always surface before demo fixtures so real subscribed/followed creators appear
  const topRatedPhotographers: PhotographerProfile[] = useMemo(() => {
    return [...activePhotographers]
      .sort((a, b) => {
        const realA = a.uid.startsWith('demo_photog_') ? 0 : 1;
        const realB = b.uid.startsWith('demo_photog_') ? 0 : 1;
        if (realA !== realB) return realB - realA;
        const rDiff = (b.rating || 0) - (a.rating || 0);
        if (rDiff !== 0) return rDiff;
        const countB = (b.reviewsCount || 0) + (b.profileRatingsCount || 0);
        const countA = (a.reviewsCount || 0) + (a.profileRatingsCount || 0);
        if (countB !== countA) return countB - countA;
        return (b.followersCount || 0) - (a.followersCount || 0);
      })
      .slice(0, 2);
  }, [activePhotographers]);

  const topFollowedPhotographers: PhotographerProfile[] = useMemo(() => {
    return [...activePhotographers]
      .sort((a, b) => {
        const realA = a.uid.startsWith('demo_photog_') ? 0 : 1;
        const realB = b.uid.startsWith('demo_photog_') ? 0 : 1;
        if (realA !== realB) return realB - realA;
        const fDiff = (b.followersCount || 0) - (a.followersCount || 0);
        if (fDiff !== 0) return fDiff;
        return (b.rating || 0) - (a.rating || 0);
      })
      .slice(0, 2);
  }, [activePhotographers]);

  const selectedShowcasePackageIds = Array.isArray(platformSettings?.homeShowcasePackageIds)
    ? platformSettings.homeShowcasePackageIds
    : orderedSections.map((p) => p.id);

  const showcaseLimit =
    typeof platformSettings?.homeShowcaseLimit === 'number'
      ? Math.max(0, Math.floor(platformSettings.homeShowcaseLimit))
      : 6;

  const selectedShowcasePackages = activePackages.filter((p) =>
    selectedShowcasePackageIds.includes(p.id)
  );

  const showcasePhotographers = useMemo(() => {
    const subscribedList = activePhotographers
      .filter(
        (p) =>
          selectedShowcasePackageIds.includes(p.currentPackageId) ||
          isSubscribedPhotographer(p, packages, platformSettings)
      )
      .sort((a, b) => {
        const realA = a.uid.startsWith('demo_photog_') ? 0 : 1;
        const realB = b.uid.startsWith('demo_photog_') ? 0 : 1;
        if (realA !== realB) return realB - realA;
        const orderA = packages.find((pkg) => pkg.id === a.currentPackageId)?.homeOrder ?? 99;
        const orderB = packages.find((pkg) => pkg.id === b.currentPackageId)?.homeOrder ?? 99;
        if (orderA !== orderB) return orderA - orderB;
        if (enableRatings) {
          const rDiff = (b.rating || 0) - (a.rating || 0);
          if (rDiff !== 0) return rDiff;
        }
        return (b.followersCount || 0) - (a.followersCount || 0);
      });

    const realSubscribedCount = subscribedList.filter((p) => !p.uid.startsWith('demo_photog_')).length;
    const effectiveLimit = Math.max(showcaseLimit, realSubscribedCount);
    return subscribedList.slice(0, effectiveLimit);
  }, [activePhotographers, selectedShowcasePackageIds, packages, platformSettings, enableRatings, showcaseLimit]);

  const isCreatorOrAdmin = Boolean(userProfile?.role === 'photographer' || isAdmin);
  const myPhotographer = photographers.find((p) => p.uid === firebaseUser?.uid) || null;
  const myEntitlements =
    myPhotographer || isAdmin
      ? resolvePhotographerEntitlements(
          myPhotographer,
          packages,
          featureDefinitions,
          null,
          platformSettings,
          isAdmin
        )
      : null;

  const ensureCreatorProfile = async (): Promise<PhotographerProfile | null> => {
    if (!firebaseUser) {
      openAuthModal('signin');
      return null;
    }
    if (myPhotographer) return myPhotographer;
    if (isAdmin) {
      return ensureAdminPhotographerProfile({
        uid: firebaseUser.uid,
        userProfile,
        displayName: firebaseUser.displayName || undefined,
        avatarUrl: firebaseUser.photoURL || undefined,
        fallbackPackageId: platformSettings?.fallbackPackageId || 'pkg_vip',
      });
    }
    if (userProfile?.role === 'photographer') {
      return ensureCreatorPhotographerProfile({
        uid: firebaseUser.uid,
        userProfile,
        displayName: firebaseUser.displayName || undefined,
        avatarUrl: firebaseUser.photoURL || undefined,
      });
    }
    notifyToast(
      lang === 'ar'
        ? 'يتطلب النشر حساب مصور نشط — يرجى إكمال ملف المصور أولاً.'
        : 'Publishing requires an active photographer profile.',
      'error'
    );
    return null;
  };

  const openCreatorAction = (action: Exclude<QuickCreatorAction, null>) => {
    setFabMenuOpen(false);
    if (!firebaseUser || !userProfile) {
      openAuthModal('signin');
      return;
    }
    if (!isCreatorOrAdmin) return;
    if (!isAdmin && myEntitlements) {
      if (action === 'photo') {
        if (!hasDynamicFeature(myEntitlements, 'upload_photos')) {
          openPlansWithReason({
            ar: 'ميزة رفع الصور للمعرض غير متاحة في باقتك الحالية.',
            en: 'Gallery upload requires a plan upgrade.',
          });
          return;
        }
        if ((myPhotographer?.galleryCount || 0) >= myEntitlements.limits.maxPhotos) {
          openPlansWithReason({
            ar: `وصلت للحد الأقصى للصور (${myEntitlements.limits.maxPhotos}).`,
            en: `Reached max photos limit (${myEntitlements.limits.maxPhotos}).`,
          });
          return;
        }
      }
      if (action === 'post') {
        if (!hasDynamicFeature(myEntitlements, 'publish_posts')) {
          openPlansWithReason({
            ar: 'ميزة نشر المنشورات غير مفعلة في باقتك الحالية.',
            en: 'Publishing posts requires a plan upgrade.',
          });
          return;
        }
        if ((myPhotographer?.postsCount || 0) >= myEntitlements.limits.maxPosts) {
          openPlansWithReason({
            ar: `وصلت للحد الأقصى للمنشورات (${myEntitlements.limits.maxPosts}).`,
            en: `Reached max posts limit (${myEntitlements.limits.maxPosts}).`,
          });
          return;
        }
      }
      if (action === 'video') {
        if (!hasDynamicFeature(myEntitlements, 'upload_videos')) {
          openPlansWithReason({
            ar: 'ميزة رفع الفيديوهات غير مفعلة في باقتك الحالية.',
            en: 'Uploading videos requires a plan upgrade.',
          });
          return;
        }
        if ((myPhotographer?.videosCount || 0) >= myEntitlements.limits.maxVideos) {
          openPlansWithReason({
            ar: `وصلت للحد الأقصى للفيديوهات (${myEntitlements.limits.maxVideos}).`,
            en: `Reached max videos limit (${myEntitlements.limits.maxVideos}).`,
          });
          return;
        }
      }
    }
    setCreatorModal(action);
  };

  const handleQuickAddPhoto = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!qPhotoUrl) {
      notifyToast(lang === 'ar' ? 'اختر صورة من جهازك أولاً' : 'Choose an image first', 'error');
      return;
    }
    setQSubmitting(true);
    try {
      const photog = await ensureCreatorProfile();
      if (!photog) return;
      if (!isAdmin && myEntitlements && (photog.storageUsedMb || 0) + qPhotoSizeMb > myEntitlements.limits.maxStorageMb) {
        notifyToast(
          lang === 'ar'
            ? `تتجاوز الصورة مساحة التخزين المتاحة (${myEntitlements.limits.maxStorageMb} MB)`
            : 'Storage quota exceeded',
          'error'
        );
        return;
      }
      await addPortfolioItem(
        {
          photographerId: photog.uid,
          albumTitle: qAlbumTitle.trim() || (lang === 'ar' ? 'ألبوم عام' : 'General Album'),
          title: qPhotoTitle.trim(),
          imageUrl: qPhotoUrl,
          cameraInfo: qCameraInfo.trim(),
          sizeMb: qPhotoSizeMb,
        },
        {
          galleryCount: photog.galleryCount || 0,
          storageUsedMb: photog.storageUsedMb || 0,
        },
        {
          displayName: photog.displayName,
          avatarUrl: photog.avatarUrl,
          currentPostsCount: photog.postsCount || 0,
          syncToFeed: true,
          mediaAssetId: qPhotoAssetId || undefined,
          adminVaultToken,
        }
      );
      setQPhotoTitle('');
      setQAlbumTitle('');
      setQPhotoUrl('');
      setQPhotoAssetId('');
      setQCameraInfo('');
      setCreatorModal(null);
      notifyToast(lang === 'ar' ? 'تمت إضافة الصورة إلى معرضك بنجاح' : 'Photo added to gallery', 'success');
    } catch (err: unknown) {
      notifyToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setQSubmitting(false);
    }
  };

  const handleQuickCreatePost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (qPostUrls.length === 0) {
      notifyToast(lang === 'ar' ? 'اختر صورة واحدة على الأقل للمنشور' : 'Select at least one image', 'error');
      return;
    }
    setQSubmitting(true);
    try {
      const photog = await ensureCreatorProfile();
      if (!photog) return;
      const tags = qPostTags
        .split(/[\s,#]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const created = await createPost({
        photographerId: photog.uid,
        photographerName: photog.displayName,
        photographerAvatar: photog.avatarUrl,
        caption: qPostCaption.trim(),
        hashtags: tags,
        mediaUrls: qPostUrls,
        mediaAssetIds: qPostAssetIds,
        currentPostsCount: photog.postsCount || 0,
        adminVaultToken,
      });
      setLatestPosts((prev) => [created, ...prev].slice(0, 12));
      setFirestorePostIds((prev) => new Set(prev).add(created.id));
      setQPostCaption('');
      setQPostTags('');
      setQPostUrls([]);
      setQPostAssetIds([]);
      setCreatorModal(null);
      notifyToast(lang === 'ar' ? 'تم نشر المنشور بنجاح' : 'Post published!', 'success');
    } catch (err: unknown) {
      notifyToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setQSubmitting(false);
    }
  };

  const handleQuickAddVideo = async (e: React.FormEvent) => {
    e.preventDefault();
    const yt = parseYouTubeUrl(qVideoUrl);
    if (!yt) {
      notifyToast(
        lang === 'ar'
          ? 'يرجى إدخال رابط فيديو يوتيوب صحيح (مثل youtube.com/watch?v=... أو youtu.be/...)'
          : 'Please enter a valid YouTube video URL',
        'error'
      );
      return;
    }
    setQSubmitting(true);
    try {
      const photog = await ensureCreatorProfile();
      if (!photog) return;
      if (!isAdmin && myEntitlements && (photog.videosCount || 0) >= myEntitlements.limits.maxVideos) {
        notifyToast(
          lang === 'ar'
            ? `وصلت للحد الأقصى لفيديوهات يوتيوب (${myEntitlements.limits.maxVideos}) في باقتك`
            : `Reached max videos limit (${myEntitlements.limits.maxVideos})`,
          'error'
        );
        return;
      }
      const canFeed = Boolean(isAdmin || (myEntitlements && hasDynamicFeature(myEntitlements, 'appear_in_videos_feed')));
      await createShortVideo(
        {
          photographerId: photog.uid,
          photographerName: photog.displayName,
          photographerAvatar: photog.avatarUrl,
          title: qVideoTitle.trim(),
          description: qVideoDesc.trim(),
          videoUrl: yt.canonicalWatchUrl,
          posterUrl: qVideoPosterUrl.trim() || yt.thumbnailUrl,
          durationSec: 0,
          isPublicInFeed: canFeed,
        },
        photog.videosCount || 0,
        {
          posterAssetId: qVideoPosterAssetId || undefined,
          adminVaultToken,
        }
      );
      setQVideoTitle('');
      setQVideoDesc('');
      setQVideoUrl('');
      setQVideoPosterUrl('');
      setQVideoPosterAssetId('');
      setCreatorModal(null);
      notifyToast(lang === 'ar' ? 'تمت إضافة فيديو يوتيوب ونشره بنجاح' : 'YouTube video published successfully', 'success');
    } catch (err: unknown) {
      notifyToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setQSubmitting(false);
    }
  };

  // Post Interactions on Home
  const handleToggleLike = async (post: Post) => {
    if (!firebaseUser || !userProfile) {
      openAuthModal('signin');
      return;
    }
    const prevLiked = Boolean(likedMap[post.id]);
    setLikedMap((m) => ({ ...m, [post.id]: !prevLiked }));
    setLatestPosts((prev) =>
      prev.map((p) =>
        p.id === post.id
          ? { ...p, likesCount: Math.max(0, p.likesCount + (prevLiked ? -1 : 1)) }
          : p
      )
    );
    if (firestorePostIds.has(post.id)) {
      try {
        await togglePostLike(post, firebaseUser.uid, userProfile.fullName, prevLiked);
      } catch {
        setLikedMap((m) => ({ ...m, [post.id]: prevLiked }));
      }
    }
  };

  const toggleComments = async (postId: string) => {
    const next = !expandedComments[postId];
    setExpandedComments((prev) => ({ ...prev, [postId]: next }));
    if (next && !commentsMap[postId]) {
      const list = firestorePostIds.has(postId) ? await fetchPostComments(postId).catch(() => []) : [];
      setCommentsMap((prev) => ({ ...prev, [postId]: list }));
    }
  };

  const handleAddComment = async (post: Post) => {
    if (!firebaseUser || !userProfile) {
      openAuthModal('signin');
      return;
    }
    const text = (commentInputs[post.id] || '').trim();
    if (!text) return;
    setCommentInputs((prev) => ({ ...prev, [post.id]: '' }));
    if (!firestorePostIds.has(post.id)) {
      setLatestPosts((prev) =>
        prev.map((p) => (p.id === post.id ? { ...p, commentsCount: p.commentsCount + 1 } : p))
      );
      return;
    }
    try {
      const created = await addPostComment({
        post,
        authorId: firebaseUser.uid,
        authorName: userProfile.fullName,
        authorAvatar: userProfile.avatarUrl,
        text,
      });
      setCommentsMap((prev) => ({ ...prev, [post.id]: [...(prev[post.id] || []), created] }));
      setLatestPosts((prev) =>
        prev.map((p) => (p.id === post.id ? { ...p, commentsCount: p.commentsCount + 1 } : p))
      );
    } catch (err: unknown) {
      notifyToast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const handleSharePost = async (post: Post) => {
    if (!firebaseUser) {
      openAuthModal('signin');
      return;
    }
    let incremented = false;
    if (firestorePostIds.has(post.id)) {
      try {
        incremented = await incrementPostShare(post, firebaseUser.uid);
        if (incremented) {
          setLatestPosts((prev) =>
            prev.map((p) => (p.id === post.id ? { ...p, sharesCount: p.sharesCount + 1 } : p))
          );
        }
      } catch {
        incremented = false;
      }
    }
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/?post=${post.id}`);
    } catch {
      // ignore
    }
    notifyToast(
      incremented
        ? lang === 'ar'
          ? 'تمت المشاركة ونسخ رابط المنشور'
          : 'Shared and post link copied'
        : lang === 'ar'
        ? 'تم نسخ الرابط (يُحسب شير واحد فقط لكل حساب)'
        : 'Link copied (counted once per account)',
      incremented ? 'success' : 'info'
    );
  };

  const handleConfirmRepost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!repostTarget || !firebaseUser || !userProfile) {
      openAuthModal('signin');
      return;
    }
    setReposting(true);
    try {
      const created = await repostPost({
        originalPost: repostTarget,
        actorUid: firebaseUser.uid,
        actorName: userProfile.fullName,
        actorAvatar: userProfile.avatarUrl,
        caption: repostCaption,
        currentPostsCount: myPhotographer?.postsCount,
        adminVaultToken,
      });
      setLatestPosts((prev) => [created, ...prev].slice(0, 12));
      setFirestorePostIds((prev) => new Set(prev).add(created.id));
      setRepostTarget(null);
      setRepostCaption('');
      notifyToast(
        lang === 'ar' ? 'تمت إعادة النشر مع الإشارة لصاحب المنشور' : 'Reposted with author attribution',
        'success'
      );
    } catch (err: unknown) {
      notifyToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setReposting(false);
    }
  };

  const handleSendPrivateReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!privateReplyTarget || !firebaseUser || !userProfile) {
      openAuthModal('signin');
      return;
    }
    if (!privateReplyText.trim()) return;
    setSendingPrivateReply(true);
    try {
      const convId = await sendPrivateReplyMessage({
        senderId: firebaseUser.uid,
        senderName: userProfile.fullName,
        senderAvatar: userProfile.avatarUrl,
        recipientId: privateReplyTarget.recipientId,
        recipientName: privateReplyTarget.recipientName,
        recipientAvatar: privateReplyTarget.recipientAvatar,
        itemTitle: privateReplyTarget.itemTitle,
        messageText: privateReplyText,
      });
      setPrivateReplyTarget(null);
      setPrivateReplyText('');
      notifyToast(lang === 'ar' ? 'تم إرسال الرد الخاص في المحادثة' : 'Private reply sent', 'success');
      navigateTo('chat', { conversationId: convId });
    } catch (err: unknown) {
      notifyToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setSendingPrivateReply(false);
    }
  };

  return (
    <main className="min-h-screen pb-24">
      {/* Subtle admin announcement strip if configured */}
      {(platformSettings?.announcementAr || platformSettings?.announcementEn) && (
        <div className="border-b border-zinc-200 dark:border-zinc-800 bg-zinc-100/80 dark:bg-zinc-900/80 px-4 py-2 text-center text-xs text-zinc-700 dark:text-zinc-300">
          {lang === 'ar'
            ? platformSettings.announcementAr
            : platformSettings.announcementEn}
        </div>
      )}

      {/* Split-Screen Editorial Hero */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 pt-8 sm:pt-12 pb-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
          <div className="lg:col-span-7 flex flex-col justify-between py-2 space-y-6">
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-3">
                <BrandLogo size="md" showTagline />
              </div>
              <p className="text-xs font-semibold tracking-wide text-amber-700 dark:text-amber-400">
                {t(lang, 'heroKicker')}
              </p>
              <h1
                style={{ textWrap: 'balance' }}
                className="text-3xl sm:text-5xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50 leading-tight"
              >
                {(lang === 'ar'
                  ? platformSettings?.siteControls?.heroTitleAr
                  : platformSettings?.siteControls?.heroTitleEn) || t(lang, 'heroTitle')}
              </h1>
              <p className="text-base text-zinc-600 dark:text-zinc-400 max-w-2xl leading-relaxed">
                {(lang === 'ar'
                  ? platformSettings?.siteControls?.heroLeadAr
                  : platformSettings?.siteControls?.heroLeadEn) || t(lang, 'heroLead')}
              </p>
            </div>

            {/* Integrated Search Bar */}
            <form
              onSubmit={handleQuickSearch}
              className="flex flex-col sm:flex-row gap-2.5 p-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-sm"
            >
              <div className="flex-1 flex items-center gap-2.5 px-3">
                <Search className="w-4 h-4 text-zinc-400 shrink-0" />
                <input
                  type="text"
                  value={quickQuery}
                  onChange={(e) => setQuickQuery(e.target.value)}
                  placeholder={t(lang, 'searchPlaceholder')}
                  className="w-full py-2 bg-transparent text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                className="px-6 py-2.5 rounded-lg bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 text-sm font-semibold hover:opacity-90 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
              >
                {t(lang, 'searchBtn')}
              </button>
            </form>

            <div className="flex flex-wrap items-center gap-4 pt-1">
              <button
                onClick={() => navigateTo('search')}
                className="inline-flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-zinc-100 hover:text-amber-700 dark:hover:text-amber-400 transition-colors cursor-pointer"
              >
                <span>{t(lang, 'navSearch')}</span>
                <ArrowIcon className="w-4 h-4" />
              </button>
              <span className="text-zinc-300 dark:text-zinc-700" aria-hidden="true">
                ·
              </span>
              {isCreatorOrAdmin ? (
                <button
                  type="button"
                  onClick={() => setFabMenuOpen((o) => !o)}
                  className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg bg-amber-500 text-zinc-950 text-xs font-bold hover:opacity-95 transition-opacity cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>{lang === 'ar' ? 'نشر صورة / منشور / فيديو' : 'Publish Photo / Post / Video'}</span>
                </button>
              ) : (
                <button
                  onClick={() => openAuthModal('signup')}
                  className="inline-flex items-center gap-2 text-sm font-medium text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors cursor-pointer"
                >
                  <span>{lang === 'ar' ? 'سجّل كمصور محترف' : 'Join as a Photographer'}</span>
                </button>
              )}
            </div>
          </div>

          <div className="lg:col-span-5">
            <div className="relative h-72 sm:h-96 lg:h-full min-h-[320px] rounded-2xl overflow-hidden border border-zinc-200 dark:border-zinc-800 bg-zinc-200 dark:bg-zinc-900">
              <img
                src={GENERATED_ASSETS.heroStudio}
                alt={t(lang, 'heroTitle')}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent flex items-end p-6">
                <div className="text-white space-y-1">
                  <p className="text-xs text-zinc-200">
                    {lang === 'ar' ? 'استوديو LINSORA التحريري' : 'LINSORA Editorial Studio'}
                  </p>
                  <p className="text-sm font-semibold">
                    {lang === 'ar'
                      ? 'معارض صور · فيديوهات قصيرة · تواصل مباشر'
                      : 'Curated Galleries · Short Reels · Direct Messaging'}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Full-Width 4-Column KPI Strip */}
        <div className="mt-8 grid grid-cols-2 lg:grid-cols-4 gap-4 border-y border-zinc-200 dark:border-zinc-800 py-5">
          <div>
            <div className="text-2xl font-bold font-mono-num text-zinc-900 dark:text-zinc-50">
              <BidiText>{activePhotographers.length}</BidiText>
            </div>
            <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              {t(lang, 'statPhotographers')}
            </div>
          </div>
          <div>
            <div className="text-2xl font-bold font-mono-num text-zinc-900 dark:text-zinc-50">
              <BidiText>{activePackages.length}</BidiText>
            </div>
            <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              {t(lang, 'statPackages')}
            </div>
          </div>
          <div>
            <div className="text-2xl font-bold font-mono-num text-zinc-900 dark:text-zinc-50">
              <BidiText>
                {activePhotographers
                  .reduce((sum, p) => sum + (p.followersCount || 0), 0)
                  .toLocaleString()}
              </BidiText>
            </div>
            <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              {lang === 'ar' ? 'إجمالي المتابعين' : 'Total Followers'}
            </div>
          </div>
          <div>
            <div className="text-2xl font-bold font-mono-num text-zinc-900 dark:text-zinc-50">
              <BidiText>{activePhotographers.reduce((sum, p) => sum + (p.postsCount || 0), 0)}</BidiText>
            </div>
            <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              {t(lang, 'statPosts')}
            </div>
          </div>
        </div>
      </section>

      {/* First Creators Onboarding CTA (only when no live photographers have joined yet) */}
      {!loadingPublicData && activePhotographers.length === 0 && (
        <section className="max-w-4xl mx-auto px-4 sm:px-6 my-8">
          <div className="border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 rounded-2xl p-8 text-center space-y-4">
            <Camera className="w-8 h-8 mx-auto text-amber-600 dark:text-amber-400" />
            <h2 className="text-xl font-bold text-zinc-900 dark:text-zinc-50">
              {t(lang, 'emptyDatabaseTitle')}
            </h2>
            <p className="text-sm text-zinc-600 dark:text-zinc-400 max-w-xl mx-auto">
              {t(lang, 'emptyDatabaseDesc')}
            </p>
            <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
              {isCreatorOrAdmin ? (
                <button
                  type="button"
                  onClick={() => navigateTo('studio')}
                  className="px-5 py-2.5 rounded-lg bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 text-sm font-semibold hover:opacity-90 cursor-pointer inline-flex items-center gap-2"
                >
                  <Plus className="w-4 h-4" />
                  <span>{lang === 'ar' ? 'افتح استوديو المصور' : 'Open Photographer Studio'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => openAuthModal('signup')}
                  className="px-5 py-2.5 rounded-lg bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 text-sm font-semibold hover:opacity-90 cursor-pointer"
                >
                  {lang === 'ar' ? 'انضم كمصور محترف' : 'Join as a Photographer'}
                </button>
              )}
              <button
                type="button"
                onClick={() => navigateTo('plans')}
                className="px-5 py-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-sm font-semibold hover:bg-zinc-50 dark:hover:bg-zinc-800 cursor-pointer"
              >
                {t(lang, 'navPlans')}
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Top 2 Rated & Top 2 Most Followed Spotlights */}
      {(topRatedPhotographers.length > 0 || topFollowedPhotographers.length > 0) && (
        <section className="max-w-7xl mx-auto px-4 sm:px-6 my-10 space-y-6">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-zinc-900 dark:text-zinc-50 flex items-center gap-2">
              <Award className="w-5 h-5 text-amber-600 dark:text-amber-400" />
              <span>{lang === 'ar' ? 'أفضل 2 في المنصة (التقييم والمتابعين)' : 'Platform Top 2 Leaders'}</span>
            </h2>
            <span className="text-xs text-zinc-500 dark:text-zinc-400">
              {lang === 'ar' ? 'أعلى تقييم وأعلى متابعين' : 'Top Rated & Most Followed'}
            </span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Top 2 Rated */}
            <div className="space-y-3">
              <div className="text-xs font-bold text-amber-700 dark:text-amber-400 flex items-center gap-1.5">
                <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-500" />
                <span>{lang === 'ar' ? 'أعلى تقييم (Top 2)' : 'Top 2 Highest Rated'}</span>
              </div>
              {topRatedPhotographers.map((photog, idx) => (
                <div
                  key={`rated_${photog.uid}`}
                  style={getNeonStyleVars(photog, packages, platformSettings) as React.CSSProperties | undefined}
                  className={`border bg-white dark:bg-zinc-900 rounded-2xl p-4 flex items-center justify-between gap-3 ${
                    hasNeonEffect(photog, packages, platformSettings)
                      ? 'kadr-neon-card'
                      : 'border-amber-300/80 dark:border-amber-800/70'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-zinc-900 dark:bg-amber-500 text-amber-400 dark:text-zinc-950 font-mono-num font-black text-sm flex items-center justify-center shrink-0">
                      <BidiText>#{idx + 1}</BidiText>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setPreviewAvatar({
                          src: photog.avatarUrl || GENERATED_ASSETS.avatarLead,
                          title: photog.displayName,
                          subtitle: photog.city,
                        })
                      }
                      className={`relative group/avatar w-12 h-12 overflow-hidden border-2 border-amber-400 shrink-0 cursor-zoom-in ${getAvatarShapeClass(
                        normalizeProfileMediaStyle(photog.mediaStyle, 'circle').avatarShape
                      )}`}
                    >
                      <img
                        src={getCloudinaryImageUrl(photog.avatarUrl || GENERATED_ASSETS.avatarLead, 'avatar')}
                        alt={photog.displayName}
                        referrerPolicy="no-referrer"
                        loading="lazy"
                        decoding="async"
                        style={getAvatarImageStyle(photog.mediaStyle)}
                        className="w-full h-full object-cover"
                      />
                      <span className="absolute inset-0 bg-black/0 group-hover/avatar:bg-black/30 transition-colors flex items-center justify-center">
                        <ZoomIn className="w-3.5 h-3.5 text-white opacity-0 group-hover/avatar:opacity-100 transition-opacity" />
                      </span>
                    </button>
                    <div className="min-w-0 space-y-0.5">
                      <button
                        onClick={() => navigateTo('profile', { photographerId: photog.uid })}
                        className="text-sm font-bold text-zinc-900 dark:text-zinc-50 hover:text-amber-700 dark:hover:text-amber-400 block text-start cursor-pointer max-w-full"
                      >
                        <PhotographerNameBadge
                          name={photog.displayName}
                          photographer={photog}
                          packages={packages}
                          platformSettings={platformSettings}
                          lang={lang}
                          size="sm"
                        />
                      </button>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
                        <span className="inline-flex items-center gap-1 font-mono-num font-semibold text-zinc-800 dark:text-zinc-200">
                          <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-500" />
                          <BidiText>
                            {(photog.rating || 0).toFixed(1)} (
                            {(photog.reviewsCount || 0) + (photog.profileRatingsCount || 0)})
                          </BidiText>
                        </span>
                        <span>·</span>
                        <span className="truncate">{photog.city}</span>
                      </div>
                    </div>
                  </div>
                  <button
                    onClick={() => navigateTo('profile', { photographerId: photog.uid })}
                    className="px-3.5 py-2 rounded-lg bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 text-xs font-semibold hover:opacity-90 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {t(lang, 'viewProfile')}
                  </button>
                </div>
              ))}
            </div>

            {/* Top 2 Most Followed */}
            <div className="space-y-3">
              <div className="text-xs font-bold text-amber-700 dark:text-amber-400 flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5" />
                <span>{lang === 'ar' ? 'أعلى متابعين (Top 2)' : 'Top 2 Most Followed'}</span>
              </div>
              {topFollowedPhotographers.map((photog, idx) => (
                <div
                  key={`followed_${photog.uid}`}
                  style={getNeonStyleVars(photog, packages, platformSettings) as React.CSSProperties | undefined}
                  className={`border bg-white dark:bg-zinc-900 rounded-2xl p-4 flex items-center justify-between gap-3 ${
                    hasNeonEffect(photog, packages, platformSettings)
                      ? 'kadr-neon-card'
                      : 'border-zinc-200 dark:border-zinc-800'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-zinc-900 dark:bg-amber-500 text-amber-400 dark:text-zinc-950 font-mono-num font-black text-sm flex items-center justify-center shrink-0">
                      <BidiText>#{idx + 1}</BidiText>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setPreviewAvatar({
                          src: photog.avatarUrl || GENERATED_ASSETS.avatarLead,
                          title: photog.displayName,
                          subtitle: photog.city,
                        })
                      }
                      className={`relative group/avatar w-12 h-12 overflow-hidden border-2 border-zinc-300 dark:border-zinc-700 shrink-0 cursor-zoom-in ${getAvatarShapeClass(
                        normalizeProfileMediaStyle(photog.mediaStyle, 'circle').avatarShape
                      )}`}
                    >
                      <img
                        src={getCloudinaryImageUrl(photog.avatarUrl || GENERATED_ASSETS.avatarLead, 'avatar')}
                        alt={photog.displayName}
                        referrerPolicy="no-referrer"
                        loading="lazy"
                        decoding="async"
                        style={getAvatarImageStyle(photog.mediaStyle)}
                        className="w-full h-full object-cover"
                      />
                      <span className="absolute inset-0 bg-black/0 group-hover/avatar:bg-black/30 transition-colors flex items-center justify-center">
                        <ZoomIn className="w-3.5 h-3.5 text-white opacity-0 group-hover/avatar:opacity-100 transition-opacity" />
                      </span>
                    </button>
                    <div className="min-w-0 space-y-0.5">
                      <button
                        onClick={() => navigateTo('profile', { photographerId: photog.uid })}
                        className="text-sm font-bold text-zinc-900 dark:text-zinc-50 hover:text-amber-700 dark:hover:text-amber-400 block text-start cursor-pointer max-w-full"
                      >
                        <PhotographerNameBadge
                          name={photog.displayName}
                          photographer={photog}
                          packages={packages}
                          platformSettings={platformSettings}
                          lang={lang}
                          size="sm"
                        />
                      </button>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
                        <span className="inline-flex items-center gap-1 font-mono-num font-semibold text-zinc-800 dark:text-zinc-200">
                          <Users className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                          <BidiText>{(photog.followersCount || 0).toLocaleString()}</BidiText>{' '}
                          {lang === 'ar' ? 'متابع' : 'followers'}
                        </span>
                        <span>·</span>
                        <span className="truncate">{photog.city}</span>
                      </div>
                    </div>
                  </div>
                  <button
                    onClick={() => navigateTo('profile', { photographerId: photog.uid })}
                    className="px-3.5 py-2 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-semibold hover:opacity-90 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {t(lang, 'viewProfile')}
                  </button>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* VIP & Active Package Subscribers Showcase */}
      {showcaseLimit > 0 && (
        <section className="max-w-7xl mx-auto px-4 sm:px-6 mt-10 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 border-b border-amber-500/40 pb-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-xl sm:text-2xl font-bold text-zinc-900 dark:text-zinc-50">
                  {selectedShowcasePackages.length > 0
                    ? selectedShowcasePackages
                        .map((p) => (lang === 'ar' ? p.nameAr : p.nameEn))
                        .join(' · ')
                    : lang === 'ar'
                    ? 'نجوم VIP والمشتركين'
                    : 'VIP & Subscribed Creators'}
                </h2>
                <span className="text-xs font-medium text-amber-700 dark:text-amber-400">
                  · {lang === 'ar' ? 'المصورون المشتركون في الباقات' : 'Active Plan Subscribers'}
                </span>
              </div>
            </div>
            <div className="flex items-center gap-3 text-xs text-zinc-500 dark:text-zinc-400 tabular-nums whitespace-nowrap">
              <BidiText>{showcasePhotographers.length}</BidiText>{' '}
              <span>{lang === 'ar' ? 'مبدع مشترك' : 'subscribed'}</span>
            </div>
          </div>

          {showcasePhotographers.length === 0 ? (
            <div className="py-10 text-center text-sm text-zinc-500 dark:text-zinc-400 border border-dashed border-zinc-200 dark:border-zinc-800 rounded-xl">
              {lang === 'ar'
                ? 'لا يوجد مصورون مشتركين في الباقات حالياً.'
                : 'No active subscribers in the selected packages right now.'}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {showcasePhotographers.map((photog) => {
                const pkgObj = packages.find((p) => p.id === photog.currentPackageId);
                const neonCard = hasNeonEffect(photog, packages, platformSettings);
                const neonVars = getNeonStyleVars(photog, packages, platformSettings);
                const ratingCount = (photog.reviewsCount || 0) + (photog.profileRatingsCount || 0);
                return (
                  <article
                    key={photog.uid}
                    style={neonVars as React.CSSProperties | undefined}
                    className={`group border bg-white dark:bg-zinc-900 rounded-2xl overflow-hidden flex flex-col justify-between transition-colors ${
                      neonCard
                        ? 'kadr-neon-card'
                        : 'border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700'
                    }`}
                  >
                    <div>
                    <div className="relative aspect-[4/3] bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
                      <button
                        type="button"
                        onClick={() => navigateTo('profile', { photographerId: photog.uid })}
                        className="block w-full h-full cursor-pointer"
                      >
                        <img
                          src={getCloudinaryImageUrl(photog.coverUrl || photog.avatarUrl || GENERATED_ASSETS.architecture, 'thumb')}
                          alt={photog.displayName}
                          referrerPolicy="no-referrer"
                          loading="lazy"
                          decoding="async"
                          style={getCoverImageStyle(photog.mediaStyle)}
                          className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
                        />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setPreviewAvatar({
                            src: photog.coverUrl || photog.avatarUrl || GENERATED_ASSETS.architecture,
                            title: photog.displayName,
                            subtitle: photog.city,
                          })
                        }
                        aria-label={lang === 'ar' ? 'تكبير صورة الغلاف' : 'Enlarge cover photo'}
                        className="absolute top-2.5 end-2.5 w-8 h-8 rounded-full bg-black/55 hover:bg-black/80 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity cursor-zoom-in"
                      >
                        <ZoomIn className="w-4 h-4" />
                      </button>
                    </div>

                      <div className="p-5 space-y-3">
                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() =>
                              setPreviewAvatar({
                                src: photog.avatarUrl || GENERATED_ASSETS.avatarLead,
                                title: photog.displayName,
                                subtitle: photog.city,
                              })
                            }
                            className={`relative group/avatar w-11 h-11 overflow-hidden border border-zinc-200 dark:border-zinc-700 shrink-0 cursor-zoom-in ${getAvatarShapeClass(
                              normalizeProfileMediaStyle(photog.mediaStyle, 'circle').avatarShape
                            )}`}
                          >
                            <img
                              src={getCloudinaryImageUrl(photog.avatarUrl || GENERATED_ASSETS.avatarLead, 'avatar')}
                              alt={photog.displayName}
                              referrerPolicy="no-referrer"
                              loading="lazy"
                              decoding="async"
                              style={getAvatarImageStyle(photog.mediaStyle)}
                              className="w-full h-full object-cover"
                            />
                            <span className="absolute inset-0 bg-black/0 group-hover/avatar:bg-black/30 transition-colors flex items-center justify-center">
                              <ZoomIn className="w-3.5 h-3.5 text-white opacity-0 group-hover/avatar:opacity-100 transition-opacity" />
                            </span>
                          </button>
                          <div className="min-w-0 flex-1">
                            <button
                              onClick={() => navigateTo('profile', { photographerId: photog.uid })}
                              className="text-base font-bold text-zinc-900 dark:text-zinc-50 hover:text-amber-700 dark:hover:text-amber-400 block text-start cursor-pointer max-w-full"
                            >
                              <PhotographerNameBadge
                                name={photog.displayName}
                                photographer={photog}
                                packages={packages}
                                platformSettings={platformSettings}
                                lang={lang}
                              />
                            </button>
                            <div className="flex flex-wrap items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400">
                              <span className="inline-flex items-center gap-1">
                                <MapPin className="w-3 h-3" />
                                {photog.city}
                              </span>
                              {enableRatings && ratingCount > 0 && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="inline-flex items-center gap-1 font-mono-num text-zinc-700 dark:text-zinc-300">
                                    <Star className="w-3 h-3 fill-amber-500 text-amber-500" />
                                    <BidiText>{(photog.rating || 0).toFixed(1)}</BidiText>
                                  </span>
                                </>
                              )}
                              <span aria-hidden="true">·</span>
                              <span className="inline-flex items-center gap-1 font-mono-num text-zinc-700 dark:text-zinc-300">
                                <Users className="w-3 h-3" />
                                <BidiText>{(photog.followersCount || 0).toLocaleString()}</BidiText>
                              </span>
                            </div>
                          </div>
                        </div>

                        <p className="text-xs text-zinc-600 dark:text-zinc-400 truncate">
                          {(photog.specialties || []).join(' · ')}
                        </p>
                      </div>
                    </div>

                    <div className="px-5 pb-5 pt-2 border-t border-zinc-100 dark:border-zinc-800/80 flex items-center justify-between gap-3">
                      <div className="text-xs text-zinc-500 dark:text-zinc-400 tabular-nums truncate">
                        {photog.startingPrice ? (
                          <>
                            {t(lang, 'startingFrom')}{' '}
                            <BidiText className="font-semibold text-zinc-900 dark:text-zinc-100 font-mono-num">
                              {photog.startingPrice} {photog.currency || 'EGP'}
                            </BidiText>
                          </>
                        ) : pkgObj ? (
                          <span>{lang === 'ar' ? pkgObj.nameAr : pkgObj.nameEn}</span>
                        ) : null}
                      </div>
                      <button
                        onClick={() => navigateTo('profile', { photographerId: photog.uid })}
                        className="px-3.5 py-1.5 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-semibold hover:opacity-90 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {t(lang, 'viewProfile')}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Latest Posts Feed on Home (Auto-synced profile changes & creator posts) */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 mt-12 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 dark:border-zinc-800 pb-3">
          <div>
            <h2 className="text-xl font-bold text-zinc-900 dark:text-zinc-50">
              {lang === 'ar' ? 'آخر المنشورات وتحديثات المصورين' : 'Latest Posts & Creator Updates'}
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              {lang === 'ar'
                ? 'المنشورات وتحديثات صور البروفايل والغلاف الفورية تظهر هنا مباشرة'
                : 'Live posts, reposts, and instant profile photo updates'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigateTo('posts')}
            className="text-xs font-semibold text-amber-700 dark:text-amber-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
          >
            <span>{lang === 'ar' ? 'عرض كل المنشورات' : 'View all posts'}</span>
            <ArrowIcon className="w-3.5 h-3.5" />
          </button>
        </div>

        {loadingPosts ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-80 rounded-2xl bg-zinc-200 dark:bg-zinc-800 animate-pulse" />
            ))}
          </div>
        ) : latestPosts.length === 0 ? (
          <div className="py-12 text-center text-sm text-zinc-500 border border-dashed border-zinc-200 dark:border-zinc-800 rounded-2xl">
            {lang === 'ar' ? 'لا توجد منشورات حالياً.' : 'No recent posts yet.'}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {latestPosts.map((post) => {
              const liked = Boolean(likedMap[post.id]);
              const comments = commentsMap[post.id] || [];
              return (
                <article
                  key={post.id}
                  className="border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 rounded-2xl overflow-hidden flex flex-col justify-between"
                >
                  <div>
                    {post.repostedFromPostId && (
                      <div className="px-4 py-1.5 bg-amber-50/70 dark:bg-amber-950/30 border-b border-amber-200/60 dark:border-amber-900/50 text-[11px] text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                        <Repeat2 className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">
                          {lang === 'ar' ? 'إعادة نشر من' : 'Reposted from'}{' '}
                          <button
                            type="button"
                            onClick={() =>
                              post.repostedFromAuthorId &&
                              navigateTo('profile', { photographerId: post.repostedFromAuthorId })
                            }
                            className="font-bold underline cursor-pointer"
                          >
                            {post.repostedFromAuthorName || t(lang, 'rolePhotographer')}
                          </button>
                        </span>
                      </div>
                    )}

                    <div className="px-4 py-3 flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() =>
                          setPreviewAvatar({
                            src: post.photographerAvatar || GENERATED_ASSETS.avatarLead,
                            title: post.photographerName,
                          })
                        }
                        className="relative group/avatar w-9 h-9 rounded-full overflow-hidden border border-zinc-200 dark:border-zinc-700 shrink-0 cursor-zoom-in"
                      >
                        <img
                          src={getCloudinaryImageUrl(post.photographerAvatar || GENERATED_ASSETS.avatarLead, 'avatar')}
                          alt={post.photographerName}
                          referrerPolicy="no-referrer"
                          loading="lazy"
                          decoding="async"
                          className="w-full h-full object-cover"
                        />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          navigateTo('profile', { photographerId: post.photographerId })
                        }
                        className="text-start min-w-0 flex-1 cursor-pointer"
                      >
                        <div className="text-sm font-bold text-zinc-900 dark:text-zinc-50 truncate">
                          <PhotographerNameBadge
                            name={post.photographerName}
                            photographer={photographers.find((ph) => ph.uid === post.photographerId)}
                            packages={packages}
                            platformSettings={platformSettings}
                            lang={lang}
                            size="sm"
                          />
                        </div>
                        <div className="text-[11px] text-zinc-500 font-mono-num">
                          <BidiText>{post.createdAt.slice(0, 10)}</BidiText>
                        </div>
                      </button>
                    </div>

                    {post.mediaUrls[0] && (
                      <button
                        type="button"
                        onClick={() =>
                          setPreviewAvatar({
                            src: post.mediaUrls[0],
                            images: post.mediaUrls,
                            initialIndex: 0,
                            title: post.photographerName,
                            subtitle: post.caption || undefined,
                          })
                        }
                        aria-label={lang === 'ar' ? 'تكبير صورة المنشور' : 'Enlarge post photo'}
                        className="relative group/post-img block w-full aspect-[4/3] bg-zinc-100 dark:bg-zinc-950 overflow-hidden cursor-zoom-in text-start"
                      >
                        <img
                          src={getCloudinaryImageUrl(post.mediaUrls[0], 'preview')}
                          alt={post.caption || post.photographerName}
                          referrerPolicy="no-referrer"
                          loading="lazy"
                          decoding="async"
                          className="w-full h-full object-cover group-hover/post-img:scale-[1.02] transition-transform duration-300"
                        />
                        <span className="absolute top-2.5 start-2.5 w-8 h-8 rounded-full bg-black/55 text-white flex items-center justify-center opacity-0 group-hover/post-img:opacity-100 transition-opacity">
                          <ZoomIn className="w-4 h-4" />
                        </span>
                        {post.mediaUrls.length > 1 && (
                          <span className="absolute top-2.5 end-2.5 px-2 py-0.5 rounded-lg bg-black/65 text-white text-[11px] font-mono-num">
                            <BidiText>1 / {post.mediaUrls.length}</BidiText>
                          </span>
                        )}
                      </button>
                    )}

                    <div className="p-4 space-y-2">
                      {post.caption && (
                        <p className="text-xs sm:text-sm text-zinc-800 dark:text-zinc-200 line-clamp-3">
                          {post.caption}
                        </p>
                      )}
                      {post.repostedFromCaption && post.repostedFromPostId && (
                        <p className="text-xs text-zinc-500 dark:text-zinc-400 border-s-2 border-amber-400 ps-2 line-clamp-2">
                          {post.repostedFromCaption}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="px-4 pb-4 pt-2 border-t border-zinc-100 dark:border-zinc-800 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => void handleToggleLike(post)}
                          className={`inline-flex items-center gap-1 font-semibold cursor-pointer ${
                            liked ? 'text-red-600' : 'text-zinc-600 dark:text-zinc-300'
                          }`}
                        >
                          <Heart className={`w-4 h-4 ${liked ? 'fill-red-600' : ''}`} />
                          <BidiText className="font-mono-num">{post.likesCount}</BidiText>
                        </button>
                        <button
                          type="button"
                          onClick={() => void toggleComments(post.id)}
                          className="inline-flex items-center gap-1 font-semibold text-zinc-600 dark:text-zinc-300 cursor-pointer"
                        >
                          <MessageCircle className="w-4 h-4" />
                          <BidiText className="font-mono-num">{post.commentsCount}</BidiText>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleSharePost(post)}
                          className="inline-flex items-center gap-1 font-semibold text-zinc-600 dark:text-zinc-300 cursor-pointer"
                        >
                          <Share2 className="w-4 h-4" />
                          <BidiText className="font-mono-num">{post.sharesCount}</BidiText>
                        </button>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            if (!firebaseUser) {
                              openAuthModal('signin');
                              return;
                            }
                            setRepostTarget(post);
                          }}
                          title={lang === 'ar' ? 'إعادة نشر' : 'Repost'}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-amber-500/20 text-[11px] font-semibold cursor-pointer"
                        >
                          <Repeat2 className="w-3.5 h-3.5" />
                          <span>{lang === 'ar' ? 'ريبوست' : 'Repost'}</span>
                        </button>
                        {firebaseUser?.uid !== post.photographerId && (
                          <button
                            type="button"
                            onClick={() => {
                              if (!firebaseUser) {
                                openAuthModal('signin');
                                return;
                              }
                              setPrivateReplyTarget({
                                recipientId: post.photographerId,
                                recipientName: post.photographerName,
                                recipientAvatar: post.photographerAvatar,
                                itemTitle: post.caption || post.photographerName,
                              });
                            }}
                            title={lang === 'ar' ? 'رد خاص' : 'Private Reply'}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 text-[11px] font-semibold cursor-pointer"
                          >
                            <MessageSquare className="w-3 h-3" />
                            <span>{lang === 'ar' ? 'رد خاص' : 'Private'}</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {expandedComments[post.id] && (
                      <div className="pt-2 border-t border-zinc-100 dark:border-zinc-800 space-y-2">
                        {comments.slice(0, 4).map((c) => (
                          <div key={c.id} className="text-[11px]">
                            <span className="font-bold me-1">{c.authorName}:</span>
                            <span className="text-zinc-600 dark:text-zinc-300">{c.text}</span>
                          </div>
                        ))}
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={commentInputs[post.id] || ''}
                            onChange={(e) =>
                              setCommentInputs((prev) => ({ ...prev, [post.id]: e.target.value }))
                            }
                            placeholder={t(lang, 'writeComment')}
                            className="flex-1 px-2.5 py-1 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => void handleAddComment(post)}
                            className="p-1.5 rounded-lg bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 cursor-pointer"
                          >
                            <Send className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* WhatsApp-Style Floating Creator + FAB (Photographers & Admins ONLY) */}
      {isCreatorOrAdmin && (
        <div className="fixed bottom-6 end-6 z-40 flex flex-col items-end gap-2.5">
          {fabMenuOpen && (
            <div className="w-56 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-2xl p-2 space-y-1">
              <button
                type="button"
                onClick={() => openCreatorAction('photo')}
                className="w-full px-3 py-2.5 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-2.5 cursor-pointer"
              >
                <span className="w-8 h-8 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                  <ImageIcon className="w-4 h-4" />
                </span>
                <span>{lang === 'ar' ? 'إضافة صورة للمعرض' : 'Add Gallery Photo'}</span>
              </button>
              <button
                type="button"
                onClick={() => openCreatorAction('post')}
                className="w-full px-3 py-2.5 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-2.5 cursor-pointer"
              >
                <span className="w-8 h-8 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                  <Camera className="w-4 h-4" />
                </span>
                <span>{lang === 'ar' ? 'منشور جديد' : 'New Post'}</span>
              </button>
              <button
                type="button"
                onClick={() => openCreatorAction('video')}
                className="w-full px-3 py-2.5 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-2.5 cursor-pointer"
              >
                <span className="w-8 h-8 rounded-full bg-red-500/15 text-red-600 dark:text-red-400 flex items-center justify-center shrink-0">
                  <Youtube className="w-4 h-4" />
                </span>
                <span>{lang === 'ar' ? 'فيديو يوتيوب جديد' : 'New YouTube Video'}</span>
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => setFabMenuOpen((o) => !o)}
            aria-label={lang === 'ar' ? 'إضافة محتوى جديد' : 'Add new content'}
            className="w-14 h-14 rounded-full bg-amber-500 hover:bg-amber-400 text-zinc-950 shadow-xl flex items-center justify-center transition-transform active:scale-95 cursor-pointer"
          >
            {fabMenuOpen ? <X className="w-6 h-6" /> : <Plus className="w-6 h-6" />}
          </button>
        </div>
      )}

      {/* Quick Creator Modals (Device File Manager Only) */}
      {creatorModal === 'photo' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 overflow-y-auto">
          <form
            onSubmit={handleQuickAddPhoto}
            className="w-full max-w-md bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-zinc-900 dark:text-zinc-50">
                {lang === 'ar' ? 'إضافة صورة للمعرض' : 'Add Gallery Photo'}
              </h3>
              <button type="button" onClick={() => setCreatorModal(null)} className="p-1 text-zinc-400 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="text"
              required
              value={qPhotoTitle}
              onChange={(e) => setQPhotoTitle(e.target.value)}
              placeholder={lang === 'ar' ? 'عنوان الصورة' : 'Photo Title'}
              className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs"
            />
            <input
              type="text"
              value={qAlbumTitle}
              onChange={(e) => setQAlbumTitle(e.target.value)}
              placeholder={lang === 'ar' ? 'اسم الألبوم' : 'Album Name'}
              className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs"
            />
            <MediaDropzone
              accept="image"
              purpose="portfolio"
              value={qPhotoUrl}
              onUploaded={(res) => {
                setQPhotoUrl(res.url);
                setQPhotoAssetId(res.assetId || '');
                setQPhotoSizeMb(Number((res.sizeBytes / (1024 * 1024)).toFixed(2)) || 1);
              }}
              onClear={() => {
                setQPhotoUrl('');
                setQPhotoAssetId('');
              }}
            />
            <input
              type="text"
              value={qCameraInfo}
              onChange={(e) => setQCameraInfo(e.target.value)}
              placeholder={lang === 'ar' ? 'الكاميرا / العدسة (اختياري)' : 'Camera / Lens (optional)'}
              className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setCreatorModal(null)} className="px-4 py-2 text-xs text-zinc-500 cursor-pointer">
                {lang === 'ar' ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={qSubmitting}
                className="px-5 py-2 rounded-lg bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 text-xs font-semibold cursor-pointer"
              >
                {qSubmitting ? '...' : lang === 'ar' ? 'حفظ ونشر' : 'Save Photo'}
              </button>
            </div>
          </form>
        </div>
      )}

      {creatorModal === 'post' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 overflow-y-auto">
          <form
            onSubmit={handleQuickCreatePost}
            className="w-full max-w-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-zinc-900 dark:text-zinc-50">
                {lang === 'ar' ? 'منشور جديد' : 'New Post'}
              </h3>
              <button type="button" onClick={() => setCreatorModal(null)} className="p-1 text-zinc-400 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <textarea
              rows={3}
              required
              value={qPostCaption}
              onChange={(e) => setQPostCaption(e.target.value)}
              placeholder={lang === 'ar' ? 'اكتب وصف المنشور...' : 'Write a caption...'}
              className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs"
            />
            <input
              type="text"
              value={qPostTags}
              onChange={(e) => setQPostTags(e.target.value)}
              placeholder={lang === 'ar' ? 'الوسوم (مثال: أعراس القاهرة)' : 'Hashtags'}
              className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs"
            />
            <MediaDropzone
              accept="image"
              purpose="post"
              onUploaded={(res) => {
                setQPostUrls((prev) => [...prev, res.url].slice(0, 10));
                if (res.assetId) {
                  setQPostAssetIds((prev) => [...prev, res.assetId!].slice(0, 10));
                }
              }}
            />
            {qPostUrls.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {qPostUrls.map((url, idx) => (
                  <div key={`${url}_${idx}`} className="relative w-16 h-16 rounded-lg overflow-hidden border border-zinc-700">
                    <img
                      src={getCloudinaryImageUrl(url, 'thumb')}
                      alt=""
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setQPostUrls((prev) => prev.filter((_, i) => i !== idx));
                        setQPostAssetIds((prev) => prev.filter((_, i) => i !== idx));
                      }}
                      className="absolute top-0.5 end-0.5 w-5 h-5 rounded-full bg-black/70 text-white flex items-center justify-center cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setCreatorModal(null)} className="px-4 py-2 text-xs text-zinc-500 cursor-pointer">
                {lang === 'ar' ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={qSubmitting}
                className="px-5 py-2 rounded-lg bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 text-xs font-semibold cursor-pointer"
              >
                {qSubmitting ? '...' : lang === 'ar' ? 'نشر المنشور' : 'Publish'}
              </button>
            </div>
          </form>
        </div>
      )}

      {creatorModal === 'video' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 overflow-y-auto">
          <form
            onSubmit={handleQuickAddVideo}
            className="w-full max-w-md bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-zinc-900 dark:text-zinc-50 flex items-center gap-2">
                <Youtube className="w-4 h-4 text-red-500" />
                <span>{lang === 'ar' ? 'إضافة فيديو يوتيوب' : 'Add YouTube Video'}</span>
              </h3>
              <button type="button" onClick={() => setCreatorModal(null)} className="p-1 text-zinc-400 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="text"
              required
              value={qVideoTitle}
              onChange={(e) => setQVideoTitle(e.target.value)}
              placeholder={lang === 'ar' ? 'عنوان الفيديو' : 'Video Title'}
              className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs"
            />
            <input
              type="text"
              value={qVideoDesc}
              onChange={(e) => setQVideoDesc(e.target.value)}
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
                value={qVideoUrl}
                onChange={(e) => setQVideoUrl(e.target.value)}
                placeholder="https://www.youtube.com/watch?v=... or https://youtu.be/..."
                className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs font-mono"
              />
              {(() => {
                const parsed = parseYouTubeUrl(qVideoUrl);
                if (qVideoUrl.trim() && !parsed) {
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
                        title={qVideoTitle || 'YouTube preview'}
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
                  : 'Custom Cover Image (Optional — defaults to YouTube thumbnail)'
              }
              value={qVideoPosterUrl}
              onUploaded={(res) => {
                setQVideoPosterUrl(res.url);
                setQVideoPosterAssetId(res.assetId || '');
              }}
              onClear={() => {
                setQVideoPosterUrl('');
                setQVideoPosterAssetId('');
              }}
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setCreatorModal(null)} className="px-4 py-2 text-xs text-zinc-500 cursor-pointer">
                {lang === 'ar' ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={qSubmitting || !parseYouTubeUrl(qVideoUrl)}
                className="px-5 py-2 rounded-lg bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 text-xs font-semibold disabled:opacity-45 cursor-pointer"
              >
                {qSubmitting ? '...' : lang === 'ar' ? 'نشر الفيديو' : 'Publish Video'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Repost Modal with Mandatory Attribution */}
      {repostTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form
            onSubmit={handleConfirmRepost}
            className="w-full max-w-md bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-zinc-900 dark:text-zinc-50 flex items-center gap-2">
                <Repeat2 className="w-4 h-4 text-amber-500" />
                <span>{lang === 'ar' ? 'إعادة نشر (ريبوست)' : 'Repost with Attribution'}</span>
              </h3>
              <button type="button" onClick={() => setRepostTarget(null)} className="p-1 text-zinc-400 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 rounded-xl border border-amber-300/60 dark:border-amber-800/60 bg-amber-50/50 dark:bg-amber-950/20 text-xs space-y-1">
              <div className="font-bold text-amber-800 dark:text-amber-300">
                {lang === 'ar' ? 'إشارة إجبارية لصاحب المنشور الأصلي:' : 'Mandatory Original Author Credit:'}{' '}
                {repostTarget.repostedFromAuthorName || repostTarget.photographerName}
              </div>
              {repostTarget.caption && (
                <p className="text-zinc-600 dark:text-zinc-300 line-clamp-2">{repostTarget.caption}</p>
              )}
            </div>
            <textarea
              rows={2}
              value={repostCaption}
              onChange={(e) => setRepostCaption(e.target.value)}
              placeholder={lang === 'ar' ? 'أضف تعليقك عند إعادة النشر (اختياري)...' : 'Add your thoughts (optional)...'}
              className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setRepostTarget(null)} className="px-4 py-2 text-xs text-zinc-500 cursor-pointer">
                {lang === 'ar' ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={reposting}
                className="px-5 py-2 rounded-lg bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 text-xs font-semibold cursor-pointer"
              >
                {reposting ? '...' : lang === 'ar' ? 'تأكيد إعادة النشر' : 'Confirm Repost'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Private Reply Modal */}
      {privateReplyTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form
            onSubmit={handleSendPrivateReply}
            className="w-full max-w-md bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-zinc-900 dark:text-zinc-50 flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-amber-500" />
                <span>{lang === 'ar' ? `رد خاص إلى ${privateReplyTarget.recipientName}` : `Private Reply to ${privateReplyTarget.recipientName}`}</span>
              </h3>
              <button type="button" onClick={() => setPrivateReplyTarget(null)} className="p-1 text-zinc-400 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <textarea
              rows={3}
              required
              value={privateReplyText}
              onChange={(e) => setPrivateReplyText(e.target.value)}
              placeholder={lang === 'ar' ? 'اكتب رسالتك الخاصة حول هذا المنشور...' : 'Write your private message...'}
              className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setPrivateReplyTarget(null)} className="px-4 py-2 text-xs text-zinc-500 cursor-pointer">
                {lang === 'ar' ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={sendingPrivateReply}
                className="px-5 py-2 rounded-lg bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 text-xs font-semibold cursor-pointer"
              >
                {sendingPrivateReply ? '...' : lang === 'ar' ? 'إرسال للمحادثة الخاصة' : 'Send Private Reply'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ImageLightboxModal
        open={Boolean(previewAvatar)}
        src={previewAvatar?.src || ''}
        images={previewAvatar?.images}
        initialIndex={previewAvatar?.initialIndex}
        title={previewAvatar?.title}
        subtitle={previewAvatar?.subtitle}
        onClose={() => setPreviewAvatar(null)}
      />
    </main>
  );
};
