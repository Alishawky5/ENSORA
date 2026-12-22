import crypto from 'crypto';
import type { CloudinaryConfig } from '../config/env.ts';
import { AppError } from '../middleware/security.ts';
import { ALLOWED_MEDIA_MIMES, type MediaVisibility } from './storageService.ts';

export type MediaPurpose =
  | 'avatar'
  | 'cover'
  | 'post'
  | 'portfolio'
  | 'chat'
  | 'general';

export const ALLOWED_CLOUDINARY_IMAGE_FORMATS = [
  'jpg',
  'jpeg',
  'png',
  'webp',
  'gif',
  'bmp',
  'avif',
  'heic',
  'heif',
  'tiff',
  'tif',
  'ico',
] as const;

export interface CloudinarySignedUploadPayload {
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

export interface ParsedCloudinaryReference {
  cloudName: string;
  resourceType: 'image' | 'video';
  publicId: string;
  ownerUid: string | null;
  purpose: string | null;
}

export interface CloudinaryDestroyResult {
  destroyed: boolean;
  result: 'ok' | 'not found';
  publicId: string;
  resourceType: 'image' | 'video';
}

export type CloudinaryFetchFn = typeof fetch;

export class CloudinaryService {
  private readonly cloudName: string;
  private readonly apiKey: string;
  private readonly apiSecret: string;
  private readonly rootFolder: string;
  private readonly maxImageBytes: number;
  private readonly fetchImpl: CloudinaryFetchFn;

  constructor(opts: {
    config: CloudinaryConfig;
    maxImageMb: number;
    fetchImpl?: CloudinaryFetchFn;
  }) {
    this.cloudName = (opts.config.cloudName || '').trim();
    this.apiKey = (opts.config.apiKey || '').trim();
    this.apiSecret = (opts.config.apiSecret || '').trim();
    this.rootFolder =
      (opts.config.folder || 'linsora').trim().replace(/[^a-zA-Z0-9_/-]/g, '') || 'linsora';
    this.maxImageBytes = Math.max(1, opts.maxImageMb) * 1024 * 1024;
    this.fetchImpl = opts.fetchImpl || fetch;
  }

  isConfigured(): boolean {
    return Boolean(this.cloudName && this.apiKey && this.apiSecret);
  }

  getCloudName(): string {
    return this.cloudName;
  }

  getRootFolder(): string {
    return this.rootFolder;
  }

  getPublicHealth() {
    const missing: string[] = [];
    if (!this.cloudName) missing.push('CLOUDINARY_CLOUD_NAME');
    if (!this.apiKey) missing.push('CLOUDINARY_API_KEY');
    if (!this.apiSecret) missing.push('CLOUDINARY_API_SECRET');

    return {
      configured: missing.length === 0,
      provider: 'cloudinary' as const,
      cloudNameConfigured: Boolean(this.cloudName),
      cloudName: this.cloudName || null,
      folder: this.rootFolder,
      imagesOnly: true,
      videoUploadEnabled: false,
      maxImageMb: Math.round(this.maxImageBytes / (1024 * 1024)),
      maxImageBytes: this.maxImageBytes,
      allowedImageFormats: [...ALLOWED_CLOUDINARY_IMAGE_FORMATS],
      planProfile: 'images-and-youtube-only' as const,
      missingEnvVars: missing,
    };
  }

