import { z } from 'zod';
import { tryMatchEgyptGovernorate } from '../../src/lib/egyptGovernorates.ts';
import type { BookingRequest, BookingStatus, PromoCode } from '../../src/types/platform.ts';
import { AppError } from '../middleware/security.ts';
import { validateAndCalculatePromo } from './promoService.ts';

export const createBookingSchema = z.object({
  photographerId: z.string().min(1).max(128).regex(/^[a-zA-Z0-9_-]+$/),
  photographerName: z.string().min(1).max(120),
  serviceType: z.string().min(2).max(120),
  eventDate: z.string().min(4).max(64),
  location: z.string().min(2).max(200),
  budget: z.number().min(0).max(10_000_000).optional(),
  currency: z.string().min(1).max(10).default('EGP'),
  clientPhone: z.string().max(32).optional(),
  notes: z.string().max(1500).optional(),
  busyDates: z.array(z.string().max(32)).max(200).optional(),
  promoCode: z.string().max(40).optional(),
  promoRecord: z.record(z.string(), z.any()).optional(),
});

export const bookingAvailabilitySchema = z.object({
  photographerId: z.string().min(1).max(128).regex(/^[a-zA-Z0-9_-]+$/),
  eventDate: z.string().min(4).max(64),
  busyDates: z.array(z.string().max(32)).max(200).optional(),
  existingBookings: z.array(z.record(z.string(), z.any())).max(200).optional(),
});

export const bookingQuoteSchema = z.object({
  photographerId: z.string().min(1).max(128).regex(/^[a-zA-Z0-9_-]+$/),
  eventDate: z.string().min(4).max(64),
  location: z.string().min(2).max(200),
  budget: z.number().min(0).max(10_000_000).optional(),
  currency: z.string().min(1).max(10).default('EGP'),
  busyDates: z.array(z.string().max(32)).max(200).optional(),
  existingBookings: z.array(z.record(z.string(), z.any())).max(200).optional(),
  promoCode: z.string().max(40).optional(),
  promoRecord: z.record(z.string(), z.any()).optional(),
});

export const transitionBookingSchema = z.object({
  bookingId: z.string().min(1).max(128).regex(/^[a-zA-Z0-9_-]+$/),
  status: z.enum(['accepted', 'rejected', 'cancelled', 'completed']),
  statusReason: z.string().max(400).optional(),
});

export type BookingTransitionActor = 'client' | 'photographer' | 'admin';

export function validateBookingDate(eventDateRaw: string): string {
  const parsed = new Date(eventDateRaw);
  if (Number.isNaN(parsed.getTime())) {
    throw new AppError(400, 'INVALID_EVENT_DATE', 'Invalid eventDate format');
  }
  // Allow today onward (with 12h grace for timezone skew)
  const minAllowed = Date.now() - 12 * 3600 * 1000;
  if (parsed.getTime() < minAllowed) {
    throw new AppError(
      400,
      'PAST_EVENT_DATE',
      'Booking eventDate cannot be in the past'
    );
  }
  return parsed.toISOString();
}

export function validateEgyptianLocation(locationRaw: string): string {
  const matched = tryMatchEgyptGovernorate(locationRaw);
  if (!matched) {
    throw new AppError(
      400,
      'NON_EGYPT_LOCATION_FORBIDDEN',
      'Only Egyptian governorates and cities are supported on this platform.'
    );
  }
  return matched.ar;
}

export function assertValidBookingCreate(params: {
  clientId: string;
  photographerId: string;
  existingBookings?: BookingRequest[];
  busyDates?: string[];
  eventDateIso: string;
}) {
  if (params.clientId === params.photographerId) {
    throw new AppError(400, 'SELF_BOOKING_FORBIDDEN', 'You cannot book your own photographer profile');
  }

  const targetDay = params.eventDateIso.slice(0, 10);
  const conflictInBusyDates = (params.busyDates || []).some(
    (d) => typeof d === 'string' && d.slice(0, 10) === targetDay
  );
  const conflict = (params.existingBookings || []).find(
    (b) =>
      b.photographerId === params.photographerId &&
      (b.status === 'pending' || b.status === 'accepted') &&
      b.eventDate.slice(0, 10) === targetDay
  );
  if (conflict || conflictInBusyDates) {
    throw new AppError(
      409,
      'BOOKING_DATE_CONFLICT',
      `Creator already has an active or pending booking on ${targetDay}`
    );
  }
}

