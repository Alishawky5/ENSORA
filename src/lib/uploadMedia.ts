import { collection, deleteDoc, doc, getDoc, getDocs, limit, query, setDoc, updateDoc, where } from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytesResumable } from 'firebase/storage';
import type { MediaAsset, MediaLinkedCollection, MediaPurpose, VisibilityLevel } from '../types/platform';
import { ApiResponseError, buildApiUrl, parseApiJsonResponse } from './apiClient';
import { auth, db, storage } from './firebase';

export type MediaUploadStage =
  | 'validation'
  | 'auth'
  | 'signature'
  | 'cloudinary_upload'
  | 'firestore_media_asset'
  | 'record_link';

export class MediaUploadError extends Error {
  stage: MediaUploadStage;
  code: string;
  cloudinaryUrl?: string;

  constructor(
    stage: MediaUploadStage,
    code: string,
    message: string,
    opts?: { cloudinaryUrl?: string }
  ) {
    super(message);
    this.name = 'MediaUploadError';
    this.stage = stage;
    this.code = code;
    this.cloudinaryUrl = opts?.cloudinaryUrl;
  }
}

export interface UploadedMediaResult {
  id: string;
  assetId: string;
  url: string;
  secureUrl: string;
  publicId: string;
  resourceType: 'image' | 'video';
  format?: string;
  bytes: number;
  sizeMb: number;
  width?: number;
  height?: number;
  duration?: number;
  mimeType: string;
  visibility: VisibilityLevel;
  purpose: MediaPurpose;
  provider: 'cloudinary';
  folder?: string;
  sha256?: string;
  reused?: boolean;
  compressed?: boolean;
}

export interface CloudinaryPublicHealth {
  configured: boolean;
  provider: 'cloudinary';
  cloudNameConfigured: boolean;
  cloudName: string | null;
  folder: string;
  maxImageMb: number;
  maxImageBytes?: number;
  allowedImageFormats?: string[];
  imagesOnly?: boolean;
  videoUploadEnabled?: boolean;
  planProfile?: string;
  missingEnvVars: string[];
}

interface SignedCloudinaryResponse {
  provider: 'cloudinary';
  uploadUrl: string;
  cloudName: string;
  apiKey: string;
  signature: string;
  timestamp: number;
  folder: string;
  publicId: string;
  allowedFormats: string;
  context: string;
  resourceType: 'image';
  maxBytes: number;
}

interface CloudinaryUploadApiResponse {
  secure_url?: string;
  public_id?: string;
  resource_type?: string;
  format?: string;
  bytes?: number;
  width?: number;
  height?: number;
  duration?: number;
  error?: { message?: string };
}

const ALLOWED_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/bmp',
  'image/avif',
  'image/heic',
  'image/heif',
  'image/tiff',
  'image/x-icon',
  'image/vnd.microsoft.icon',
]);

const EXT_TO_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  bmp: 'image/bmp',
  avif: 'image/avif',
  heic: 'image/heic',
  heif: 'image/heif',
  tif: 'image/tiff',
  tiff: 'image/tiff',
  ico: 'image/x-icon',
};

export function resolveMediaMimeType(file: File): string {
  const rawType = (file.type || '').trim().toLowerCase();
  if (rawType === 'image/jpg') return 'image/jpeg';
  if (rawType && ALLOWED_IMAGE_MIMES.has(rawType)) {
    return rawType;
  }
  const ext = (file.name || '').split('.').pop()?.trim().toLowerCase() || '';
  if (ext && EXT_TO_MIME[ext]) {
    return EXT_TO_MIME[ext];
  }
  if (rawType.startsWith('image/') && rawType !== 'image/svg+xml') {
    return rawType;
  }
  return '';
}

export function isSupportedMediaKind(
  file: File,
  _accept: 'image' = 'image'
): { ok: boolean; mimeType: string; isVideo: false } {
  const rawType = (file.type || '').trim().toLowerCase();
  if (rawType.startsWith('video/')) {
    return { ok: false, mimeType: rawType, isVideo: false };
  }
  const mimeType = resolveMediaMimeType(file);
  if (!mimeType || !ALLOWED_IMAGE_MIMES.has(mimeType)) {
    return { ok: false, mimeType: '', isVideo: false };
  }
  return { ok: true, mimeType, isVideo: false };
}