  parseCloudinaryAssetRef(params: {
    publicId?: string;
    secureUrl?: string;
    resourceType?: 'image' | 'video';
  }): ParsedCloudinaryReference | null {
    let resolvedResourceType: 'image' | 'video' = params.resourceType || 'image';
    let resolvedPublicId = (params.publicId || '').trim().replace(/^\/+|\/+$/g, '');

    if (!resolvedPublicId && params.secureUrl) {
      let parsedUrl: URL;
      try {
        parsedUrl = new URL(params.secureUrl.trim());
      } catch {
        return null;
      }
      if (parsedUrl.protocol !== 'https:' || parsedUrl.hostname !== 'res.cloudinary.com') {
        return null;
      }
      const segments = parsedUrl.pathname.split('/').filter(Boolean);
      if (segments.length < 4) return null;
      const [cloudSegment, typeSegment, deliverySegment, ...tail] = segments;
      if (this.cloudName && cloudSegment !== this.cloudName) return null;
      if (typeSegment !== 'image' && typeSegment !== 'video') return null;
      if (deliverySegment !== 'upload') return null;

      resolvedResourceType = typeSegment;
      const rootParts = this.rootFolder.split('/').filter(Boolean);
      const rootIdx = tail.findIndex((_, idx) =>
        rootParts.every((rp, offset) => tail[idx + offset] === rp)
      );

      let assetTail: string[];
      if (rootIdx >= 0) {
        assetTail = tail.slice(rootIdx);
      } else {
        const versionIdx = tail.findIndex((seg) => /^v\d+$/.test(seg));
        assetTail = versionIdx >= 0 ? tail.slice(versionIdx + 1) : tail;
      }

      if (assetTail.length === 0) return null;
      const joined = assetTail.join('/');
      resolvedPublicId = joined.replace(/\.[a-zA-Z0-9]+$/, '');
    }

    if (
      !resolvedPublicId ||
      resolvedPublicId.includes('..') ||
      !/^[a-zA-Z0-9_/-]+$/.test(resolvedPublicId)
    ) {
      return null;
    }

    const expectedPrefix = `${this.rootFolder}/users/`;
    let ownerUid: string | null = null;
    let purpose: string | null = null;
    if (resolvedPublicId.startsWith(expectedPrefix)) {
      const remainder = resolvedPublicId.slice(expectedPrefix.length);
      const parts = remainder.split('/');
      if (parts.length >= 3 && /^[a-zA-Z0-9_-]+$/.test(parts[0])) {
        ownerUid = parts[0];
        purpose = parts[1] || null;
      }
    }

    return {
      cloudName: this.cloudName,
      resourceType: resolvedResourceType,
      publicId: resolvedPublicId,
      ownerUid,
      purpose,
    };
  }

  createSignedUpload(params: {
    ownerUid: string;
    filename: string;
    mimeType: string;
    sizeBytes: number;
    accept?: string;
    purpose?: string;
    visibility?: MediaVisibility;
    nowSeconds?: number;
  }): CloudinarySignedUploadPayload {
    if (!this.isConfigured()) {
      const health = this.getPublicHealth();
      throw new AppError(
        503,
        'CLOUDINARY_NOT_CONFIGURED',
        'خدمة Cloudinary غير مضبوطة على الخادم بعد. أضف CLOUDINARY_CLOUD_NAME و CLOUDINARY_API_KEY و CLOUDINARY_API_SECRET في متغيرات البيئة.',
        { missingEnvVars: health.missingEnvVars }
      );
    }

    const normalizedMime = (params.mimeType || '').trim().toLowerCase();
    if (
      normalizedMime.startsWith('video/') ||
      params.accept === 'video' ||
      params.purpose === 'video'
    ) {
      throw new AppError(
        400,
        'VIDEO_UPLOAD_DISABLED',
        'تم إيقاف رفع ملفات الفيديو؛ المنصة تدعم رفع الصور وإضافة روابط يوتيوب فقط.'
      );
    }

    if (
      !normalizedMime ||
      !(normalizedMime in ALLOWED_MEDIA_MIMES) ||
      normalizedMime === 'image/svg+xml'
    ) {
      throw new AppError(
        400,
        'UNSUPPORTED_MEDIA_TYPE',
        'صيغة الملف غير مدعومة — يُسمح فقط برفع الصور المعتمدة.'
      );
    }

    const maxBytes = this.maxImageBytes;
    const sizeBytes = Number(params.sizeBytes);
    if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) {
      throw new AppError(400, 'INVALID_FILE_SIZE', 'حجم الملف غير صالح.');
    }
    if (sizeBytes > maxBytes) {
      const maxMb = Math.round(maxBytes / (1024 * 1024));
      throw new AppError(
        413,
        'PAYLOAD_TOO_LARGE',
        `حجم الصورة يتجاوز الحد المسموح (${maxMb} ميجابايت).`,
        { maxBytes, sizeBytes }
      );
    }

    const safeUid = String(params.ownerUid || '').replace(/[^a-zA-Z0-9_-]/g, '');
    if (!safeUid) {
      throw new AppError(401, 'UNAUTHORIZED', 'معرف المستخدم غير صالح.');
    }

    const allowedPurposes = new Set<MediaPurpose>([
      'avatar',
      'cover',
      'post',
      'portfolio',
      'chat',
      'general',
    ]);
    const safePurpose: MediaPurpose = allowedPurposes.has(params.purpose as MediaPurpose)
      ? (params.purpose as MediaPurpose)
      : 'general';
    const visibility: MediaVisibility =
      safePurpose === 'chat' ? 'PRIVATE' : params.visibility || 'PUBLIC';
    const folder = `${this.rootFolder}/users/${safeUid}/${safePurpose}`;

