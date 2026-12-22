import React, { useEffect, useRef, useState } from 'react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  BellRing,
  Check,
  CheckCheck,
  Flag,
  Image as ImageIcon,
  Loader2,
  Lock,
  Paperclip,
  RotateCcw,
  Send,
  X,
  ZoomIn,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { markConversationRead, sendChatMessage, submitReport } from '../lib/firestoreService';
import { GENERATED_ASSETS, t } from '../lib/i18n';
import { getCloudinaryImageUrl } from '../lib/cloudinaryUrl';
import { isSupportedMediaKind, uploadMediaFile } from '../lib/uploadMedia';
import { ChatMessage, Conversation } from '../types/platform';
import { BidiText, formatBadgeCount } from './BidiText';
import { ImageLightboxModal } from './ImageLightboxModal';

export const ChatView: React.FC = () => {
  const {
    lang,
    authReady,
    firebaseUser,
    userProfile,
    platformSettings,
    activeConversationId,
    setActiveConversationId,
    openAuthModal,
    notifyToast,
    browserNotifPermission,
    enableDeviceNotifications,
  } = useApp();

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [chatUploadPct, setChatUploadPct] = useState(0);
  const [chatUploadError, setChatUploadError] = useState<string | null>(null);
  const [failedChatFile, setFailedChatFile] = useState<File | null>(null);
  const [pendingMedia, setPendingMedia] = useState<{
    url: string;
    type: 'image';
    name: string;
    assetId?: string;
  } | null>(null);
  const mediaInputRef = useRef<HTMLInputElement | null>(null);

  // Report chat modal
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState('');
  const [previewAvatar, setPreviewAvatar] = useState<{
    src: string;
    title: string;
    subtitle?: string;
  } | null>(null);

  // Subscribe to user's private conversations
  useEffect(() => {
    const uid = firebaseUser?.uid;
    if (!authReady || !uid) {
      setConversations([]);
      return;
    }
    const q = query(
      collection(db, 'conversations'),
      where('participantIds', 'array-contains', uid),
      limit(40)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as Conversation)
          .sort((a, b) => (b.lastMessageAt || b.createdAt).localeCompare(a.lastMessageAt || a.createdAt));
        setConversations(list);
        if (!activeConversationId && list.length > 0) {
          setActiveConversationId(list[0].id);
        }
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'conversations')
    );
    return unsub;
  }, [authReady, firebaseUser?.uid]);

  const activeConv = conversations.find((c) => c.id === activeConversationId) || null;

  // Reset unread counter on the active conversation document whenever viewed or updated
  useEffect(() => {
    const uid = firebaseUser?.uid;
    if (!uid || !activeConv) return;
    const unread =
      uid === activeConv.clientId
        ? activeConv.clientUnreadCount || 0
        : activeConv.photographerUnreadCount || 0;
    if (unread > 0) {
      void markConversationRead(activeConv, uid);
    }
  }, [
    firebaseUser?.uid,
    activeConv?.id,
    activeConv?.clientUnreadCount,
    activeConv?.photographerUnreadCount,
  ]);

  // Subscribe to active conversation's messages
  useEffect(() => {
    if (!authReady || !firebaseUser?.uid || !activeConversationId) {
      setMessages([]);
      return;
    }
    const q = query(
      collection(db, 'conversations', activeConversationId, 'messages'),
      orderBy('createdAt', 'asc'),
      limit(100)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as ChatMessage);
        setMessages(list);
        // Mark incoming messages as read
        list
          .filter((m) => m.senderId !== firebaseUser.uid && m.status === 'sent')
          .forEach((m) => {
            void updateDoc(
              doc(db, 'conversations', activeConversationId, 'messages', m.id),
              { status: 'read' }
            );
          });
      },
      (err) =>
        handleFirestoreError(
          err,
          OperationType.LIST,
          `conversations/${activeConversationId}/messages`
        )
    );
    return unsub;
  }, [authReady, firebaseUser?.uid, activeConversationId]);

  if (!firebaseUser || !userProfile) {
    return (
      <main className="max-w-xl mx-auto px-4 py-20 text-center space-y-4">
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          {lang === 'ar'
            ? 'يرجى تسجيل الدخول للوصول إلى المحادثات الخاصة.'
            : 'Please sign in to view your private messages.'}
        </p>
        <button
          onClick={() => openAuthModal('signin')}
          className="px-5 py-2.5 rounded-lg bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 text-xs font-semibold cursor-pointer"
        >
          {t(lang, 'signIn')}
        </button>
      </main>
    );
  }

  const getPeer = (conv: Conversation) => {
    const isClient = conv.clientId === firebaseUser.uid;
    return {
      id: isClient ? conv.photographerId : conv.clientId,
      name: isClient ? conv.photographerName || 'Photographer' : conv.clientName || 'Client',
      roleLabel: isClient
        ? lang === 'ar'
          ? 'حساب المصور'
          : 'Photographer Profile'
        : lang === 'ar'
        ? 'حساب العميل'
        : 'Client Profile',
      avatar: isClient
        ? conv.photographerAvatar || GENERATED_ASSETS.avatarLead
        : conv.clientAvatar || GENERATED_ASSETS.avatarLead,
    };
  };

  const uploadChatAttachment = async (file: File) => {
    if (uploadingMedia) return;
    const check = isSupportedMediaKind(file, 'image');
    if (!check.ok) {
      notifyToast(
        lang === 'ar'
          ? 'غير مسموح إلا برفع الصور بجميع صيغها في المحادثات (للفيديوهات أرسل رابط يوتيوب).'
          : 'Only image files are allowed in chat (share YouTube links for videos).',
        'error'
      );
      return;
    }

    setChatUploadError(null);
    setFailedChatFile(null);
    setUploadingMedia(true);
    setChatUploadPct(5);
    try {
      const uploaded = await uploadMediaFile(file, {
        accept: 'image',
        purpose: 'chat',
        visibility: 'PRIVATE',
        onProgress: (pct) => setChatUploadPct(pct),
      });
      setPendingMedia({
        url: uploaded.url,
        type: 'image',
        name: file.name,
        assetId: uploaded.assetId,
      });
      setChatUploadPct(0);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : lang === 'ar'
          ? 'تعذر رفع الملف من الجهاز'
          : 'Failed to upload media';
      setChatUploadError(msg);
      setFailedChatFile(file);
      setChatUploadPct(0);
      notifyToast(msg, 'error');
    } finally {
      setUploadingMedia(false);
    }
  };

  const handleSelectMediaFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await uploadChatAttachment(file);
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConv || (!text.trim() && !pendingMedia)) return;
    const peer = getPeer(activeConv);
    const body = text.trim();
    const attached = pendingMedia;
    setText('');
    setPendingMedia(null);
    setSending(true);
    try {
      await sendChatMessage({
        conversationId: activeConv.id,
        senderId: firebaseUser.uid,
        senderName: userProfile.fullName,
        recipientId: peer.id,
        text: body,
        mediaUrl: attached?.url,
        mediaType: attached?.type,
        mediaAssetId: attached?.assetId,
      });
    } catch (err) {
      if (attached) setPendingMedia(attached);
      if (body) setText(body);
      notifyToast(
        err instanceof Error ? err.message : lang === 'ar' ? 'تعذر إرسال الرسالة' : 'Send failed',
        'error'
      );
    } finally {
      setSending(false);
    }
  };

  const handleReportChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConv || !reportReason.trim()) return;
    const peer = getPeer(activeConv);
    await submitReport({
      reporterId: firebaseUser.uid,
      reporterName: userProfile.fullName,
      targetType: 'conversation',
      targetId: activeConv.id,
      reason: reportReason.trim(),
      details: `محادثة مع ${peer.name} (UID: ${peer.id})`,
      adminNotifyUids: platformSettings?.adminNotifyUids,
    });
    setReportOpen(false);
    setReportReason('');
    notifyToast(lang === 'ar' ? 'تم إرسال البلاغ للإدارة' : 'Abuse report submitted', 'success');
  };

  return (
    <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500 dark:text-zinc-400">
        <span className="inline-flex items-center gap-1.5">
          <Lock className="w-3.5 h-3.5" />
          {t(lang, 'privacyNote')}
        </span>
        {browserNotifPermission === 'default' && (
          <button
            onClick={() => void enableDeviceNotifications()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-300/80 dark:border-amber-700/60 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 font-semibold hover:bg-amber-100 dark:hover:bg-amber-900/40 cursor-pointer"
          >
            <BellRing className="w-3.5 h-3.5" />
            <span>
              {lang === 'ar'
                ? 'تفعيل إشعارات الجهاز للرسائل الجديدة'
                : 'Enable Device Alerts for New Messages'}
            </span>
          </button>
        )}
      </div>

      <div className="border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 rounded-2xl overflow-hidden grid grid-cols-1 md:grid-cols-12 h-[72vh] min-h-[480px]">
        {/* Conversations Sidebar */}
        <aside className="md:col-span-4 border-b md:border-b-0 md:border-e border-zinc-200 dark:border-zinc-800 overflow-y-auto">
          <div className="p-4 border-b border-zinc-200 dark:border-zinc-800 font-bold text-sm text-zinc-900 dark:text-zinc-50">
            {t(lang, 'conversations')}
          </div>
          {conversations.length === 0 ? (
            <div className="p-6 text-xs text-zinc-500 text-center">
              {t(lang, 'selectConversation')}
            </div>
          ) : (
            <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {conversations.map((conv) => {
                const peer = getPeer(conv);
                const selected = conv.id === activeConversationId;
                const unread =
                  conv.clientId === firebaseUser.uid
                    ? conv.clientUnreadCount || 0
                    : conv.photographerUnreadCount || 0;
                return (
                  <div
                    key={conv.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => setActiveConversationId(conv.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setActiveConversationId(conv.id);
                      }
                    }}
                    className={`w-full p-3.5 flex items-center gap-3 text-start transition-colors cursor-pointer ${
                      selected
                        ? 'bg-zinc-100 dark:bg-zinc-800'
                        : 'hover:bg-zinc-50 dark:hover:bg-zinc-800/50'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setPreviewAvatar({
                          src: peer.avatar,
                          title: peer.name,
                          subtitle: peer.roleLabel,
                        });
                      }}
                      aria-label={lang === 'ar' ? `تكبير صورة ${peer.name}` : `Enlarge ${peer.name} photo`}
                      className="relative group w-10 h-10 rounded-full overflow-hidden shrink-0 cursor-zoom-in hover:ring-2 hover:ring-amber-500 transition-all"
                    >
                      <img
                        src={getCloudinaryImageUrl(peer.avatar, 'avatar')}
                        alt={peer.name}
                        referrerPolicy="no-referrer"
                        loading="lazy"
                        decoding="async"
                        className="w-full h-full object-cover"
                      />
                      <span className="absolute inset-0 bg-black/0 group-hover:bg-black/30 transition-colors flex items-center justify-center">
                        <ZoomIn className="w-3.5 h-3.5 text-white opacity-0 group-hover:opacity-100 transition-opacity" />
                      </span>
                    </button>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                          {peer.name}
                        </span>
                        {unread > 0 && (
                          <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-amber-500 text-zinc-950 text-[10px] font-bold inline-flex items-center justify-center shrink-0">
                            <BidiText>{formatBadgeCount(unread)}</BidiText>
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-zinc-500 truncate">
                        {conv.lastMessageText || (lang === 'ar' ? 'ابدأ المحادثة' : 'Start chat')}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </aside>

        {/* Active Message Thread */}
        <section className="md:col-span-8 flex flex-col h-full min-h-0">
          {!activeConv ? (
            <div className="flex-1 flex items-center justify-center p-6 text-sm text-zinc-400 text-center">
              {t(lang, 'selectConversation')}
            </div>
          ) : (
            <>
              <div className="px-4 py-3 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      const peer = getPeer(activeConv);
                      setPreviewAvatar({
                        src: peer.avatar,
                        title: peer.name,
                        subtitle: peer.roleLabel,
                      });
                    }}
                    aria-label={
                      lang === 'ar'
                        ? `تكبير صورة ${getPeer(activeConv).name}`
                        : `Enlarge ${getPeer(activeConv).name} photo`
                    }
                    className="relative group w-9 h-9 rounded-full overflow-hidden shrink-0 cursor-zoom-in hover:ring-2 hover:ring-amber-500 transition-all"
                  >
                    <img
                      src={getCloudinaryImageUrl(getPeer(activeConv).avatar, 'avatar')}
                      alt={getPeer(activeConv).name}
                      referrerPolicy="no-referrer"
                      decoding="async"
                      className="w-full h-full object-cover"
                    />
                    <span className="absolute inset-0 bg-black/0 group-hover:bg-black/30 transition-colors flex items-center justify-center">
                      <ZoomIn className="w-3.5 h-3.5 text-white opacity-0 group-hover:opacity-100 transition-opacity" />
                    </span>
                  </button>
                  <div>
                    <span className="text-sm font-bold text-zinc-900 dark:text-zinc-100 block leading-tight">
                      {getPeer(activeConv).name}
                    </span>
                    <span className="text-[11px] text-zinc-500">
                      {getPeer(activeConv).roleLabel}
                    </span>
                  </div>
                </div>
                <button
                  onClick={() => setReportOpen(true)}
                  className="inline-flex items-center gap-1.5 text-xs text-zinc-500 hover:text-red-600 cursor-pointer"
                >
                  <Flag className="w-3.5 h-3.5" />
                  <span>{t(lang, 'reportChat')}</span>
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-zinc-50/60 dark:bg-zinc-950/40">
                {messages.map((m) => {
                  const mine = m.senderId === firebaseUser.uid;
                  return (
                    <div
                      key={m.id}
                      className={`flex ${mine ? 'justify-end' : 'justify-start'}`}
                    >
                      <div
                        className={`max-w-[78%] px-3.5 py-2 rounded-2xl text-sm space-y-2 ${
                          mine
                            ? 'bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950'
                            : 'bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-900 dark:text-zinc-100'
                        }`}
                      >
                        {m.mediaUrl && (
                          <div className="rounded-xl overflow-hidden bg-black/20">
                            <button
                              type="button"
                              onClick={() =>
                                setPreviewAvatar({
                                  src: m.mediaUrl!,
                                  title: mine
                                    ? userProfile.fullName
                                    : getPeer(activeConv).name,
                                  subtitle:
                                    lang === 'ar' ? 'مرفق محادثة' : 'Chat Attachment',
                                })
                              }
                              className="block w-full cursor-zoom-in"
                            >
                              <img
                                src={getCloudinaryImageUrl(m.mediaUrl, 'preview')}
                                alt="attachment"
                                referrerPolicy="no-referrer"
                                loading="lazy"
                                decoding="async"
                                className="max-h-64 w-full object-cover rounded-xl"
                              />
                            </button>
                          </div>
                        )}
                        {m.text && (
                          <p className="leading-relaxed break-words whitespace-pre-line">
                            {m.text}
                          </p>
                        )}
                        <div className="flex items-center justify-end gap-1 text-[10px] opacity-70 font-mono-num">
                          <BidiText>{m.createdAt.slice(11, 16)}</BidiText>
                          {mine &&
                            (m.status === 'read' ? (
                              <CheckCheck className="w-3 h-3" />
                            ) : (
                              <Check className="w-3 h-3" />
                            ))}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {uploadingMedia && (
                <div className="px-3 py-2 border-t border-zinc-200 dark:border-zinc-800 bg-amber-50/70 dark:bg-amber-950/20 flex items-center gap-3">
                  <Loader2 className="w-4 h-4 animate-spin text-amber-500 shrink-0" />
                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="flex items-center justify-between text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                      <span>
                        {lang === 'ar' ? 'جارٍ رفع مرفق المحادثة...' : 'Uploading attachment...'}
                      </span>
                      <span className="font-mono-num">{chatUploadPct}%</span>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
                      <div
                        className="h-full bg-amber-500 transition-all duration-200"
                        style={{ width: `${chatUploadPct}%` }}
                      />
                    </div>
                  </div>
                </div>
              )}

              {chatUploadError && failedChatFile && !uploadingMedia && (
                <div className="px-3 py-2 border-t border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 flex flex-wrap items-center justify-between gap-2 text-xs text-red-700 dark:text-red-300">
                  <span className="truncate">{chatUploadError}</span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => void uploadChatAttachment(failedChatFile)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-600 text-white text-[11px] font-semibold cursor-pointer hover:bg-red-700"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>{lang === 'ar' ? 'إعادة المحاولة' : 'Retry'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setChatUploadError(null);
                        setFailedChatFile(null);
                      }}
                      className="p-1 text-red-500 cursor-pointer"
                      aria-label={lang === 'ar' ? 'إغلاق' : 'Dismiss'}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}

              {pendingMedia && (
                <div className="px-3 py-2 border-t border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950/60 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <img
                      src={getCloudinaryImageUrl(pendingMedia.url, 'thumb')}
                      alt={pendingMedia.name}
                      loading="lazy"
                      decoding="async"
                      className="w-11 h-11 rounded-lg object-cover shrink-0 border border-zinc-300 dark:border-zinc-700"
                    />
                    <div className="min-w-0 text-xs">
                      <div className="font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                        {pendingMedia.name}
                      </div>
                      <div className="text-[11px] text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                        <ImageIcon className="w-3 h-3" />
                        <span>
                          {lang === 'ar' ? 'صورة جاهزة للإرسال' : 'Image ready to send'}
                        </span>
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPendingMedia(null)}
                    aria-label={lang === 'ar' ? 'إزالة المرفق' : 'Remove attachment'}
                    className="p-1.5 rounded-lg text-zinc-500 hover:text-red-500 hover:bg-zinc-200 dark:hover:bg-zinc-800 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              <form
                onSubmit={handleSend}
                className="p-3 border-t border-zinc-200 dark:border-zinc-800 flex items-center gap-2"
              >
                <input
                  ref={mediaInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleSelectMediaFile}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={uploadingMedia || sending}
                  onClick={() => mediaInputRef.current?.click()}
                  title={
                    lang === 'ar'
                      ? 'إرفاق صورة من جهازك'
                      : 'Attach image from device'
                  }
                  aria-label={
                    lang === 'ar'
                      ? 'إرفاق صورة'
                      : 'Attach image'
                  }
                  className="p-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-50 cursor-pointer shrink-0"
                >
                  {uploadingMedia ? (
                    <Loader2 className="w-4 h-4 animate-spin text-amber-500" />
                  ) : (
                    <Paperclip className="w-4 h-4" />
                  )}
                </button>
                <input
                  type="text"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder={t(lang, 'typeMessage')}
                  className="flex-1 px-3.5 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-sm"
                />
                <button
                  type="submit"
                  disabled={sending || uploadingMedia || (!text.trim() && !pendingMedia)}
                  className="px-4 py-2 rounded-lg bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 text-xs font-semibold disabled:opacity-40 inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{t(lang, 'send')}</span>
                </button>
              </form>
            </>
          )}
        </section>
      </div>

      {reportOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form
            onSubmit={handleReportChat}
            className="w-full max-w-md bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-6 space-y-4"
          >
            <h3 className="text-base font-bold">{t(lang, 'reportChat')}</h3>
            <textarea
              required
              rows={3}
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              placeholder={lang === 'ar' ? 'اذكر تفاصيل البلاغ...' : 'Describe the abuse...'}
              className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReportOpen(false)}
                className="px-4 py-2 text-xs text-zinc-500 cursor-pointer"
              >
                {lang === 'ar' ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-red-600 text-white text-xs font-semibold cursor-pointer"
              >
                {t(lang, 'send')}
              </button>
            </div>
          </form>
        </div>
      )}
      <ImageLightboxModal
        open={Boolean(previewAvatar)}
        src={previewAvatar?.src || ''}
        title={previewAvatar?.title}
        subtitle={previewAvatar?.subtitle}
        onClose={() => setPreviewAvatar(null)}
      />
    </main>
  );
};
