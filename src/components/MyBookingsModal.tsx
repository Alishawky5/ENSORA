import React, { useEffect, useState } from 'react';
import { Calendar, ExternalLink, MapPin, Printer, ShieldCheck, Star, Tag, X } from 'lucide-react';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { useApp } from '../contexts/AppContext';
import { db } from '../lib/firebase';
import { fetchClientBookings, submitReview, transitionBookingStatus } from '../lib/firestoreService';
import type { BookingRequest, Review } from '../types/platform';
import { BookingAgreementModal } from './BookingAgreementModal';

function statusBadgeMeta(status: BookingRequest['status'], lang: 'ar' | 'en') {
  switch (status) {
    case 'accepted':
      return {
        label: lang === 'ar' ? 'مقبول ومؤكد' : 'Accepted',
        cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300',
      };
    case 'completed':
      return {
        label: lang === 'ar' ? 'مكتمل' : 'Completed',
        cls: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
      };
    case 'rejected':
      return {
        label: lang === 'ar' ? 'معتذر / مرفوض' : 'Declined',
        cls: 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300',
      };
    case 'cancelled':
      return {
        label: lang === 'ar' ? 'ملغي' : 'Cancelled',
        cls: 'bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300',
      };
    default:
      return {
        label: lang === 'ar' ? 'قيد المراجعة' : 'Pending',
        cls: 'bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300',
      };
  }
}

