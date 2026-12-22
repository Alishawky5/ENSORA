import type { ServerConfig } from '../config/env.ts';
import type {
  BookingRequest,
  MediaAsset,
  PhotographerProfile,
  PromoCode,
  Review,
  UserAccount,
} from '../../src/types/platform.ts';
import { AppError } from '../middleware/security.ts';

export interface ActiveMediaReference {
  collection: string;
  id: string;
}

export interface FirestoreDataProvider {
  getUserAccount(uid: string, idToken?: string): Promise<UserAccount | null>;
  isAdminDoc(uid: string, idToken?: string): Promise<boolean>;
  getPhotographerProfile(uid: string, idToken?: string): Promise<PhotographerProfile | null>;
  listPhotographerProfiles(limitCount?: number, idToken?: string): Promise<PhotographerProfile[]>;
  getBooking(bookingId: string, idToken: string): Promise<BookingRequest | null>;
  listBookingsForParticipantAndPhotographer(params: {
    viewerUid: string;
    isAdmin?: boolean;
    photographerId: string;
    idToken?: string;
  }): Promise<BookingRequest[]>;
  findPromoByCode(code: string, idToken: string): Promise<PromoCode | null>;
  listReviewsForPhotographer(photographerId: string, idToken?: string): Promise<Review[]>;
  findMediaAssetByPublicIdOrUrl(params: {
    publicId: string;
    secureUrl?: string;
    ownerUid: string;
    idToken?: string;
  }): Promise<MediaAsset | null>;
  findActiveMediaReferences(params: {
    publicId: string;
    secureUrl?: string;
    ownerUid: string;
    ignoreCollection?: string;
    ignoreRecordId?: string;
    idToken?: string;
  }): Promise<ActiveMediaReference[]>;
}

type FirestoreRestValue =
  | { nullValue: null }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { timestampValue: string }
  | { stringValue: string }
  | { arrayValue: { values?: FirestoreRestValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreRestValue> } };

interface FirestoreRestDocument {
  name?: string;
  fields?: Record<string, FirestoreRestValue>;
}

function decodeFirestoreValue(val: FirestoreRestValue | undefined): unknown {
  if (!val || typeof val !== 'object') return undefined;
  if ('nullValue' in val) return null;
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('stringValue' in val) return val.stringValue;
  if ('timestampValue' in val) return val.timestampValue;
  if ('arrayValue' in val) {
    const values = val.arrayValue?.values || [];
    return values.map((item) => decodeFirestoreValue(item));
  }
  if ('mapValue' in val) {
    const out: Record<string, unknown> = {};
    const fields = val.mapValue?.fields || {};
    for (const [k, v] of Object.entries(fields)) {
      const decoded = decodeFirestoreValue(v);
      if (decoded !== undefined) out[k] = decoded;
    }
    return out;
  }
  return undefined;
}

export function decodeFirestoreDocument<T = Record<string, unknown>>(
  doc: FirestoreRestDocument
): (T & { __docId?: string }) | null {
  if (!doc || !doc.fields) return null;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(doc.fields)) {
    const decoded = decodeFirestoreValue(v);
    if (decoded !== undefined) out[k] = decoded;
  }
  if (!out.id && typeof doc.name === 'string') {
    const parts = doc.name.split('/');
    const docId = parts[parts.length - 1];
    if (docId) out.__docId = docId;
  }
  return out as T & { __docId?: string };
}

function docMatchesIgnore(
  col: string,
  id: string | undefined,
  ignoreCollection?: string,
  ignoreRecordId?: string
): boolean {
  if (!ignoreCollection || !ignoreRecordId || !id) return false;
  return col === ignoreCollection && id === ignoreRecordId;
}

function urlMatchesMedia(
  candidate: unknown,
  publicId: string,
  secureUrl?: string
): boolean {
  if (typeof candidate !== 'string' || !candidate) return false;
  if (secureUrl && candidate === secureUrl) return true;
  if (publicId && candidate.includes(publicId)) return true;
  return false;
}

