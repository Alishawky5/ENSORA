import { Router } from 'express';
import { z } from 'zod';
import type { ServerConfig } from '../config/env.ts';
import type { AuthenticatedRequest } from '../middleware/auth.ts';
import { AppError, createRateLimiter } from '../middleware/security.ts';
import {
  assertValidBookingCreate,
  assertValidBookingTransition,
  bookingAvailabilitySchema,
  bookingQuoteSchema,
  checkBookingAvailability,
  computeBookingQuote,
  createBookingSchema,
  transitionBookingSchema,
  validateBookingDate,
  validateEgyptianLocation,
} from '../services/bookingService.ts';
import type { FirestoreDataProvider } from '../services/firestoreRestService.ts';
import {
  batchCalculateSchema,
  PaymentService,
  paymentQuoteSchema,
  paymentWebhookSchema,
} from '../services/paymentService.ts';
import { canViewProfile, serializePhotographerPublic } from '../services/privacyService.ts';
import { validateAndCalculatePromo, validatePromoRequestSchema } from '../services/promoService.ts';
import { buildOrganicRanking, validateFeaturedSlotCapacity } from '../services/rankingService.ts';
import { assertVerifiedCompletedBookingReview, validateReviewSchema } from '../services/reviewService.ts';

const rankingRequestSchema = z.object({
  cohort: z.enum(['top10', 'top20', 'top50']).default('top10'),
  city: z.string().max(100).optional(),
  specialty: z.string().max(100).optional(),
});

const validateFeaturedSchema = z.object({
  tier: z.enum(['basic_50', 'pro_20']),
  targetUid: z.string().min(1).max(128).regex(/^[a-zA-Z0-9_-]+$/),
});

const sanitizeProfilesSchema = z.object({
  isDirectLookup: z.boolean().default(false),
  enableRatings: z.boolean().default(true),
});