export function checkBookingAvailability(params: {
  clientId?: string | null;
  photographerId: string;
  eventDateRaw: string;
  busyDates?: string[];
  existingBookings?: BookingRequest[];
}) {
  if (params.clientId && params.clientId === params.photographerId) {
    return {
      available: false,
      normalizedEventDate: '',
      targetDay: '',
      reasonCode: 'SELF_BOOKING_FORBIDDEN',
      reasonAr: 'لا يمكنك إرسال طلب حجز لنفسك',
      reasonEn: 'You cannot book your own photographer profile',
    };
  }

  let normalizedEventDate = '';
  try {
    normalizedEventDate = validateBookingDate(params.eventDateRaw);
  } catch (err) {
    const code = err instanceof AppError ? err.code : 'INVALID_EVENT_DATE';
    return {
      available: false,
      normalizedEventDate: '',
      targetDay: '',
      reasonCode: code,
      reasonAr:
        code === 'PAST_EVENT_DATE'
          ? 'لا يمكن اختيار تاريخ في الماضي'
          : 'صيغة تاريخ الجلسة غير صالحة',
      reasonEn:
        code === 'PAST_EVENT_DATE'
          ? 'Booking date cannot be in the past'
          : 'Invalid session date format',
    };
  }

  const targetDay = normalizedEventDate.slice(0, 10);
  const hasConflict =
    (params.busyDates || []).some((d) => typeof d === 'string' && d.slice(0, 10) === targetDay) ||
    (params.existingBookings || []).some(
      (b) =>
        b.photographerId === params.photographerId &&
        (b.status === 'pending' || b.status === 'accepted') &&
        b.eventDate.slice(0, 10) === targetDay
    );

  if (hasConflict) {
    return {
      available: false,
      normalizedEventDate,
      targetDay,
      reasonCode: 'BOOKING_DATE_CONFLICT',
      reasonAr: `المصور لديه حجز حالي أو قيد المراجعة في يوم ${targetDay}`,
      reasonEn: `Creator already has a pending or active booking on ${targetDay}`,
    };
  }

  return {
    available: true,
    normalizedEventDate,
    targetDay,
    reasonCode: null,
    reasonAr: `التاريخ ${targetDay} متاح للحجز`,
    reasonEn: `${targetDay} is available for booking`,
  };
}

export function computeBookingQuote(params: {
  clientId: string;
  photographerId: string;
  eventDateRaw: string;
  locationRaw: string;
  budget?: number;
  currency?: string;
  busyDates?: string[];
  existingBookings?: BookingRequest[];
  promoCode?: string;
  promoRecord?: PromoCode | null;
}) {
  const normalizedEventDate = validateBookingDate(params.eventDateRaw);
  const normalizedLocation = validateEgyptianLocation(params.locationRaw);
  assertValidBookingCreate({
    clientId: params.clientId,
    photographerId: params.photographerId,
    existingBookings: params.existingBookings,
    busyDates: params.busyDates,
    eventDateIso: normalizedEventDate,
  });

  const originalAmount = typeof params.budget === 'number' && params.budget >= 0 ? params.budget : 0;
  let discountAmount = 0;
  let finalAmount = originalAmount;
  let appliedPromoCode: string | undefined;

  if (params.promoCode && params.promoCode.trim()) {
    const promoResult = validateAndCalculatePromo({
      promo: params.promoRecord || null,
      code: params.promoCode,
      context: 'bookings',
      orderAmount: originalAmount,
    });
    discountAmount = promoResult.discountAmount;
    finalAmount = promoResult.finalAmount;
    appliedPromoCode = promoResult.code;
  }

  return {
    valid: true,
    available: true,
    normalizedEventDate,
    targetDay: normalizedEventDate.slice(0, 10),
    normalizedLocation,
    currency: params.currency || 'EGP',
    originalAmount,
    discountAmount,
    finalAmount,
    appliedPromoCode,
  };
}

export function assertValidBookingTransition(params: {
  currentStatus: BookingStatus;
  nextStatus: BookingStatus;
  actor: BookingTransitionActor;
}) {
  const { currentStatus, nextStatus, actor } = params;

  if (currentStatus === nextStatus) {
    throw new AppError(400, 'NOOP_TRANSITION', `Booking is already in '${currentStatus}' status`);
  }

  if (actor === 'admin') {
    return;
  }

  if (actor === 'photographer') {
    const allowed =
      (currentStatus === 'pending' && (nextStatus === 'accepted' || nextStatus === 'rejected')) ||
      (currentStatus === 'accepted' && (nextStatus === 'completed' || nextStatus === 'cancelled'));
    if (!allowed) {
      throw new AppError(
        409,
        'INVALID_STATUS_TRANSITION',
        `Photographer cannot transition booking from '${currentStatus}' to '${nextStatus}'`
      );
    }
    return;
  }

  if (actor === 'client') {
    const allowed =
      (currentStatus === 'pending' || currentStatus === 'accepted') &&
      nextStatus === 'cancelled';
    if (!allowed) {
      throw new AppError(
        409,
        'INVALID_STATUS_TRANSITION',
        `Client cannot transition booking from '${currentStatus}' to '${nextStatus}'`
      );
    }
  }
}
