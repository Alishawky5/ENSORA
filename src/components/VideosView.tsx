import React, { useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Flag,
  Heart,
  MessageSquare,
  Share2,
  X,
  Youtube,
  ZoomIn,
} from 'lucide-react';
import { collection, doc, getDoc, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import { useApp } from '../contexts/AppContext';
import { db } from '../lib/firebase';
import {
  incrementVideoShare,
  sendPrivateReplyMessage,
  submitReport,
  toggleVideoLike,
} from '../lib/firestoreService';
import { GENERATED_ASSETS, t } from '../lib/i18n';
import { getCloudinaryImageUrl } from '../lib/cloudinaryUrl';
import { parseYouTubeUrl } from '../lib/youtube';
import { ShortVideo } from '../types/platform';
import { BidiText } from './BidiText';
import { ImageLightboxModal } from './ImageLightboxModal';
import { PhotographerNameBadge } from './PhotographerNameBadge';

export const VideosView: React.FC = () => {
  const {
    lang,
    firebaseUser,
    userProfile,
    photographers,
    packages,
    platformSettings,
    demoEnabled,
    prototypeData,
    selectedVideoId,
    setSelectedVideoId,
    navigateTo,
    openAuthModal,
    notifyToast,
  } = useApp();

  const [videos, setVideos] = useState<ShortVideo[]>([]);
  const [firestoreVideoIds, setFirestoreVideoIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [likedMap, setLikedMap] = useState<Record<string, boolean>>({});
  const [touchStartY, setTouchStartY] = useState<number | null>(null);
  const [previewAvatar, setPreviewAvatar] = useState<{
    src: string;
    title: string;
  } | null>(null);
  const [privateReplyOpen, setPrivateReplyOpen] = useState(false);
  const [privateReplyText, setPrivateReplyText] = useState('');
  const [sendingPrivateReply, setSendingPrivateReply] = useState(false);

  useEffect(() => {
    setLoading(true);
    const q = query(collection(db, 'videos'), orderBy('createdAt', 'desc'), limit(40));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as ShortVideo);
        const publicFs = list.filter((v) => v.isPublicInFeed && !v.isHidden);
        const fsIds = new Set(publicFs.map((v) => v.id));
        setFirestoreVideoIds(fsIds);
        let merged = publicFs;
        if (demoEnabled && prototypeData) {
          const extraDemo = prototypeData.videos.filter(
            (v) => v.isPublicInFeed && !v.isHidden && !fsIds.has(v.id)
          );
          merged = [...publicFs, ...extraDemo];
        }
        setVideos(merged);
        if (selectedVideoId) {
          const targetIdx = merged.findIndex((v) => v.id === selectedVideoId);
          if (targetIdx >= 0) {
            setCurrentIdx(targetIdx);
            setSelectedVideoId(null);
          }
        }
        setLoading(false);
        if (firebaseUser && publicFs.length > 0) {
          void Promise.all(
            publicFs.slice(0, 20).map(async (v) => {
              const likeSnap = await getDoc(doc(db, 'videos', v.id, 'likes', firebaseUser.uid)).catch(() => null);
              return { id: v.id, liked: Boolean(likeSnap?.exists()) };
            })
          ).then((checks) => {
            const map: Record<string, boolean> = {};
            checks.forEach((c) => {
              map[c.id] = c.liked;
            });
            setLikedMap(map);
          });
        }
      },
      (err) => {
        console.error('Failed listening to videos:', err);
        setLoading(false);
        notifyToast(
          lang === 'ar'
            ? 'تعذر تحميل الفيديوهات من قاعدة البيانات حالياً.'
            : 'Unable to load videos right now.',
          'error'
        );
      }
    );
    return unsub;
  }, [firebaseUser?.uid, demoEnabled, prototypeData, selectedVideoId, setSelectedVideoId]);

  useEffect(() => {
    if (videos.length > 0 && currentIdx >= videos.length) {
      setCurrentIdx(0);
    }
  }, [videos.length, currentIdx]);

  const currentVideo = videos[currentIdx] || null;
  const ytVideo = parseYouTubeUrl(currentVideo?.videoUrl);

  const handleLike = async () => {
    if (!currentVideo) return;
    const isDemoVid = currentVideo.id.startsWith('demo_') && demoEnabled;
    if (!firebaseUser && !isDemoVid) {
      openAuthModal('signin');
      return;
    }
    const prev = Boolean(likedMap[currentVideo.id]);
    setLikedMap((m) => ({ ...m, [currentVideo.id]: !prev }));
    setVideos((list) =>
      list.map((v) =>
        v.id === currentVideo.id
          ? { ...v, likesCount: Math.max(0, v.likesCount + (prev ? -1 : 1)) }
          : v
      )
    );
    if (firebaseUser && firestoreVideoIds.has(currentVideo.id)) {
      try {
        await toggleVideoLike(currentVideo, firebaseUser.uid, prev);
      } catch {
        // Ignore transient write error on demo preview
      }
    }
  };

  const handleShare = async () => {
    if (!currentVideo) return;
    if (!firebaseUser) {
      openAuthModal('signin');
      return;
    }
    let incremented = false;
    if (firestoreVideoIds.has(currentVideo.id)) {
      try {
        incremented = await incrementVideoShare(currentVideo, firebaseUser.uid);
        if (incremented) {
          setVideos((list) =>
            list.map((v) =>
              v.id === currentVideo.id ? { ...v, sharesCount: v.sharesCount + 1 } : v
            )
          );
        }
      } catch {
        incremented = false;
      }
    }
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/?view=videos&v=${currentVideo.id}`);
    } catch {
      // Ignore clipboard failure
    }
    notifyToast(
      incremented
        ? lang === 'ar'
          ? 'تمت مشاركة الفيديو ونسخ الرابط'
          : 'Reel shared and link copied'
        : lang === 'ar'
        ? 'تم نسخ رابط الفيديو (يُحسب شير واحد فقط لكل حساب)'
        : 'Reel link copied (1 share counted per account)',
      incremented ? 'success' : 'info'
    );
  };

  const handleSendPrivateReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentVideo || !firebaseUser || !userProfile) {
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
        recipientId: currentVideo.photographerId,
        recipientName: currentVideo.photographerName,
        recipientAvatar: currentVideo.photographerAvatar,
        itemTitle: currentVideo.title,
        messageText: privateReplyText,
      });
      setPrivateReplyOpen(false);
      setPrivateReplyText('');
      notifyToast(lang === 'ar' ? 'تم إرسال الرد الخاص' : 'Private reply sent', 'success');
      navigateTo('chat', { conversationId: convId });
    } catch (err: unknown) {
      notifyToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setSendingPrivateReply(false);
    }
  };

  const handleReport = async () => {
    if (!currentVideo) return;
    if (!firebaseUser || !userProfile) {
      openAuthModal('signin');
      return;
    }
    await submitReport({
      reporterId: firebaseUser.uid,
      reporterName: userProfile.fullName,
      targetType: 'video',
      targetId: currentVideo.id,
      reason: 'Reported from Reels Feed',
      details: currentVideo.title,
      adminNotifyUids: platformSettings?.adminNotifyUids,
    });
    notifyToast(lang === 'ar' ? 'تم إرسال البلاغ للإدارة' : 'Reported to Admin', 'success');
  };

  if (loading) {
    return (
      <main className="min-h-[calc(100vh-4rem)] flex items-center justify-center p-6">
        <div className="w-full max-w-sm aspect-[9/16] rounded-3xl bg-zinc-200 dark:bg-zinc-800 animate-pulse" />
      </main>
    );
  }

  if (!currentVideo) {
    return (
      <main className="max-w-xl mx-auto px-4 py-20 text-center text-sm text-zinc-500">
        {lang === 'ar'
          ? 'لا توجد مقاطع فيديو عامة متاحة حالياً.'
          : 'No public vertical reels available right now.'}
      </main>
    );
  }

  return (
    <main className="min-h-[calc(100vh-4rem)] bg-zinc-950 text-white flex items-center justify-center py-6 px-4">
      <div className="flex items-center gap-6">
        {/* Vertical 9:16 Reel Stage */}
        <div
          className="relative w-[340px] sm:w-[400px] h-[600px] sm:h-[680px] rounded-3xl overflow-hidden border border-zinc-800 bg-black shadow-2xl select-none flex flex-col"
          onTouchStart={(e) => setTouchStartY(e.touches[0].clientY)}
          onTouchEnd={(e) => {
            if (touchStartY === null) return;
            const dy = touchStartY - e.changedTouches[0].clientY;
            if (dy > 45 && currentIdx + 1 < videos.length) setCurrentIdx(currentIdx + 1);
            if (dy < -45 && currentIdx > 0) setCurrentIdx(currentIdx - 1);
            setTouchStartY(null);
          }}
        >
          {/* Top Bar */}
          <div className="px-4 py-3 bg-zinc-950/95 border-b border-zinc-800/80 flex items-center justify-between gap-2 shrink-0">
            <span className="px-2.5 py-1 rounded-lg bg-zinc-900 border border-zinc-800 text-[11px] font-mono-num">
              <BidiText>
                {currentIdx + 1} / {videos.length}
              </BidiText>
            </span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-red-600/20 border border-red-500/30 text-[11px] font-semibold text-red-300">
              <Youtube className="w-3.5 h-3.5 text-red-500" />
              <span>{lang === 'ar' ? 'مشغل يوتيوب الداخلي' : 'YouTube Player'}</span>
            </span>
          </div>

          {/* Player Viewport */}
          <div className="flex-1 min-h-0 relative bg-black flex items-center justify-center">
            {ytVideo ? (
              <iframe
                key={ytVideo.videoId}
                src={ytVideo.embedUrl}
                title={currentVideo.title}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                referrerPolicy="strict-origin-when-cross-origin"
                allowFullScreen
                className="w-full h-full border-0"
              />
            ) : (
              <div className="w-full h-full relative overflow-hidden">
                <img
                  src={getCloudinaryImageUrl(currentVideo.posterUrl || GENERATED_ASSETS.fashion, 'preview')}
                  alt={currentVideo.title}
                  referrerPolicy="no-referrer"
                  loading="lazy"
                  decoding="async"
                  className="w-full h-full object-cover opacity-50"
                />
                <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-black/55 gap-2">
                  <Youtube className="w-10 h-10 text-red-500" />
                  <p className="text-xs font-semibold text-white">
                    {lang === 'ar'
                      ? 'يدعم مشغل المنصة روابط YouTube فقط'
                      : 'Only YouTube embedded links are supported'}
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Bottom Creator Info & Actions */}
          <div className="shrink-0 bg-zinc-950 border-t border-zinc-800/90 px-4 py-3.5 space-y-3">
            <div className="min-w-0 space-y-1.5">
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() =>
                    setPreviewAvatar({
                      src: currentVideo.photographerAvatar || GENERATED_ASSETS.avatarLead,
                      title: currentVideo.photographerName,
                    })
                  }
                  aria-label={
                    lang === 'ar'
                      ? `تكبير صورة ${currentVideo.photographerName}`
                      : `Enlarge ${currentVideo.photographerName} photo`
                  }
                  className="relative group/avatar w-9 h-9 rounded-full overflow-hidden border border-white/40 shrink-0 cursor-zoom-in hover:ring-2 hover:ring-amber-400 transition-all"
                >
                  <img
                    src={getCloudinaryImageUrl(currentVideo.photographerAvatar || GENERATED_ASSETS.avatarLead, 'avatar')}
                    alt={currentVideo.photographerName}
                    referrerPolicy="no-referrer"
                    decoding="async"
                    className="w-full h-full object-cover"
                  />
                  <span className="absolute inset-0 bg-black/0 group-hover/avatar:bg-black/30 transition-colors flex items-center justify-center">
                    <ZoomIn className="w-3.5 h-3.5 text-white opacity-0 group-hover/avatar:opacity-100 transition-opacity" />
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    navigateTo('profile', { photographerId: currentVideo.photographerId })
                  }
                  className="text-sm font-bold text-white hover:underline min-w-0 cursor-pointer text-start"
                >
                  <PhotographerNameBadge
                    name={currentVideo.photographerName}
                    photographer={photographers.find(
                      (ph) => ph.uid === currentVideo.photographerId
                    )}
                    packages={packages}
                    platformSettings={platformSettings}
                    lang={lang}
                    size="sm"
                    overlayDark
                  />
                </button>
              </div>
              <h2 className="text-sm font-semibold text-white leading-snug line-clamp-1">
                {currentVideo.title}
              </h2>
              {currentVideo.description && (
                <p className="text-xs text-zinc-400 line-clamp-1">{currentVideo.description}</p>
              )}
            </div>

            {/* Action Bar */}
            <div className="flex items-center justify-between gap-2 pt-2 border-t border-zinc-800/80">
              <div className="flex items-center gap-3">
                <button
                  onClick={() => void handleLike()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs cursor-pointer"
                >
                  <Heart
                    className={`w-4 h-4 ${
                      likedMap[currentVideo.id] ? 'fill-red-500 text-red-500' : 'text-white'
                    }`}
                  />
                  <BidiText className="font-mono-num">{currentVideo.likesCount}</BidiText>
                </button>

                <button
                  onClick={() => void handleShare()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs cursor-pointer"
                >
                  <Share2 className="w-4 h-4 text-white" />
                  <BidiText className="font-mono-num">{currentVideo.sharesCount}</BidiText>
                </button>
              </div>

              <div className="flex items-center gap-2">
                {firebaseUser?.uid !== currentVideo.photographerId && (
                  <button
                    type="button"
                    onClick={() => {
                      if (!firebaseUser) {
                        openAuthModal('signin');
                        return;
                      }
                      setPrivateReplyOpen(true);
                    }}
                    aria-label={lang === 'ar' ? 'رد خاص' : 'Private Reply'}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500 text-zinc-950 text-xs font-bold cursor-pointer"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'رد خاص' : 'Private'}</span>
                  </button>
                )}

                <button
                  onClick={() => void handleReport()}
                  aria-label={t(lang, 'reportAction')}
                  className="w-8 h-8 rounded-xl bg-white/10 hover:bg-white/15 flex items-center justify-center cursor-pointer"
                >
                  <Flag className="w-3.5 h-3.5 text-zinc-300" />
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Up / Down Reel Navigation Controls */}
        <div className="hidden sm:flex flex-col gap-3">
          <button
            onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
            disabled={currentIdx === 0}
            aria-label="Previous video"
            className="w-11 h-11 rounded-full border border-zinc-700 bg-zinc-900 flex items-center justify-center hover:bg-zinc-800 disabled:opacity-30 cursor-pointer"
          >
            <ChevronUp className="w-5 h-5" />
          </button>
          <button
            onClick={() => setCurrentIdx((i) => Math.min(videos.length - 1, i + 1))}
            disabled={currentIdx + 1 >= videos.length}
            aria-label="Next video"
            className="w-11 h-11 rounded-full border border-zinc-700 bg-zinc-900 flex items-center justify-center hover:bg-zinc-800 disabled:opacity-30 cursor-pointer"
          >
            <ChevronDown className="w-5 h-5" />
          </button>
        </div>
      </div>
      {privateReplyOpen && currentVideo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 text-zinc-900 dark:text-zinc-100">
          <form
            onSubmit={handleSendPrivateReply}
            className="w-full max-w-md bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-amber-500" />
                <span>
                  {lang === 'ar'
                    ? `رد خاص إلى ${currentVideo.photographerName}`
                    : `Private Reply to ${currentVideo.photographerName}`}
                </span>
              </h3>
              <button
                type="button"
                onClick={() => setPrivateReplyOpen(false)}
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
                lang === 'ar' ? 'اكتب رسالتك الخاصة حول هذا الفيديو...' : 'Write your private message...'
              }
              className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPrivateReplyOpen(false)}
                className="px-4 py-2 text-xs text-zinc-500 cursor-pointer"
              >
                {lang === 'ar' ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={sendingPrivateReply}
                className="px-5 py-2 rounded-lg bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 text-xs font-semibold cursor-pointer"
              >
                {sendingPrivateReply ? '...' : lang === 'ar' ? 'إرسال للمحادثة' : 'Send Reply'}
              </button>
            </div>
          </form>
        </div>
      )}
      <ImageLightboxModal
        open={Boolean(previewAvatar)}
        src={previewAvatar?.src || ''}
        title={previewAvatar?.title}
        onClose={() => setPreviewAvatar(null)}
      />
    </main>
  );
};
