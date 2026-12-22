import crypto from 'crypto';
import { z } from 'zod';
import type { SubscriptionBatch, SubscriptionPackage } from '../../src/types/platform.ts';
import { AppError } from '../middleware/security.ts';

export const batchCalculateSchema = z.object({
  registrationOpensAt: z.string().optional(),
  registrationDurationHours: z.number().min(1).max(720).default(24),
  benefitStartsAt: z.string().optional(),
  benefitDurationDays: z.number().min(1).max(1095).default(90),
  basePrice: z.number().min(0).max(1_000_000).default(0),
  discountPrice: z.number().min(0).max(1_000_000).optional(),
});

export const paymentQuoteSchema = z.object({
  packageId: z.string().min(1).max(128),
  packagePrice: z.number().min(0),
  packageDiscountPrice: z.number().min(0).optional(),
  packageCurrency: z.string().min(1).max(10).default('EGP'),
  batchPriceSnapshot: z.number().min(0).optional(),
  paymentMethodKey: z.enum([
    'vodafone_cash',
    'etisalat_cash',
    'orange_cash',
    'we_pay',
    'instapay',
    'fawry',
  ]),
  senderPhoneOrRef: z.string().min(4).max(120),
});

export const paymentWebhookSchema = z.object({
  eventId: z.string().min(4).max(128),
  eventType: z.enum(['payment.verified', 'payment.failed', 'payment.refunded']),
  requestId: z.string().min(4).max(128),
  amount: z.number().min(0),
  currency: z.string().min(1).max(10),
  reference: z.string().min(2).max(120),
  timestamp: z.string().optional(),
});

export class PaymentService {
  private readonly webhookSecret: string;
  private readonly idempotencyCache = new Map<
    string,
    { result: unknown; createdAt: number }
  >();
  private readonly processedWebhooks = new Map<
    string,
    { eventType: string; requestId: string; processedAt: string }
  >();

  constructor(webhookSecret: string) {
    this.webhookSecret = webhookSecret.trim();
  }

  calculateBatchSchedule(input: z.infer<typeof batchCalculateSchema>) {
    const openDate = new Date(input.registrationOpensAt || Date.now());
    const startDate = new Date(input.benefitStartsAt || Date.now() + 2 * 86400 * 1000);
    if (Number.isNaN(openDate.getTime()) || Number.isNaN(startDate.getTime())) {
      throw new AppError(400, 'INVALID_DATE_FORMAT', 'Invalid date format');
    }

    const hours = Math.max(1, Math.min(720, input.registrationDurationHours));
    const days = Math.max(1, Math.min(1095, input.benefitDurationDays));
    const closesAt = new Date(openDate.getTime() + hours * 3600 * 1000);
    const endsAt = new Date(startDate.getTime() + days * 86400 * 1000);
    const finalPrice =
      typeof input.discountPrice === 'number' && input.discountPrice >= 0
        ? input.discountPrice
        : input.basePrice;

    return {
      registrationOpensAt: openDate.toISOString(),
      registrationClosesAt: closesAt.toISOString(),
      benefitStartsAt: startDate.toISOString(),
      benefitEndsAt: endsAt.toISOString(),
      finalPrice,
      savings: Math.max(0, input.basePrice - finalPrice),
    };
  }

  computeServerQuote(
    input: z.infer<typeof paymentQuoteSchema>,
    idempotencyKey?: string,
    catalogPkg?: SubscriptionPackage,
    catalogBatch?: SubscriptionBatch
  ) {
    if (idempotencyKey) {
      const cached = this.idempotencyCache.get(idempotencyKey);
      if (cached && Date.now() - cached.createdAt < 24 * 3600 * 1000) {
        return { ...(cached.result as object), idempotentReplay: true };
      }
    }

    const authoritativePrice = catalogBatch
      ? catalogBatch.priceSnapshot
      : catalogPkg
      ? catalogPkg.discountPrice ?? catalogPkg.price
      : input.batchPriceSnapshot ?? input.packageDiscountPrice ?? input.packagePrice;

    const result = {
      quoteId: `qt_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
      packageId: input.packageId,
      authoritativeAmount: Number(authoritativePrice),
      currency: catalogBatch?.currencySnapshot || catalogPkg?.currency || input.packageCurrency,
      paymentMethodKey: input.paymentMethodKey,
      normalizedSenderRef: input.senderPhoneOrRef.trim(),
      status: authoritativePrice <= 0 ? 'free_activation_not_required' : 'awaiting_transfer_verification',
      generatedAt: new Date().toISOString(),
      idempotentReplay: false,
    };

    if (idempotencyKey) {
      this.idempotencyCache.set(idempotencyKey, { result, createdAt: Date.now() });
    }
    return result;
  }

  verifyWebhookSignature(rawBody: string, signatureHeader: string | undefined): boolean {
    if (!this.webhookSecret) {
      throw new AppError(
        503,
        'WEBHOOK_SECRET_NOT_CONFIGURED',
        'PAYMENT_WEBHOOK_SECRET is not configured on the server. Signed payment webhooks are disabled until credentials are provided.'
      );
    }
    if (!signatureHeader) return false;
    const expected = crypto
      .createHmac('sha256', this.webhookSecret)
      .update(rawBody)
      .digest('hex');

    const cleaned = signatureHeader.replace(/^sha256=/i, '').trim();
    const a = Buffer.from(cleaned);
    const b = Buffer.from(expected);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  recordWebhookEvent(event: z.infer<typeof paymentWebhookSchema>) {
    const existing = this.processedWebhooks.get(event.eventId);
    if (existing) {
      return {
        duplicate: true,
        ...existing,
      };
    }

    const record = {
      eventType: event.eventType,
      requestId: event.requestId,
      processedAt: new Date().toISOString(),
    };
    this.processedWebhooks.set(event.eventId, record);
    return {
      duplicate: false,
      ...record,
    };
  }
}