export class FirestoreRestDataProvider implements FirestoreDataProvider {
  private readonly baseDocumentsUrl: string;
  private readonly fetchImpl: typeof fetch;

  constructor(opts: {
    projectId: string;
    databaseId: string;
    baseUrlOverride?: string;
    fetchImpl?: typeof fetch;
  }) {
    const root = (opts.baseUrlOverride || 'https://firestore.googleapis.com').replace(/\/+$/, '');
    this.baseDocumentsUrl = `${root}/v1/projects/${encodeURIComponent(
      opts.projectId
    )}/databases/${encodeURIComponent(opts.databaseId)}/documents`;
    this.fetchImpl = opts.fetchImpl || fetch;
  }

  private buildHeaders(idToken?: string): Record<string, string> {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    };
    if (idToken) {
      headers.Authorization = `Bearer ${idToken}`;
    }
    return headers;
  }

  private async getDocument<T>(
    collectionName: string,
    docId: string,
    idToken?: string,
    options?: { allowForbiddenAsNull?: boolean }
  ): Promise<T | null> {
    const safeCol = encodeURIComponent(collectionName);
    const safeId = encodeURIComponent(docId);
    const url = `${this.baseDocumentsUrl}/${safeCol}/${safeId}`;
    let res: Response;
    try {
      res = await this.fetchImpl(url, {
        method: 'GET',
        headers: this.buildHeaders(idToken),
      });
    } catch (err) {
      throw new AppError(
        503,
        'FIRESTORE_UNAVAILABLE',
        'تعذر الاتصال بقاعدة البيانات Firestore للتحقق من السجل.',
        { detail: err instanceof Error ? err.message : String(err) }
      );
    }

    if (res.status === 404) return null;
    if (res.status === 401 || res.status === 403) {
      if (options?.allowForbiddenAsNull) return null;
      throw new AppError(
        403,
        'FIRESTORE_PERMISSION_DENIED',
        'صلاحية الوصول إلى السجل في Firestore غير كافية.'
      );
    }
    if (!res.ok) {
      throw new AppError(
        503,
        'FIRESTORE_UNAVAILABLE',
        `فشل الاستعلام من Firestore (HTTP ${res.status}).`
      );
    }
    const payload = (await res.json()) as FirestoreRestDocument;
    return decodeFirestoreDocument<T>(payload);
  }

  private async listCollection<T>(
    collectionName: string,
    maxDocs = 300,
    idToken?: string
  ): Promise<T[]> {
    const url = `${this.baseDocumentsUrl}:runQuery`;
    const out: T[] = [];
    let lastDocName = '';

    while (out.length < maxDocs) {
      const pageSize = Math.min(500, maxDocs - out.length);
      const structuredQuery: Record<string, unknown> = {
        from: [{ collectionId: collectionName }],
        orderBy: [{ field: { fieldPath: '__name__' }, direction: 'ASCENDING' }],
        limit: pageSize,
      };
      if (lastDocName) {
        structuredQuery.startAt = {
          values: [{ referenceValue: lastDocName }],
          before: false,
        };
      }

      let res: Response;
      try {
        res = await this.fetchImpl(url, {
          method: 'POST',
          headers: this.buildHeaders(idToken),
          body: JSON.stringify({ structuredQuery }),
        });
      } catch (err) {
        throw new AppError(
          503,
          'FIRESTORE_UNAVAILABLE',
          'تعذر الاتصال بقاعدة البيانات Firestore.',
          { detail: err instanceof Error ? err.message : String(err) }
        );
      }

      if (res.status === 401 || res.status === 403) {
        throw new AppError(
          403,
          'FIRESTORE_PERMISSION_DENIED',
          'صلاحية قراءة البيانات من Firestore غير كافية.'
        );
      }
      if (!res.ok) {
        throw new AppError(
          503,
          'FIRESTORE_UNAVAILABLE',
          `فشل قراءة المجموعة ${collectionName} من Firestore (HTTP ${res.status}).`
        );
      }

      const rows = (await res.json()) as Array<{ document?: FirestoreRestDocument }>;
      let fetchedCount = 0;
      let pageLastDocName = '';
      for (const row of rows || []) {
        if (row.document) {
          fetchedCount += 1;
          if (typeof row.document.name === 'string' && row.document.name) {
            pageLastDocName = row.document.name;
          }
          const decoded = decodeFirestoreDocument<T>(row.document);
          if (decoded) out.push(decoded);
        }
      }
      if (fetchedCount < pageSize || !pageLastDocName || pageLastDocName === lastDocName) {
        break;
      }
      lastDocName = pageLastDocName;
    }

    return out;
  }

  private async runSingleFieldQuery<T>(
    collectionId: string,
    fieldPath: string,
    op: 'EQUAL' | 'ARRAY_CONTAINS',
    stringValue: string,
    limitCount = 100,
    idToken?: string
  ): Promise<T[]> {
    const url = `${this.baseDocumentsUrl}:runQuery`;
    let res: Response;
    try {
      res = await this.fetchImpl(url, {
        method: 'POST',
        headers: this.buildHeaders(idToken),
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId }],
            where: {
              fieldFilter: {
                field: { fieldPath },
                op,
                value: { stringValue },
              },
            },
            limit: limitCount,
          },
        }),
      });
    } catch (err) {
      throw new AppError(
        503,
        'FIRESTORE_UNAVAILABLE',
        'تعذر تنفيذ الاستعلام عبر Firestore.',
        { detail: err instanceof Error ? err.message : String(err) }
      );
    }

    if (res.status === 401 || res.status === 403) {
      throw new AppError(
        403,
        'FIRESTORE_PERMISSION_DENIED',
        'صلاحية تنفيذ الاستعلام في Firestore مرفوضة.'
      );
    }
    if (!res.ok) {
      throw new AppError(
        503,
        'FIRESTORE_UNAVAILABLE',
        `فشل استعلام ${collectionId} في Firestore (HTTP ${res.status}).`
      );
    }

    const rows = (await res.json()) as Array<{ document?: FirestoreRestDocument }>;
    const out: T[] = [];
    for (const row of rows || []) {
      if (row.document) {
        const decoded = decodeFirestoreDocument<T>(row.document);
        if (decoded) out.push(decoded);
      }
    }
    return out;
  }

  async getUserAccount(uid: string, idToken?: string): Promise<UserAccount | null> {
    return this.getDocument<UserAccount>('users', uid, idToken, { allowForbiddenAsNull: false });
  }

  async isAdminDoc(uid: string, idToken?: string): Promise<boolean> {
    if (!uid || !idToken) return false;
    const doc = await this.getDocument<{ uid?: string }>('admins', uid, idToken, {
      allowForbiddenAsNull: true,
    });
    return Boolean(doc);
  }

  async getPhotographerProfile(
    uid: string,
    idToken?: string
  ): Promise<PhotographerProfile | null> {
    return this.getDocument<PhotographerProfile>('photographers', uid, idToken);
  }

  async listPhotographerProfiles(
    limitCount = 500,
    idToken?: string
  ): Promise<PhotographerProfile[]> {
    return this.listCollection<PhotographerProfile>('photographers', limitCount, idToken);
  }

  async getBooking(bookingId: string, idToken: string): Promise<BookingRequest | null> {
    return this.getDocument<BookingRequest>('bookings', bookingId, idToken);
  }

  async listBookingsForParticipantAndPhotographer(params: {
    viewerUid: string;
    isAdmin?: boolean;
    photographerId: string;
    idToken?: string;
  }): Promise<BookingRequest[]> {
    if (!params.idToken) return [];
    if (params.isAdmin || params.viewerUid === params.photographerId) {
      return this.runSingleFieldQuery<BookingRequest>(
        'bookings',
        'photographerId',
        'EQUAL',
        params.photographerId,
        150,
        params.idToken
      );
    }
    const mine = await this.runSingleFieldQuery<BookingRequest>(
      'bookings',
      'clientId',
      'EQUAL',
      params.viewerUid,
      100,
      params.idToken
    );
    return mine.filter((b) => b.photographerId === params.photographerId);
  }

  async findPromoByCode(code: string, idToken: string): Promise<PromoCode | null> {
    const normalized = code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (!normalized) return null;
    const matches = await this.runSingleFieldQuery<PromoCode>(
      'promo_codes',
      'code',
      'EQUAL',
      normalized,
      5,
      idToken
    );
    return matches[0] || null;
  }

  async listReviewsForPhotographer(
    photographerId: string,
    idToken?: string
  ): Promise<Review[]> {
    return this.runSingleFieldQuery<Review>(
      'reviews',
      'photographerId',
      'EQUAL',
      photographerId,
      200,
      idToken
    );
  }

  async findMediaAssetByPublicIdOrUrl(params: {
    publicId: string;
    secureUrl?: string;
    ownerUid: string;
    idToken?: string;
  }): Promise<MediaAsset | null> {
    if (!params.idToken) return null;
    const byPublicId = await this.runSingleFieldQuery<MediaAsset>(
      'media_assets',
      'publicId',
      'EQUAL',
      params.publicId,
      10,
      params.idToken
    ).catch(() => []);
    if (byPublicId.length > 0) return byPublicId[0];

    const byOwner = await this.runSingleFieldQuery<MediaAsset>(
      'media_assets',
      'ownerUid',
      'EQUAL',
      params.ownerUid,
      200,
      params.idToken
    ).catch(() => []);
    return (
      byOwner.find(
        (m) =>
          m.publicId === params.publicId ||
          (params.secureUrl && m.secureUrl === params.secureUrl)
      ) || null
    );
  }

  async findActiveMediaReferences(params: {
    publicId: string;
    secureUrl?: string;
    ownerUid: string;
    ignoreCollection?: string;
    ignoreRecordId?: string;
    idToken?: string;
  }): Promise<ActiveMediaReference[]> {
    const refs: ActiveMediaReference[] = [];
    const seen = new Set<string>();
    const addRef = (col: string, id: string | undefined) => {
      if (!id || docMatchesIgnore(col, id, params.ignoreCollection, params.ignoreRecordId)) {
        return;
      }
      const key = `${col}:${id}`;
      if (!seen.has(key)) {
        seen.add(key);
        refs.push({ collection: col, id });
      }
    };

    const [
      ownerPosts,
      urlPosts,
      ownerPortfolio,
      urlPortfolio,
      ownerVideos,
      urlVideos,
      posterVideos,
      userDoc,
      photogDoc,
      ownerMediaAssets,
    ] = await Promise.all([
      this.runSingleFieldQuery<{
        id?: string;
        __docId?: string;
        mediaUrls?: string[];
      }>('posts', 'photographerId', 'EQUAL', params.ownerUid, 200, params.idToken),
      params.secureUrl
        ? this.runSingleFieldQuery<{ id?: string; __docId?: string; mediaUrls?: string[] }>(
            'posts',
            'mediaUrls',
            'ARRAY_CONTAINS',
            params.secureUrl,
            50,
            params.idToken
          )
        : Promise.resolve([]),
      this.runSingleFieldQuery<{
        id?: string;
        __docId?: string;
        imageUrl?: string;
      }>('portfolio_items', 'photographerId', 'EQUAL', params.ownerUid, 200, params.idToken),
      params.secureUrl
        ? this.runSingleFieldQuery<{ id?: string; __docId?: string; imageUrl?: string }>(
            'portfolio_items',
            'imageUrl',
            'EQUAL',
            params.secureUrl,
            50,
            params.idToken
          )
        : Promise.resolve([]),
      this.runSingleFieldQuery<{
        id?: string;
        __docId?: string;
        videoUrl?: string;
        posterUrl?: string;
      }>('videos', 'photographerId', 'EQUAL', params.ownerUid, 200, params.idToken),
      params.secureUrl
        ? this.runSingleFieldQuery<{
            id?: string;
            __docId?: string;
            videoUrl?: string;
            posterUrl?: string;
          }>('videos', 'videoUrl', 'EQUAL', params.secureUrl, 50, params.idToken)
        : Promise.resolve([]),
      params.secureUrl
        ? this.runSingleFieldQuery<{
            id?: string;
            __docId?: string;
            videoUrl?: string;
            posterUrl?: string;
          }>('videos', 'posterUrl', 'EQUAL', params.secureUrl, 50, params.idToken)
        : Promise.resolve([]),
      params.idToken
        ? this.getDocument<UserAccount>('users', params.ownerUid, params.idToken, {
            allowForbiddenAsNull: true,
          })
        : Promise.resolve(null),
      this.getDocument<PhotographerProfile>('photographers', params.ownerUid, params.idToken, {
        allowForbiddenAsNull: true,
      }),
      params.idToken
        ? this.runSingleFieldQuery<MediaAsset>(
            'media_assets',
            'ownerUid',
            'EQUAL',
            params.ownerUid,
            200,
            params.idToken
          ).catch(() => [])
        : Promise.resolve([] as MediaAsset[]),
    ]);

    for (const p of [...ownerPosts, ...urlPosts]) {
      const pid = p.id || p.__docId;
      if (
        Array.isArray(p.mediaUrls) &&
        p.mediaUrls.some((u) => urlMatchesMedia(u, params.publicId, params.secureUrl))
      ) {
        addRef('posts', pid);
      }
    }

    for (const item of [...ownerPortfolio, ...urlPortfolio]) {
      const itemId = item.id || item.__docId;
      if (urlMatchesMedia(item.imageUrl, params.publicId, params.secureUrl)) {
        addRef('portfolio_items', itemId);
      }
    }

    for (const v of [...ownerVideos, ...urlVideos, ...posterVideos]) {
      const vid = v.id || v.__docId;
      if (
        urlMatchesMedia(v.videoUrl, params.publicId, params.secureUrl) ||
        urlMatchesMedia(v.posterUrl, params.publicId, params.secureUrl)
      ) {
        addRef('videos', vid);
      }
    }

    if (
      userDoc &&
      (urlMatchesMedia(userDoc.avatarUrl, params.publicId, params.secureUrl) ||
        urlMatchesMedia(userDoc.coverUrl, params.publicId, params.secureUrl))
    ) {
      addRef('users', params.ownerUid);
    }

    if (
      photogDoc &&
      (urlMatchesMedia(photogDoc.avatarUrl, params.publicId, params.secureUrl) ||
        urlMatchesMedia(photogDoc.coverUrl, params.publicId, params.secureUrl))
    ) {
      addRef('photographers', params.ownerUid);
    }

    // Protect private chat attachments linked in media_assets (conversations/messages cannot be listed cross-user)
    for (const asset of ownerMediaAssets) {
      const matchesAsset =
        asset.publicId === params.publicId ||
        (params.secureUrl && asset.secureUrl === params.secureUrl);
      if (
        matchesAsset &&
        asset.status === 'linked' &&
        asset.linkedCollection === 'messages' &&
        asset.linkedRecordId &&
        !docMatchesIgnore('messages', asset.linkedRecordId, params.ignoreCollection, params.ignoreRecordId)
      ) {
        addRef('messages', asset.linkedRecordId);
      }
    }

    return refs;
  }
}

export function createFirestoreRestDataProvider(config: ServerConfig): FirestoreDataProvider {
  return new FirestoreRestDataProvider({
    projectId: config.firebaseProjectId,
    databaseId: config.firestoreDatabaseId,
  });
}