export async function getAuthHeaders(extra?: Record<string, string>): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    ...(extra || {}),
  };
  const currentUser = auth.currentUser;
  if (currentUser) {
    try {
      const idToken = await currentUser.getIdToken();
      if (idToken) {
        headers.Authorization = `Bearer ${idToken}`;
      }
    } catch {
      // Proceed without token if refresh transiently fails; server will enforce 401 on protected routes
    }
  }
  return headers;
}

export async function getAdminAuthHeaders(
  vaultToken?: string | null,
  extra?: Record<string, string>
): Promise<Record<string, string>> {
  return getAuthHeaders({
    ...(vaultToken ? { 'X-Admin-Vault-Token': vaultToken } : {}),
    ...(extra || {}),
  });
}

export async function fetchCloudinaryHealth(): Promise<CloudinaryPublicHealth> {
  const path = '/api/media/cloudinary/health';
  const res = await fetch(buildApiUrl(path), {
    headers: { Accept: 'application/json' },
  });
  return parseApiJsonResponse<CloudinaryPublicHealth>(res, path);
}

let cachedCloudinaryHealth: { value: CloudinaryPublicHealth; fetchedAt: number } | null = null;
const HEALTH_CACHE_TTL_MS = 60_000;

export async function getCachedCloudinaryHealth(): Promise<CloudinaryPublicHealth | null> {
  if (
    cachedCloudinaryHealth &&
    Date.now() - cachedCloudinaryHealth.fetchedAt < HEALTH_CACHE_TTL_MS
  ) {
    return cachedCloudinaryHealth.value;
  }
  try {
    const value = await fetchCloudinaryHealth();
    cachedCloudinaryHealth = { value, fetchedAt: Date.now() };
    return value;
  } catch {
    return cachedCloudinaryHealth?.value || null;
  }
}

function makeMediaAssetId(): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/[^a-zA-Z0-9]/g, '').slice(0, 12)
      : Math.random().toString(36).slice(2, 10);
  return `med_${Date.now()}_${rand}`;
}

async function computeFileSha256(file: File): Promise<string | undefined> {
  try {
    if (typeof crypto === 'undefined' || !crypto.subtle) {
      return undefined;
    }
    const buf = await file.arrayBuffer();
    const digest = await crypto.subtle.digest('SHA-256', buf);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return undefined;
  }
}

const inFlightUploads = new Map<string, Promise<UploadedMediaResult>>();
const sessionAssetCache = new Map<string, UploadedMediaResult>();

async function findExistingMediaAsset(params: {
  ownerUid: string;
  sha256: string;
  purpose: MediaPurpose;
  visibility: VisibilityLevel;
}): Promise<UploadedMediaResult | null> {
  const cacheKey = `${params.ownerUid}:${params.purpose}:${params.visibility}:${params.sha256}`;
  const cached = sessionAssetCache.get(cacheKey);
  if (cached) {
    return { ...cached, reused: true };
  }

  try {
    const q = query(
      collection(db, 'media_assets'),
      where('ownerUid', '==', params.ownerUid),
      limit(40)
    );
    const snap = await getDocs(q);
    for (const d of snap.docs) {
      const data = d.data() as MediaAsset;
      if (
        data &&
        data.provider === 'cloudinary' &&
        data.sha256 === params.sha256 &&
        data.purpose === params.purpose &&
        data.visibility === params.visibility &&
        typeof data.secureUrl === 'string' &&
        data.secureUrl.startsWith('https://res.cloudinary.com/')
      ) {
        const result: UploadedMediaResult = {
          id: data.id || d.id,
          assetId: data.id || d.id,
          url: data.secureUrl,
          secureUrl: data.secureUrl,
          publicId: data.publicId,
          resourceType: data.resourceType,
          format: data.format,
          bytes: data.bytes,
          sizeMb: data.sizeMb,
          width: data.width,
          height: data.height,
          mimeType: data.mimeType,
          visibility: data.visibility,
          purpose: data.purpose,
          provider: 'cloudinary',
          folder: data.folder,
          sha256: data.sha256,
          reused: true,
        };
        sessionAssetCache.set(cacheKey, result);
        return result;
      }
    }
  } catch {
    // Non-fatal: continue with fresh upload if index/network read fails
  }
  return null;
}

