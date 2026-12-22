import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import { onSchedule } from 'firebase-functions/v2/scheduler';

const DATABASE_ID = 'ai-studio-d94d6d3e-6f7c-41cd-bc73-e23034d18e14';
const BOOTSTRAP_ADMIN_EMAIL = 'bodamohamed90301503@gmail.com';

const adminApp = getApps().length ? getApp() : initializeApp();
const db = getFirestore(adminApp, DATABASE_ID);

async function isTrustedAdmin(uid: string, email?: string, emailVerified?: boolean): Promise<boolean> {
  if (email && email.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL && emailVerified) {
    return true;
  }
  const adminDoc = await db.collection('admins').doc(uid).get();
  return adminDoc.exists;
}

/**
 * Authoritatively recalculates photographer aggregate rating when reviews or profile_ratings change.
 */
async function syncPhotographerRating(photographerId: string): Promise<void> {
  if (!photographerId) return;
  const [reviewsSnap, profileRatingsSnap] = await Promise.all([
    db.collection('reviews').where('photographerId', '==', photographerId).get(),
    db.collection('profile_ratings').where('photographerId', '==', photographerId).get(),
  ]);

  let totalScore = 0;
  let totalCount = 0;

  reviewsSnap.forEach((d) => {
    const r = Number(d.data()?.rating);
    if (Number.isFinite(r) && r >= 1 && r <= 5) {
      totalScore += r;
      totalCount += 1;
    }
  });

  profileRatingsSnap.forEach((d) => {
    const r = Number(d.data()?.rating);
    if (Number.isFinite(r) && r >= 1 && r <= 5) {
      totalScore += r;
      totalCount += 1;
    }
  });

  const avg = totalCount > 0 ? Number((totalScore / totalCount).toFixed(2)) : 0;
  await db
    .collection('photographers')
    .doc(photographerId)
    .set(
      {
        rating: avg,
        reviewsCount: reviewsSnap.size,
        profileRatingsCount: profileRatingsSnap.size,
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
}

export const onReviewWritten = onDocumentWritten(
  { document: 'reviews/{reviewId}', database: DATABASE_ID },
  async (event) => {
    const afterData = event.data?.after.data();
    const beforeData = event.data?.before.data();
    const photographerId = afterData?.photographerId || beforeData?.photographerId;
    if (typeof photographerId === 'string' && photographerId) {
      await syncPhotographerRating(photographerId);
    }
  }
);

export const onProfileRatingWritten = onDocumentWritten(
  { document: 'profile_ratings/{ratingId}', database: DATABASE_ID },
  async (event) => {
    const afterData = event.data?.after.data();
    const beforeData = event.data?.before.data();
    const photographerId = afterData?.photographerId || beforeData?.photographerId;
    if (typeof photographerId === 'string' && photographerId) {
      await syncPhotographerRating(photographerId);
    }
  }
);

/**
 * Keeps photographer postsCount authoritative on server create/delete.
 */
export const onPostWritten = onDocumentWritten(
  { document: 'posts/{postId}', database: DATABASE_ID },
  async (event) => {
    const beforeExists = Boolean(event.data?.before.exists);
    const afterExists = Boolean(event.data?.after.exists);
    if (beforeExists === afterExists) return;

    const photographerId =
      event.data?.after.data()?.photographerId || event.data?.before.data()?.photographerId;
    if (typeof photographerId !== 'string' || !photographerId) return;

    const delta = afterExists ? 1 : -1;
    const photogRef = db.collection('photographers').doc(photographerId);
    const snap = await photogRef.get();
    if (!snap.exists) return;

    const current = Number(snap.data()?.postsCount || 0);
    await photogRef.update({
      postsCount: Math.max(0, current + delta),
      updatedAt: new Date().toISOString(),
    });
  }
);

/**
 * Trusted Admin callable to assign or revoke a photographer subscription package server-side.
 */
export const adminAssignSubscriptionPackage = onCall(async (request) => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Authentication required.');
  }
  const authorized = await isTrustedAdmin(
    request.auth.uid,
    request.auth.token.email,
    request.auth.token.email_verified
  );
  if (!authorized) {
    throw new HttpsError('permission-denied', 'Administrator privilege required.');
  }

  const photographerId = String(request.data?.photographerId || '').trim();
  const packageId = String(request.data?.packageId || '').trim();
  const durationDays = Math.max(1, Math.min(3650, Number(request.data?.durationDays || 30)));
  if (!photographerId || !packageId) {
    throw new HttpsError('invalid-argument', 'photographerId and packageId are required.');
  }

  const [pkgSnap, photogSnap] = await Promise.all([
    db.collection('packages').doc(packageId).get(),
    db.collection('photographers').doc(photographerId).get(),
  ]);
  if (!pkgSnap.exists || !photogSnap.exists) {
    throw new HttpsError('not-found', 'Package or photographer not found.');
  }

  const now = new Date().toISOString();
  const endsAt =
    packageId === 'pkg_free'
      ? ''
      : new Date(Date.now() + durationDays * 86400 * 1000).toISOString();

  await photogSnap.ref.update({
    currentPackageId: packageId,
    activeBatchId: '',
    subscriptionEndsAt: endsAt,
    updatedAt: now,
  });

  await db.collection('audit_logs').add({
    id: `log_${Date.now()}`,
    adminUid: request.auth.uid,
    adminEmail: request.auth.token.email || '',
    action: 'CF_ASSIGN_PACKAGE',
    targetType: 'photographer',
    targetId: photographerId,
    summary: `Assigned package ${packageId} (${durationDays}d) via Cloud Function`,
    createdAt: now,
  });

  return { ok: true, photographerId, packageId, subscriptionEndsAt: endsAt };
});

/**
 * Hourly scheduled cleanup marking expired subscriptions and resetting expired photographers to pkg_free.
 */
export const expireEndedSubscriptions = onSchedule('every 60 minutes', async () => {
  const nowIso = new Date().toISOString();
  const expiredSubs = await db
    .collection('subscriptions')
    .where('status', '==', 'active')
    .where('benefitEndsAt', '<', nowIso)
    .limit(200)
    .get();

  if (expiredSubs.empty) return;

  const settingsSnap = await db.collection('platform_settings').doc('global').get();
  const fallbackPackageId = String(settingsSnap.data()?.fallbackPackageId || 'pkg_free');

  const batch = db.batch();
  for (const subDoc of expiredSubs.docs) {
    batch.update(subDoc.ref, { status: 'expired' });
    const photogId = String(subDoc.data()?.photographerId || '');
    if (photogId) {
      batch.update(db.collection('photographers').doc(photogId), {
        currentPackageId: fallbackPackageId,
        activeBatchId: '',
        subscriptionEndsAt: '',
        isFeatured: false,
        updatedAt: nowIso,
      });
    }
  }
  await batch.commit();
  void FieldValue;
});
