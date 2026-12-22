import React from 'react';
import { Calendar, CheckCircle2, FileText, MapPin, Printer, ShieldCheck, Tag, X } from 'lucide-react';
import type { BookingRequest, Lang, PhotographerProfile } from '../types/platform';

function getBookingStatusLabel(status: BookingRequest['status'], lang: Lang): string {
  switch (status) {
    case 'accepted':
      return lang === 'ar' ? 'مقبول ومؤكد' : 'Accepted & Confirmed';
    case 'completed':
      return lang === 'ar' ? 'مكتمل (جلسة منتهية)' : 'Completed Session';
    case 'rejected':
      return lang === 'ar' ? 'مرفوض' : 'Declined';
    case 'cancelled':
      return lang === 'ar' ? 'ملغي' : 'Cancelled';
    default:
      return lang === 'ar' ? 'بانتظار موافقة المصور' : 'Pending Photographer Review';
  }
}

export const BookingAgreementModal: React.FC<{
  booking: BookingRequest;
  photographer?: PhotographerProfile | null;
  viewerRole: 'client' | 'photographer' | 'admin';
  lang: Lang;
  onClose: () => void;
}> = ({ booking, photographer, viewerRole, lang, onClose }) => {
  const canRevealClientPhone =
    viewerRole !== 'photographer' ||
    booking.status === 'accepted' ||
    booking.status === 'completed';

  const originalAmount =
    typeof booking.originalAmount === 'number'
      ? booking.originalAmount
      : booking.budget;
  const discountAmount = typeof booking.discountAmount === 'number' ? booking.discountAmount : 0;
  const currency = booking.currency || photographer?.currency || 'EGP';

  return (
    <div
      className="fixed inset-0 z-[75] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-2xl shadow-2xl overflow-hidden my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Screen Action Bar (Hidden in Print) */}
        <div className="linsora-no-print px-6 py-4 bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm font-bold text-zinc-900 dark:text-zinc-100">
            <FileText className="w-4 h-4 text-amber-600" />
            <span>
              {lang === 'ar'
                ? 'إيصال اتفاق وملخص الحجز الرسمي'
                : 'Official Booking Agreement & Summary'}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="px-4 py-2 rounded-xl bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 text-xs font-bold inline-flex items-center gap-1.5 hover:opacity-90 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'طباعة / حفظ PDF' : 'Print / Save PDF'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="p-2 rounded-xl text-zinc-500 hover:bg-zinc-200 dark:hover:bg-zinc-800 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Printable Document Sheet */}
        <div className="linsora-print-sheet p-6 sm:p-8 bg-white text-zinc-900 space-y-6">
          {/* Brand Letterhead */}
          <div className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-zinc-900 pb-5">
            <div className="flex items-center gap-3.5">
              <img
                src="/pwa-192x192.png"
                alt="LINSORA"
                className="w-14 h-14 rounded-xl border border-zinc-200 object-cover"
              />
              <div>
                <div className="text-xl font-extrabold tracking-tight text-zinc-950">
                  LINSORA | لينسورا
                </div>
                <div className="text-xs text-zinc-600">
                  {lang === 'ar'
                    ? 'وثيقة اتفاق وحجز جلسة تصوير احترافية'
                    : 'Official Photography Session Agreement & Receipt'}
                </div>
              </div>
            </div>
            <div className="text-end space-y-1">
              <div className="text-[11px] text-zinc-500 font-semibold">
                {lang === 'ar' ? 'رقم المرجع' : 'Agreement Reference'}
              </div>
              <div className="text-xs font-mono-num font-bold text-zinc-900 bg-zinc-100 px-2.5 py-1 rounded-lg">
                {booking.id}
              </div>
              <div className="text-[11px] font-mono-num text-zinc-500">
                {lang === 'ar' ? 'تاريخ الإصدار:' : 'Issued:'} {booking.createdAt.slice(0, 10)}
              </div>
            </div>
          </div>

          {/* Status Strip */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-zinc-50 border border-zinc-200 px-4 py-3 text-xs">
            <div className="flex items-center gap-2 font-bold text-zinc-900">
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
              <span>{lang === 'ar' ? 'حالة الاتفاق الحالية:' : 'Current Status:'}</span>
              <span className="px-2.5 py-0.5 rounded-md bg-amber-100 text-amber-900 border border-amber-300">
                {getBookingStatusLabel(booking.status, lang)}
              </span>
            </div>
            <div className="text-[11px] text-zinc-500 font-mono-num">
              {lang === 'ar' ? 'آخر تحديث:' : 'Updated:'} {booking.updatedAt.slice(0, 16).replace('T', ' ')}
            </div>
          </div>

          {/* Parties Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div className="rounded-xl border border-zinc-200 p-4 space-y-1.5">
              <div className="text-[11px] font-bold text-zinc-500 uppercase tracking-wide">
                {lang === 'ar' ? 'بيانات العميل' : 'Client Details'}
              </div>
              <div className="text-sm font-bold text-zinc-950">{booking.clientName}</div>
              {canRevealClientPhone && booking.clientPhone ? (
                <div className="font-mono-num text-zinc-700" dir="ltr">
                  {booking.clientPhone}
                </div>
              ) : (
                <div className="text-zinc-400">
                  {lang === 'ar'
                    ? 'يظهر رقم العميل بعد قبول الحجز'
                    : 'Phone visible after booking acceptance'}
                </div>
              )}
              {canRevealClientPhone && booking.clientEmail && (
                <div className="font-mono-num text-zinc-600 truncate">{booking.clientEmail}</div>
              )}
            </div>

            <div className="rounded-xl border border-zinc-200 p-4 space-y-1.5">
              <div className="text-[11px] font-bold text-zinc-500 uppercase tracking-wide">
                {lang === 'ar' ? 'بيانات المصور / الاستوديو' : 'Photographer Details'}
              </div>
              <div className="text-sm font-bold text-zinc-950">{booking.photographerName}</div>
              {photographer?.city && (
                <div className="text-zinc-700">{photographer.city} — مصر</div>
              )}
              {photographer?.showPhone && photographer?.businessPhone && (
                <div className="font-mono-num text-zinc-700" dir="ltr">
                  {photographer.businessPhone}
                </div>
              )}
            </div>
          </div>

          {/* Session Terms & Schedule */}
          <div className="rounded-xl border border-zinc-200 overflow-hidden text-xs">
            <div className="bg-zinc-900 text-white px-4 py-2.5 font-bold">
              {lang === 'ar' ? 'تفاصيل الجلسة والاتفاق المالي' : 'Session Scope & Financial Terms'}
            </div>
            <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1">
                <div className="text-zinc-500">{lang === 'ar' ? 'نوع الجلسة / الخدمة' : 'Session Type'}</div>
                <div className="text-sm font-bold text-zinc-950">{booking.serviceType}</div>
              </div>
              <div className="space-y-1">
                <div className="text-zinc-500 flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5" />
                  <span>{lang === 'ar' ? 'المحافظة والموقع' : 'Governorate & Location'}</span>
                </div>
                <div className="text-sm font-bold text-zinc-950">{booking.location}</div>
              </div>
              <div className="space-y-1">
                <div className="text-zinc-500 flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5" />
                  <span>{lang === 'ar' ? 'موعد الجلسة المتفق عليه' : 'Scheduled Session Date'}</span>
                </div>
                <div className="text-sm font-mono-num font-bold text-zinc-950">
                  {booking.eventDate.slice(0, 10)}
                </div>
              </div>
              <div className="space-y-1">
                <div className="text-zinc-500">{lang === 'ar' ? 'الميزانية المتفق عليها' : 'Agreed Budget'}</div>
                <div className="text-base font-mono-num font-extrabold text-amber-700">
                  {typeof booking.budget === 'number'
                    ? `${booking.budget} ${currency}`
                    : lang === 'ar'
                    ? 'يتفق عليه بالمحادثة'
                    : 'To be finalized in chat'}
                </div>
              </div>
            </div>

            {(booking.promoCode || discountAmount > 0) && (
              <div className="px-4 py-3 bg-emerald-50 border-t border-emerald-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 font-semibold text-emerald-900">
                  <Tag className="w-3.5 h-3.5" />
                  <span>
                    {lang === 'ar' ? 'تم تطبيق كود خصم:' : 'Promo Code Applied:'}{' '}
                    <span className="font-mono-num font-bold">{booking.promoCode}</span>
                  </span>
                </div>
                <div className="font-mono-num text-emerald-800 font-semibold">
                  {typeof originalAmount === 'number' ? `${originalAmount} ${currency}` : ''} − {discountAmount} {currency} ={' '}
                  <strong>{booking.budget} {currency}</strong>
                </div>
              </div>
            )}

            {booking.notes && (
              <div className="px-4 py-3 border-t border-zinc-200 bg-zinc-50 space-y-1">
                <div className="text-[11px] font-bold text-zinc-500">
                  {lang === 'ar' ? 'ملاحظات واشتراطات إضافية' : 'Additional Notes & Requirements'}
                </div>
                <p className="text-xs text-zinc-800 whitespace-pre-line">{booking.notes}</p>
              </div>
            )}
          </div>

          {/* Signatures / Verification Footer */}
          <div className="pt-4 border-t border-zinc-200 flex flex-wrap items-center justify-between gap-4 text-[11px] text-zinc-600">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>
                {lang === 'ar'
                  ? 'وثيقة صادرة إلكترونياً من منصة LINSORA للتصوير في مصر — صالحة للمراجعة والطباعة.'
                  : 'Electronically generated agreement via LINSORA Egypt — valid for record & printing.'}
              </span>
            </div>
            <div className="font-mono-num font-semibold text-zinc-800">
              LINSORA · {booking.id}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