    const rawBase =
      String(params.filename || 'image')
        .replace(/\.[^.]+$/, '')
        .replace(/[^a-zA-Z0-9_-]/g, '_')
        .slice(0, 36) || 'asset';
    const timestamp =
      typeof params.nowSeconds === 'number' && Number.isFinite(params.nowSeconds)
        ? Math.floor(params.nowSeconds)
        : Math.floor(Date.now() / 1000);
    const publicId = `${timestamp}_${rawBase}_${crypto.randomBytes(4).toString('hex')}`;
    const allowedFormats = ALLOWED_CLOUDINARY_IMAGE_FORMATS.join(',');
    const context = `owner_uid=${safeUid}|visibility=${visibility}|purpose=${safePurpose}`;

    const signParams: Record<string, string | number> = {
      allowed_formats: allowedFormats,
      context,
      folder,
      public_id: publicId,
      timestamp,
    };
    const stringToSign = Object.keys(signParams)
      .sort()
      .map((key) => `${key}=${signParams[key]}`)
      .join('&');

    const signature = crypto
      .createHash('sha1')
      .update(`${stringToSign}${this.apiSecret}`)
      .digest('hex');

    return {
      provider: 'cloudinary',
      uploadUrl: `https://api.cloudinary.com/v1_1/${encodeURIComponent(this.cloudName)}/image/upload`,
      cloudName: this.cloudName,
      apiKey: this.apiKey,
      signature,
      timestamp,
      folder,
      publicId,
      allowedFormats,
      context,
      resourceType: 'image',
      maxBytes,
    };
  }

  async destroyAsset(params: {
    publicId: string;
    resourceType?: 'image' | 'video';
    invalidate?: boolean;
    nowSeconds?: number;
  }): Promise<CloudinaryDestroyResult> {
    if (!this.isConfigured()) {
      const health = this.getPublicHealth();
      throw new AppError(
        503,
        'CLOUDINARY_NOT_CONFIGURED',
        'خدمة Cloudinary غير مضبوطة على الخادم بعد. تعذر حذف الملف من التخزين السحابي.',
        { missingEnvVars: health.missingEnvVars }
      );
    }

    const publicId = (params.publicId || '').trim().replace(/^\/+|\/+$/g, '');
    if (!publicId || publicId.includes('..') || !/^[a-zA-Z0-9_/-]+$/.test(publicId)) {
      throw new AppError(400, 'INVALID_PUBLIC_ID', 'معرف الملف في Cloudinary غير صالح.');
    }

    const resourceType: 'image' | 'video' =
      params.resourceType === 'video' ? 'video' : 'image';
    const invalidate = params.invalidate !== false;
    const timestamp =
      typeof params.nowSeconds === 'number' && Number.isFinite(params.nowSeconds)
        ? Math.floor(params.nowSeconds)
        : Math.floor(Date.now() / 1000);

    const signParams: Record<string, string | number> = {
      ...(invalidate ? { invalidate: 'true' } : {}),
      public_id: publicId,
      timestamp,
    };
    const stringToSign = Object.keys(signParams)
      .sort()
      .map((key) => `${key}=${signParams[key]}`)
      .join('&');
    const signature = crypto
      .createHash('sha1')
      .update(`${stringToSign}${this.apiSecret}`)
      .digest('hex');

    const body = new URLSearchParams();
    body.set('public_id', publicId);
    body.set('api_key', this.apiKey);
    body.set('timestamp', String(timestamp));
    body.set('signature', signature);
    if (invalidate) {
      body.set('invalidate', 'true');
    }

    const destroyUrl = `https://api.cloudinary.com/v1_1/${encodeURIComponent(
      this.cloudName
    )}/${resourceType}/destroy`;

    let res: Response;
    try {
      res = await this.fetchImpl(destroyUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        body: body.toString(),
      });
    } catch (err) {
      throw new AppError(
        502,
        'CLOUDINARY_DESTROY_FAILED',
        'تعذر الاتصال بخدمة Cloudinary لحذف الملف — لم يتم حذف السجل للحفاظ على تناسق البيانات.',
        { detail: err instanceof Error ? err.message : String(err) }
      );
    }

    let payload: { result?: string; error?: { message?: string } } = {};
    try {
      payload = (await res.json()) as { result?: string; error?: { message?: string } };
    } catch {
      payload = {};
    }

    if (!res.ok || (payload.result !== 'ok' && payload.result !== 'not found')) {
      throw new AppError(
        502,
        'CLOUDINARY_DESTROY_FAILED',
        payload.error?.message ||
          `فشل حذف الملف من Cloudinary (HTTP ${res.status}, result=${payload.result || 'unknown'}).`,
        { status: res.status, result: payload.result }
      );
    }

    return {
      destroyed: true,
      result: payload.result,
      publicId,
      resourceType,
    };
  }
}
