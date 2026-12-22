import React, { useEffect, useState } from 'react';
import { collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import {
  ChevronLeft,
  ChevronRight,
  Flag,
  Heart,
  MessageCircle,
  MessageSquare,
  Plus,
  Repeat2,
  Send,
  Share2,
  Trash2,
  X,
  ZoomIn,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { db } from '../lib/firebase';
import {
  addPostComment,
  adminDeleteAllPosts,
  adminDeletePost,
  createPost,
  deleteOwnPost,
  ensureAdminPhotographerProfile,
  ensureCreatorPhotographerProfile,
  fetchPostComments,
  hasUserLikedPost,
  incrementPostShare,
  repostPost,
  sendPrivateReplyMessage,
  submitReport,
  togglePostLike,
} from '../lib/firestoreService';
import { GENERATED_ASSETS, t } from '../lib/i18n';
import { getCloudinaryImageUrl } from '../lib/cloudinaryUrl';
import { hasDynamicFeature, resolvePhotographerEntitlements } from '../lib/permissions';
import { Post, PostComment } from '../types/platform';
import { BidiText } from './BidiText';
import { ImageLightboxModal } from './ImageLightboxModal';
import { MediaDropzone } from './MediaDropzone';
import { PhotographerNameBadge } from './PhotographerNameBadge';

export const PostsView: React.FC = () => {
  const {
    lang,
    firebaseUser,
    userProfile,
    isAdmin,
    adminVaultToken,
    photographers,
    packages,
    featureDefinitions,
    platformSettings,
    demoEnabled,
    prototypeData,
    navigateTo,
    openPlansWithReason,
    openAuthModal,
    notifyToast,
  } = useApp();

  const [posts, setPosts] = useState<Post[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTag, setActiveTag] = useState('');
  const [slideIndexes, setSlideIndexes] = useState<Record<string, number>>({});
  const [likedMap, setLikedMap] = useState<Record<string, boolean>>({});
  const [expandedComments, setExpandedComments] = useState<Record<string, boolean>>({});
  const [commentsMap, setCommentsMap] = useState<Record<string, PostComment[]>>({});
  const [commentInputs, setCommentInputs] = useState<Record<string, string>>({});
  const [replyTarget, setReplyTarget] = useState<{
    postId: string;
    commentId: string;
    authorId: string;
    authorName: string;
  } | null>(null);

  // Create post modal (Device MediaDropzone Only — NO URL inputs)
  const [createOpen, setCreateOpen] = useState(false);
  const [newCaption, setNewCaption] = useState('');
  const [newTags, setNewTags] = useState('');
  const [newMediaUrls, setNewMediaUrls] = useState<string[]>([]);
  const [newMediaAssetIds, setNewMediaAssetIds] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);

  // Repost & Private Reply Modals
  const [repostTarget, setRepostTarget] = useState<Post | null>(null);
  const [repostCaption, setRepostCaption] = useState('');
  const [reposting, setReposting] = useState(false);

  const [privateReplyTarget, setPrivateReplyTarget] = useState<Post | null>(null);
  const [privateReplyText, setPrivateReplyText] = useState('');
  const [sendingPrivateReply, setSendingPrivateReply] = useState(false);

  // Touch swipe tracking
  const [touchStartX, setTouchStartX] = useState<number | null>(null);
  const [previewAvatar, setPreviewAvatar] = useState<{
    src: string;
    images?: string[];
    initialIndex?: number;
    title: string;
    subtitle?: string;
  } | null>(null);

  const [firestorePostIds, setFirestorePostIds] = useState<Set<string>>(new Set());
  const [confirmClearAllPosts, setConfirmClearAllPosts] = useState(false);
  const [clearingAllPosts, setClearingAllPosts] = useState(false);

  useEffect(() => {
    setLoading(true);
    const q = query(collection(db, 'posts'), orderBy('createdAt', 'desc'), limit(50));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const visibleFs = snap.docs.map((d) => d.data() as Post).filter((p) => !p.isHidden);
        setFirestorePostIds(new Set(visibleFs.map((p) => p.id)));
        setPosts(visibleFs);
        setLoading(false);
        if (firebaseUser && visibleFs.length > 0) {
          void Promise.all(
            visibleFs.slice(0, 20).map(async (p) => ({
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
        console.error('Failed listening to posts:', err);
        setLoading(false);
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

  const canCreatePost = Boolean(
    isAdmin ||
      (userProfile?.role === 'photographer' &&
        myEntitlements &&
        hasDynamicFeature(myEntitlements, 'publish_posts'))
  );

  const allTags = Array.from(
    new Set(posts.flatMap((p) => p.hashtags || []).filter(Boolean))
  ).slice(0, 12);

  const displayedPosts = activeTag
    ? posts.filter((p) => (p.hashtags || []).includes(activeTag))
    : posts;

  const setSlide = (postId: string, idx: number, total: number) => {
    if (idx < 0 || idx >= total) return;
    setSlideIndexes((prev) => ({ ...prev, [postId]: idx }));
  };

  const handleToggleLike = async (post: Post) => {
    const isDemoPost = post.id.startsWith('demo_') && demoEnabled;
    if (!firebaseUser || !userProfile) {
      if (isDemoPost) {
        const prevLiked = Boolean(likedMap[post.id]);
        setLikedMap((m) => ({ ...m, [post.id]: !prevLiked }));
        setPosts((prev) =>
          prev.map((p) =>
            p.id === post.id
              ? { ...p, likesCount: Math.max(0, p.likesCount + (prevLiked ? -1 : 1)) }
              : p
          )
        );
        return;
      }
      openAuthModal('signin');
      return;
    }
    const prevLiked = Boolean(likedMap[post.id]);
    setLikedMap((m) => ({ ...m, [post.id]: !prevLiked }));
    setPosts((prev) =>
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
        if (!isDemoPost) {
          setLikedMap((m) => ({ ...m, [post.id]: prevLiked }));
        }
      }
    }
  };

  const toggleCommentsSection = async (postId: string) => {
    const next = !expandedComments[postId];
    setExpandedComments((prev) => ({ ...prev, [postId]: next }));
    if (next && !commentsMap[postId]) {
      const list = firestorePostIds.has(postId) ? await fetchPostComments(postId) : [];
      const demoComments =
        list.length === 0 && demoEnabled && prototypeData
          ? prototypeData.comments.filter((c) => c.postId === postId)
          : [];
      setCommentsMap((prev) => ({ ...prev, [postId]: list.length > 0 ? list : demoComments }));
    }
  };

  const handleAddComment = async (post: Post) => {
    if (!firebaseUser || !userProfile) {
      openAuthModal('signin');
      return;
    }
    const text = (commentInputs[post.id] || '').trim();
    if (!text) return;

    const targetReply = replyTarget && replyTarget.postId === post.id ? replyTarget : null;
    setCommentInputs((prev) => ({ ...prev, [post.id]: '' }));
    setReplyTarget(null);

    if (!firestorePostIds.has(post.id)) {
      const localComment: PostComment = {
        id: `local_${Date.now()}`,
        postId: post.id,
        authorId: firebaseUser.uid,
        authorName: userProfile.fullName,
        authorAvatar: userProfile.avatarUrl,
        parentCommentId: targetReply?.commentId || null,
        text,
        createdAt: new Date().toISOString(),
      };
      setCommentsMap((prev) => ({
        ...prev,
        [post.id]: [...(prev[post.id] || []), localComment],
      }));
      setPosts((prev) =>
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
        parentCommentId: targetReply?.commentId || null,
        parentAuthorId: targetReply?.authorId,
      });

      setCommentsMap((prev) => ({
        ...prev,
        [post.id]: [...(prev[post.id] || []), created],
      }));
      setPosts((prev) =>
        prev.map((p) => (p.id === post.id ? { ...p, commentsCount: p.commentsCount + 1 } : p))
      );
    } catch {
      if (post.id.startsWith('demo_')) {
        const localComment: PostComment = {
          id: `local_${Date.now()}`,
          postId: post.id,
          authorId: firebaseUser.uid,
          authorName: userProfile.fullName,
          authorAvatar: userProfile.avatarUrl,
          parentCommentId: targetReply?.commentId || null,
          text,
          createdAt: new Date().toISOString(),
        };
        setCommentsMap((prev) => ({
          ...prev,
          [post.id]: [...(prev[post.id] || []), localComment],
        }));
        setPosts((prev) =>
          prev.map((p) => (p.id === post.id ? { ...p, commentsCount: p.commentsCount + 1 } : p))
        );
      }
    }
  };

  // Strict 1-share-per-account tracking
  const handleShare = async (post: Post) => {
    if (!firebaseUser) {
      openAuthModal('signin');
      return;
    }
    let incremented = false;
    if (firestorePostIds.has(post.id)) {
      try {
        incremented = await incrementPostShare(post, firebaseUser.uid);
        if (incremented) {
          setPosts((prev) =>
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
      // Ignore clipboard restriction
    }
    notifyToast(
      incremented
        ? lang === 'ar'
          ? 'تمت المشاركة ونسخ رابط المنشور'
          : 'Shared and post link copied'
        : lang === 'ar'
        ? 'تم نسخ الرابط (يُحسب شير واحد فقط لكل حساب)'
        : 'Post link copied (1 share counted per account)',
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
      setPosts((prev) => [created, ...prev]);
      setFirestorePostIds((prev) => new Set(prev).add(created.id));
      setRepostTarget(null);
      setRepostCaption('');
      notifyToast(
        lang === 'ar'
          ? 'تمت إعادة النشر مع الإشارة لصاحب المنشور الأصلي'
          : 'Reposted with original author attribution',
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
        recipientId: privateReplyTarget.photographerId,
        recipientName: privateReplyTarget.photographerName,
        recipientAvatar: privateReplyTarget.photographerAvatar,
        itemTitle: privateReplyTarget.caption || privateReplyTarget.photographerName,
        messageText: privateReplyText,
      });
      setPrivateReplyTarget(null);
      setPrivateReplyText('');
      notifyToast(lang === 'ar' ? 'تم إرسال الرد الخاص' : 'Private reply sent', 'success');
      navigateTo('chat', { conversationId: convId });
    } catch (err: unknown) {
      notifyToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setSendingPrivateReply(false);
    }
  };

  const handleReportPost = async (post: Post) => {
    if (!firebaseUser || !userProfile) {
      openAuthModal('signin');
      return;
    }
    await submitReport({
      reporterId: firebaseUser.uid,
      reporterName: userProfile.fullName,
      targetType: 'post',
      targetId: post.id,
      reason: 'Reported from Posts Feed',
      details: post.caption.slice(0, 120),
      adminNotifyUids: platformSettings?.adminNotifyUids,
    });
    notifyToast(lang === 'ar' ? 'تم إرسال البلاغ للإدارة' : 'Post reported to Admin', 'success');
  };

  const handleCreatePost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !userProfile || !myEntitlements) return;
    if (!canCreatePost) {
      setCreateOpen(false);
      openPlansWithReason({
        ar: 'ميزة نشر المنشورات غير مفعلة في باقتك الحالية — اختر خطة للترقية.',
        en: 'Publishing posts requires a plan upgrade — choose a plan below.',
      });
      return;
    }
    if (!isAdmin && myPhotographer && (myPhotographer.postsCount || 0) >= myEntitlements.limits.maxPosts) {
      setCreateOpen(false);
      openPlansWithReason({
        ar: `وصلت للحد الأقصى للمنشورات (${myEntitlements.limits.maxPosts}) في باقتك — اختر باقة أعلى للمتابعة.`,
        en: `Reached max posts limit (${myEntitlements.limits.maxPosts}) — upgrade your plan to publish more.`,
      });
      return;
    }
    if (newMediaUrls.length === 0) {
      notifyToast(lang === 'ar' ? 'يرجى اختيار صورة واحدة على الأقل من جهازك' : 'Choose at least one image', 'error');
      return;
    }

    setCreating(true);
    try {
      const photog =
        myPhotographer ||
        (isAdmin
          ? await ensureAdminPhotographerProfile({
              uid: firebaseUser.uid,
              userProfile,
              displayName: firebaseUser.displayName || undefined,
              avatarUrl: firebaseUser.photoURL || undefined,
              fallbackPackageId: platformSettings?.fallbackPackageId || 'pkg_vip',
            })
          : userProfile.role === 'photographer'
          ? await ensureCreatorPhotographerProfile({
              uid: firebaseUser.uid,
              userProfile,
              displayName: firebaseUser.displayName || undefined,
              avatarUrl: firebaseUser.photoURL || undefined,
            })
          : null);
      if (!photog) {
        notifyToast(
          lang === 'ar'
            ? 'يتطلب النشر حساب مصور نشط.'
            : 'Publishing requires an active photographer profile.',
          'error'
        );
        return;
      }

      const parsedTags = newTags
        .split(/[\s,#]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const created = await createPost({
        photographerId: photog.uid,
        photographerName: photog.displayName,
        photographerAvatar: photog.avatarUrl,
        caption: newCaption.trim(),
        hashtags: parsedTags,
        mediaUrls: newMediaUrls,
        mediaAssetIds: newMediaAssetIds,
        currentPostsCount: photog.postsCount || 0,
        adminVaultToken,
      });
      setPosts((prev) => [created, ...prev]);
      setFirestorePostIds((prev) => new Set(prev).add(created.id));
      setCreateOpen(false);
      setNewCaption('');
      setNewTags('');
      setNewMediaUrls([]);
      setNewMediaAssetIds([]);
      notifyToast(lang === 'ar' ? 'تم نشر المنشور بنجاح' : 'Post published!', 'success');
    } catch (err: unknown) {
      notifyToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setCreating(false);
    }
  };

  return (
    <main className="max-w-3xl mx-auto px-4 sm:px-6 py-8 pb-20 min-h-screen">
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-zinc-900 dark:text-zinc-50">
            {t(lang, 'navPosts')}
          </h1>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
            {lang === 'ar'
              ? 'أحدث اللقطات والتجارب البصرية من المصورين'
              : 'Latest multi-frame visual stories from photographers'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isAdmin && posts.length > 0 && (
            <button
              type="button"
              disabled={clearingAllPosts}
              onClick={() => setConfirmClearAllPosts((prev) => !prev)}
              className="px-3.5 py-2 rounded-lg border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'حذف كل المنشورات' : 'Delete All Posts'}</span>
            </button>
          )}

          {(isAdmin || (userProfile?.role === 'photographer' && myPhotographer && myEntitlements)) && (
            <button
              onClick={() => {
                if (!canCreatePost) {
                  openPlansWithReason({
                    ar: 'ميزة نشر المنشورات غير مفعلة في باقتك الحالية — اختر خطة للترقية.',
                    en: 'Publishing posts requires a plan upgrade — choose a plan below.',
                  });
                  return;
                }
                if (
                  !isAdmin &&
                  myPhotographer &&
                  myEntitlements &&
                  (myPhotographer.postsCount || 0) >= myEntitlements.limits.maxPosts
                ) {
                  openPlansWithReason({
                    ar: `وصلت للحد الأقصى للمنشورات (${myEntitlements.limits.maxPosts}) في باقتك — اختر باقة أعلى للمتابعة.`,
                    en: `Reached max posts limit (${myEntitlements.limits.maxPosts}) — upgrade your plan to publish more.`,
                  });
                  return;
                }
                setCreateOpen(true);
              }}
              className="px-4 py-2 rounded-lg bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{t(lang, 'newPost')}</span>
            </button>
          )}
        </div>
      </div>

      {isAdmin && confirmClearAllPosts && posts.length > 0 && (
        <div className="mb-6 p-4 rounded-2xl border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/30 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs font-semibold text-red-800 dark:text-red-200">
            {lang === 'ar'
              ? `هل أنت متأكد من حذف كل المنشورات (${posts.length}) نهائياً وتصفير العداد للبدء من جديد؟`
              : `Permanently delete all ${posts.length} published posts and reset post counters?`}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={clearingAllPosts}
              onClick={async () => {
                if (!firebaseUser) return;
                setClearingAllPosts(true);
                try {
                  const res = await adminDeleteAllPosts({
                    uid: firebaseUser.uid,
                    email: firebaseUser.email || '',
                  });
                  setPosts([]);
                  setCommentsMap({});
                  setLikedMap({});
                  setActiveTag('');
                  setConfirmClearAllPosts(false);
                  notifyToast(
                    lang === 'ar'
                      ? `تم حذف ${res.deletedCount} منشور وتصفير المنشورات بنجاح`
                      : `Deleted ${res.deletedCount} posts`,
                    'success'
                  );
                } catch {
                  notifyToast(
                    lang === 'ar' ? 'تعذر حذف المنشورات، حاول مرة أخرى.' : 'Failed to delete posts.',
                    'error'
                  );
                } finally {
                  setClearingAllPosts(false);
                }
              }}
              className="px-3.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              {clearingAllPosts
                ? lang === 'ar'
                  ? 'جاري الحذف...'
                  : 'Deleting...'
                : lang === 'ar'
                  ? 'نعم، احذف الكل'
                  : 'Yes, Delete All'}
            </button>
            <button
              type="button"
              disabled={clearingAllPosts}
              onClick={() => setConfirmClearAllPosts(false)}
              className="px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-semibold cursor-pointer"
            >
              {lang === 'ar' ? 'إلغاء' : 'Cancel'}
            </button>
          </div>
        </div>
      )}

      {/* Hashtag Filter Buttons */}
      {allTags.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 mb-6">
          <button
            onClick={() => setActiveTag('')}
            className={`px-3 py-1 rounded-lg text-xs font-medium cursor-pointer ${
              activeTag === ''
                ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900'
                : 'bg-zinc-100 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400'
            }`}
          >
            {lang === 'ar' ? 'الكل' : 'All'}
          </button>
          {allTags.map((tag) => (
            <button
              key={tag}
              onClick={() => setActiveTag(tag)}
              className={`px-3 py-1 rounded-lg text-xs font-medium cursor-pointer ${
                activeTag === tag
                  ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900'
                  : 'bg-zinc-100 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400'
              }`}
            >
              #{tag}
            </button>
          ))}
        </div>
      )}

      {loading ? (
        <div className="space-y-6">
          {[1, 2].map((n) => (
            <div key={n} className="h-96 rounded-2xl bg-zinc-200 dark:bg-zinc-800 animate-pulse" />
          ))}
        </div>
      ) : displayedPosts.length === 0 ? (
        <div className="py-16 text-center text-sm text-zinc-500 border border-dashed border-zinc-200 dark:border-zinc-800 rounded-2xl">
          {lang === 'ar' ? 'لا توجد منشورات بعد.' : 'No posts available yet.'}
        </div>
      ) : (
        <div className="space-y-8">
          {displayedPosts.map((post) => {
            const slideIdx = slideIndexes[post.id] || 0;
            const totalSlides = post.mediaUrls.length;
            const liked = Boolean(likedMap[post.id]);
            const comments = commentsMap[post.id] || [];
            const topComments = comments.filter((c) => !c.parentCommentId);
            const repliesByParent: Record<string, PostComment[]> = {};
            comments
              .filter((c) => c.parentCommentId)
              .forEach((r) => {
                const pid = r.parentCommentId as string;
                repliesByParent[pid] = [...(repliesByParent[pid] || []), r];
              });

            return (
              <article
                key={post.id}
                className="border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 rounded-2xl overflow-hidden"
              >
                {/* Mandatory Original Author Attribution Banner on Reposts */}
                {post.repostedFromPostId && (
                  <div className="px-4 py-2 bg-amber-50/70 dark:bg-amber-950/30 border-b border-amber-200/70 dark:border-amber-900/50 text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2">
                    <Repeat2 className="w-4 h-4 shrink-0" />
                    <span>
                      {lang === 'ar' ? 'أعاد نشر منشور' : 'Reposted from'}{' '}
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

                {/* Header */}
                <div className="px-4 py-3.5 flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() =>
                        setPreviewAvatar({
                          src: post.photographerAvatar || GENERATED_ASSETS.avatarLead,
                          title: post.photographerName,
                        })
                      }
                      aria-label={
                        lang === 'ar'
                          ? `تكبير صورة ${post.photographerName}`
                          : `Enlarge ${post.photographerName} photo`
                      }
                      className="relative group/avatar w-10 h-10 rounded-full overflow-hidden border border-zinc-200 dark:border-zinc-700 shrink-0 cursor-zoom-in hover:ring-2 hover:ring-amber-500 transition-all"
                    >
                      <img
                        src={getCloudinaryImageUrl(post.photographerAvatar || GENERATED_ASSETS.avatarLead, 'avatar')}
                        alt={post.photographerName}
                        referrerPolicy="no-referrer"
                        loading="lazy"
                        decoding="async"
                        className="w-full h-full object-cover"
                      />
                      <span className="absolute inset-0 bg-black/0 group-hover/avatar:bg-black/30 transition-colors flex items-center justify-center">
                        <ZoomIn className="w-3.5 h-3.5 text-white opacity-0 group-hover/avatar:opacity-100 transition-opacity" />
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => navigateTo('profile', { photographerId: post.photographerId })}
                      className="text-start cursor-pointer group"
                    >
                      <div className="text-sm font-bold text-zinc-900 dark:text-zinc-50 group-hover:underline">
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

                  <div className="flex items-center gap-1">
                    {(isAdmin || firebaseUser?.uid === post.photographerId) && (
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            if (isAdmin && adminVaultToken && firebaseUser?.uid !== post.photographerId) {
                              await adminDeletePost(post.id, {
                                uid: firebaseUser?.uid || '',
                                email: firebaseUser?.email || '',
                              }, adminVaultToken);
                            } else {
                              await deleteOwnPost(post.id);
                            }
                            setPosts((prev) => prev.filter((x) => x.id !== post.id));
                            notifyToast(
                              lang === 'ar' ? 'تم حذف المنشور بنجاح' : 'Post deleted',
                              'info'
                            );
                          } catch (err: unknown) {
                            notifyToast(err instanceof Error ? err.message : String(err), 'error');
                          }
                        }}
                        aria-label={lang === 'ar' ? 'حذف المنشور' : 'Delete Post'}
                        className="p-2 text-zinc-400 hover:text-red-500 rounded-lg cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                    <button
                      onClick={() => void handleReportPost(post)}
                      aria-label={t(lang, 'reportAction')}
                      className="p-2 text-zinc-400 hover:text-red-500 rounded-lg cursor-pointer"
                    >
                      <Flag className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Multi-Image Carousel */}
                <div
                  className="relative group/carousel aspect-[4/3] bg-zinc-100 dark:bg-zinc-950 select-none overflow-hidden"
                  onTouchStart={(e) => setTouchStartX(e.touches[0].clientX)}
                  onTouchEnd={(e) => {
                    if (touchStartX === null) return;
                    const diff = touchStartX - e.changedTouches[0].clientX;
                    if (Math.abs(diff) > 40) {
                      if (diff > 0) setSlide(post.id, slideIdx + 1, totalSlides);
                      else setSlide(post.id, slideIdx - 1, totalSlides);
                    }
                    setTouchStartX(null);
                  }}
                >
                  <button
                    type="button"
                    onClick={() =>
                      setPreviewAvatar({
                        src: post.mediaUrls[slideIdx],
                        images: post.mediaUrls,
                        initialIndex: slideIdx,
                        title: post.photographerName,
                        subtitle: post.caption || undefined,
                      })
                    }
                    aria-label={lang === 'ar' ? 'تكبير الصورة' : 'Enlarge photo'}
                    className="block w-full h-full cursor-zoom-in text-start"
                  >
                    <img
                      src={getCloudinaryImageUrl(post.mediaUrls[slideIdx], 'preview')}
                      alt={post.caption || post.photographerName}
                      referrerPolicy="no-referrer"
                      loading="lazy"
                      decoding="async"
                      className="w-full h-full object-cover"
                    />
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setPreviewAvatar({
                        src: post.mediaUrls[slideIdx],
                        images: post.mediaUrls,
                        initialIndex: slideIdx,
                        title: post.photographerName,
                        subtitle: post.caption || undefined,
                      })
                    }
                    aria-label={lang === 'ar' ? 'تكبير الصورة' : 'Enlarge photo'}
                    className="absolute top-3 start-3 w-8 h-8 rounded-full bg-black/55 hover:bg-black/80 text-white flex items-center justify-center opacity-0 group-hover/carousel:opacity-100 transition-opacity cursor-zoom-in"
                  >
                    <ZoomIn className="w-4 h-4" />
                  </button>

                  {totalSlides > 1 && (
                    <>
                      <div className="absolute top-3 end-3 px-2.5 py-1 rounded-lg bg-black/65 text-white text-xs font-mono-num">
                        <BidiText>
                          {slideIdx + 1} / {totalSlides}
                        </BidiText>
                      </div>

                      {slideIdx > 0 && (
                        <button
                          onClick={() => setSlide(post.id, slideIdx - 1, totalSlides)}
                          aria-label="Prev image"
                          className="absolute start-3 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/55 text-white flex items-center justify-center hover:bg-black/75 cursor-pointer"
                        >
                          <ChevronLeft className="w-4 h-4" />
                        </button>
                      )}

                      {slideIdx + 1 < totalSlides && (
                        <button
                          onClick={() => setSlide(post.id, slideIdx + 1, totalSlides)}
                          aria-label="Next image"
                          className="absolute end-3 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/55 text-white flex items-center justify-center hover:bg-black/75 cursor-pointer"
                        >
                          <ChevronRight className="w-4 h-4" />
                        </button>
                      )}

                      <div className="absolute bottom-3 inset-x-0 flex items-center justify-center gap-1.5">
                        {post.mediaUrls.map((_, i) => (
                          <button
                            key={i}
                            onClick={() => setSlide(post.id, i, totalSlides)}
                            aria-label={`Slide ${i + 1}`}
                            className={`h-1.5 rounded-full transition-all cursor-pointer ${
                              i === slideIdx ? 'w-5 bg-white' : 'w-1.5 bg-white/50'
                            }`}
                          />
                        ))}
                      </div>
                    </>
                  )}
                </div>

                {/* Action Bar & Caption */}
                <div className="p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-5">
                      <button
                        onClick={() => void handleToggleLike(post)}
                        className={`inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer ${
                          liked ? 'text-red-600' : 'text-zinc-700 dark:text-zinc-300'
                        }`}
                      >
                        <Heart className={`w-5 h-5 ${liked ? 'fill-red-600' : ''}`} />
                        <BidiText className="font-mono-num">{post.likesCount}</BidiText>
                      </button>

                      <button
                        onClick={() => void toggleCommentsSection(post.id)}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-300 cursor-pointer"
                      >
                        <MessageCircle className="w-5 h-5" />
                        <BidiText className="font-mono-num">{post.commentsCount}</BidiText>
                      </button>

                      <button
                        onClick={() => void handleShare(post)}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-300 cursor-pointer"
                      >
                        <Share2 className="w-5 h-5" />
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
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-semibold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 cursor-pointer"
                      >
                        <Repeat2 className="w-4 h-4" />
                        <span>{lang === 'ar' ? 'إعادة نشر' : 'Repost'}</span>
                      </button>

                      {firebaseUser?.uid !== post.photographerId && (
                        <button
                          type="button"
                          onClick={() => {
                            if (!firebaseUser) {
                              openAuthModal('signin');
                              return;
                            }
                            setPrivateReplyTarget(post);
                          }}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 text-xs font-semibold cursor-pointer"
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                          <span>{lang === 'ar' ? 'رد خاص' : 'Private Reply'}</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {post.caption && (
                    <p className="text-sm text-zinc-800 dark:text-zinc-200 leading-relaxed">
                      <span className="font-bold me-1.5">{post.photographerName}</span>
                      {post.caption}
                    </p>
                  )}

                  {post.repostedFromPostId && post.repostedFromCaption && (
                    <div className="p-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-950/60 border-s-2 border-amber-500 text-xs text-zinc-600 dark:text-zinc-300">
                      <span className="font-bold me-1">
                        {post.repostedFromAuthorName || t(lang, 'rolePhotographer')}:
                      </span>
                      {post.repostedFromCaption}
                    </div>
                  )}

                  {post.hashtags && post.hashtags.length > 0 && (
                    <div className="flex flex-wrap gap-2 text-xs text-amber-700 dark:text-amber-400">
                      {post.hashtags.map((tag) => (
                        <button
                          key={tag}
                          onClick={() => setActiveTag(tag)}
                          className="hover:underline cursor-pointer"
                        >
                          #{tag}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Comments & Replies */}
                  {expandedComments[post.id] && (
                    <div className="pt-3 border-t border-zinc-100 dark:border-zinc-800 space-y-3">
                      {topComments.length === 0 ? (
                        <div className="text-xs text-zinc-400">
                          {lang === 'ar' ? 'لا توجد تعليقات بعد.' : 'No comments yet.'}
                        </div>
                      ) : (
                        <div className="space-y-2.5">
                          {topComments.map((c) => (
                            <div key={c.id} className="space-y-1.5">
                              <div className="text-xs flex items-start justify-between gap-2">
                                <div>
                                  <span className="font-bold text-zinc-900 dark:text-zinc-100 me-1.5">
                                    {c.authorName}
                                  </span>
                                  <span className="text-zinc-700 dark:text-zinc-300">{c.text}</span>
                                </div>
                                <button
                                  onClick={() =>
                                    setReplyTarget({
                                      postId: post.id,
                                      commentId: c.id,
                                      authorId: c.authorId,
                                      authorName: c.authorName,
                                    })
                                  }
                                  className="text-[11px] text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200 shrink-0 cursor-pointer"
                                >
                                  {t(lang, 'reply')}
                                </button>
                              </div>

                              {(repliesByParent[c.id] || []).map((rep) => (
                                <div
                                  key={rep.id}
                                  className="ms-5 ps-3 border-s border-zinc-200 dark:border-zinc-700 text-xs"
                                >
                                  <span className="font-bold text-zinc-900 dark:text-zinc-100 me-1.5">
                                    {rep.authorName}
                                  </span>
                                  <span className="text-zinc-600 dark:text-zinc-400">{rep.text}</span>
                                </div>
                              ))}
                            </div>
                          ))}
                        </div>
                      )}

                      {replyTarget?.postId === post.id && (
                        <div className="flex items-center justify-between text-[11px] text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/30 px-2.5 py-1 rounded">
                          <span>
                            {lang === 'ar'
                              ? `الرد على ${replyTarget.authorName}`
                              : `Replying to ${replyTarget.authorName}`}
                          </span>
                          <button onClick={() => setReplyTarget(null)} className="cursor-pointer">
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      )}

                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={commentInputs[post.id] || ''}
                          onChange={(e) =>
                            setCommentInputs((prev) => ({
                              ...prev,
                              [post.id]: e.target.value,
                            }))
                          }
                          placeholder={
                            replyTarget?.postId === post.id
                              ? t(lang, 'writeReply')
                              : t(lang, 'writeComment')
                          }
                          className="flex-1 px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs"
                        />
                        <button
                          onClick={() => void handleAddComment(post)}
                          aria-label={t(lang, 'send')}
                          className="p-2 rounded-lg bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 cursor-pointer"
                        >
                          <Send className="w-3.5 h-3.5" />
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

      {/* Create Post Modal (Device File Manager Only — No URL Inputs) */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 overflow-y-auto">
          <form
            onSubmit={handleCreatePost}
            className="w-full max-w-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-zinc-900 dark:text-zinc-50">
                {t(lang, 'newPost')}
              </h3>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="p-1 text-zinc-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">
                {lang === 'ar' ? 'وصف المنشور' : 'Caption'}
              </label>
              <textarea
                rows={3}
                required
                value={newCaption}
                onChange={(e) => setNewCaption(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">
                {lang === 'ar' ? 'الوسوم (Hashtags)' : 'Hashtags (space or comma separated)'}
              </label>
              <input
                type="text"
                value={newTags}
                onChange={(e) => setNewTags(e.target.value)}
                placeholder="أعراس بورتريه القاهرة الإسكندرية"
                className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-sm"
              />
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-medium">
                {lang === 'ar' ? 'صور المنشور من جهازك' : 'Upload Post Images'}{' '}
                <BidiText>({newMediaUrls.length}/10)</BidiText>
              </label>

              <MediaDropzone
                accept="image"
                purpose="post"
                label={lang === 'ar' ? 'اختر صورة أو اسحبها لإضافتها للمنشور' : 'Choose or drop an image to attach'}
                onUploaded={(res) => {
                  setNewMediaUrls((prev) => [...prev, res.url].slice(0, 10));
                  if (res.assetId) {
                    setNewMediaAssetIds((prev) => [...prev, res.assetId!].slice(0, 10));
                  }
                }}
              />

              {newMediaUrls.length > 0 && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {newMediaUrls.map((url, idx) => (
                    <div
                      key={`${url}_${idx}`}
                      className="relative w-16 h-16 rounded-lg overflow-hidden border border-amber-500/70"
                    >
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
                          setNewMediaUrls((prev) => prev.filter((_, i) => i !== idx));
                          setNewMediaAssetIds((prev) => prev.filter((_, i) => i !== idx));
                        }}
                        aria-label="Remove image"
                        className="absolute top-0.5 end-0.5 w-5 h-5 rounded-full bg-black/75 text-white flex items-center justify-center cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="px-4 py-2 rounded-lg text-xs text-zinc-600 cursor-pointer"
              >
                {lang === 'ar' ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={creating || newMediaUrls.length === 0}
                className="px-5 py-2 rounded-lg bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 text-xs font-semibold cursor-pointer disabled:opacity-45"
              >
                {creating ? '...' : lang === 'ar' ? 'نشر' : 'Publish'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Repost Modal */}
      {repostTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form
            onSubmit={handleConfirmRepost}
            className="w-full max-w-md bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-zinc-900 dark:text-zinc-50 flex items-center gap-2">
                <Repeat2 className="w-4 h-4 text-amber-500" />
                <span>{lang === 'ar' ? 'إعادة نشر المنشور' : 'Repost with Attribution'}</span>
              </h3>
              <button
                type="button"
                onClick={() => setRepostTarget(null)}
                className="p-1 text-zinc-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 rounded-xl border border-amber-300/60 dark:border-amber-800/60 bg-amber-50/50 dark:bg-amber-950/20 text-xs space-y-1">
              <div className="font-bold text-amber-800 dark:text-amber-300">
                {lang === 'ar' ? 'إشارة إجبارية لصاحب المنشور الأصلي:' : 'Original Author Credit:'}{' '}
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
              placeholder={
                lang === 'ar' ? 'أضف تعليقك على إعادة النشر (اختياري)...' : 'Add optional note...'
              }
              className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRepostTarget(null)}
                className="px-4 py-2 text-xs text-zinc-500 cursor-pointer"
              >
                {lang === 'ar' ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={reposting}
                className="px-5 py-2 rounded-lg bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 text-xs font-semibold cursor-pointer"
              >
                {reposting ? '...' : lang === 'ar' ? 'تأكيد إعادة النشر' : 'Repost Now'}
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
                <span>
                  {lang === 'ar'
                    ? `رد خاص إلى ${privateReplyTarget.photographerName}`
                    : `Private Reply to ${privateReplyTarget.photographerName}`}
                </span>
              </h3>
              <button
                type="button"
                onClick={() => setPrivateReplyTarget(null)}
                className="p-1 text-zinc-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <textarea
              rows={3}
              required
              value={privateReplyText}
              onChange={(e) => setPrivateReplyText(e.target.value)}
              placeholder={
                lang === 'ar'
                  ? 'اكتب ردك الخاص (سيصل مباشرة إلى محادثتك معه)...'
                  : 'Write your private message...'
              }
              className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPrivateReplyTarget(null)}
                className="px-4 py-2 text-xs text-zinc-500 cursor-pointer"
              >
                {lang === 'ar' ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={sendingPrivateReply}
                className="px-5 py-2 rounded-lg bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 text-xs font-semibold cursor-pointer"
              >
                {sendingPrivateReply ? '...' : lang === 'ar' ? 'إرسال للمحادثة' : 'Send Private Reply'}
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
