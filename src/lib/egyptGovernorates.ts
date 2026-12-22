export interface EgyptGovernorate {
  ar: string;
  en: string;
  lat: number;
  lng: number;
  aliases: string[];
}

export const EGYPT_GOVERNORATES: EgyptGovernorate[] = [
  {
    ar: 'القاهرة',
    en: 'Cairo',
    lat: 30.0444,
    lng: 31.2357,
    aliases: [
      'القاهرة',
      'القاهره',
      'cairo',
      'new cairo',
      'القاهرة الجديدة',
      'القاهره الجديده',
      'التجمع',
      'التجمع الخامس',
      'التجمع الاول',
      'مدينة نصر',
      'مدينه نصر',
      'nasr city',
      'المعادي',
      'المعادى',
      'maadi',
      'الزمالك',
      'zamalek',
      'مصر الجديدة',
      'مصر الجديده',
      'heliopolis',
      'هليوبوليس',
      'شبرا',
      'وسط البلد',
      'الرحاب',
      'مدينتي',
      'مدينتى',
      'المقطم',
      'حلوان',
      'الشروق',
      'بدر',
      'العاصمة الادارية',
      'العاصمة الإدارية',
    ],
  },
  {
    ar: 'الجيزة',
    en: 'Giza',
    lat: 30.0131,
    lng: 31.2089,
    aliases: [
      'الجيزة',
      'الجيزه',
      'giza',
      'الشيخ زايد',
      'sheikh zayed',
      '6 اكتوبر',
      '6 أكتوبر',
      'السادس من اكتوبر',
      'اكتوبر',
      'أكتوبر',
      'october',
      '6th of october',
      'الدقي',
      'الدقى',
      'dokki',
      'المهندسين',
      'mohandessin',
      'الهرم',
      'فيصل',
      'حدائق الاهرام',
      'حدائق الأهرام',
      'حدائق اكتوبر',
      'العجوزة',
      'امبابة',
      'الحوامدية',
    ],
  },
  {
    ar: 'الإسكندرية',
    en: 'Alexandria',
    lat: 31.2001,
    lng: 29.9187,
    aliases: [
      'الإسكندرية',
      'الاسكندرية',
      'الإسكندريه',
      'الاسكندريه',
      'اسكندرية',
      'اسكندريه',
      'alexandria',
      'alex',
      'سموحة',
      'سموحه',
      'سيدي جابر',
      'سيدى جابر',
      'سان ستيفانو',
      'المنتزه',
      'محطة الرمل',
      'العجمي',
      'العجمى',
      'برج العرب',
      'لوران',
      'كليوباترا',
      'سيدي بشر',
    ],
  },
  {
    ar: 'بورسعيد',
    en: 'Port Said',
    lat: 31.2653,
    lng: 32.3019,
    aliases: ['بورسعيد', 'بور سعيد', 'بورفؤاد', 'port said', 'portsaid', 'port fouad'],
  },
  {
    ar: 'الإسماعيلية',
    en: 'Ismailia',
    lat: 30.5965,
    lng: 32.2715,
    aliases: ['الإسماعيلية', 'الاسماعيلية', 'الإسماعيليه', 'الاسماعيليه', 'اسماعيلية', 'اسماعيليه', 'ismailia', 'فايد'],
  },
  {
    ar: 'السويس',
    en: 'Suez',
    lat: 29.9668,
    lng: 32.5498,
    aliases: ['السويس', 'سويس', 'suez', 'العين السخنة', 'العين السخنه', 'السخنة', 'ain sokhna', 'sokhna'],
  },
  {
    ar: 'الدقهلية',
    en: 'Dakahlia',
    lat: 31.0409,
    lng: 31.3785,
    aliases: ['الدقهلية', 'الدقهليه', 'dakahlia', 'المنصورة', 'المنصوره', 'mansoura', 'ميت غمر', 'طلخا', 'السنبلاوين', 'جمصة', 'المنصورة الجديدة'],
  },
  {
    ar: 'الشرقية',
    en: 'Sharqia',
    lat: 30.5765,
    lng: 31.5041,
    aliases: ['الشرقية', 'الشرقيه', 'sharqia', 'الزقازيق', 'zagazig', 'العاشر من رمضان', 'بلبيس', 'فاقوس', 'ابو كبير'],
  },
  {
    ar: 'القليوبية',
    en: 'Qalyubia',
    lat: 30.466,
    lng: 31.1848,
    aliases: ['القليوبية', 'القليوبيه', 'qalyubia', 'بنها', 'banha', 'شبرا الخيمة', 'شبرا الخيمه', 'العبور', 'قليوب', 'القناطر الخيرية'],
  },
  {
    ar: 'الغربية',
    en: 'Gharbia',
    lat: 30.7865,
    lng: 31.0004,
    aliases: ['الغربية', 'الغربيه', 'gharbia', 'طنطا', 'tanta', 'المحلة الكبرى', 'المحلة الكبري', 'المحلة', 'المحله', 'mahalla', 'كفر الزيات', 'زفتى'],
  },
  {
    ar: 'المنوفية',
    en: 'Monufia',
    lat: 30.5972,
    lng: 30.9876,
    aliases: [
      'المنوفية',
      'المنوفيه',
      'منوفية',
      'منوفيه',
      'monufia',
      'menoufia',
      'menufia',
      'شبين الكوم',
      'shibin el kom',
      'مدينة السادات',
      'مدينه السادات',
      'السادات',
      'sadat city',
      'منوف',
      'أشمون',
      'اشمون',
      'قويسنا',
      'الباجور',
      'تلا',
      'بركة السبع',
      'بركه السبع',
      'الشهداء',
      'سرس الليان',
    ],
  },
  {
    ar: 'البحيرة',
    en: 'Beheira',
    lat: 31.0379,
    lng: 30.4726,
    aliases: ['البحيرة', 'البحيره', 'beheira', 'دمنهور', 'damanhour', 'كفر الدوار', 'رشيد', 'وادي النطرون', 'ايتاي البارود'],
  },
  {
    ar: 'كفر الشيخ',
    en: 'Kafr El Sheikh',
    lat: 31.1107,
    lng: 30.9388,
    aliases: ['كفر الشيخ', 'كفرالشيخ', 'kafr el sheikh', 'kafr el-sheikh', 'دسوق', 'بلطيم', 'سيدي سالم', 'الحامول'],
  },
  {
    ar: 'دمياط',
    en: 'Damietta',
    lat: 31.4175,
    lng: 31.8144,
    aliases: ['دمياط', 'دمياط الجديدة', 'دمياط الجديده', 'رأس البر', 'راس البر', 'damietta', 'new damietta', 'ras el bar'],
  },
  {
    ar: 'الفيوم',
    en: 'Faiyum',
    lat: 29.3084,
    lng: 30.8428,
    aliases: ['الفيوم', 'فيوم', 'faiyum', 'fayoum', 'fayum', 'قرية تونس', 'تونس الفيوم', 'وادي الريان'],
  },
  {
    ar: 'بني سويف',
    en: 'Beni Suef',
    lat: 29.0661,
    lng: 31.0994,
    aliases: ['بني سويف', 'بنى سويف', 'بني سويف الجديدة', 'beni suef', 'beni-suef'],
  },
  {
    ar: 'المنيا',
    en: 'Minya',
    lat: 28.0871,
    lng: 30.7618,
    aliases: ['المنيا', 'منيا', 'المنيا الجديدة', 'minya', 'el minya', 'ملوي', 'سمالوط', 'بني مزار'],
  },
  {
    ar: 'أسيوط',
    en: 'Asyut',
    lat: 27.1783,
    lng: 31.1859,
    aliases: ['أسيوط', 'اسيوط', 'asyut', 'assiut', 'أسيوط الجديدة'],
  },
  {
    ar: 'سوهاج',
    en: 'Sohag',
    lat: 26.5591,
    lng: 31.6957,
    aliases: ['سوهاج', 'سوهاج الجديدة', 'sohag', 'أخميم', 'اخميم', 'جرجا'],
  },
  {
    ar: 'قنا',
    en: 'Qena',
    lat: 26.1551,
    lng: 32.716,
    aliases: ['قنا', 'qena', 'نجع حمادي', 'نجع حمادى', 'دشنا', 'قوص'],
  },
  {
    ar: 'الأقصر',
    en: 'Luxor',
    lat: 25.6872,
    lng: 32.6396,
    aliases: ['الأقصر', 'الاقصر', 'اقصر', 'أقصر', 'luxor', 'الكرنك', 'اسنا'],
  },
  {
    ar: 'أسوان',
    en: 'Aswan',
    lat: 24.0889,
    lng: 32.8998,
    aliases: ['أسوان', 'اسوان', 'aswan', 'assuan', 'النوبة', 'النوبه', 'ابو سمبل', 'أبو سمبل', 'إدفو', 'ادفو', 'كوم امبو'],
  },
  {
    ar: 'البحر الأحمر',
    en: 'Red Sea',
    lat: 27.2579,
    lng: 33.8116,
    aliases: [
      'البحر الأحمر',
      'البحر الاحمر',
      'red sea',
      'الغردقة',
      'الغردقه',
      'hurghada',
      'الجونة',
      'الجونه',
      'el gouna',
      'gouna',
      'مرسى علم',
      'مرسي علم',
      'marsa alam',
      'سفاجا',
      'سهل حشيش',
      'مكادي',
      'سوما باي',
      'القصير',
    ],
  },
  {
    ar: 'مطروح',
    en: 'Matrouh',
    lat: 31.3543,
    lng: 27.2373,
    aliases: [
      'مطروح',
      'مرسى مطروح',
      'مرسي مطروح',
      'matrouh',
      'marsa matrouh',
      'الساحل الشمالي',
      'الساحل الشمالى',
      'north coast',
      'sahel',
      'العلمين',
      'العلمين الجديدة',
      'el alamein',
      'alamein',
      'سيوة',
      'سيوه',
      'واحة سيوة',
      'siwa',
      'مراسي',
      'هاسيندا',
      'الضبعة',
      'الحمام',
    ],
  },
  {
    ar: 'شمال سيناء',
    en: 'North Sinai',
    lat: 31.1321,
    lng: 33.8033,
    aliases: ['شمال سيناء', 'شمال سينا', 'north sinai', 'العريش', 'arish', 'الشيخ زويد', 'بئر العبد', 'رفح'],
  },
  {
    ar: 'جنوب سيناء',
    en: 'South Sinai',
    lat: 27.9158,
    lng: 34.3299,
    aliases: [
      'جنوب سيناء',
      'جنوب سينا',
      'south sinai',
      'شرم الشيخ',
      'شرم',
      'sharm el sheikh',
      'sharm el-sheikh',
      'sharm',
      'دهب',
      'dahab',
      'نويبع',
      'nuweiba',
      'طابا',
      'taba',
      'سانت كاترين',
      'st catherine',
      'رأس سدر',
      'راس سدر',
      'ras sudr',
      'الطور',
    ],
  },
  {
    ar: 'الوادي الجديد',
    en: 'New Valley',
    lat: 25.439,
    lng: 30.5586,
    aliases: ['الوادي الجديد', 'الوادى الجديد', 'new valley', 'الخارجة', 'الداخلة', 'الفرافرة', 'باريس مصر'],
  },
];

