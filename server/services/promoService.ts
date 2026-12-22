import { z } from 'zod';
import type { PromoAppliesTo, PromoCode } from '../../src/types/platform.ts';
import { AppError } from '../middleware/security.ts';

export const validatePromoRequestSchema = z.object({
  code: z.string().trim().min(2).max(40),
  context: z.enum(['packages', 'bookings']),
  amount: z.number().min(0).max(10_000_000),
  promoRecord: z
    .object({
      id: z.string().min(1).max(128),
      code: z.string().min(2).max(40),
      titleAr: z.string().max(120).default(''),
      titleEn: z.string().max(120).default(''),
      appliesTo: z.enum(['packages', 'bookings', 'both']),
      discountType: z.enum(['percent', 'fixed']),
      discountValue: z.number().min(0).max(10_000_000),
      maxDiscountAmount: z.number().min(0).max(10_000_000).optional(),
      minOrderAmount: z.number().min(0).max(10_000_000).optional(),
      maxUses: z.number().min(0).max(1_000_000),
      usedCount: z.number().min(0).max(1_000_000),
      expiresAt: z.string().max(64).optional(),
      isActive: z.boolean(),
      createdAt: z.string().max(64).default(''),
    })
    .optional(),
});

export function normalizePromoCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
}

export function validateAndCalculatePromo(params: {
  promo?: PromoCode | null;
  code: string;
  context: Exclude<PromoAppliesTo, 'both'>;
  orderAmount: number;
  nowMs?: number;
}): {
  valid: true;
  promoId: string;
  code: string;
  titleAr: string;
  titleEn: string;
  appliesTo: PromoAppliesTo;
  discountType: 'percent' | 'fixed';
  discountValue: number;
  originalAmount: number;
  discountAmount: number;
  finalAmount: number;
} {
  const normalizedCode = normalizePromoCode(params.code);
  if (!normalizedCode || normalizedCode.length < 2) {
    throw new AppError(400, 'INVALID_PROMO_CODE', 'كود الخصم غير صالح / Invalid promo code format');
  }

  const promo = params.promo;
  if (!promo || normalizePromoCode(promo.code) !== normalizedCode) {
    throw new AppError(404, 'PROMO_NOT_FOUND', 'كود الخصم غير موجود / Promo code not found');
  }

  if (!promo.isActive) {
    throw new AppError(400, 'PROMO_INACTIVE', 'كود الخصم غير مفعل حالياً / Promo code is inactive');
  }

  const nowMs = params.nowMs ?? Date.now();
  if (promo.expiresAt) {
    const expMs = new Date(promo.expiresAt).getTime();
    if (!Number.isNaN(expMs) && expMs < nowMs) {
      throw new AppError(400, 'PROMO_EXPIRED', 'انتهت صلاحية كود الخصم / Promo code has expired');
    }
  }

  if (promo.maxUses > 0 && promo.usedCount >= promo.maxUses) {
    throw new AppError(
      400,
      'PROMO_MAX_USES_REACHED',
      'تم استهلاك الحد الأقصى لاستخدام كود الخصم / Promo code usage limit reached'
    );
  }

  if (promo.appliesTo !== 'both' && promo.appliesTo !== params.context) {
    const scopeMsg =
      promo.appliesTo === 'packages'
        ? 'هذا الكود مخصص لاشتراكات الباقات فقط / Promo is only valid for subscription packages'
        : 'هذا الكود مخصص لحجوزات الجلسات فقط / Promo is only valid for session bookings';
    throw new AppError(400, 'PROMO_WRONG_CONTEXT', scopeMsg);
  }

  const orderAmount = Math.max(0, Number(params.orderAmount) || 0);
  if (typeof promo.minOrderAmount === 'number' && promo.minOrderAmount > 0 && orderAmount < promo.minOrderAmount) {
    throw new AppError(
      400,
      'PROMO_MIN_ORDER_NOT_MET',
      `الحد الأدنى لتطبيق الكود هو ${promo.minOrderAmount} / Minimum order amount is ${promo.minOrderAmount}`
    );
  }

  let rawDiscount =
    promo.discountType === 'percent'
      ? (orderAmount * Math.min(100, Math.max(0, promo.discountValue))) / 100
      : Math.max(0, promo.discountValue);

  if (typeof promo.maxDiscountAmount === 'number' && promo.maxDiscountAmount > 0) {
    rawDiscount = Math.min(rawDiscount, promo.maxDiscountAmount);
  }

  const discountAmount = Math.min(orderAmount, Number(rawDiscount.toFixed(2)));
  const finalAmount = Math.max(0, Number((orderAmount - discountAmount).toFixed(2)));

  return {
    valid: true,
    promoId: promo.id,
    code: normalizedCode,
    titleAr: promo.titleAr || normalizedCode,
    titleEn: promo.titleEn || normalizedCode,
    appliesTo: promo.appliesTo,
    discountType: promo.discountType,
    discountValue: promo.discountValue,
    originalAmount: orderAmount,
    discountAmount,
    finalAmount,
  };
}
