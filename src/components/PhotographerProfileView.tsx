import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Flag,
  Globe,
  Instagram,
  Lock,
  MapPin,
  MessageSquare,
  Phone,
  Play,
  Printer,
  Share2,
  ShieldCheck,
  Star,
  Tag,
  UserCheck,
  UserPlus,
  Users,
  X,
  Youtube,
  ZoomIn,
} from 'lucide-react';
import { collection, doc, getDoc, limit, onSnapshot, query, where } from 'firebase/firestore';
import { useApp } from '../contexts/AppContext';
import { db } from '../lib/firebase';
import {
  BookingAvailabilityResult,
  checkBookingAvailabilityApi,
  createBookingRequest,
  fetchClientBookings,
  getBookingQuoteApi,
  getOrCreateConversation,
  hasUserFollowedPhotographer,
  incrementPostShare,
  incrementVideoShare,
  sendPrivateReplyMessage,
  shareContentOnce,
  submitProfileRating,
  submitReport,
  submitReview,
  togglePhotographerFollow,
  transitionBookingStatus,
  validatePromoCodeForOrder,
} from '../lib/firestoreService';
import { normalizeEgyptGovernorate } from '../lib/egyptGovernorates';
import { CITIES, GENERATED_ASSETS, t } from '../lib/i18n';
import { getCloudinaryImageUrl } from '../lib/cloudinaryUrl';
import { parseYouTubeUrl } from '../lib/youtube';
import {
  getNeonStyleVars,
  hasDynamicFeature,
  hasNeonEffect,
  resolvePhotographerEntitlements,
} from '../lib/permissions';
import {
  getAvatarFrameClass,
  getAvatarImageStyle,
  getAvatarShapeClass,
  getCoverImageStyle,
  getCoverOverlayClass,
  normalizeProfileMediaStyle,
} from '../lib/profileMedia';
import {
  BookingRequest,
  PortfolioItem,
  Post,
  ProfileRating,
  PromoCode,
  Review,
  ShortVideo,
} from '../types/platform';
import { BidiText } from './BidiText';
import { BookingAgreementModal } from './BookingAgreementModal';
import { ImageLightboxModal } from './ImageLightboxModal';
import { PhotographerNameBadge } from './PhotographerNameBadge';