export const MyBookingsModal: React.FC<{
  open: boolean;
  onClose: () => void;
}> = ({ open, onClose }) => {
  const { lang, firebaseUser, userProfile, photographers, platformSettings, navigateTo, notifyToast } = useApp();
  const [bookings, setBookings] = useState<BookingRequest[]>([]);
  const [reviewedBookingIds, setReviewedBookingIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [printingBooking, setPrintingBooking] = useState<BookingRequest | null>(null);
  const [ratingTarget, setRatingTarget] = useState<BookingRequest | null>(null);
  const [ratingStars, setRatingStars] = useState(5);
  const [ratingComment, setRatingComment] = useState('');
  const [submittingRating, setSubmittingRating] = useState(false);

  const enableRatings = platformSettings?.enableRatings !== false;

  useEffect(() => {
    if (!open || !firebaseUser) return;
    let active = true;
    setLoading(true);
    Promise.all([
      fetchClientBookings(firebaseUser.uid),
      getDocs(
        query(collection(db, 'reviews'), where('clientId', '==', firebaseUser.uid), limit(80))
      )
        .then((snap) =>
          new Set(
            snap.docs
              .map((d) => (d.data() as Review).bookingId)
              .filter((id): id is string => Boolean(id))
          )
        )
        .catch(() => new Set<string>()),
    ])
      .then(([list, reviewedSet]) => {
        if (!active) return;
        setBookings(list);
        setReviewedBookingIds(reviewedSet);
      })
      .catch((err: unknown) => {
        notifyToast(err instanceof Error ? err.message : String(err), 'error');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, firebaseUser?.uid]);

  if (!open || !firebaseUser) return null;

  const handleCancelBooking = async (booking: BookingRequest) => {
    setUpdatingId(booking.id);
    try {
      const updated = await transitionBookingStatus({
        booking,
        nextStatus: 'cancelled',
        statusReason: lang === 'ar' ? 'إلغاء من العميل' : 'Cancelled by client',
      });
      setBookings((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
      notifyToast(lang === 'ar' ? 'تم إلغاء الحجز وتحديث المواعيد' : 'Booking cancelled', 'info');
    } catch (err: unknown) {
      notifyToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setUpdatingId(null);
    }
  };

  const handleRateBookingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ratingTarget || !firebaseUser || !userProfile) return;
    const photog = photographers.find((p) => p.uid === ratingTarget.photographerId);
    if (!photog) {
      notifyToast(lang === 'ar' ? 'تعذر العثور على ملف المصور' : 'Creator profile not found', 'error');
      return;
    }
    setSubmittingRating(true);
    try {
      await submitReview({
        photographer: photog,
        clientId: firebaseUser.uid,
        clientName: userProfile.fullName,
        booking: ratingTarget,
        rating: ratingStars,
        comment: ratingComment.trim(),
      });
      setReviewedBookingIds((prev) => new Set(prev).add(ratingTarget.id));
      setRatingTarget(null);
      setRatingStars(5);
      setRatingComment('');
      notifyToast(
        lang === 'ar' ? 'شكراً لك! تم حفظ تقييم المعاملة بنجاح' : 'Transaction review saved!',
        'success'
      );
    } catch (err: unknown) {
      notifyToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setSubmittingRating(false);
    }
  };

  return (
    <>
      <div
        className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
        onClick={onClose}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl shadow-2xl overflow-hidden my-auto"
        >
          <div className="px-6 py-4 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
            <div className="flex items-center gap-2 font-bold text-sm text-zinc-900 dark:text-zinc-50">
              <Calendar className="w-4 h-4 text-amber-600" />
              <span>
                {lang === 'ar' ? 'سجل حجوزاتي وطلبات الجلسات' : 'My Session Bookings'}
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

          <div className="p-6 max-h-[75vh] overflow-y-auto space-y-3">
            {loading ? (
              <div className="py-12 text-center text-xs text-zinc-500">
                {lang === 'ar' ? 'جاري تحميل حجوزاتك...' : 'Loading your bookings...'}
              </div>
            ) : bookings.length === 0 ? (
              <div className="py-12 text-center border border-dashed border-zinc-200 dark:border-zinc-800 rounded-2xl space-y-3">
                <Calendar className="w-7 h-7 mx-auto text-zinc-400" />
                <p className="text-xs text-zinc-500">
                  {lang === 'ar'
                    ? 'لم تقم بإرسال أي طلب حجز جلسة تصوير حتى الآن.'
                    : 'You have not sent any session booking requests yet.'}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    navigateTo('search');
                  }}
                  className="px-4 py-2 rounded-lg bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 text-xs font-semibold cursor-pointer"
                >
                  {lang === 'ar' ? 'استكشف المصورين واحجز جلسة' : 'Explore Photographers'}
                </button>
              </div>
            ) : (
              bookings.map((b) => {
                const badge = statusBadgeMeta(b.status, lang);
                const photog = photographers.find((p) => p.uid === b.photographerId) || null;
                const alreadyReviewed = reviewedBookingIds.has(b.id);
                return (
                  <div
                    key={b.id}
                    className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-950/50 flex flex-wrap items-center justify-between gap-4 text-xs"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-sm text-zinc-900 dark:text-zinc-50">
                          {b.photographerName}
                        </span>
                        <span className={`px-2 py-0.5 rounded-md font-semibold text-[11px] ${badge.cls}`}>
                          {badge.label}
                        </span>
                        {b.promoCode && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 text-[10px] font-mono-num font-bold">
                            <Tag className="w-3 h-3" />
                            {b.promoCode} (−{b.discountAmount || 0} {b.currency || 'EGP'})
                          </span>
                        )}
                      </div>
                      <div className="text-zinc-600 dark:text-zinc-400 flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-amber-700 dark:text-amber-400">
                          {b.serviceType}
                        </span>
                        <span>·</span>
                        <span className="font-mono-num">{b.eventDate.slice(0, 10)}</span>
                        <span>·</span>
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3 h-3" />
                          {b.location}
                        </span>
                        {typeof b.budget === 'number' && (
                          <>
                            <span>·</span>
                            <span className="font-mono-num font-bold text-zinc-900 dark:text-zinc-100">
                              {b.budget} {b.currency || 'EGP'}
                            </span>
                          </>
                        )}
                      </div>
                      {photog && (
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            navigateTo('profile', { photographerId: b.photographerId });
                          }}
                          className="inline-flex items-center gap-1 text-[11px] text-amber-700 dark:text-amber-400 font-semibold hover:underline cursor-pointer"
                        >
                          <ExternalLink className="w-3 h-3" />
                          <span>{lang === 'ar' ? 'فتح ملف المصور' : 'View Photographer Profile'}</span>
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {b.status === 'completed' && enableRatings && (
                        alreadyReviewed ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 font-semibold">
                            <ShieldCheck className="w-3.5 h-3.5" />
                            <span>{lang === 'ar' ? 'تم التقييم' : 'Rated'}</span>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setRatingStars(5);
                              setRatingComment('');
                              setRatingTarget(b);
                            }}
                            className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 inline-flex items-center gap-1.5 font-bold cursor-pointer"
                          >
                            <Star className="w-3.5 h-3.5 fill-zinc-950" />
                            <span>{lang === 'ar' ? 'قيّم المعاملة' : 'Rate Session'}</span>
                          </button>
                        )
                      )}
                      <button
                        type="button"
                        onClick={() => setPrintingBooking(b)}
                        className="px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 inline-flex items-center gap-1.5 font-semibold cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5 text-amber-600" />
                        <span>{lang === 'ar' ? 'إيصال الاتفاق' : 'Agreement'}</span>
                      </button>
                      {(b.status === 'pending' || b.status === 'accepted') && (
                        <button
                          type="button"
                          disabled={updatingId === b.id}
                          onClick={() => void handleCancelBooking(b)}
                          className="px-3 py-1.5 rounded-lg border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 font-semibold cursor-pointer disabled:opacity-50"
                        >
                          {updatingId === b.id ? '...' : lang === 'ar' ? 'إلغاء' : 'Cancel'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {ratingTarget && (
        <div
          className="fixed inset-0 z-[60] bg-black/70 flex items-center justify-center p-4"
          onClick={() => setRatingTarget(null)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleRateBookingSubmit}
            className="w-full max-w-md bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-bold text-sm text-zinc-900 dark:text-zinc-50">
                <ShieldCheck className="w-4 h-4 text-emerald-500" />
                <span>
                  {lang === 'ar'
                    ? `تقييم معاملتك مع ${ratingTarget.photographerName}`
                    : `Rate Transaction with ${ratingTarget.photographerName}`}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setRatingTarget(null)}
                className="p-1 text-zinc-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-xs text-zinc-500">
              {ratingTarget.serviceType} · {ratingTarget.eventDate.slice(0, 10)} ({ratingTarget.location})
            </div>
            <div className="flex items-center gap-1.5">
              {[1, 2, 3, 4, 5].map((num) => (
                <button
                  type="button"
                  key={num}
                  onClick={() => setRatingStars(num)}
                  className="p-1 cursor-pointer"
                >
                  <Star
                    className={`w-6 h-6 ${
                      num <= ratingStars
                        ? 'fill-amber-500 text-amber-500'
                        : 'text-zinc-300 dark:text-zinc-700'
                    }`}
                  />
                </button>
              ))}
            </div>
            <textarea
              rows={3}
              value={ratingComment}
              onChange={(e) => setRatingComment(e.target.value)}
              placeholder={
                lang === 'ar'
                  ? 'اكتب تقييمك للتجربة بعد إتمام الجلسة...'
                  : 'Share your experience after this session...'
              }
              className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRatingTarget(null)}
                className="px-4 py-2 text-xs text-zinc-500 cursor-pointer"
              >
                {lang === 'ar' ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={submittingRating}
                className="px-5 py-2 rounded-lg bg-amber-500 text-zinc-950 text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {submittingRating ? '...' : lang === 'ar' ? 'حفظ التقييم' : 'Save Review'}
              </button>
            </div>
          </form>
        </div>
      )}

      {printingBooking && (
        <BookingAgreementModal
          booking={printingBooking}
          photographer={
            photographers.find((p) => p.uid === printingBooking.photographerId) || null
          }
          viewerRole="client"
          lang={lang}
          onClose={() => setPrintingBooking(null)}
        />
      )}
    </>
  );
};
