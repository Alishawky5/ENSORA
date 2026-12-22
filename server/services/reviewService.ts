import { z } from 'zod';
import type { BookingRequest, Review } from '../../src/types/platform.ts';
import { AppError } from '../middleware/security.ts';

export const validateReviewSchema = z.object({
  photographerId: z.string().min(1).max(128).regex(/^[a-zA-Z0-9_-]+$/),
  bookingId: z.string().min(1).max(128).regex(/^[a-zA-Z0-9_-]+$/),
  rating: z.number().int().min(1).max(5),
  comment: z.string().max(800).optional().default(''),
  bookingRecord: z
    .object({
      id: z.string().min(1).max(128),
      clientId: z.string().min(1).max(128),
      photographerId: z.string().min(1).max(128),
      status: z.enum(['pending', 'accepted', 'rejected', 'cancelled', 'completed']),
    })
    .optional(),
  existingReviews: z
    .array(
      z.object({
        id: z.string(),
        clientId: z.string(),
        photographerId: z.string(),
        bookingId: z.string().optional(),
      })
    )
    .max(200)
    .optional()
    .default([]),
});

export function assertVerifiedCompletedBookingReview(params: {
  clientId: string;
  photographerId: string;
  bookingId: string;
  rating: number;
  booking?: Pick<BookingRequest, 'id' | 'clientId' | 'photographerId' | 'status'> | null;
  existingReviews?: Pick<Review, 'id' | 'clientId' | 'photographerId' | 'bookingId'>[];
}): {
  verifiedBooking: true;
  bookingId: string;
  rating: number;
} {
  if (params.clientId === params.photographerId) {
    throw new AppError(400, 'SELF_REVIEW_FORBIDDEN', 'لا يمكنك تقييم حسابك الشخصي / You cannot review your own profile');
  }

  const booking = params.booking;
  if (!booking || booking.id !== params.bookingId) {
    throw new AppError(
      403,
      'BOOKING_REQUIRED_FOR_REVIEW',
      'كتابة التقييم متاحة فقط بعد إتمام حجز فعلي مع المصور / Only clients with a completed booking can submit a verified review'
    );
  }

  if (booking.clientId !== params.clientId || booking.photographerId !== params.photographerId) {
    throw new AppError(
      403,
      'BOOKING_PARTICIPANT_MISMATCH',
      'الحجز المحدد لا يطابق حساب العميل أو المصور / Booking ownership mismatch'
    );
  }

  if (booking.status !== 'completed') {
    throw new AppError(
      403,
      'BOOKING_NOT_COMPLETED',
      'لا يمكن التقييم إلا بعد تغيير حالة الحجز إلى مكتمل (completed) / Booking must be completed before leaving a review'
    );
  }

  const duplicate = (params.existingReviews || []).find(
    (r) =>
      r.clientId === params.clientId &&
      r.photographerId === params.photographerId &&
      r.bookingId === params.bookingId
  );

  if (duplicate) {
    throw new AppError(
      409,
      'BOOKING_ALREADY_REVIEWED',
      'لقد قمت بتقييم هذا الحجز المكتمل مسبقاً / You have already reviewed this completed booking'
    );
  }

  return {
    verifiedBooking: true,
    bookingId: booking.id,
    rating: params.rating,
  };
}