async function optimizeImageForUpload(
  file: File,
  mimeType: string,
  purpose: MediaPurpose
): Promise<{ file: File; mimeType: string; compressed: boolean }> {
  // Preserve animated GIFs, icons, and very small images untouched
  if (
    mimeType === 'image/gif' ||
    mimeType === 'image/x-icon' ||
    mimeType === 'image/vnd.microsoft.icon' ||
    file.size <= 120 * 1024 ||
    typeof document === 'undefined'
  ) {
    return { file, mimeType, compressed: false };
  }

  try {
    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Image decode failed'));
        el.src = objectUrl;
      });

      const maxEdge = purpose === 'avatar' ? 720 : 1600;
      const srcW = img.naturalWidth || img.width;
      const srcH = img.naturalHeight || img.height;
      if (!srcW || !srcH) {
        return { file, mimeType, compressed: false };
      }

      if (Math.max(srcW, srcH) <= maxEdge && mimeType === 'image/webp' && file.size <= 220 * 1024) {
        return { file, mimeType, compressed: false };
      }

      const scale = Math.min(1, maxEdge / Math.max(srcW, srcH));
      const targetW = Math.max(1, Math.round(srcW * scale));
      const targetH = Math.max(1, Math.round(srcH * scale));

      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) return { file, mimeType, compressed: false };
      ctx.drawImage(img, 0, 0, targetW, targetH);

      let outputMime = 'image/webp';
      let blob = await new Promise<Blob | null>((resolve) => {
        canvas.toBlob((b) => resolve(b), 'image/webp', 0.84);
      });

      if (!blob || blob.type !== 'image/webp') {
        outputMime = 'image/jpeg';
        blob = await new Promise<Blob | null>((resolve) => {
          canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.84);
        });
      }

      if (!blob || blob.size >= file.size) {
        return { file, mimeType, compressed: false };
      }

      const ext = outputMime === 'image/webp' ? '.webp' : '.jpg';
      const baseName = (file.name || 'image').replace(/\.[^.]+$/, '');
      const optimizedFile = new File([blob], `${baseName}${ext}`, { type: outputMime });
      return { file: optimizedFile, mimeType: outputMime, compressed: true };
    } finally {
      try {
        URL.revokeObjectURL(objectUrl);
      } catch {
        // ignore
      }
    }
  } catch {
    return { file, mimeType, compressed: false };
  }
}

function uploadToCloudinaryWithProgress(params: {
  signed: SignedCloudinaryResponse;
  file: File;
  timeoutMs: number;
  onProgress?: (pct: number) => void;
}): Promise<CloudinaryUploadApiResponse> {
  return new Promise((resolve, reject) => {
    const formData = new FormData();
    formData.append('file', params.file);
    formData.append('api_key', params.signed.apiKey);
    formData.append('timestamp', String(params.signed.timestamp));
    formData.append('signature', params.signed.signature);
    formData.append('folder', params.signed.folder);
    formData.append('public_id', params.signed.publicId);
    formData.append('allowed_formats', params.signed.allowedFormats);
    formData.append('context', params.signed.context);

    const xhr = new XMLHttpRequest();
    xhr.open('POST', params.signed.uploadUrl, true);
    xhr.timeout = params.timeoutMs;

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && evt.total > 0 && params.onProgress) {
        const mappedPct = 10 + Math.round((evt.loaded / evt.total) * 80);
        params.onProgress(Math.min(90, Math.max(10, mappedPct)));
      }
    };

    xhr.onload = () => {
      let parsed: CloudinaryUploadApiResponse = {};
      try {
        parsed = JSON.parse(xhr.responseText || '{}') as CloudinaryUploadApiResponse;
      } catch {
        parsed = {};
      }
      if (xhr.status >= 200 && xhr.status < 300 && parsed.secure_url && parsed.public_id) {
        resolve(parsed);
        return;
      }
      const cldMessage = parsed.error?.message || `HTTP ${xhr.status}`;
      reject(
        new MediaUploadError(
          'cloudinary_upload',
          `CLOUDINARY_HTTP_${xhr.status}`,
          `فشل رفع الملف إلى Cloudinary (${cldMessage}). لم يتم حفظ الملف.`
        )
      );
    };

    xhr.onerror = () => {
      reject(
        new MediaUploadError(
          'cloudinary_upload',
          'CLOUDINARY_NETWORK_ERROR',
          'تعذر الاتصال بخدمة Cloudinary بسبب انقطاع الشبكة أو حظر الطلب.'
        )
      );
    };

    xhr.ontimeout = () => {
      reject(
        new MediaUploadError(
          'cloudinary_upload',
          'CLOUDINARY_TIMEOUT',
          'انتهت مهلة رفع الملف إلى Cloudinary — تحقق من سرعة الإنترنت وحاول مرة أخرى.'
        )
      );
    };

    xhr.onabort = () => {
      reject(
        new MediaUploadError(
          'cloudinary_upload',
          'CLOUDINARY_ABORTED',
          'تم إلغاء عملية رفع الملف.'
        )
      );
    };

    xhr.send(formData);
  });
}