export function createDomainRouter(opts: {
  config: ServerConfig;
  paymentService: PaymentService;
  dataProvider: FirestoreDataProvider;
  requireFirebaseAuth: (req: AuthenticatedRequest, res: any, next: any) => any;
  optionalFirebaseAuth: (req: AuthenticatedRequest, res: any, next: any) => any;
  requireAdminAccess: (req: AuthenticatedRequest, res: any, next: any) => any;
}) {
  const router = Router();
  const webhookLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: 60,
    keyPrefix: 'payment_webhook',
  });

  // Organic Top 10 / Top 20 / Top 50 Ranking API (strictly sourced from Firestore, never from client body)
  router.post('/ranking', opts.optionalFirebaseAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const parsed = rankingRequestSchema.parse(req.body || {});
      const profiles = await opts.dataProvider.listPhotographerProfiles(500, req.authUser?.idToken);
      const ranked = buildOrganicRanking(profiles, {
        cohort: parsed.cohort,
        city: parsed.city,
        specialty: parsed.specialty,
        minVerifiedReviews: opts.config.minVerifiedReviewsPublic,
      });
      return res.json({
        cohort: parsed.cohort,
        minVerifiedReviewsRequired: opts.config.minVerifiedReviewsPublic,
        results: ranked,
      });
    } catch (err) {
      return next(err);
    }
  });

  // Featured Visibility Slot Validator (Basic: 50 / Professional: 20) sourced from Firestore
  router.post('/featured/validate', opts.requireAdminAccess, async (req: AuthenticatedRequest, res, next) => {
    try {
      const parsed = validateFeaturedSchema.parse(req.body || {});
      const profiles = await opts.dataProvider.listPhotographerProfiles(500, req.authUser?.idToken);
      const status = validateFeaturedSlotCapacity(profiles, parsed.tier, parsed.targetUid);
      return res.json({ allowed: true, ...status });
    } catch (err) {
      return next(err);
    }
  });

  // Privacy & Visibility Serializer (PUBLIC / UNLISTED / PRIVATE + PII redaction) sourced from Firestore
  router.post('/privacy/sanitize-profiles', opts.optionalFirebaseAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const parsed = sanitizeProfilesSchema.parse(req.body || {});
      const viewerUid = req.authUser?.uid || null;
      const isAdmin = Boolean(req.authUser?.isAdmin || req.authUser?.isBootstrapAdmin);
      const profiles = await opts.dataProvider.listPhotographerProfiles(500, req.authUser?.idToken);

      const sanitized = profiles
        .filter((profile) =>
          canViewProfile(profile, {
            viewerUid,
            isAdmin,
            isDirectLookup: parsed.isDirectLookup,
          })
        )
        .map((profile) =>
          serializePhotographerPublic(profile, {
            viewerUid,
            isAdmin,
            minVerifiedReviews: opts.config.minVerifiedReviewsPublic,
            enableRatings: parsed.enableRatings,
          })
        );

      return res.json({ profiles: sanitized, count: sanitized.length });
    } catch (err) {
      return next(err);
    }
  });

  // Booking Date Availability Check (authoritative Firestore photographer busyDates + caller bookings)
  router.post('/bookings/availability', opts.optionalFirebaseAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const parsed = bookingAvailabilitySchema.parse(req.body || {});
      const photographer = await opts.dataProvider.getPhotographerProfile(
        parsed.photographerId,
        req.authUser?.idToken
      );
      if (!photographer) {
        throw new AppError(404, 'PHOTOGRAPHER_NOT_FOUND', 'Photographer profile not found');
      }
      if (!photographer.isActive) {
        return res.json({
          available: false,
          normalizedEventDate: '',
          targetDay: '',
          reasonCode: 'PHOTOGRAPHER_INACTIVE',
          reasonAr: 'حساب المصور غير متاح حالياً لاستقبال الحجوزات',
          reasonEn: 'Creator profile is currently inactive',
        });
      }

      const existingBookings = req.authUser
        ? await opts.dataProvider.listBookingsForParticipantAndPhotographer({
            viewerUid: req.authUser.uid,
            isAdmin: Boolean(req.authUser.isAdmin),
            photographerId: parsed.photographerId,
            idToken: req.authUser.idToken,
          })
        : [];

      const result = checkBookingAvailability({
        clientId: req.authUser?.uid || null,
        photographerId: parsed.photographerId,
        eventDateRaw: parsed.eventDate,
        busyDates: photographer.busyDates || [],
        existingBookings,
      });
      return res.json(result);
    } catch (err) {
      return next(err);
    }
  });

  // Authoritative Booking Quote Calculator (Firestore photographer + bookings + promo verification)
  router.post('/bookings/quote', opts.requireFirebaseAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const parsed = bookingQuoteSchema.parse(req.body || {});
      const photographer = await opts.dataProvider.getPhotographerProfile(
        parsed.photographerId,
        req.authUser!.idToken
      );
      if (!photographer) {
        throw new AppError(404, 'PHOTOGRAPHER_NOT_FOUND', 'Photographer profile not found');
      }
      if (!photographer.isActive) {
        throw new AppError(403, 'PHOTOGRAPHER_INACTIVE', 'Creator profile is currently inactive');
      }

      const existingBookings = await opts.dataProvider.listBookingsForParticipantAndPhotographer({
        viewerUid: req.authUser!.uid,
        isAdmin: Boolean(req.authUser!.isAdmin),
        photographerId: parsed.photographerId,
        idToken: req.authUser!.idToken,
      });

      const promoRecord =
        parsed.promoCode && parsed.promoCode.trim()
          ? await opts.dataProvider.findPromoByCode(parsed.promoCode, req.authUser!.idToken)
          : null;

      const quote = computeBookingQuote({
        clientId: req.authUser!.uid,
        photographerId: parsed.photographerId,
        eventDateRaw: parsed.eventDate,
        locationRaw: parsed.location,
        budget: parsed.budget,
        currency: parsed.currency,
        busyDates: photographer.busyDates || [],
        existingBookings,
        promoCode: parsed.promoCode,
        promoRecord,
      });
      return res.json(quote);
    } catch (err) {
      return next(err);
    }
  });

  // Booking Creation Validation (strictly verified against Firestore photographer, bookings, and promo)
  router.post('/bookings/validate', opts.requireFirebaseAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const parsed = createBookingSchema.parse(req.body || {});
      const eventDateIso = validateBookingDate(parsed.eventDate);
      const normalizedLocation = validateEgyptianLocation(parsed.location);

      const photographer = await opts.dataProvider.getPhotographerProfile(
        parsed.photographerId,
        req.authUser!.idToken
      );
      if (!photographer) {
        throw new AppError(404, 'PHOTOGRAPHER_NOT_FOUND', 'Photographer profile not found');
      }
      if (!photographer.isActive) {
        throw new AppError(403, 'PHOTOGRAPHER_INACTIVE', 'Creator profile is currently inactive');
      }

      const existingBookings = await opts.dataProvider.listBookingsForParticipantAndPhotographer({
        viewerUid: req.authUser!.uid,
        isAdmin: Boolean(req.authUser!.isAdmin),
        photographerId: parsed.photographerId,
        idToken: req.authUser!.idToken,
      });

      assertValidBookingCreate({
        clientId: req.authUser!.uid,
        photographerId: parsed.photographerId,
        existingBookings,
        busyDates: photographer.busyDates || [],
        eventDateIso,
      });

      const baseBudget = typeof parsed.budget === 'number' ? parsed.budget : 0;
      let originalAmount = baseBudget;
      let discountAmount = 0;
      let finalAmount = baseBudget;
      let appliedPromoCode: string | undefined;

      if (parsed.promoCode && parsed.promoCode.trim()) {
        const promoRecord = await opts.dataProvider.findPromoByCode(
          parsed.promoCode,
          req.authUser!.idToken
        );
        const promoResult = validateAndCalculatePromo({
          promo: promoRecord,
          code: parsed.promoCode,
          context: 'bookings',
          orderAmount: baseBudget,
        });
        originalAmount = promoResult.originalAmount;
        discountAmount = promoResult.discountAmount;
        finalAmount = promoResult.finalAmount;
        appliedPromoCode = promoResult.code;
      }

      return res.json({
        valid: true,
        normalizedEventDate: eventDateIso,
        targetDay: eventDateIso.slice(0, 10),
        normalizedLocation,
        status: 'pending',
        clientId: req.authUser!.uid,
        originalAmount,
        discountAmount,
        finalAmount,
        appliedPromoCode,
      });
    } catch (err) {
      return next(err);
    }
  });

  // Booking State Transition Validation (authoritative Firestore booking record)
  router.post('/bookings/validate-transition', opts.requireFirebaseAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const parsed = transitionBookingSchema.parse(req.body || {});
      const booking = await opts.dataProvider.getBooking(parsed.bookingId, req.authUser!.idToken);
      if (!booking) {
        throw new AppError(404, 'BOOKING_NOT_FOUND', 'Booking record not found');
      }

      const uid = req.authUser!.uid;
      const actor =
        req.authUser!.isAdmin || req.authUser!.isBootstrapAdmin
          ? 'admin'
          : uid === booking.photographerId
          ? 'photographer'
          : uid === booking.clientId
          ? 'client'
          : null;

      if (!actor) {
        throw new AppError(403, 'FORBIDDEN_BOOKING_ACTOR', 'Not a participant on this booking');
      }

      assertValidBookingTransition({
        currentStatus: booking.status,
        nextStatus: parsed.status,
        actor,
      });

      return res.json({
        valid: true,
        previousStatus: booking.status,
        nextStatus: parsed.status,
        actor,
      });
    } catch (err) {
      return next(err);
    }
  });

  // Batch schedule & pricing calculator
  router.post('/batches/calculate', (req, res, next) => {
    try {
      const parsed = batchCalculateSchema.parse(req.body || {});
      return res.json(opts.paymentService.calculateBatchSchedule(parsed));
    } catch (err) {
      return next(err);
    }
  });

  // Idempotent Payment Quote Calculator
  router.post('/payments/quote', opts.requireFirebaseAuth, (req: AuthenticatedRequest, res, next) => {
    try {
      const parsed = paymentQuoteSchema.parse(req.body || {});
      const idempotencyKey =
        typeof req.headers['idempotency-key'] === 'string'
          ? `${req.authUser!.uid}:${req.headers['idempotency-key']}`
          : undefined;
      const quote = opts.paymentService.computeServerQuote(parsed, idempotencyKey);
      return res.json(quote);
    } catch (err) {
      return next(err);
    }
  });

  // Signed Payment Provider Webhook Verification
  router.post('/webhooks/payments', webhookLimiter, (req: AuthenticatedRequest, res, next) => {
    try {
      const signature = req.headers['x-payment-signature'] as string | undefined;
      const rawBody = req.rawBody ?? JSON.stringify(req.body || {});
      const valid = opts.paymentService.verifyWebhookSignature(rawBody, signature);
      if (!valid) {
        throw new AppError(401, 'INVALID_WEBHOOK_SIGNATURE', 'Invalid webhook HMAC signature');
      }
      const event = paymentWebhookSchema.parse(req.body || {});
      const recorded = opts.paymentService.recordWebhookEvent(event);
      return res.json({ received: true, ...recorded });
    } catch (err) {
      return next(err);
    }
  });

  // Promo Code Validation & Discount Calculator (sourced strictly from Firestore promo_codes)
  router.post('/promos/validate', opts.requireFirebaseAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const parsed = validatePromoRequestSchema.parse(req.body || {});
      const promo = await opts.dataProvider.findPromoByCode(parsed.code, req.authUser!.idToken);
      const result = validateAndCalculatePromo({
        promo,
        code: parsed.code,
        context: parsed.context,
        orderAmount: parsed.amount,
      });
      return res.json(result);
    } catch (err) {
      return next(err);
    }
  });

  // Verified Completed Booking Review Guard (sourced strictly from Firestore bookings + reviews)
  router.post('/reviews/validate', opts.requireFirebaseAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const parsed = validateReviewSchema.parse(req.body || {});
      const [booking, existingReviews] = await Promise.all([
        opts.dataProvider.getBooking(parsed.bookingId, req.authUser!.idToken),
        opts.dataProvider.listReviewsForPhotographer(parsed.photographerId, req.authUser!.idToken),
      ]);
      const result = assertVerifiedCompletedBookingReview({
        clientId: req.authUser!.uid,
        photographerId: parsed.photographerId,
        bookingId: parsed.bookingId,
        rating: parsed.rating,
        booking,
        existingReviews,
      });
      return res.json({ valid: true, ...result });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