export const EGYPT_GOVERNORATE_NAMES_AR: string[] = EGYPT_GOVERNORATES.map((g) => g.ar);

export function normalizeArabicLocationText(input: string): string {
  return (input || '')
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[-_,،./\\|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const EGYPT_ALIAS_INDEX = new Map<string, EgyptGovernorate>();
for (const gov of EGYPT_GOVERNORATES) {
  EGYPT_ALIAS_INDEX.set(normalizeArabicLocationText(gov.ar), gov);
  EGYPT_ALIAS_INDEX.set(normalizeArabicLocationText(gov.en), gov);
  for (const alias of gov.aliases) {
    EGYPT_ALIAS_INDEX.set(normalizeArabicLocationText(alias), gov);
  }
}

export function tryMatchEgyptGovernorate(raw?: string | null): EgyptGovernorate | null {
  if (!raw || typeof raw !== 'string') return null;
  const normalized = normalizeArabicLocationText(raw);
  if (!normalized) return null;

  const direct = EGYPT_ALIAS_INDEX.get(normalized);
  if (direct) return direct;

  // Strip optional "محافظة" / "governorate" / "مصر" / "egypt" prefixes/suffixes
  const stripped = normalized
    .replace(/^(محافظه|مدينه|مركز)\s+/g, '')
    .replace(/\s+(governorate|egypt|مصر)$/g, '')
    .trim();
  if (stripped && stripped !== normalized) {
    const afterStrip = EGYPT_ALIAS_INDEX.get(stripped);
    if (afterStrip) return afterStrip;
  }

  // Match comma/dash compound strings like "شبين الكوم المنوفيه" or "New Cairo Cairo"
  for (const [aliasKey, gov] of EGYPT_ALIAS_INDEX.entries()) {
    if (aliasKey.length >= 4 && normalized.includes(aliasKey)) {
      // Ensure word-ish boundary to avoid partial false matches
      const idx = normalized.indexOf(aliasKey);
      const beforeOk = idx === 0 || normalized[idx - 1] === ' ';
      const afterIdx = idx + aliasKey.length;
      const afterOk = afterIdx === normalized.length || normalized[afterIdx] === ' ';
      if (beforeOk && afterOk) {
        return gov;
      }
    }
  }

  return null;
}

export function isValidEgyptLocation(raw?: string | null): boolean {
  return tryMatchEgyptGovernorate(raw) !== null;
}

export function normalizeEgyptGovernorate(raw?: string | null, fallback = 'القاهرة'): string {
  const matched = tryMatchEgyptGovernorate(raw);
  if (matched) return matched.ar;
  const fallbackMatch = tryMatchEgyptGovernorate(fallback);
  return fallbackMatch ? fallbackMatch.ar : 'القاهرة';
}

export function filterEgyptGovernorates(
  list?: string[] | null,
  fallback?: string
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  if (Array.isArray(list)) {
    for (const item of list) {
      const matched = tryMatchEgyptGovernorate(item);
      if (matched && !seen.has(matched.ar)) {
        seen.add(matched.ar);
        out.push(matched.ar);
      }
    }
  }
  if (out.length === 0 && fallback) {
    out.push(normalizeEgyptGovernorate(fallback, 'القاهرة'));
  }
  return out;
}

export function getEgyptCityCoordinates(cityName: string): { lat: number; lng: number } | null {
  const matched = tryMatchEgyptGovernorate(cityName);
  return matched ? { lat: matched.lat, lng: matched.lng } : null;
}