export async function migrateLocalUrlToFirebaseStorage(params: {
  localUrl: string;
  objectPath: string;
  ownerUid: string;
  visibility?: VisibilityLevel;
}): Promise<string> {
  const res = await fetch(params.localUrl);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} while fetching legacy asset ${params.localUrl}`);
  }
  const blob = await res.blob();
  const mimeType = blob.type || 'image/jpeg';
  const storageRef = ref(storage, params.objectPath);
  const task = uploadBytesResumable(storageRef, blob, {
    contentType: mimeType,
    customMetadata: {
      ownerUid: params.ownerUid,
      visibility: params.visibility || 'PUBLIC',
    },
  });
  await new Promise<void>((resolve, reject) => {
    task.on('state_changed', undefined, reject, () => resolve());
  });
  return getDownloadURL(storageRef);
}

export async function uploadMediaFile(
  file: File,
  opts?: {
    visibility?: VisibilityLevel;
    accept?: 'image' | 'video' | 'both';
    purpose?: MediaPurpose;
    maxSizeMb?: number;
    onProgress?: (pct: number) => void;
    requireCloudStorage?: boolean;
  }
): Promise<UploadedMediaResult> {
  const check = isSupportedMediaKind(file, 'image');
  if (!check.ok) {
    if ((opts?.accept || 'both') === 'video') {
      throw new MediaUploadError(
        'validation',
        'UNSUPPORTED_IMAGE_TYPE',
        'تم إيقاف رفع ملفات الفيديو — يُسمح فقط برفع الصور عبر Cloudinary، وللفيديوهات استخدم روابط يوتيوب.'
      );
    }
    throw new MediaUploadError(
      'validation',
      'UNSUPPORTED_IMAGE_TYPE',
      'صيغة الملف غير مدعومة — يُسمح فقط برفع الصور (JPG, PNG, WebP, GIF, HEIC, AVIF)'
    );
  }

  const serverHealth = opts?.maxSizeMb ? null : await getCachedCloudinaryHealth();
  const maxMb = opts?.maxSizeMb || serverHealth?.maxImageMb || 10;
  const maxBytes = maxMb * 1024 * 1024;
  if (file.size <= 0 || file.size > maxBytes) {
    throw new MediaUploadError(
      'validation',
      'PAYLOAD_TOO_LARGE',
      `حجم الصورة يتجاوز الحد المسموح (${maxMb} ميجابايت)`
    );
  }

  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new MediaUploadError(
      'auth',
      'AUTH_REQUIRED',
      'يجب تسجيل الدخول أولاً قبل رفع الصور.'
    );
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new MediaUploadError(
      'cloudinary_upload',
      'NETWORK_OFFLINE',
      'لا يوجد اتصال بالإنترنت حالياً — تعذر رفع الصورة.'
    );
  }

  const purpose: MediaPurpose =
    opts?.purpose && (opts.purpose as string) !== 'video' ? opts.purpose : 'general';
  const visibility: VisibilityLevel =
    purpose === 'chat' ? 'PRIVATE' : opts?.visibility || 'PUBLIC';

  const prepared = await optimizeImageForUpload(file, check.mimeType, purpose);

  const sha256 = await computeFileSha256(prepared.file);
  const lockKey = sha256
    ? `${currentUser.uid}:${purpose}:${visibility}:${sha256}`
    : `${currentUser.uid}:${purpose}:${visibility}:${file.name}:${file.size}:${file.lastModified}`;

  const existingInFlight = inFlightUploads.get(lockKey);
  if (existingInFlight) {
    return existingInFlight;
  }

  const task = (async (): Promise<UploadedMediaResult> => {
    if (opts?.onProgress) opts.onProgress(5);

    if (sha256) {
      const reused = await findExistingMediaAsset({
        ownerUid: currentUser.uid,
        sha256,
        purpose,
        visibility,
      });
      if (reused) {
        if (opts?.onProgress) opts.onProgress(100);
        return {
          ...reused,
          compressed: prepared.compressed,
        };
      }
    }

    // Stage 1: Request server-signed Cloudinary upload parameters (Firebase ID Token verified on Express)
    let headers: Record<string, string>;
    try {
      const idToken = await currentUser.getIdToken();
      headers = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${idToken}`,
      };
    } catch {
      throw new MediaUploadError(
        'auth',
        'TOKEN_REFRESH_FAILED',
        'تعذر التحقق من جلسة الدخول الحالية — أعد تسجيل الدخول وحاول مرة أخرى.'
      );
    }

    const signaturePath = '/api/media/cloudinary/signature';
    let signRes: Response;
    try {
      signRes = await fetch(buildApiUrl(signaturePath), {
        method: 'POST',
        headers,
        body: JSON.stringify({
          filename: prepared.file.name || 'image',
          mimeType: prepared.mimeType,
          sizeBytes: prepared.file.size,
          accept: 'image',
          purpose,
          visibility,
        }),
      });
    } catch {
      throw new MediaUploadError(
        'signature',
        'SIGNATURE_NETWORK_ERROR',
        'تعذر الاتصال بخادم LINSORA لتوقيع طلب الرفع — تحقق من الاتصال بالإنترنت.'
      );
    }

    let signed: SignedCloudinaryResponse;
    try {
      signed = await parseApiJsonResponse<SignedCloudinaryResponse>(signRes, signaturePath);
    } catch (err) {
      if (err instanceof ApiResponseError) {
        if (err.isHtmlFallback) {
          throw new MediaUploadError(
            'signature',
            'API_HTML_RESPONSE',
            'تعذر الوصول إلى نقطة توقيع الرفع (/api/media/cloudinary/signature): أعاد الخادم صفحة HTML بدلاً من JSON. تأكد من تشغيل خادم Express مع التطبيق.'
          );
        }
        if (err.status === 503 || err.code === 'CLOUDINARY_NOT_CONFIGURED') {
          throw new MediaUploadError(
            'signature',
            'CLOUDINARY_NOT_CONFIGURED',
            'خدمة التخزين الدائم Cloudinary غير مضبوطة على الخادم بعد. يرجى إضافة مفاتيح Cloudinary في متغيرات البيئة (لا يُستخدم التخزين المحلي المؤقت).'
          );
        }
        throw new MediaUploadError(
          'signature',
          err.code || `SIGNATURE_HTTP_${err.status}`,
          err.message || 'تعذر تجهيز توقيع الرفع الآمن من الخادم.'
        );
      }
      throw new MediaUploadError(
        'signature',
        'SIGNATURE_PARSE_FAILED',
        'تعذر قراءة استجابة توقيع الرفع من الخادم.'
      );
    }

    if (
      !signed.uploadUrl ||
      !signed.signature ||
      !signed.apiKey ||
      !signed.cloudName
    ) {
      throw new MediaUploadError(
        'signature',
        'INVALID_SIGNATURE_PAYLOAD',
        'استجابة توقيع الرفع غير مكتملة من الخادم.'
      );
    }

    if (opts?.onProgress) opts.onProgress(10);

    // Stage 2: Direct upload from browser to Cloudinary with real progress tracking
    const cldResponse = await uploadToCloudinaryWithProgress({
      signed,
      file: prepared.file,
      timeoutMs: 45_000,
      onProgress: opts?.onProgress,
    });

    const secureUrl = String(cldResponse.secure_url || '').trim();
    const publicId = String(cldResponse.public_id || `${signed.folder}/${signed.publicId}`).trim();
    if (!secureUrl.startsWith('https://res.cloudinary.com/')) {
      throw new MediaUploadError(
        'cloudinary_upload',
        'INVALID_CLOUDINARY_URL',
        'الرابط العائد من Cloudinary غير صالح.'
      );
    }

    if (opts?.onProgress) opts.onProgress(95);

    // Stage 3: Persist uploaded asset metadata in Firestore media_assets BEFORE returning success
    const assetId = makeMediaAssetId();
    const now = new Date().toISOString();
    const bytes = Number(cldResponse.bytes || prepared.file.size || 1);
    const sizeMb = Number((bytes / (1024 * 1024)).toFixed(2));
    const resourceType: 'image' = 'image';

    const mediaDoc: MediaAsset = {
      id: assetId,
      ownerUid: currentUser.uid,
      provider: 'cloudinary',
      secureUrl,
      publicId,
      folder: signed.folder,
      ...(sha256 ? { sha256 } : {}),
      resourceType,
      ...(cldResponse.format ? { format: String(cldResponse.format).slice(0, 24) } : {}),
      mimeType: prepared.mimeType,
      bytes,
      sizeMb,
      ...(typeof cldResponse.width === 'number' ? { width: Math.round(cldResponse.width) } : {}),
      ...(typeof cldResponse.height === 'number' ? { height: Math.round(cldResponse.height) } : {}),
      ...(typeof cldResponse.duration === 'number'
        ? { duration: Number(cldResponse.duration.toFixed(2)) }
        : {}),
      visibility,
      purpose,
      linkedCollection: '',
      linkedRecordId: '',
      status: 'uploaded',
      createdAt: now,
      updatedAt: now,
    };

    try {
      await setDoc(doc(db, 'media_assets', assetId), mediaDoc);
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : String(err);
      throw new MediaUploadError(
        'firestore_media_asset',
        'MEDIA_ASSET_PERSIST_FAILED',
        `تم رفع الملف إلى Cloudinary، لكن فشل حفظ بياناته في قاعدة البيانات (media_assets) لذلك لم تُعتمد العملية. (${rawMsg})`,
        { cloudinaryUrl: secureUrl }
      );
    }

    if (opts?.onProgress) opts.onProgress(100);

    const result: UploadedMediaResult = {
      id: assetId,
      assetId,
      url: secureUrl,
      secureUrl,
      publicId,
      resourceType,
      format: mediaDoc.format,
      bytes,
      sizeMb,
      width: mediaDoc.width,
      height: mediaDoc.height,
      mimeType: prepared.mimeType,
      visibility,
      purpose,
      provider: 'cloudinary',
      folder: signed.folder,
      sha256,
      reused: false,
      compressed: prepared.compressed,
    };

    if (sha256) {
      sessionAssetCache.set(lockKey, result);
    }

    return result;
  })();

  inFlightUploads.set(lockKey, task);
  try {
    return await task;
  } finally {
    inFlightUploads.delete(lockKey);
  }
}