export const PhotographerProfileView: React.FC = () => {
  const {
    lang,
    firebaseUser,
    userProfile,
    isAdmin,
    photographers,
    packages,
    featureDefinitions,
    platformSettings,
    demoEnabled,
    prototypeData,
    selectedPhotographerId,
    profileInitialTab,
    setProfileInitialTab,
    navigateTo,
    openAuthModal,
    notifyToast,
  } = useApp();

  const photographer = useMemo(
    () =>
      photographers.find((p) => p.uid === selectedPhotographerId) || photographers[0] || null,
    [photographers, selectedPhotographerId]
  );

  const [tab, setTab] = useState<'gallery' | 'posts' | 'videos' | 'reviews'>(
    profileInitialTab || 'gallery'
  );
  const reviewsSectionRef = useRef<HTMLDivElement | null>(null);
  const [portfolio, setPortfolio] = useState<PortfolioItem[]>([]);
  const [posts, setPosts] = useState<Post[]>([]);
  const [videos, setVideos] = useState<ShortVideo[]>([]);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [profileRatings, setProfileRatings] = useState<ProfileRating[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedAlbum, setSelectedAlbum] = useState<string>('ALL');

  // Lightbox & inline Video Player state
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);
  const [activeVideo, setActiveVideo] = useState<ShortVideo | null>(null);
  const [profilePreviewImage, setProfilePreviewImage] = useState<{
    src: string;
    images?: string[];
    initialIndex?: number;
    title: string;
    subtitle?: string;
  } | null>(null);

  // Direct Profile Rating state (available to any signed-in visitor)
  const [directRating, setDirectRating] = useState(5);
  const [directRatingComment, setDirectRatingComment] = useState('');
  const [submittingDirectRating, setSubmittingDirectRating] = useState(false);
  const [localRatingStats, setLocalRatingStats] = useState<{
    rating: number;
    profileRatingsCount: number;
    reviewsCount: number;
  } | null>(null);

  // Private Reply Modal state
  const [privateReplyItemTitle, setPrivateReplyItemTitle] = useState<string | null>(null);
  const [privateReplyText, setPrivateReplyText] = useState('');
  const [sendingPrivateReply, setSendingPrivateReply] = useState(false);

  // Review form state (Strictly tied to a completed booking)
  const [selectedReviewBookingId, setSelectedReviewBookingId] = useState('');
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewText, setReviewText] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);

  // Report modal state
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState('');

  // Follow state
  const [isFirestorePhotographer, setIsFirestorePhotographer] = useState(false);
  const [isFollowed, setIsFollowed] = useState(false);
  const [localFollowersOffset, setLocalFollowersOffset] = useState(0);
  const [togglingFollow, setTogglingFollow] = useState(false);

  // Booking request modal & client booking state
  const [bookingOpen, setBookingOpen] = useState(false);
  const [bookingService, setBookingService] = useState('');
  const [bookingDate, setBookingDate] = useState('');
  const [bookingLocation, setBookingLocation] = useState('');
  const [bookingBudget, setBookingBudget] = useState('');
  const [bookingPhone, setBookingPhone] = useState('');
  const [bookingNotes, setBookingNotes] = useState('');
  const [bookingPromoInput, setBookingPromoInput] = useState('');
  const [bookingPromoError, setBookingPromoError] = useState<string | null>(null);
  const [applyingBookingPromo, setApplyingBookingPromo] = useState(false);
  const [appliedBookingPromo, setAppliedBookingPromo] = useState<{
    promo: PromoCode;
    originalAmount: number;
    discountAmount: number;
    finalAmount: number;
  } | null>(null);
  const [submittingBooking, setSubmittingBooking] = useState(false);
  const [availabilityChecking, setAvailabilityChecking] = useState(false);
  const [availabilityState, setAvailabilityState] = useState<BookingAvailabilityResult | null>(null);
  const [myBookingsWithCreator, setMyBookingsWithCreator] = useState<BookingRequest[]>([]);
  const [printingBooking, setPrintingBooking] = useState<BookingRequest | null>(null);

  useEffect(() => {
    if (profileInitialTab) {
      setTab(profileInitialTab);
      setProfileInitialTab(null);
      if (profileInitialTab === 'reviews') {
        setTimeout(() => {
          reviewsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 120);
      }
    }
  }, [profileInitialTab, setProfileInitialTab]);

  useEffect(() => {
    if (!photographer) {
      setLoading(false);
      return;
    }
    const uid = photographer.uid;
    let mounted = true;
    setLoading(true);
    setLocalFollowersOffset(0);
    setLocalRatingStats(null);
    setIsFollowed(false);

    void getDoc(doc(db, 'photographers', uid))
      .then(async (photogSnap) => {
        if (!mounted) return;
        const fsExists = photogSnap.exists();
        setIsFirestorePhotographer(fsExists);
        if (fsExists && firebaseUser && firebaseUser.uid !== uid) {
          const followed = await hasUserFollowedPhotographer(uid, firebaseUser.uid).catch(() => false);
          if (mounted) setIsFollowed(followed);
        }
      })
      .catch(() => {});

    if (firebaseUser && firebaseUser.uid !== uid) {
      void fetchClientBookings(firebaseUser.uid)
        .then((all) => {
          if (mounted) {
            setMyBookingsWithCreator(all.filter((b) => b.photographerId === uid));
          }
        })
        .catch(() => {});
    } else {
      setMyBookingsWithCreator([]);
    }

    const unsubs: (() => void)[] = [];

    unsubs.push(
      onSnapshot(
        query(collection(db, 'portfolio_items'), where('photographerId', '==', uid), limit(60)),
        (snap) => {
          const fsPort = snap.docs
            .map((d) => d.data() as PortfolioItem)
            .filter((i) => !i.isHidden)
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
          const demoPort =
            demoEnabled && prototypeData && fsPort.length === 0
              ? prototypeData.portfolioItems.filter((i) => i.photographerId === uid)
              : [];
          setPortfolio(fsPort.length > 0 ? fsPort : demoPort);
          setLoading(false);
        },
        () => setLoading(false)
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'posts'), where('photographerId', '==', uid), limit(50)),
        (snap) => {
          const fsPosts = snap.docs
            .map((d) => d.data() as Post)
            .filter((p) => !p.isHidden)
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
          const demoPosts =
            demoEnabled && prototypeData && fsPosts.length === 0
              ? prototypeData.posts.filter((p) => p.photographerId === uid)
              : [];
          setPosts(fsPosts.length > 0 ? fsPosts : demoPosts);
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'videos'), where('photographerId', '==', uid), limit(40)),
        (snap) => {
          const fsVideos = snap.docs
            .map((d) => d.data() as ShortVideo)
            .filter((v) => !v.isHidden)
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
          const demoVideos =
            demoEnabled && prototypeData && fsVideos.length === 0
              ? prototypeData.videos.filter((v) => v.photographerId === uid)
              : [];
          setVideos(fsVideos.length > 0 ? fsVideos : demoVideos);
        },
        (err) => console.error('Failed listening to profile videos:', err)
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'reviews'), where('photographerId', '==', uid), limit(60)),
        (snap) => {
          const revs = snap.docs
            .map((d) => d.data() as Review)
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
          const demoReviews =
            demoEnabled && prototypeData && revs.length === 0
              ? prototypeData.reviews.filter((r) => r.photographerId === uid)
              : [];
          setReviews(revs.length > 0 ? revs : demoReviews);
        },
        (err) => console.error('Failed listening to profile reviews:', err)
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'profile_ratings'), where('photographerId', '==', uid), limit(60)),
        (snap) => {
          const pRatings = snap.docs
            .map((d) => d.data() as ProfileRating)
            .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
          setProfileRatings(pRatings);
          if (firebaseUser) {
            const myExisting = pRatings.find((r) => r.raterId === firebaseUser.uid);
            if (myExisting) {
              setDirectRating(myExisting.rating);
              setDirectRatingComment(myExisting.comment || '');
            } else {
              setDirectRating(5);
              setDirectRatingComment('');
            }
          }
        },
        (err) => console.error('Failed listening to profile ratings:', err)
      )
    );

    return () => {
      mounted = false;
      unsubs.forEach((u) => u());
    };
  }, [photographer?.uid, firebaseUser?.uid, demoEnabled, prototypeData]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (lightboxIdx === null) return;
      if (e.key === 'Escape') setLightboxIdx(null);
      if (e.key === 'ArrowRight') {
        setLightboxIdx((i) => (i !== null && i + 1 < visiblePortfolio.length ? i + 1 : i));
      }
      if (e.key === 'ArrowLeft') {
        setLightboxIdx((i) => (i !== null && i > 0 ? i - 1 : i));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!photographer) {
    return (
      <main className="max-w-5xl mx-auto px-4 py-16 text-center text-sm text-zinc-500">
        {lang === 'ar' ? 'لم يتم العثور على ملف المصور.' : 'Photographer profile not found.'}
      </main>
    );
  }

  const isOwnerOrAdmin = Boolean(isAdmin || (firebaseUser && firebaseUser.uid === photographer.uid));
  if (photographer.visibility === 'PRIVATE' && !isOwnerOrAdmin) {
    return (
      <main className="max-w-3xl mx-auto px-4 py-20 text-center space-y-3">
        <Lock className="w-8 h-8 mx-auto text-zinc-400" />
        <p className="text-sm text-zinc-500">
          {lang === 'ar'
            ? 'هذا الملف مضبوط على الوضع الخاص (PRIVATE) من صاحبه.'
            : 'This creator profile is currently set to PRIVATE.'}
        </p>
      </main>
    );
  }

  const entitlements = resolvePhotographerEntitlements(
    photographer,
    packages,
    featureDefinitions,
    null,
    platformSettings
  );

  const canShowPhone =
    hasDynamicFeature(entitlements, 'show_phone') &&
    Boolean(photographer.showPhone) &&
    Boolean(photographer.businessPhone);
  const canShowLinks =
    hasDynamicFeature(entitlements, 'add_contact_links') &&
    (!photographer.hideSocialLinks || isOwnerOrAdmin);
  const canShowStats = !photographer.hideStats || isOwnerOrAdmin;
  const albumsEnabled = hasDynamicFeature(entitlements, 'albums_enabled');

  const albumNames = Array.from(new Set(portfolio.map((i) => i.albumTitle)));
  const visiblePortfolio =
    selectedAlbum === 'ALL'
      ? portfolio
      : portfolio.filter((i) => i.albumTitle === selectedAlbum);

  const handleContactNow = async () => {
    if (!firebaseUser || !userProfile) {
      openAuthModal('signin');
      return;
    }
    if (firebaseUser.uid === photographer.uid) {
      navigateTo('studio');
      return;
    }
    try {
      const convId = await getOrCreateConversation({
        clientId: firebaseUser.uid,
        clientName: userProfile.fullName,
        clientAvatar: userProfile.avatarUrl,
        photographerId: photographer.uid,
        photographerName: photographer.displayName,
        photographerAvatar: photographer.avatarUrl,
      });
      navigateTo('chat', { conversationId: convId });
    } catch (err: unknown) {
      notifyToast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const handleToggleFollow = async () => {
    if (!firebaseUser) {
      openAuthModal('signin');
      return;
    }
    if (firebaseUser.uid === photographer.uid) return;
    const prev = isFollowed;
    setIsFollowed(!prev);
    setLocalFollowersOffset((off) => off + (prev ? -1 : 1));
    if (isFirestorePhotographer) {
      setTogglingFollow(true);
      try {
        await togglePhotographerFollow(photographer, firebaseUser.uid, prev);
        setLocalFollowersOffset(0);
      } catch {
        // Keep clean local toggle state if unseeded
      } finally {
        setTogglingFollow(false);
      }
    }
  };

  const displayFollowersCount = Math.max(
    0,
    (photographer.followersCount || 0) + localFollowersOffset
  );

  const completedUnreviewedBookings = useMemo(
    () =>
      myBookingsWithCreator.filter(
        (b) =>
          b.status === 'completed' &&
          !reviews.some((r) => r.bookingId === b.id && r.clientId === firebaseUser?.uid)
      ),
    [myBookingsWithCreator, reviews, firebaseUser?.uid]
  );

  useEffect(() => {
    if (completedUnreviewedBookings.length === 0) {
      setSelectedReviewBookingId('');
      return;
    }
    const stillValid = completedUnreviewedBookings.some((b) => b.id === selectedReviewBookingId);
    if (!stillValid) {
      setSelectedReviewBookingId(completedUnreviewedBookings[0].id);
    }
  }, [completedUnreviewedBookings, selectedReviewBookingId]);

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !userProfile) {
      openAuthModal('signin');
      return;
    }
    const chosenBooking =
      completedUnreviewedBookings.find((b) => b.id === selectedReviewBookingId) ||
      completedUnreviewedBookings[0];
    if (!chosenBooking) {
      notifyToast(
        lang === 'ar'
          ? 'التقييم متاح فقط بعد إتمام حجز حقيقي (مكتمل) مع المصور'
          : 'Reviews unlock after a completed booking with this photographer',
        'error'
      );
      return;
    }
    setSubmittingReview(true);
    try {
      const created = await submitReview({
        photographer,
        clientId: firebaseUser.uid,
        clientName: userProfile.fullName,
        booking: chosenBooking,
        rating: reviewRating,
        comment: reviewText.trim(),
      });
      const nextReviews = [created, ...reviews.filter((r) => r.id !== created.id)];
      setReviews(nextReviews);
      const combinedScores = [
        ...nextReviews.map((r) => r.rating),
        ...profileRatings.map((r) => r.rating),
      ];
      if (combinedScores.length > 0) {
        setLocalRatingStats({
          rating: Number(
            (combinedScores.reduce((s, v) => s + v, 0) / combinedScores.length).toFixed(2)
          ),
          reviewsCount: nextReviews.length,
          profileRatingsCount: profileRatings.length,
        });
      }
      setReviewText('');
      notifyToast(
        lang === 'ar' ? 'تم إرسال تقييم «حجز مؤكد» بنجاح' : 'Verified booking review submitted',
        'success'
      );
    } catch (err: unknown) {
      notifyToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setSubmittingReview(false);
    }
  };

  const jumpToRatings = (bookingId?: string) => {
    if (!firebaseUser) {
      openAuthModal('signin');
      return;
    }
    if (bookingId) {
      setSelectedReviewBookingId(bookingId);
    }
    setTab('reviews');
    setTimeout(() => {
      reviewsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 100);
  };

  const handleDirectProfileRatingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !userProfile) {
      openAuthModal('signin');
      return;
    }
    if (firebaseUser.uid === photographer.uid) return;
    setSubmittingDirectRating(true);
    try {
      if (isFirestorePhotographer) {
        const res = await submitProfileRating({
          photographer,
          raterId: firebaseUser.uid,
          raterName: userProfile.fullName,
          raterAvatar: userProfile.avatarUrl,
          rating: directRating,
          comment: directRatingComment,
        });
        setProfileRatings((prev) => {
          const rest = prev.filter((r) => r.id !== res.ratingDoc.id);
          return [res.ratingDoc, ...rest];
        });
        setLocalRatingStats({
          rating: res.averageRating,
          profileRatingsCount: res.profileRatingsCount,
          reviewsCount: res.reviewsCount,
        });
      } else {
        const now = new Date().toISOString();
        const localDoc: ProfileRating = {
          id: `${photographer.uid}__${firebaseUser.uid}`,
          photographerId: photographer.uid,
          raterId: firebaseUser.uid,
          raterName: userProfile.fullName,
          raterAvatar: userProfile.avatarUrl,
          rating: directRating,
          comment: directRatingComment.trim(),
          createdAt: now,
          updatedAt: now,
        };
        setProfileRatings((prev) => [localDoc, ...prev.filter((r) => r.id !== localDoc.id)]);
      }
      notifyToast(
        lang === 'ar' ? 'تم حفظ تقييمك للبروفايل بنجاح' : 'Profile rating saved',
        'success'
      );
    } catch (err: unknown) {
      notifyToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setSubmittingDirectRating(false);
    }
  };

  const handleShareItem = async (
    contentType: 'post' | 'video' | 'portfolio_item',
    item: { id: string; sharesCount?: number }
  ) => {
    if (!firebaseUser) {
      openAuthModal('signin');
      return;
    }
    let incremented = false;
    if (!item.id.startsWith('demo_')) {
      try {
        if (contentType === 'post') {
          incremented = await incrementPostShare(item as Post, firebaseUser.uid);
        } else if (contentType === 'video') {
          incremented = await incrementVideoShare(item as ShortVideo, firebaseUser.uid);
        } else {
          const res = await shareContentOnce({
            contentType: 'portfolio_item',
            contentId: item.id,
            currentSharesCount: item.sharesCount || 0,
            actorUid: firebaseUser.uid,
          });
          incremented = res.incremented;
        }
        if (incremented) {
          if (contentType === 'post') {
            setPosts((prev) =>
              prev.map((p) => (p.id === item.id ? { ...p, sharesCount: p.sharesCount + 1 } : p))
            );
          } else if (contentType === 'video') {
            setVideos((prev) =>
              prev.map((v) => (v.id === item.id ? { ...v, sharesCount: v.sharesCount + 1 } : v))
            );
          } else {
            setPortfolio((prev) =>
              prev.map((p) =>
                p.id === item.id ? { ...p, sharesCount: (p.sharesCount || 0) + 1 } : p
              )
            );
          }
        }
      } catch {
        incremented = false;
      }
    }
    try {
      await navigator.clipboard.writeText(
        `${window.location.origin}/?profile=${photographer.uid}&item=${item.id}`
      );
    } catch {
      // ignore
    }
    notifyToast(
      incremented
        ? lang === 'ar'
          ? 'تمت المشاركة ونسخ الرابط'
          : 'Shared and link copied'
        : lang === 'ar'
        ? 'تم نسخ الرابط (يُحسب شير واحد فقط لكل حساب)'
        : 'Link copied (1 share counted per account)',
      incremented ? 'success' : 'info'
    );
  };

  const handleSendPrivateReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!privateReplyItemTitle || !firebaseUser || !userProfile) {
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
        recipientId: photographer.uid,
        recipientName: photographer.displayName,
        recipientAvatar: photographer.avatarUrl,
        itemTitle: privateReplyItemTitle,
        messageText: privateReplyText,
      });
      setPrivateReplyItemTitle(null);
      setPrivateReplyText('');
      notifyToast(lang === 'ar' ? 'تم إرسال الرد الخاص في المحادثة' : 'Private reply sent', 'success');
      navigateTo('chat', { conversationId: convId });
    } catch (err: unknown) {
      notifyToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setSendingPrivateReply(false);
    }
  };

  const handleReportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !userProfile) {
      openAuthModal('signin');
      return;
    }
    if (!reportReason.trim()) return;
    await submitReport({
      reporterId: firebaseUser.uid,
      reporterName: userProfile.fullName,
      targetType: 'photographer',
      targetId: photographer.uid,
      reason: reportReason.trim(),
      details: '',
      adminNotifyUids: platformSettings?.adminNotifyUids,
    });
    setReportOpen(false);
    setReportReason('');
    notifyToast(lang === 'ar' ? 'تم إرسال البلاغ للإدارة' : 'Report submitted to Admin', 'success');
  };

  const handleOpenBookingModal = () => {
    if (!firebaseUser || !userProfile) {
      openAuthModal('signin');
      return;
    }
    setBookingService((photographer.specialties && photographer.specialties[0]) || 'جلسة تصوير احترافية');
    setBookingLocation(normalizeEgyptGovernorate(photographer.city, 'القاهرة'));
    setBookingBudget(photographer.startingPrice ? String(photographer.startingPrice) : '');
    setBookingPhone(userProfile.phone || '');
    setBookingPromoInput('');
    setBookingPromoError(null);
    setAppliedBookingPromo(null);
    setAvailabilityState(null);
    setBookingOpen(true);
  };

  useEffect(() => {
    if (!bookingOpen || !photographer || !bookingDate) {
      setAvailabilityState(null);
      return;
    }
    let active = true;
    setAvailabilityChecking(true);
    void checkBookingAvailabilityApi({
      photographerId: photographer.uid,
      eventDate: bookingDate,
    })
      .then((res) => {
        if (active) setAvailabilityState(res);
      })
      .catch(() => {
        if (active) setAvailabilityState(null);
      })
      .finally(() => {
        if (active) setAvailabilityChecking(false);
      });
    return () => {
      active = false;
    };
  }, [bookingOpen, bookingDate, photographer?.uid]);

  const handleApplyBookingPromo = async () => {
    if (!firebaseUser) {
      openAuthModal('signin');
      return;
    }
    const baseBudget = Number(bookingBudget) || 0;
    if (baseBudget <= 0) {
      setBookingPromoError(
        lang === 'ar'
          ? 'يرجى إدخال الميزانية أولاً لتطبيق كود الخصم'
          : 'Enter a session budget first to apply a promo code'
      );
      return;
    }
    setBookingPromoError(null);
    setApplyingBookingPromo(true);
    try {
      const res = await validatePromoCodeForOrder({
        code: bookingPromoInput,
        context: 'bookings',
        amount: baseBudget,
      });
      if (bookingDate && bookingLocation) {
        await getBookingQuoteApi({
          photographerId: photographer.uid,
          eventDate: bookingDate,
          location: bookingLocation,
          budget: baseBudget,
          currency: photographer.currency || 'EGP',
          promoCode: res.code,
        });
      }
      setAppliedBookingPromo({
        promo: res.promo,
        originalAmount: res.originalAmount,
        discountAmount: res.discountAmount,
        finalAmount: res.finalAmount,
      });
      notifyToast(
        lang === 'ar'
          ? `تم تطبيق كود الخصم ${res.code} (-${res.discountAmount} ${photographer.currency || 'EGP'})`
          : `Promo ${res.code} applied (-${res.discountAmount} ${photographer.currency || 'EGP'})`,
        'success'
      );
    } catch (err: unknown) {
      setAppliedBookingPromo(null);
      setBookingPromoError(err instanceof Error ? err.message : String(err));
    } finally {
      setApplyingBookingPromo(false);
    }
  };

  const handleBookingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !userProfile) {
      openAuthModal('signin');
      return;
    }
    if (availabilityState && !availabilityState.available) {
      notifyToast(
        lang === 'ar' ? availabilityState.reasonAr : availabilityState.reasonEn,
        'error'
      );
      return;
    }
    setSubmittingBooking(true);
    try {
      const created = await createBookingRequest({
        clientId: firebaseUser.uid,
        clientName: userProfile.fullName,
        clientEmail: userProfile.email,
        clientPhone: bookingPhone.trim() || userProfile.phone || '',
        photographerId: photographer.uid,
        photographerName: photographer.displayName,
        serviceType: bookingService.trim(),
        eventDate: bookingDate,
        location: bookingLocation.trim(),
        budget: bookingBudget ? Number(bookingBudget) : undefined,
        currency: photographer.currency || 'EGP',
        notes: bookingNotes.trim(),
        appliedPromo: appliedBookingPromo,
      });
      setMyBookingsWithCreator((prev) => [created, ...prev]);
      setBookingOpen(false);
      setBookingNotes('');
      setBookingPromoInput('');
      setAppliedBookingPromo(null);
      notifyToast(
        lang === 'ar'
          ? 'تم تأكيد الطلب وإرساله عبر نظام الحجز بنجاح'
          : 'Booking request validated and sent to photographer',
        'success'
      );
    } catch (err: unknown) {
      notifyToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setSubmittingBooking(false);
    }
  };

  const handleCancelMyBooking = async (booking: BookingRequest) => {
    try {
      const updated = await transitionBookingStatus({
        booking,
        nextStatus: 'cancelled',
        statusReason: lang === 'ar' ? 'إلغاء من العميل' : 'Cancelled by client',
      });
      setMyBookingsWithCreator((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
      notifyToast(lang === 'ar' ? 'تم إلغاء الحجز' : 'Booking cancelled', 'info');
    } catch (err: unknown) {
      notifyToast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const enableRatings = platformSettings?.enableRatings !== false;
  const headerMediaStyle = normalizeProfileMediaStyle(photographer.mediaStyle, 'rounded');
  const effectiveRating = localRatingStats?.rating ?? photographer.rating ?? 0;
  const effectiveTotalRatingsCount =
    (localRatingStats?.reviewsCount ?? photographer.reviewsCount ?? 0) +
    (localRatingStats?.profileRatingsCount ?? photographer.profileRatingsCount ?? 0);

  return (
    <main className="max-w-6xl mx-auto px-4 sm:px-6 pb-20 pt-6">
      {/* Cover & Identity Header */}
      <div
        style={
          getNeonStyleVars(
            photographer,
            packages,
            platformSettings
          ) as React.CSSProperties | undefined
        }
        className={`border bg-white dark:bg-zinc-900 rounded-2xl overflow-hidden ${
          hasNeonEffect(photographer, packages, platformSettings)
            ? 'kadr-neon-card'
            : 'border-zinc-200 dark:border-zinc-800'
        }`}
      >
        <div className="relative h-56 sm:h-72 bg-zinc-200 dark:bg-zinc-800 overflow-hidden group">
          <button
            type="button"
            onClick={() =>
              setProfilePreviewImage({
                src: photographer.coverUrl || GENERATED_ASSETS.heroStudio,
                title: photographer.displayName,
                subtitle: photographer.city,
              })
            }
            aria-label={lang === 'ar' ? 'تكبير صورة الغلاف' : 'Enlarge cover photo'}
            className="block w-full h-full cursor-zoom-in text-start"
          >
            <img
              src={getCloudinaryImageUrl(photographer.coverUrl || GENERATED_ASSETS.heroStudio, 'full')}
              alt={photographer.displayName}
              referrerPolicy="no-referrer"
              decoding="async"
              style={getCoverImageStyle(headerMediaStyle)}
              className="w-full h-full object-cover"
            />
          </button>
          <div className={`pointer-events-none absolute inset-0 ${getCoverOverlayClass(headerMediaStyle.coverOverlay)}`} />
        </div>

        <div className="p-6 sm:p-8 -mt-14 relative pointer-events-none">
          <div className="pointer-events-auto flex flex-col md:flex-row md:items-end justify-between gap-6">
            <div className="flex flex-col sm:flex-row sm:items-end gap-4">
              <button
                type="button"
                onClick={() =>
                  setProfilePreviewImage({
                    src: photographer.avatarUrl || GENERATED_ASSETS.avatarLead,
                    title: photographer.displayName,
                    subtitle: `${photographer.city}${
                      (photographer.specialties || []).length
                        ? ` · ${(photographer.specialties || []).join(' · ')}`
                        : ''
                    }`,
                  })
                }
                aria-label={lang === 'ar' ? 'تكبير صورة البروفايل' : 'Enlarge profile photo'}
                className={`relative group w-24 h-24 sm:w-28 sm:h-28 overflow-hidden bg-white dark:bg-zinc-900 shrink-0 cursor-zoom-in focus-visible:outline-2 focus-visible:outline-amber-500 ${getAvatarShapeClass(
                  headerMediaStyle.avatarShape
                )} ${getAvatarFrameClass(headerMediaStyle.avatarFrame)}`}
              >
                <img
                  src={getCloudinaryImageUrl(photographer.avatarUrl || GENERATED_ASSETS.avatarLead, 'avatar')}
                  alt={photographer.displayName}
                  referrerPolicy="no-referrer"
                  decoding="async"
                  style={getAvatarImageStyle(headerMediaStyle)}
                  className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-105"
                />
                <span className="absolute inset-0 bg-black/0 group-hover:bg-black/30 transition-colors flex items-center justify-center">
                  <ZoomIn className="w-5 h-5 text-white opacity-0 group-hover:opacity-100 transition-opacity drop-shadow" />
                </span>
              </button>
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
                  <span
                    style={
                      getNeonStyleVars(
                        photographer,
                        packages,
                        platformSettings
                      ) as React.CSSProperties | undefined
                    }
                    className={
                      hasNeonEffect(photographer, packages, platformSettings)
                        ? 'kadr-neon-tier text-zinc-900 dark:text-zinc-50 tracking-wide'
                        : 'inline-flex items-center px-2.5 py-1 rounded-lg border border-amber-300/70 dark:border-amber-700/60 bg-amber-50/70 dark:bg-amber-950/30 text-amber-700 dark:text-amber-400'
                    }
                  >
                    {lang === 'ar' ? entitlements.packageNameAr : entitlements.packageNameEn}
                  </span>
                </div>
                <h1 className="text-2xl sm:text-3xl font-bold text-zinc-900 dark:text-zinc-50">
                  <PhotographerNameBadge
                    name={photographer.displayName}
                    photographer={photographer}
                    packages={packages}
                    platformSettings={platformSettings}
                    lang={lang}
                    size="lg"
                  />
                </h1>
                {(photographer.username || photographer.publicId) && (
                  <div className="flex flex-wrap items-center gap-2 text-xs font-mono-num">
                    {photographer.username && (
                      <BidiText className="text-amber-700 dark:text-amber-400 font-semibold">
                        @{photographer.username}
                      </BidiText>
                    )}
                    {photographer.publicId && (
                      <BidiText className="px-2 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300">
                        ID: {photographer.publicId}
                      </BidiText>
                    )}
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm text-zinc-500 dark:text-zinc-400">
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5" />
                    {photographer.city}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{(photographer.specialties || []).join(' · ')}</span>
                  {canShowStats && enableRatings && effectiveTotalRatingsCount > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1 font-mono-num text-zinc-800 dark:text-zinc-200">
                        <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-500" />
                        <BidiText>
                          {effectiveRating.toFixed(1)} ({effectiveTotalRatingsCount})
                        </BidiText>
                      </span>
                    </>
                  )}
                  {canShowStats && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1 font-mono-num text-zinc-700 dark:text-zinc-300">
                        <Users className="w-3.5 h-3.5 text-zinc-500" />
                        <BidiText>{displayFollowersCount.toLocaleString()}</BidiText>{' '}
                        {lang === 'ar' ? 'متابع' : 'followers'}
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {firebaseUser?.uid !== photographer.uid && (
                <button
                  onClick={() => void handleToggleFollow()}
                  disabled={togglingFollow}
                  className={`px-4 py-2.5 rounded-lg border text-sm font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors ${
                    isFollowed
                      ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300'
                      : 'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-800 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800'
                  }`}
                >
                  {isFollowed ? (
                    <>
                      <UserCheck className="w-4 h-4" />
                      <span>{lang === 'ar' ? 'متابَع' : 'Following'}</span>
                    </>
                  ) : (
                    <>
                      <UserPlus className="w-4 h-4" />
                      <span>{lang === 'ar' ? 'متابعة' : 'Follow'}</span>
                    </>
                  )}
                </button>
              )}
              {firebaseUser?.uid !== photographer.uid && (
                <button
                  onClick={handleOpenBookingModal}
                  className="px-4 py-2.5 rounded-lg border border-amber-500 bg-amber-500/10 text-amber-800 dark:text-amber-300 text-sm font-semibold hover:bg-amber-500/20 inline-flex items-center gap-2 cursor-pointer"
                >
                  <Calendar className="w-4 h-4" />
                  <span>{lang === 'ar' ? 'احجز جلسة' : 'Book Session'}</span>
                </button>
              )}
              {firebaseUser?.uid !== photographer.uid && enableRatings && (
                <button
                  type="button"
                  onClick={() => jumpToRatings()}
                  className="px-4 py-2.5 rounded-lg border border-amber-400/70 bg-amber-50/80 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 text-sm font-semibold hover:bg-amber-100 dark:hover:bg-amber-900/40 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Star className="w-4 h-4 fill-amber-500 text-amber-500" />
                  <span>{lang === 'ar' ? 'قيّم البروفايل' : 'Rate Profile'}</span>
                </button>
              )}
              <button
                onClick={handleContactNow}
                className="px-5 py-2.5 rounded-lg bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 text-sm font-semibold hover:opacity-90 inline-flex items-center gap-2 cursor-pointer"
              >
                <MessageSquare className="w-4 h-4" />
                <span>
                  {firebaseUser?.uid === photographer.uid
                    ? t(lang, 'navStudio')
                    : t(lang, 'contactNow')}
                </span>
              </button>
              <button
                onClick={() => setReportOpen(true)}
                className="px-3.5 py-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Flag className="w-3.5 h-3.5" />
                <span>{t(lang, 'reportAction')}</span>
              </button>
            </div>
          </div>

          <div className="mt-6 grid grid-cols-1 lg:grid-cols-3 gap-6 pt-6 border-t border-zinc-100 dark:border-zinc-800">
            <div className="lg:col-span-2 space-y-3">
              <p className="text-sm text-zinc-700 dark:text-zinc-300 leading-relaxed">
                {photographer.bio ||
                  (lang === 'ar' ? 'مصور محترف على منصة LINSORA.' : 'Professional photographer on LINSORA.')}
              </p>
              {photographer.workAreas && photographer.workAreas.length > 0 && (
                <div className="text-xs text-zinc-500 dark:text-zinc-400">
                  <span className="font-semibold text-zinc-700 dark:text-zinc-300">
                    {t(lang, 'workAreas')}:{' '}
                  </span>
                  {photographer.workAreas.join(' · ')}
                </div>
              )}
            </div>

            {/* Dynamic Package-Governed Contact Box */}
            <div className="space-y-2.5 text-xs border-t lg:border-t-0 lg:border-s border-zinc-100 dark:border-zinc-800 pt-4 lg:pt-0 lg:ps-6">
              <div className="font-semibold text-zinc-900 dark:text-zinc-100">
                {t(lang, 'contactInfo')}
              </div>

              {canShowPhone ? (
                <div className="flex items-center gap-2 text-zinc-700 dark:text-zinc-300 font-mono-num">
                  <Phone className="w-3.5 h-3.5 text-amber-600" />
                  <BidiText>{photographer.businessPhone}</BidiText>
                </div>
              ) : (
                <div className="flex items-center gap-2 text-zinc-400">
                  <Lock className="w-3.5 h-3.5" />
                  <span>{t(lang, 'phoneProtectedByPackage')}</span>
                </div>
              )}

              {canShowLinks ? (
                <div className="flex flex-wrap gap-3 pt-1">
                  {photographer.instagramUrl && (
                    <a
                      href={photographer.instagramUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 text-zinc-700 dark:text-zinc-200 hover:underline"
                    >
                      <Instagram className="w-3.5 h-3.5" />
                      <span>Instagram</span>
                    </a>
                  )}
                  {photographer.websiteUrl && (
                    <a
                      href={photographer.websiteUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 text-zinc-700 dark:text-zinc-200 hover:underline"
                    >
                      <Globe className="w-3.5 h-3.5" />
                      <span>Website</span>
                    </a>
                  )}
                </div>
              ) : (
                <div className="flex items-center gap-2 text-zinc-400">
                  <Lock className="w-3.5 h-3.5" />
                  <span>{t(lang, 'linksProtectedByPackage')}</span>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="mt-8 flex items-center gap-1 p-1 bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl w-fit">
        {(['gallery', 'posts', 'videos', 'reviews'] as const).map((key) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={`px-4 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              tab === key
                ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-sm'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
            }`}
          >
            {key === 'gallery' ? (
              <>
                {t(lang, 'tabGallery')} <BidiText>({portfolio.length})</BidiText>
              </>
            ) : key === 'posts' ? (
              <>
                {t(lang, 'tabPosts')} <BidiText>({posts.length})</BidiText>
              </>
            ) : key === 'videos' ? (
              <>
                {t(lang, 'tabVideos')} <BidiText>({videos.length})</BidiText>
              </>
            ) : (
              <>
                {t(lang, 'tabReviews')} <BidiText>({reviews.length + profileRatings.length})</BidiText>
              </>
            )}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      <div ref={reviewsSectionRef} className="mt-6">
        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {[1, 2, 3].map((n) => (
              <div
                key={n}
                className="aspect-[4/3] rounded-2xl bg-zinc-200 dark:bg-zinc-800 animate-pulse"
              />
            ))}
          </div>
        ) : tab === 'gallery' ? (
          <div className="space-y-5">
            {albumsEnabled && albumNames.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={() => setSelectedAlbum('ALL')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                    selectedAlbum === 'ALL'
                      ? 'border-zinc-900 dark:border-amber-400 bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950'
                      : 'border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-300'
                  }`}
                >
                  {lang === 'ar' ? 'كل الألبومات' : 'All Albums'}
                </button>
                {albumNames.map((alb) => (
                  <button
                    key={alb}
                    onClick={() => setSelectedAlbum(alb)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                      selectedAlbum === alb
                        ? 'border-zinc-900 dark:border-amber-400 bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950'
                        : 'border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-300'
                    }`}
                  >
                    {alb}
                  </button>
                ))}
              </div>
            )}

            {visiblePortfolio.length === 0 ? (
              <div className="py-14 text-center text-sm text-zinc-500 border border-dashed border-zinc-200 dark:border-zinc-800 rounded-2xl">
                {lang === 'ar' ? 'لا توجد صور مضافة في المعرض بعد.' : 'No gallery photos yet.'}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                {visiblePortfolio.map((item, idx) => (
                  <button
                    key={item.id}
                    onClick={() => setLightboxIdx(idx)}
                    className="group text-start border border-zinc-200 dark:border-zinc-800 rounded-2xl overflow-hidden bg-white dark:bg-zinc-900 cursor-pointer"
                  >
                    <div className="aspect-[4/3] bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
                      <img
                        src={getCloudinaryImageUrl(item.imageUrl, 'thumb')}
                        alt={item.title}
                        referrerPolicy="no-referrer"
                        loading="lazy"
                        decoding="async"
                        className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
                      />
                    </div>
                    <div className="p-4">
                      <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                        {item.title}
                      </div>
                      <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 truncate">
                        {item.albumTitle}
                        {item.cameraInfo ? ` · ${item.cameraInfo}` : ''}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : tab === 'posts' ? (
          posts.length === 0 ? (
            <div className="py-14 text-center text-sm text-zinc-500 border border-dashed border-zinc-200 dark:border-zinc-800 rounded-2xl">
              {lang === 'ar' ? 'لا توجد منشورات بعد.' : 'No posts published yet.'}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {posts.map((post) => (
                <div
                  key={post.id}
                  className="border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 rounded-2xl overflow-hidden"
                >
                  {post.mediaUrls[0] && (
                    <button
                      type="button"
                      onClick={() =>
                        setProfilePreviewImage({
                          src: post.mediaUrls[0],
                          images: post.mediaUrls,
                          initialIndex: 0,
                          title: photographer.displayName,
                          subtitle: post.caption || undefined,
                        })
                      }
                      aria-label={lang === 'ar' ? 'تكبير صورة المنشور' : 'Enlarge post photo'}
                      className="relative group/post block w-full aspect-[4/3] bg-zinc-100 dark:bg-zinc-950 overflow-hidden cursor-zoom-in text-start"
                    >
                      <img
                        src={getCloudinaryImageUrl(post.mediaUrls[0], 'preview')}
                        alt={post.caption || photographer.displayName}
                        referrerPolicy="no-referrer"
                        loading="lazy"
                        decoding="async"
                        className="w-full h-full object-cover group-hover/post:scale-[1.02] transition-transform duration-300"
                      />
                      <span className="absolute top-2.5 start-2.5 w-8 h-8 rounded-full bg-black/55 text-white flex items-center justify-center opacity-0 group-hover/post:opacity-100 transition-opacity">
                        <ZoomIn className="w-4 h-4" />
                      </span>
                      {post.mediaUrls.length > 1 && (
                        <span className="absolute top-2.5 end-2.5 px-2 py-0.5 rounded-lg bg-black/65 text-white text-[11px] font-mono-num">
                          <BidiText>1 / {post.mediaUrls.length}</BidiText>
                        </span>
                      )}
                    </button>
                  )}
                  <div className="p-4 space-y-2.5">
                    <p className="text-sm text-zinc-800 dark:text-zinc-200">{post.caption}</p>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500 tabular-nums">
                      <div className="flex items-center gap-3">
                        <span>
                          <BidiText>{post.likesCount}</BidiText> {t(lang, 'likes')}
                        </span>
                        <span>·</span>
                        <span>
                          <BidiText>{post.commentsCount}</BidiText> {t(lang, 'comments')}
                        </span>
                        <span>·</span>
                        <button
                          type="button"
                          onClick={() => void handleShareItem('post', post)}
                          className="inline-flex items-center gap-1 hover:text-amber-600 cursor-pointer"
                        >
                          <Share2 className="w-3.5 h-3.5" />
                          <BidiText>{post.sharesCount}</BidiText>
                        </button>
                      </div>
                      <div className="flex items-center gap-2">
                        {firebaseUser?.uid !== photographer.uid && (
                          <button
                            type="button"
                            onClick={() => {
                              if (!firebaseUser) {
                                openAuthModal('signin');
                                return;
                              }
                              setPrivateReplyItemTitle(post.caption || post.photographerName);
                            }}
                            className="px-2.5 py-1 rounded-lg bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 text-[11px] font-semibold cursor-pointer"
                          >
                            {lang === 'ar' ? 'رد خاص' : 'Private Reply'}
                          </button>
                        )}
                        <button
                          onClick={() => navigateTo('posts')}
                          className="text-amber-700 dark:text-amber-400 font-semibold hover:underline cursor-pointer"
                        >
                          {lang === 'ar' ? 'فتح في المنشورات' : 'Open in Posts'}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )
        ) : tab === 'videos' ? (
          videos.length === 0 ? (
            <div className="py-14 text-center text-sm text-zinc-500 border border-dashed border-zinc-200 dark:border-zinc-800 rounded-2xl">
              {lang === 'ar' ? 'لا توجد فيديوهات بعد.' : 'No videos uploaded yet.'}
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
              {videos.map((v) => (
                <div
                  key={v.id}
                  className="relative aspect-[9/16] rounded-2xl overflow-hidden border border-zinc-200 dark:border-zinc-800 bg-zinc-900 text-start group"
                >
                  <button
                    type="button"
                    onClick={() => setActiveVideo(v)}
                    className="block w-full h-full cursor-pointer text-start"
                  >
                    <img
                      src={
                        parseYouTubeUrl(v.videoUrl)?.thumbnailUrl ||
                        (v.posterUrl ? getCloudinaryImageUrl(v.posterUrl, 'thumb') : '') ||
                        getCloudinaryImageUrl(GENERATED_ASSETS.fashion, 'thumb')
                      }
                      alt={v.title}
                      referrerPolicy="no-referrer"
                      loading="lazy"
                      decoding="async"
                      className="w-full h-full object-cover opacity-90 group-hover:scale-105 transition-transform"
                    />
                    <span className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-black/60 text-white flex items-center justify-center border border-white/25 group-hover:scale-110 transition-transform">
                      <Play className="w-5 h-5 fill-white" />
                    </span>
                    <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/20 to-transparent p-3 flex flex-col justify-end pb-11">
                      <div className="text-xs font-semibold text-white line-clamp-2">{v.title}</div>
                      <div className="text-[11px] text-zinc-300 mt-1">
                        {v.isPublicInFeed
                          ? lang === 'ar'
                            ? 'ظاهر في قسم الفيديو'
                            : 'Public Reel'
                          : lang === 'ar'
                          ? 'حصري بالملف'
                          : 'Profile Only'}
                      </div>
                    </div>
                  </button>
                  <div className="absolute inset-x-2 bottom-2 flex items-center justify-between gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleShareItem('video', v)}
                      className="px-2 py-1 rounded-lg bg-black/70 text-white text-[11px] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Share2 className="w-3 h-3" />
                      <BidiText>{v.sharesCount}</BidiText>
                    </button>
                    {firebaseUser?.uid !== photographer.uid && (
                      <button
                        type="button"
                        onClick={() => {
                          if (!firebaseUser) {
                            openAuthModal('signin');
                            return;
                          }
                          setPrivateReplyItemTitle(v.title);
                        }}
                        className="px-2 py-1 rounded-lg bg-amber-500 text-zinc-950 text-[11px] font-bold cursor-pointer"
                      >
                        {lang === 'ar' ? 'رد خاص' : 'Private'}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )
        ) : (
          <div className="space-y-6">
            {!enableRatings ? (
              <div className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 text-sm text-zinc-500">
                {t(lang, 'ratingsDisabled')}
              </div>
            ) : (
              <>
                {/* Direct Profile Rating Form (Available to any signed-in visitor) */}
                {firebaseUser && firebaseUser.uid !== photographer.uid && (
                  <form
                    onSubmit={handleDirectProfileRatingSubmit}
                    className="border border-amber-300/70 dark:border-amber-800/70 bg-white dark:bg-zinc-900 rounded-2xl p-5 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                        {lang === 'ar' ? 'تقييم البروفايل المباشر' : 'Rate this Profile Directly'}
                      </div>
                      <div className="flex items-center gap-1">
                        {[1, 2, 3, 4, 5].map((num) => (
                          <button
                            type="button"
                            key={num}
                            onClick={() => setDirectRating(num)}
                            className="p-1 cursor-pointer"
                          >
                            <Star
                              className={`w-4 h-4 ${
                                num <= directRating
                                  ? 'fill-amber-500 text-amber-500'
                                  : 'text-zinc-300 dark:text-zinc-700'
                              }`}
                            />
                          </button>
                        ))}
                      </div>
                    </div>
                    <textarea
                      rows={2}
                      value={directRatingComment}
                      onChange={(e) => setDirectRatingComment(e.target.value)}
                      placeholder={
                        lang === 'ar'
                          ? 'اكتب رأيك أو ملاحظتك حول ملف هذا المصور...'
                          : 'Share your feedback on this creator profile...'
                      }
                      className="w-full px-3.5 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-sm"
                    />
                    <button
                      type="submit"
                      disabled={submittingDirectRating}
                      className="px-4 py-2 rounded-lg bg-amber-500 text-zinc-950 text-xs font-bold cursor-pointer"
                    >
                      {submittingDirectRating
                        ? '...'
                        : lang === 'ar'
                        ? 'إرسال التقييم'
                        : 'Save Rating'}
                    </button>
                  </form>
                )}

                {firebaseUser && firebaseUser.uid !== photographer.uid && (
                  completedUnreviewedBookings.length > 0 ? (
                    <form
                      onSubmit={handleReviewSubmit}
                      className="border border-emerald-200 dark:border-emerald-900/60 bg-white dark:bg-zinc-900 rounded-2xl p-5 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                            {t(lang, 'writeReview')}
                          </span>
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 text-[11px] font-bold">
                            <ShieldCheck className="w-3.5 h-3.5" />
                            <span>{lang === 'ar' ? 'حجز مؤكد' : 'Verified Booking'}</span>
                          </span>
                        </div>
                        <div className="flex items-center gap-1">
                          {[1, 2, 3, 4, 5].map((num) => (
                            <button
                              type="button"
                              key={num}
                              onClick={() => setReviewRating(num)}
                              className="p-1 cursor-pointer"
                            >
                              <Star
                                className={`w-4 h-4 ${
                                  num <= reviewRating
                                    ? 'fill-amber-500 text-amber-500'
                                    : 'text-zinc-300 dark:text-zinc-700'
                                }`}
                              />
                            </button>
                          ))}
                        </div>
                      </div>

                      {completedUnreviewedBookings.length > 1 && (
                        <div>
                          <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                            {lang === 'ar' ? 'اختر الجلسة المكتملة المرتبطة بالتقييم' : 'Select completed booking'}
                          </label>
                          <select
                            value={selectedReviewBookingId}
                            onChange={(e) => setSelectedReviewBookingId(e.target.value)}
                            className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs"
                          >
                            {completedUnreviewedBookings.map((b) => (
                              <option key={b.id} value={b.id}>
                                {b.serviceType} · {b.eventDate.slice(0, 10)} ({b.location})
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      <textarea
                        rows={2}
                        value={reviewText}
                        onChange={(e) => setReviewText(e.target.value)}
                        placeholder={
                          lang === 'ar'
                            ? 'شارك تجربتك الحقيقية مع هذا المصور...'
                            : 'Share your verified booking experience...'
                        }
                        className="w-full px-3.5 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-sm"
                      />
                      <button
                        type="submit"
                        disabled={submittingReview}
                        className="px-4 py-2 rounded-lg bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 text-xs font-semibold cursor-pointer"
                      >
                        {submittingReview ? '...' : t(lang, 'submitReview')}
                      </button>
                    </form>
                  ) : (
                    <div className="border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/70 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div className="flex items-start gap-2.5">
                        <ShieldCheck className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                        <div className="space-y-0.5">
                          <div className="font-bold text-zinc-900 dark:text-zinc-100">
                            {lang === 'ar'
                              ? 'تقييمات «حجز مؤكد» لحماية المصداقية'
                              : 'Verified Booking Reviews Only'}
                          </div>
                          <p className="text-zinc-500 dark:text-zinc-400">
                            {lang === 'ar'
                              ? 'لمنع التقييمات الوهمية، يُفتح التقييم تلقائياً بعد إتمام حجز جلسة تصوير حقيقية مع هذا المصور.'
                              : 'To prevent fake reviews, writing a review unlocks automatically once you complete a real booking with this creator.'}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={handleOpenBookingModal}
                        className="px-3.5 py-2 rounded-lg bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                      >
                        <Calendar className="w-3.5 h-3.5" />
                        <span>{lang === 'ar' ? 'احجز جلسة الآن' : 'Book Session'}</span>
                      </button>
                    </div>
                  )
                )}

                <div className="space-y-3">
                  {reviews.length === 0 && profileRatings.length === 0 ? (
                    <div className="py-10 text-center text-sm text-zinc-500 border border-dashed border-zinc-200 dark:border-zinc-800 rounded-2xl">
                      {lang === 'ar' ? 'لا توجد تقييمات بعد.' : 'No reviews yet.'}
                    </div>
                  ) : (
                    <>
                      {profileRatings.map((pr) => (
                        <div
                          key={pr.id}
                          className="border border-amber-200/70 dark:border-amber-900/50 bg-white dark:bg-zinc-900 rounded-xl p-4 space-y-1.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div className="flex items-center gap-2">
                              <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                                {pr.raterName}
                              </span>
                              <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300 text-[10px] font-bold">
                                {lang === 'ar' ? 'تقييم بروفايل' : 'Profile Rating'}
                              </span>
                            </div>
                            <span className="inline-flex items-center gap-1 font-mono-num text-amber-600">
                              <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-500" />
                              <BidiText>{pr.rating}</BidiText>
                            </span>
                          </div>
                          {pr.comment && (
                            <p className="text-sm text-zinc-600 dark:text-zinc-400">{pr.comment}</p>
                          )}
                        </div>
                      ))}

                      {reviews.map((r) => (
                        <div
                          key={r.id}
                          className="border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 rounded-xl p-4 space-y-1.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div className="flex items-center gap-2">
                              <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                                {r.clientName}
                              </span>
                              {(r.verifiedBooking || r.bookingId) && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300 text-[10px] font-bold">
                                  <ShieldCheck className="w-3 h-3" />
                                  <span>{lang === 'ar' ? 'حجز مؤكد' : 'Verified Booking'}</span>
                                </span>
                              )}
                            </div>
                            <span className="inline-flex items-center gap-1 font-mono-num text-amber-600">
                              <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-500" />
                              <BidiText>{r.rating}</BidiText>
                            </span>
                          </div>
                          {r.comment && (
                            <p className="text-sm text-zinc-600 dark:text-zinc-400">{r.comment}</p>
                          )}
                        </div>
                      ))}
                    </>
                  )}
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {/* Fullscreen Lightbox Modal */}
      {lightboxIdx !== null && visiblePortfolio[lightboxIdx] && (
        <div className="fixed inset-0 z-50 bg-black/95 flex items-center justify-center p-4">
          <button
            onClick={() => setLightboxIdx(null)}
            aria-label="Close"
            className="absolute top-4 end-4 w-10 h-10 rounded-full bg-white/10 text-white flex items-center justify-center hover:bg-white/20 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>

          {lightboxIdx > 0 && (
            <button
              onClick={() => setLightboxIdx(lightboxIdx - 1)}
              aria-label="Previous"
              className="absolute start-4 w-10 h-10 rounded-full bg-white/10 text-white flex items-center justify-center hover:bg-white/20 cursor-pointer"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
          )}

          <div className="max-w-5xl max-h-[85vh] flex flex-col items-center gap-3">
            <img
              src={getCloudinaryImageUrl(visiblePortfolio[lightboxIdx].imageUrl, 'full')}
              alt={visiblePortfolio[lightboxIdx].title}
              referrerPolicy="no-referrer"
              decoding="async"
              className="max-h-[70vh] w-auto object-contain rounded-lg"
            />
            <div className="text-center text-white space-y-2">
              <div className="text-sm font-semibold">{visiblePortfolio[lightboxIdx].title}</div>
              <div className="text-xs text-zinc-400">
                {visiblePortfolio[lightboxIdx].albumTitle}
                {visiblePortfolio[lightboxIdx].cameraInfo
                  ? ` · ${visiblePortfolio[lightboxIdx].cameraInfo}`
                  : ''}
                {' · '}
                <BidiText>
                  {lightboxIdx + 1} / {visiblePortfolio.length}
                </BidiText>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => void handleShareItem('portfolio_item', visiblePortfolio[lightboxIdx])}
                  className="px-3.5 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <BidiText>{visiblePortfolio[lightboxIdx].sharesCount || 0}</BidiText>
                  <span>{lang === 'ar' ? 'مشاركة' : 'Share'}</span>
                </button>
                {firebaseUser?.uid !== photographer.uid && (
                  <button
                    type="button"
                    onClick={() => {
                      if (!firebaseUser) {
                        openAuthModal('signin');
                        return;
                      }
                      setPrivateReplyItemTitle(visiblePortfolio[lightboxIdx].title);
                    }}
                    className="px-3.5 py-1.5 rounded-lg bg-amber-500 text-zinc-950 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'رد خاص' : 'Private Reply'}</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {lightboxIdx + 1 < visiblePortfolio.length && (
            <button
              onClick={() => setLightboxIdx(lightboxIdx + 1)}
              aria-label="Next"
              className="absolute end-4 w-10 h-10 rounded-full bg-white/10 text-white flex items-center justify-center hover:bg-white/20 cursor-pointer"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          )}
        </div>
      )}

      {/* Report Modal */}
      {reportOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form
            onSubmit={handleReportSubmit}
            className="w-full max-w-md bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-6 space-y-4"
          >
            <h3 className="text-lg font-bold text-zinc-900 dark:text-zinc-100">
              {t(lang, 'reportAction')}
            </h3>
            <textarea
              required
              rows={3}
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              placeholder={
                lang === 'ar' ? 'اذكر سبب البلاغ بوضوح...' : 'Describe the issue...'
              }
              className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReportOpen(false)}
                className="px-4 py-2 rounded-lg text-xs font-medium text-zinc-600 dark:text-zinc-300 cursor-pointer"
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

      {/* Client Bookings History with this Photographer */}
      {myBookingsWithCreator.length > 0 && (
        <section className="mt-8 border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 rounded-2xl p-5 space-y-3">
          <h3 className="text-sm font-bold flex items-center gap-2">
            <Calendar className="w-4 h-4 text-amber-600" />
            <span>{lang === 'ar' ? 'حجوزاتي مع هذا المصور' : 'My Bookings with this Creator'}</span>
          </h3>
          <div className="divide-y divide-zinc-100 dark:divide-zinc-800 text-xs">
            {myBookingsWithCreator.map((b) => (
              <div key={b.id} className="py-2.5 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="font-semibold flex flex-wrap items-center gap-2">
                    <span>
                      {b.serviceType} · <span className="font-mono-num">{b.eventDate.slice(0, 10)}</span>
                    </span>
                    {b.promoCode && (
                      <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 text-[10px] font-mono-num font-bold">
                        {b.promoCode} (-{b.discountAmount || 0} {b.currency || 'EGP'})
                      </span>
                    )}
                  </div>
                  <div className="text-zinc-500">
                    {b.location}
                    {typeof b.budget === 'number' ? ` · ${b.budget} ${b.currency || 'EGP'}` : ''}
                  </div>
                </div>
                  <div className="flex flex-wrap items-center gap-2">
                  <span className="px-2.5 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-800 font-semibold">
                    {b.status}
                  </span>
                  {b.status === 'completed' &&
                    enableRatings &&
                    (reviews.some((r) => r.bookingId === b.id && r.clientId === firebaseUser?.uid) ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 font-semibold">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        <span>{lang === 'ar' ? 'تم التقييم' : 'Reviewed'}</span>
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => jumpToRatings(b.id)}
                        className="px-2.5 py-1 rounded-lg bg-amber-500 text-zinc-950 font-bold inline-flex items-center gap-1 hover:bg-amber-400 cursor-pointer"
                      >
                        <Star className="w-3.5 h-3.5 fill-zinc-950" />
                        <span>{lang === 'ar' ? 'قيّم هذه المعاملة' : 'Rate Transaction'}</span>
                      </button>
                    ))}
                  <button
                    type="button"
                    onClick={() => setPrintingBooking(b)}
                    className="px-2.5 py-1 rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 inline-flex items-center gap-1 font-semibold cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5 text-amber-600" />
                    <span>{lang === 'ar' ? 'إيصال الاتفاق / طباعة' : 'Print Agreement'}</span>
                  </button>
                  {(b.status === 'pending' || b.status === 'accepted') && (
                    <button
                      type="button"
                      onClick={() => void handleCancelMyBooking(b)}
                      className="px-2.5 py-1 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 cursor-pointer"
                    >
                      {lang === 'ar' ? 'إلغاء الحجز' : 'Cancel'}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Session Booking Request Modal */}
      {bookingOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form
            onSubmit={handleBookingSubmit}
            className="w-full max-w-md bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-zinc-900 dark:text-zinc-100">
                {lang === 'ar' ? 'طلب حجز جلسة تصوير' : 'Book Photography Session'}
              </h3>
              <button
                type="button"
                onClick={() => setBookingOpen(false)}
                className="p-1 text-zinc-400 hover:text-zinc-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">
                {lang === 'ar' ? 'نوع الجلسة / الخدمة' : 'Session Type'}
              </label>
              <input
                type="text"
                required
                value={bookingService}
                onChange={(e) => setBookingService(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-sm"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">
                  {lang === 'ar' ? 'تاريخ الجلسة' : 'Event Date'}
                </label>
                <input
                  type="date"
                  required
                  value={bookingDate}
                  onChange={(e) => setBookingDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-sm font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">
                  {lang === 'ar' ? 'الميزانية المقترحة' : 'Budget (EGP)'}
                </label>
                <input
                  type="number"
                  min="0"
                  value={bookingBudget}
                  onChange={(e) => {
                    setBookingBudget(e.target.value);
                    setAppliedBookingPromo(null);
                    setBookingPromoError(null);
                  }}
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-sm font-mono-num"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                {bookingDate && (
                  <div
                    className={`px-3 py-2 rounded-xl text-[11px] font-semibold flex items-center justify-between gap-2 ${
                      availabilityChecking
                        ? 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300'
                        : availabilityState?.available
                        ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900/50'
                        : availabilityState
                        ? 'bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-900/50'
                        : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600'
                    }`}
                  >
                    <span>
                      {availabilityChecking
                        ? lang === 'ar'
                          ? 'جاري التحقق من توافر الموعد عبر الخادم...'
                          : 'Checking server availability...'
                        : availabilityState
                        ? lang === 'ar'
                          ? availabilityState.reasonAr
                          : availabilityState.reasonEn
                        : ''}
                    </span>
                  </div>
                )}
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">
                  {lang === 'ar' ? 'المحافظة (مصر فقط)' : 'Egyptian Governorate'}
                </label>
                <select
                  required
                  value={bookingLocation}
                  onChange={(e) => setBookingLocation(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-sm"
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
                  {lang === 'ar' ? 'رقم الهاتف للتواصل' : 'Contact Phone'}
                </label>
                <input
                  type="tel"
                  dir="ltr"
                  value={bookingPhone}
                  onChange={(e) => setBookingPhone(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-sm font-mono-num"
                />
              </div>
            </div>

            {/* Session Promo Code Box */}
            <div className="p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/60 space-y-2">
              <label className="block text-[11px] font-semibold text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
                <Tag className="w-3.5 h-3.5 text-amber-600" />
                <span>{lang === 'ar' ? 'كود خصم للجلسة (اختياري)' : 'Session Promo Code (Optional)'}</span>
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  dir="ltr"
                  value={bookingPromoInput}
                  onChange={(e) => setBookingPromoInput(e.target.value.toUpperCase())}
                  placeholder="SESSION15"
                  disabled={Boolean(appliedBookingPromo)}
                  className="flex-1 min-w-0 px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono-num uppercase"
                />
                {appliedBookingPromo ? (
                  <button
                    type="button"
                    onClick={() => {
                      setAppliedBookingPromo(null);
                      setBookingPromoError(null);
                      setBookingPromoInput('');
                    }}
                    className="px-3 py-1.5 rounded-lg border border-red-200 text-red-600 text-[11px] font-semibold cursor-pointer"
                  >
                    {lang === 'ar' ? 'إزالة' : 'Remove'}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={applyingBookingPromo || !bookingPromoInput.trim()}
                    onClick={() => void handleApplyBookingPromo()}
                    className="px-3 py-1.5 rounded-lg bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 text-[11px] font-bold cursor-pointer disabled:opacity-45"
                  >
                    {applyingBookingPromo ? '...' : lang === 'ar' ? 'تطبيق' : 'Apply'}
                  </button>
                )}
              </div>
              {bookingPromoError && (
                <p className="text-[11px] text-red-600 dark:text-red-400">{bookingPromoError}</p>
              )}
              {appliedBookingPromo && (
                <p className="text-[11px] text-emerald-700 dark:text-emerald-400 font-semibold font-mono-num">
                  {lang === 'ar' ? 'الإجمالي بعد الخصم:' : 'Net Budget:'}{' '}
                  {appliedBookingPromo.finalAmount} {photographer.currency || 'EGP'} (
                  {lang === 'ar' ? 'وفرت' : 'saved'} {appliedBookingPromo.discountAmount}{' '}
                  {photographer.currency || 'EGP'})
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">
                {lang === 'ar' ? 'تفاصيل إضافية' : 'Notes & Requirements'}
              </label>
              <textarea
                rows={2}
                value={bookingNotes}
                onChange={(e) => setBookingNotes(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setBookingOpen(false)}
                className="px-4 py-2 rounded-lg text-xs font-medium text-zinc-600 dark:text-zinc-300 cursor-pointer"
              >
                {lang === 'ar' ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={submittingBooking || (availabilityState !== null && !availabilityState.available)}
                className="px-5 py-2 rounded-lg bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 text-xs font-bold cursor-pointer disabled:opacity-45"
              >
                {submittingBooking ? '...' : lang === 'ar' ? 'تأكيد وإرسال طلب الحجز' : 'Send Booking Request'}
              </button>
            </div>
          </form>
        </div>
      )}

      {privateReplyItemTitle && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <form
            onSubmit={handleSendPrivateReply}
            className="w-full max-w-md bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-zinc-900 dark:text-zinc-50 flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-amber-500" />
                <span>
                  {lang === 'ar'
                    ? `رد خاص إلى ${photographer.displayName}`
                    : `Private Reply to ${photographer.displayName}`}
                </span>
              </h3>
              <button
                type="button"
                onClick={() => setPrivateReplyItemTitle(null)}
                className="p-1 text-zinc-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-xs text-zinc-500 truncate">
              {lang === 'ar' ? 'بخصوص:' : 'Regarding:'} {privateReplyItemTitle}
            </div>
            <textarea
              rows={3}
              required
              value={privateReplyText}
              onChange={(e) => setPrivateReplyText(e.target.value)}
              placeholder={
                lang === 'ar'
                  ? 'اكتب رسالتك الخاصة وستصل مباشرة للمحادثة...'
                  : 'Write your private message...'
              }
              className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPrivateReplyItemTitle(null)}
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

      {printingBooking && (
        <BookingAgreementModal
          booking={printingBooking}
          photographer={photographer}
          viewerRole="client"
          lang={lang}
          onClose={() => setPrintingBooking(null)}
        />
      )}

      {activeVideo && (() => {
        const activeYt = parseYouTubeUrl(activeVideo.videoUrl);
        return (
          <div
            role="dialog"
            aria-modal="true"
            onClick={() => setActiveVideo(null)}
            className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex items-center justify-center p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className={`w-full ${
                activeYt ? 'max-w-2xl' : 'max-w-md'
              } bg-zinc-950 border border-zinc-800 rounded-2xl overflow-hidden shadow-2xl`}
            >
              <div className="px-4 py-3 border-b border-zinc-800 flex items-center justify-between gap-2 text-white">
                <div className="min-w-0 flex items-center gap-2">
                  <Youtube className="w-4 h-4 text-red-500 shrink-0" />
                  <span className="text-sm font-bold truncate">{activeVideo.title}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveVideo(null)}
                  aria-label="Close"
                  className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div
                className={`${
                  activeYt ? 'aspect-video w-full' : 'aspect-[9/16] max-h-[68vh] mx-auto'
                } bg-black flex items-center justify-center`}
              >
                {activeYt ? (
                  <iframe
                    key={activeYt.videoId}
                    src={activeYt.embedUrl}
                    title={activeVideo.title}
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                    referrerPolicy="strict-origin-when-cross-origin"
                    allowFullScreen
                    className="w-full h-full border-0"
                  />
                ) : (
                  <div className="w-full h-full relative">
                    <img
                      src={
                        (activeVideo.posterUrl
                          ? getCloudinaryImageUrl(activeVideo.posterUrl, 'preview')
                          : '') || getCloudinaryImageUrl(GENERATED_ASSETS.fashion, 'preview')
                      }
                      alt={activeVideo.title}
                      referrerPolicy="no-referrer"
                      loading="lazy"
                      decoding="async"
                      className="w-full h-full object-cover opacity-55"
                    />
                    <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-black/50 gap-2">
                      <Youtube className="w-9 h-9 text-red-500" />
                      <p className="text-xs font-semibold text-white">
                        {lang === 'ar'
                          ? 'المشغل يدعم روابط YouTube فقط'
                          : 'YouTube links only'}
                      </p>
                    </div>
                  </div>
                )}
              </div>
              <div className="p-4 flex items-center justify-between gap-3 border-t border-zinc-800 text-xs text-zinc-300">
                <span className="truncate">{activeVideo.description || photographer.displayName}</span>
                {activeVideo.isPublicInFeed && (
                  <button
                    type="button"
                    onClick={() => {
                      const vidId = activeVideo.id;
                      setActiveVideo(null);
                      navigateTo('videos', { videoId: vidId });
                    }}
                    className="px-3 py-1.5 rounded-lg bg-amber-500 text-zinc-950 font-bold shrink-0 cursor-pointer"
                  >
                    {lang === 'ar' ? 'فتح في الريلز' : 'Open in Reels'}
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      <ImageLightboxModal
        open={Boolean(profilePreviewImage)}
        src={profilePreviewImage?.src || ''}
        images={profilePreviewImage?.images}
        initialIndex={profilePreviewImage?.initialIndex}
        title={profilePreviewImage?.title}
        subtitle={profilePreviewImage?.subtitle}
        onClose={() => setProfilePreviewImage(null)}
      />
    </main>
  );
};
