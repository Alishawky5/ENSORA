import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Copy,
  ExternalLink,
  LifeBuoy,
  Mail,
  Send,
  X,
} from 'lucide-react';
import { Lang } from '../types/platform';

export const SUPPORT_EMAIL = 'supportlinsora@gmail.com';

interface SupportButtonProps {
  lang: Lang;
  variant?: 'navbar' | 'footer' | 'menu' | 'pill';
  userEmail?: string | null;
  userName?: string | null;
  onAfterOpen?: () => void;
}

const ISSUE_CATEGORIES = [
  { id: 'bug', ar: 'مشكلة تقنية في التطبيق أو الموقع', en: 'Technical Bug / App Issue' },
  { id: 'booking', ar: 'مشكلة في حجز أو تواصل مع مصور', en: 'Booking or Photographer Issue' },
  { id: 'payment', ar: 'استفسار عن باقة أو دفع أو كود خصم', en: 'Package, Payment or Promo Code' },
  { id: 'report', ar: 'إبلاغ عن مخالفة أو حساب', en: 'Report Abuse or Account Issue' },
  { id: 'other', ar: 'اقتراح أو استفسار عام', en: 'General Inquiry / Feedback' },
] as const;

export const SupportButton: React.FC<SupportButtonProps> = ({
  lang,
  variant = 'footer',
  userEmail,
  userName,
  onAfterOpen,
}) => {
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState<string>('bug');
  const [details, setDetails] = useState('');
  const [copied, setCopied] = useState(false);

  const selectedCategory = useMemo(
    () => ISSUE_CATEGORIES.find((c) => c.id === category) || ISSUE_CATEGORIES[0],
    [category]
  );

  const mailSubject = useMemo(() => {
    const label = lang === 'ar' ? selectedCategory.ar : selectedCategory.en;
    return `[LINSORA Support] ${label}`;
  }, [lang, selectedCategory]);

  const mailBody = useMemo(() => {
    const lines = [
      lang === 'ar' ? `التصنيف: ${selectedCategory.ar}` : `Category: ${selectedCategory.en}`,
      userName ? `${lang === 'ar' ? 'الاسم' : 'Name'}: ${userName}` : '',
      userEmail ? `${lang === 'ar' ? 'الحساب' : 'Account'}: ${userEmail}` : '',
      '',
      lang === 'ar' ? 'تفاصيل المشكلة / الطلب:' : 'Issue / Request Details:',
      details.trim() || (lang === 'ar' ? '(اكتب التفاصيل هنا)' : '(Write details here)'),
    ].filter((line, idx, arr) => line !== '' || (idx > 0 && arr[idx - 1] !== ''));
    return lines.join('\n');
  }, [details, lang, selectedCategory, userEmail, userName]);

  const mailtoHref = useMemo(() => {
    const params = new URLSearchParams({
      subject: mailSubject,
      body: mailBody,
    });
    return `mailto:${SUPPORT_EMAIL}?${params.toString()}`;
  }, [mailBody, mailSubject]);

  const gmailComposeHref = useMemo(() => {
    const params = new URLSearchParams({
      view: 'cm',
      fs: '1',
      to: SUPPORT_EMAIL,
      su: mailSubject,
      body: mailBody,
    });
    return `https://mail.google.com/mail/?${params.toString()}`;
  }, [mailBody, mailSubject]);

  const handleOpen = () => {
    setOpen(true);
    onAfterOpen?.();
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(SUPPORT_EMAIL);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      setCopied(false);
    }
  };

  const trigger = (() => {
    if (variant === 'navbar') {
      return (
        <button
          type="button"
          onClick={handleOpen}
          title={
            lang === 'ar'
              ? `الدعم وإرسال المشاكل (${SUPPORT_EMAIL})`
              : `Support & Report Issues (${SUPPORT_EMAIL})`
          }
          aria-label={lang === 'ar' ? 'الدعم وإرسال المشاكل' : 'Support & Report Issues'}
          className="hidden sm:inline-flex items-center gap-1.5 px-2.5 h-9 rounded-lg border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer"
        >
          <LifeBuoy className="w-4 h-4 text-amber-600 dark:text-amber-400" />
          <span className="hidden xl:inline">
            {lang === 'ar' ? 'الدعم' : 'Support'}
          </span>
        </button>
      );
    }

    if (variant === 'menu') {
      return (
        <button
          type="button"
          onClick={handleOpen}
          className="w-full text-start px-3 py-2.5 rounded-lg text-sm font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 flex items-center gap-2.5 cursor-pointer"
        >
          <LifeBuoy className="w-4 h-4 text-amber-600 dark:text-amber-400" />
          <span>{lang === 'ar' ? 'الدعم وإرسال المشاكل' : 'Support & Report Issue'}</span>
        </button>
      );
    }

    if (variant === 'pill') {
      return (
        <button
          type="button"
          onClick={handleOpen}
          className="w-full py-2.5 px-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 text-zinc-800 dark:text-zinc-200 hover:border-amber-500 text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
        >
          <Mail className="w-4 h-4 text-amber-600 dark:text-amber-400" />
          <span>
            {lang === 'ar'
              ? `التواصل مع الدعم (${SUPPORT_EMAIL})`
              : `Contact Support (${SUPPORT_EMAIL})`}
          </span>
        </button>
      );
    }

    return (
      <button
        type="button"
        onClick={handleOpen}
        className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:border-amber-500/70 text-zinc-800 dark:text-zinc-100 text-xs font-semibold shadow-xs transition-colors cursor-pointer"
      >
        <LifeBuoy className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
        <span>{lang === 'ar' ? 'الدعم وإرسال المشاكل:' : 'Support & Issues:'}</span>
        <span className="font-mono-num text-amber-700 dark:text-amber-400" dir="ltr">
          {SUPPORT_EMAIL}
        </span>
      </button>
    );
  })();

  return (
    <>
      {trigger}

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
            onClick={() => setOpen(false)}
          >
          <div
            className="w-full max-w-md bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl shadow-2xl p-5 sm:p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                  <LifeBuoy className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-zinc-900 dark:text-zinc-50">
                    {lang === 'ar' ? 'الدعم الفني وإرسال المشاكل' : 'Support & Issue Reporting'}
                  </h3>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    {lang === 'ar'
                      ? 'راسل فريق LINSORA مباشرة عبر البريد الرسمي'
                      : 'Contact LINSORA support directly via official Gmail'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close"
                className="p-1.5 rounded-lg text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Direct Email Box + Copy Button */}
            <div className="p-3 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Mail className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                <span
                  className="text-xs font-mono-num font-bold text-zinc-900 dark:text-zinc-100 truncate"
                  dir="ltr"
                >
                  {SUPPORT_EMAIL}
                </span>
              </div>
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-200/80 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-100 text-[11px] font-semibold hover:bg-zinc-300 dark:hover:bg-zinc-700 cursor-pointer shrink-0"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-500" />
                    <span>{lang === 'ar' ? 'تم النسخ' : 'Copied'}</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'نسخ البريد' : 'Copy'}</span>
                  </>
                )}
              </button>
            </div>

            {/* Category & Details */}
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  {lang === 'ar' ? 'نوع المشكلة أو الرسالة' : 'Issue Type'}
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 text-xs text-zinc-900 dark:text-zinc-100"
                >
                  {ISSUE_CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {lang === 'ar' ? c.ar : c.en}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  {lang === 'ar' ? 'وصف المشكلة (اختياري)' : 'Description (optional)'}
                </label>
                <textarea
                  rows={3}
                  value={details}
                  onChange={(e) => setDetails(e.target.value)}
                  placeholder={
                    lang === 'ar'
                      ? 'اشرح المشكلة أو الخطأ الذي واجهته بإيجاز ليتم تجهيز رسالتك...'
                      : 'Briefly describe the issue or question to pre-fill your email...'
                  }
                  className="w-full px-3 py-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 text-xs text-zinc-900 dark:text-zinc-100 resize-none"
                />
              </div>
            </div>

            {/* Action Buttons: Gmail Web + Native Mailto */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
              <a
                href={gmailComposeHref}
                target="_blank"
                rel="noopener noreferrer"
                className="py-2.5 px-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{lang === 'ar' ? 'إرسال عبر Gmail' : 'Send via Gmail'}</span>
                <ExternalLink className="w-3 h-3 opacity-75" />
              </a>

              <a
                href={mailtoHref}
                className="py-2.5 px-3 rounded-xl bg-zinc-900 dark:bg-zinc-800 hover:opacity-90 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-opacity"
              >
                <Mail className="w-3.5 h-3.5" />
                <span>{lang === 'ar' ? 'فتح تطبيق البريد' : 'Open Mail App'}</span>
              </a>
            </div>
          </div>
        </div>,
        document.body
        )}
    </>
  );
};