const CLOUDINARY_OWNED_HOST_REGEX = /^https:\/\/res\.cloudinary\.com\/tzj9bpva\//i;

export function isOurCloudinaryUrl(url?: string | null): boolean {
  return typeof url === 'string' && CLOUDINARY_OWNED_HOST_REGEX.test(url.trim());
}

export interface DestroyCloudinaryAssetParams {
  publicId?: string;
  secureUrl?: string;
  resourceType?: 'image' | 'video';
  ignoreCollection?: MediaLinkedCollection;
  ignoreRecordId?: string;
}

export async function destroyCloudinaryAsset(
  params: DestroyCloudinaryAssetParams
): Promise<{ destroyed: boolean; result: string; publicId: string }> {
  const headers = await getAuthHeaders();
  const path = '/api/media/cloudinary/destroy';
  const res = await fetch(buildApiUrl(path), {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  return parseApiJsonResponse<{ destroyed: boolean; result: string; publicId: string }>(res, path);
}

export async function updateMediaAssetVisibility(
  mediaId: string,
  visibility: VisibilityLevel
): Promise<void> {
  const assetSnap = await getDoc(doc(db, 'media_assets', mediaId));
  if (!assetSnap.exists()) {
    throw new Error('سجل الصورة غير موجود في قاعدة البيانات.');
  }
  await updateDoc(doc(db, 'media_assets', mediaId), {
    visibility,
    updatedAt: new Date().toISOString(),
  });
}

export async function deleteMediaAsset(mediaId: string): Promise<void> {
  const assetRef = doc(db, 'media_assets', mediaId);
  const assetSnap = await getDoc(assetRef);
  if (!assetSnap.exists()) return;
  const asset = assetSnap.data() as MediaAsset;
  if (asset.provider === 'cloudinary' && (asset.publicId || isOurCloudinaryUrl(asset.secureUrl))) {
    await destroyCloudinaryAsset({
      publicId: asset.publicId,
      secureUrl: asset.secureUrl,
      resourceType: 'image',
      ...(asset.linkedCollection ? { ignoreCollection: asset.linkedCollection } : {}),
      ...(asset.linkedRecordId ? { ignoreRecordId: asset.linkedRecordId } : {}),
    });
  }
  await deleteDoc(assetRef);
}
