import fs from 'node:fs';
import { after, before, beforeEach, describe, it } from 'node:test';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  runTransaction,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';

const PROJECT_ID = 'advance-ensign-w6tp2';
const NOW = '2026-12-13T10:00:00.000Z';
const ADMIN_EMAIL = 'bodamohamed90301503@gmail.com';

function parseEmulatorHost() {
  const raw = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';
  const lastColon = raw.lastIndexOf(':');
  if (lastColon <= 0) {
    return { host: '127.0.0.1', port: 8080 };
  }
  return {
    host: raw.slice(0, lastColon),
    port: Number(raw.slice(lastColon + 1)) || 8080,
  };
}

function makePhotographerDoc(uid: string, overrides: Record<string, unknown> = {}) {
  return {
    uid,
    displayName: 'Studio Creator',
    city: 'القاهرة',
    specialties: ['زفاف وخطوبة'],
    currentPackageId: 'pkg_free',
    activeBatchId: '',
    subscriptionEndsAt: '',
    rating: 0,
    reviewsCount: 0,
    profileRatingsCount: 0,
    followersCount: 0,
    completedBookingsCount: 0,
    galleryCount: 0,
    videosCount: 0,
    postsCount: 0,
    storageUsedMb: 0,
    busyDates: [],
    isActive: true,
    isFeatured: false,
    featuredTierSlot: '',
    visibility: 'PUBLIC',
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function makePostDoc(id: string, photographerId: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    photographerId,
    photographerName: 'Studio Creator',
    caption: 'Golden hour shoot',
    mediaUrls: ['https://res.cloudinary.com/tzj9bpva/image/upload/v1/linsora/users/p1/post/m1.jpg'],
    likesCount: 0,
    commentsCount: 0,
    sharesCount: 0,
    visibility: 'PUBLIC',
    isHidden: false,
    createdAt: NOW,
    ...overrides,
  };
}

function makeVideoDoc(id: string, photographerId: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    photographerId,
    photographerName: 'Studio Creator',
    title: 'Behind the scenes reel',
    videoUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    likesCount: 0,
    sharesCount: 0,
    isPublicInFeed: true,
    visibility: 'PUBLIC',
    isHidden: false,
    createdAt: NOW,
    ...overrides,
  };
}

function makeMediaAssetDoc(
  id: string,
  ownerUid: string,
  purpose: string,
  visibility: 'PUBLIC' | 'UNLISTED' | 'PRIVATE',
  overrides: Record<string, unknown> = {}
) {
  return {
    id,
    ownerUid,
    provider: 'cloudinary',
    secureUrl: `https://res.cloudinary.com/tzj9bpva/image/upload/v1/linsora/users/${ownerUid}/${purpose}/${id}.jpg`,
    publicId: `linsora/users/${ownerUid}/${purpose}/${id}`,
    resourceType: 'image',
    mimeType: 'image/jpeg',
    bytes: 204800,
    sizeMb: 0.2,
    visibility,
    purpose,
    status: 'uploaded',
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

describe('LINSORA Firestore Security Rules (Emulator Suite)', () => {
  let testEnv: RulesTestEnvironment;

  before(async () => {
    const { host, port } = parseEmulatorHost();
    const rules = fs.readFileSync('firestore.rules', 'utf8');
    testEnv = await initializeTestEnvironment({
      projectId: PROJECT_ID,
      firestore: {
        rules,
        host,
        port,
      },
    });
  });

  beforeEach(async () => {
    await testEnv.clearFirestore();
  });

  after(async () => {
    if (testEnv) {
      await testEnv.cleanup();
    }
  });

  const anonDb = () => testEnv.unauthenticatedContext().firestore();
  const userDb = (uid: string) => testEnv.authenticatedContext(uid).firestore();
  const bootstrapAdminDb = (uid = 'admin_bootstrap') =>
    testEnv
      .authenticatedContext(uid, {
        email: ADMIN_EMAIL,
        email_verified: true,
      })
      .firestore();

  describe('1. Users, Admins & Photographer Private Isolation', () => {
    it('enforces strict owner/admin isolation on users, admins, and photographer_private', async () => {
      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(doc(db, 'admins', 'admin_sub'), {
          uid: 'admin_sub',
          email: 'mod@linsora.app',
          name: 'Moderator',
          permissions: ['manage_users'],
          createdAt: NOW,
        });
        await setDoc(doc(db, 'users', 'user_a'), {
          uid: 'user_a',
          email: 'a@example.com',
          fullName: 'User Alpha',
          role: 'client',
          status: 'active',
          termsAccepted: true,
          onboardingCompleted: true,
          createdAt: NOW,
          updatedAt: NOW,
        });
        await setDoc(doc(db, 'photographer_private', 'photog_1'), {
          uid: 'photog_1',
          privatePhone: '+201001112233',
          updatedAt: NOW,
        });
      });

      // Unauthenticated cannot read private collections
      await assertFails(getDoc(doc(anonDb(), 'users', 'user_a')));
      await assertFails(getDocs(collection(anonDb(), 'users')));
      await assertFails(getDoc(doc(anonDb(), 'admins', 'admin_sub')));
      await assertFails(getDoc(doc(anonDb(), 'photographer_private', 'photog_1')));

      // Owner can read and update allowed user profile fields, but cannot escalate status or role after onboarding
      await assertSucceeds(getDoc(doc(userDb('user_a'), 'users', 'user_a')));
      await assertSucceeds(
        updateDoc(doc(userDb('user_a'), 'users', 'user_a'), {
          fullName: 'User Alpha Updated',
          updatedAt: '2026-12-13T11:00:00.000Z',
        })
      );
      await assertFails(
        updateDoc(doc(userDb('user_a'), 'users', 'user_a'), {
          status: 'suspended',
          updatedAt: '2026-12-13T11:05:00.000Z',
        })
      );
      await assertFails(
        updateDoc(doc(userDb('user_a'), 'users', 'user_a'), {
          role: 'photographer',
          updatedAt: '2026-12-13T11:05:00.000Z',
        })
      );

      // Stranger cannot read or write another user's account or private doc
      await assertFails(getDoc(doc(userDb('user_b'), 'users', 'user_a')));
      await assertFails(getDoc(doc(userDb('user_b'), 'photographer_private', 'photog_1')));
      await assertFails(getDoc(doc(userDb('user_b'), 'admins', 'admin_sub')));
      await assertFails(
        setDoc(doc(userDb('user_b'), 'admins', 'user_b'), {
          uid: 'user_b',
          email: 'evil@example.com',
          name: 'Attacker',
          permissions: ['all'],
          createdAt: NOW,
        })
      );

      // Admin sub-doc and bootstrap admin can read users & photographer_private, cannot delete self
      await assertSucceeds(getDoc(doc(userDb('admin_sub'), 'users', 'user_a')));
      await assertSucceeds(getDoc(doc(bootstrapAdminDb(), 'photographer_private', 'photog_1')));
      await assertFails(deleteDoc(doc(userDb('admin_sub'), 'admins', 'admin_sub')));
    });
  });

  describe('2. Photographers, Packages, Batches & Subscriptions', () => {
    it('prevents self-featuring, forged ratings, or unpaid paid-package activation', async () => {
      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(doc(db, 'packages', 'pkg_gold'), {
          id: 'pkg_gold',
          nameAr: 'ذهبي',
          nameEn: 'Gold',
          price: 999,
          currency: 'EGP',
          durationDays: 30,
          isActive: true,
          showOnHome: true,
          homeOrder: 1,
          features: {},
          limits: {},
        });
        await setDoc(doc(db, 'batches', 'batch_free'), {
          id: 'batch_free',
          packageId: 'pkg_free',
          titleAr: 'مجاني',
          titleEn: 'Free',
          registrationOpensAt: NOW,
          registrationClosesAt: '2027-01-01T00:00:00.000Z',
          benefitStartsAt: NOW,
          benefitEndsAt: '2027-02-01T00:00:00.000Z',
          priceSnapshot: 0,
          currencySnapshot: 'EGP',
          featuresSnapshot: {},
          limitsSnapshot: {},
          maxSubscribers: 100,
          subscribersCount: 0,
          status: 'open',
        });
      });

      const photogDb = userDb('photog_1');
      const clientDb = userDb('client_1');

      // Creating photographer with paid package or spoofed counters/featured fails
      await assertFails(
        setDoc(
          doc(photogDb, 'photographers', 'photog_1'),
          makePhotographerDoc('photog_1', { currentPackageId: 'pkg_gold' })
        )
      );
      await assertFails(
        setDoc(
          doc(photogDb, 'photographers', 'photog_1'),
          makePhotographerDoc('photog_1', { isFeatured: true, rating: 5, followersCount: 999 })
        )
      );

      // Valid free photographer creation succeeds
      await assertSucceeds(
        setDoc(doc(photogDb, 'photographers', 'photog_1'), makePhotographerDoc('photog_1'))
      );

      // Owner cannot self-promote isFeatured or alter completedBookingsCount arbitrarily
      await assertFails(
        updateDoc(doc(photogDb, 'photographers', 'photog_1'), {
          isFeatured: true,
          updatedAt: '2026-12-13T11:00:00.000Z',
        })
      );
      await assertFails(
        updateDoc(doc(photogDb, 'photographers', 'photog_1'), {
          completedBookingsCount: 25,
          updatedAt: '2026-12-13T11:00:00.000Z',
        })
      );

      // Stranger cannot increment completedBookingsCount at all
      await assertFails(
        updateDoc(doc(userDb('stranger_1'), 'photographers', 'photog_1'), {
          completedBookingsCount: 1,
          updatedAt: '2026-12-13T11:00:00.000Z',
        })
      );

      // Owner cannot increment completedBookingsCount directly without a matching accepted->completed booking transition
      await assertFails(
        updateDoc(doc(photogDb, 'photographers', 'photog_1'), {
          completedBookingsCount: 1,
          updatedAt: '2026-12-13T11:05:00.000Z',
        })
      );

      // Seed an accepted booking and verify atomic completion + completedBookingsCount +1 succeeds
      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'bookings', 'bk_accept_1'), {
          id: 'bk_accept_1',
          clientId: 'client_1',
          clientName: 'Client One',
          photographerId: 'photog_1',
          photographerName: 'Studio Creator',
          serviceType: 'Wedding',
          eventDate: '2027-02-14',
          location: 'القاهرة',
          status: 'accepted',
          createdAt: NOW,
          updatedAt: NOW,
        });
      });

      await assertSucceeds(
        runTransaction(photogDb, async (tx) => {
          tx.update(doc(photogDb, 'bookings', 'bk_accept_1'), {
            status: 'completed',
            updatedAt: '2026-12-13T11:05:30.000Z',
          });
          tx.update(doc(photogDb, 'photographers', 'photog_1'), {
            completedBookingsCount: 1,
            busyDates: [],
            lastCompletedBookingId: 'bk_accept_1',
            updatedAt: '2026-12-13T11:05:30.000Z',
          });
        })
      );

      // Non-owner busyDates tampering without an atomic booking create/cancel -> DENIED
      await assertFails(
        updateDoc(doc(clientDb, 'photographers', 'photog_1'), {
          busyDates: ['2027-01-10'],
          updatedAt: '2026-12-13T11:06:00.000Z',
        })
      );
      await assertFails(
        updateDoc(doc(clientDb, 'photographers', 'photog_1'), {
          busyDates: ['2027-01-10', '2027-01-11', '2027-01-12', '2027-01-13'],
          updatedAt: '2026-12-13T11:07:00.000Z',
        })
      );

      // Atomic booking create + client busyDates +1 -> ALLOWED
      await assertSucceeds(
        runTransaction(clientDb, async (tx) => {
          tx.set(doc(clientDb, 'bookings', 'bk_busy_1'), {
            id: 'bk_busy_1',
            clientId: 'client_1',
            clientName: 'Client One',
            photographerId: 'photog_1',
            photographerName: 'Studio Creator',
            serviceType: 'Portrait',
            eventDate: '2027-01-10',
            location: 'القاهرة',
            status: 'pending',
            createdAt: '2026-12-13T11:06:30.000Z',
            updatedAt: '2026-12-13T11:06:30.000Z',
          });
          tx.update(doc(clientDb, 'photographers', 'photog_1'), {
            busyDates: ['2027-01-10'],
            lastBusyBookingId: 'bk_busy_1',
            updatedAt: '2026-12-13T11:06:30.000Z',
          });
        })
      );

      // Batch subscribersCount cannot be bumped standalone without matching subscription creation
      await assertFails(
        updateDoc(doc(photogDb, 'batches', 'batch_free'), {
          subscribersCount: 1,
          updatedAt: '2026-12-13T11:08:00.000Z',
        })
      );

      // Atomic free subscription + batch subscribersCount +1 -> ALLOWED; paid spoof -> DENIED
      await assertSucceeds(
        runTransaction(photogDb, async (tx) => {
          tx.set(doc(photogDb, 'subscriptions', 'sub_free_1'), {
            id: 'sub_free_1',
            photographerId: 'photog_1',
            batchId: 'batch_free',
            packageId: 'pkg_free',
            pricePaid: 0,
            currency: 'EGP',
            paymentMode: 'direct',
            status: 'active',
            joinedAt: NOW,
          });
          tx.update(doc(photogDb, 'batches', 'batch_free'), {
            subscribersCount: 1,
            lastSubscriptionId: 'sub_free_1',
            updatedAt: '2026-12-13T11:08:30.000Z',
          });
        })
      );
      await assertFails(
        setDoc(doc(photogDb, 'subscriptions', 'sub_paid_spoof'), {
          id: 'sub_paid_spoof',
          photographerId: 'photog_1',
          batchId: 'batch_free',
          packageId: 'pkg_gold',
          pricePaid: 500,
          currency: 'EGP',
          paymentMode: 'direct',
          status: 'active',
          joinedAt: NOW,
        })
      );
    });
  });

  describe('3. Atomic Hardened Counters (Followers, Likes, Shares)', () => {
    beforeEach(async () => {
      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(doc(db, 'photographers', 'photog_1'), makePhotographerDoc('photog_1'));
        await setDoc(doc(db, 'posts', 'post_1'), makePostDoc('post_1', 'photog_1'));
        await setDoc(doc(db, 'videos', 'vid_1'), makeVideoDoc('vid_1', 'photog_1'));
      });
    });

    it('blocks fake followersCount / likesCount increments without matching subcollection proof and permits atomic transactions', async () => {
      const fanDb = userDb('fan_1');

      // Standalone +1 or +100 follower count tampering without followers/{uid} doc -> DENIED
      await assertFails(
        updateDoc(doc(fanDb, 'photographers', 'photog_1'), {
          followersCount: 1,
          updatedAt: '2026-12-13T11:00:00.000Z',
        })
      );
      await assertFails(
        updateDoc(doc(fanDb, 'photographers', 'photog_1'), {
          followersCount: 100,
          updatedAt: '2026-12-13T11:00:00.000Z',
        })
      );

      // Even with a batch, jumping followersCount by +2 is DENIED
      const badBatch = writeBatch(fanDb);
      badBatch.set(doc(fanDb, 'photographers', 'photog_1', 'followers', 'fan_1'), {
        uid: 'fan_1',
        createdAt: NOW,
      });
      badBatch.update(doc(fanDb, 'photographers', 'photog_1'), {
        followersCount: 2,
        updatedAt: '2026-12-13T11:00:00.000Z',
      });
      await assertFails(badBatch.commit());

      // Orphan follower doc create WITHOUT incrementing followersCount -> DENIED
      await assertFails(
        setDoc(doc(fanDb, 'photographers', 'photog_1', 'followers', 'fan_1'), {
          uid: 'fan_1',
          createdAt: NOW,
        })
      );

      // Atomic transaction creating followers/{uid} + +1 followersCount -> ALLOWED
      await assertSucceeds(
        runTransaction(fanDb, async (tx) => {
          tx.set(doc(fanDb, 'photographers', 'photog_1', 'followers', 'fan_1'), {
            uid: 'fan_1',
            createdAt: NOW,
          });
          tx.update(doc(fanDb, 'photographers', 'photog_1'), {
            followersCount: 1,
            updatedAt: '2026-12-13T11:01:00.000Z',
          });
        })
      );

      // Second follow attempt while already followed -> DENIED
      await assertFails(
        updateDoc(doc(fanDb, 'photographers', 'photog_1'), {
          followersCount: 2,
          updatedAt: '2026-12-13T11:02:00.000Z',
        })
      );

      // Orphan follower delete WITHOUT decrementing followersCount -> DENIED
      await assertFails(
        deleteDoc(doc(fanDb, 'photographers', 'photog_1', 'followers', 'fan_1'))
      );

      // Atomic unfollow -> ALLOWED
      await assertSucceeds(
        runTransaction(fanDb, async (tx) => {
          tx.delete(doc(fanDb, 'photographers', 'photog_1', 'followers', 'fan_1'));
          tx.update(doc(fanDb, 'photographers', 'photog_1'), {
            followersCount: 0,
            updatedAt: '2026-12-13T11:03:00.000Z',
          });
        })
      );

      // Post & Video likes: unlinked increment DENIED, orphan like DENIED, atomic like ALLOWED, orphan unlike DENIED
      await assertFails(
        updateDoc(doc(fanDb, 'posts', 'post_1'), {
          likesCount: 1,
          updatedAt: '2026-12-13T11:04:00.000Z',
        })
      );
      await assertFails(
        setDoc(doc(fanDb, 'posts', 'post_1', 'likes', 'fan_1'), {
          uid: 'fan_1',
          createdAt: NOW,
        })
      );
      await assertSucceeds(
        runTransaction(fanDb, async (tx) => {
          tx.set(doc(fanDb, 'posts', 'post_1', 'likes', 'fan_1'), {
            uid: 'fan_1',
            createdAt: NOW,
          });
          tx.update(doc(fanDb, 'posts', 'post_1'), {
            likesCount: 1,
            updatedAt: '2026-12-13T11:05:00.000Z',
          });
        })
      );
      await assertFails(
        deleteDoc(doc(fanDb, 'posts', 'post_1', 'likes', 'fan_1'))
      );

      await assertFails(
        updateDoc(doc(fanDb, 'videos', 'vid_1'), {
          likesCount: 1,
        })
      );
      await assertFails(
        setDoc(doc(fanDb, 'videos', 'vid_1', 'likes', 'fan_1'), {
          uid: 'fan_1',
          createdAt: NOW,
        })
      );
      await assertSucceeds(
        runTransaction(fanDb, async (tx) => {
          tx.set(doc(fanDb, 'videos', 'vid_1', 'likes', 'fan_1'), {
            uid: 'fan_1',
            createdAt: NOW,
          });
          tx.update(doc(fanDb, 'videos', 'vid_1'), {
            likesCount: 1,
          });
        })
      );
      await assertFails(
        deleteDoc(doc(fanDb, 'videos', 'vid_1', 'likes', 'fan_1'))
      );
    });
  });

  describe('4. Ratings & Verified Booking Reviews Hardening', () => {
    beforeEach(async () => {
      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(doc(db, 'photographers', 'photog_1'), makePhotographerDoc('photog_1'));
        await setDoc(doc(db, 'bookings', 'bk_completed'), {
          id: 'bk_completed',
          clientId: 'client_1',
          clientName: 'Client One',
          photographerId: 'photog_1',
          photographerName: 'Studio Creator',
          serviceType: 'Wedding',
          eventDate: '2026-12-20',
          location: 'القاهرة',
          status: 'completed',
          createdAt: NOW,
          updatedAt: NOW,
        });
        await setDoc(doc(db, 'bookings', 'bk_pending'), {
          id: 'bk_pending',
          clientId: 'client_1',
          clientName: 'Client One',
          photographerId: 'photog_1',
          photographerName: 'Studio Creator',
          serviceType: 'Portrait',
          eventDate: '2026-12-22',
          location: 'الجيزة',
          status: 'pending',
          createdAt: NOW,
          updatedAt: NOW,
        });
      });
    });

    it('enforces self-rating prevention, atomic profile_ratings link, and single deterministic review per completed booking', async () => {
      const clientDb = userDb('client_1');
      const photogDb = userDb('photog_1');

      // Photographer cannot self-rate profile or spoof own rating
      await assertFails(
        setDoc(doc(photogDb, 'profile_ratings', 'photog_1__photog_1'), {
          id: 'photog_1__photog_1',
          photographerId: 'photog_1',
          raterId: 'photog_1',
          raterName: 'Self',
          rating: 5,
          createdAt: NOW,
          updatedAt: NOW,
        })
      );
      await assertFails(
        updateDoc(doc(photogDb, 'photographers', 'photog_1'), {
          rating: 5,
          profileRatingsCount: 10,
          updatedAt: '2026-12-13T11:00:00.000Z',
        })
      );

      // Client cannot update photographer rating without matching profile_ratings doc
      await assertFails(
        updateDoc(doc(clientDb, 'photographers', 'photog_1'), {
          rating: 5,
          reviewsCount: 0,
          profileRatingsCount: 1,
          updatedAt: '2026-12-13T11:00:00.000Z',
        })
      );

      // Client cannot create standalone profile_ratings doc without incrementing profileRatingsCount -> DENIED
      await assertFails(
        setDoc(doc(clientDb, 'profile_ratings', 'photog_1__client_1'), {
          id: 'photog_1__client_1',
          photographerId: 'photog_1',
          raterId: 'client_1',
          raterName: 'Client One',
          rating: 5,
          createdAt: NOW,
          updatedAt: NOW,
        })
      );

      // Atomic profile rating create + photographer profileRatingsCount +1 ALLOWED
      await assertSucceeds(
        runTransaction(clientDb, async (tx) => {
          tx.set(doc(clientDb, 'profile_ratings', 'photog_1__client_1'), {
            id: 'photog_1__client_1',
            photographerId: 'photog_1',
            raterId: 'client_1',
            raterName: 'Client One',
            rating: 5,
            comment: 'Great!',
            createdAt: NOW,
            updatedAt: NOW,
          });
          tx.update(doc(clientDb, 'photographers', 'photog_1'), {
            rating: 5,
            reviewsCount: 0,
            profileRatingsCount: 1,
            updatedAt: '2026-12-13T11:01:00.000Z',
          });
        })
      );

      // Non-admin cannot delete profile_ratings doc to preserve profileRatingsCount consistency
      await assertFails(deleteDoc(doc(clientDb, 'profile_ratings', 'photog_1__client_1')));

      // Updating existing profile rating keeps profileRatingsCount stable (not inflating)
      await assertSucceeds(
        runTransaction(clientDb, async (tx) => {
          tx.set(doc(clientDb, 'profile_ratings', 'photog_1__client_1'), {
            id: 'photog_1__client_1',
            photographerId: 'photog_1',
            raterId: 'client_1',
            raterName: 'Client One',
            rating: 4,
            comment: 'Updated',
            createdAt: NOW,
            updatedAt: '2026-12-13T11:02:00.000Z',
          });
          tx.update(doc(clientDb, 'photographers', 'photog_1'), {
            rating: 4,
            reviewsCount: 0,
            profileRatingsCount: 1,
            updatedAt: '2026-12-13T11:02:00.000Z',
          });
        })
      );

      // Reviews: pending booking DENIED, non-deterministic ID DENIED, unlinked reviewsCount bump DENIED
      await assertFails(
        setDoc(doc(clientDb, 'reviews', 'rev_bk_pending'), {
          id: 'rev_bk_pending',
          photographerId: 'photog_1',
          clientId: 'client_1',
          clientName: 'Client One',
          rating: 5,
          bookingId: 'bk_pending',
          verifiedBooking: true,
          createdAt: NOW,
        })
      );
      await assertFails(
        setDoc(doc(clientDb, 'reviews', 'rev_custom_dup_attempt'), {
          id: 'rev_custom_dup_attempt',
          photographerId: 'photog_1',
          clientId: 'client_1',
          clientName: 'Client One',
          rating: 5,
          bookingId: 'bk_completed',
          verifiedBooking: true,
          createdAt: NOW,
        })
      );
      await assertFails(
        updateDoc(doc(clientDb, 'photographers', 'photog_1'), {
          rating: 5,
          reviewsCount: 1,
          profileRatingsCount: 1,
          lastReviewId: 'rev_bk_completed',
          updatedAt: '2026-12-13T11:03:00.000Z',
        })
      );

      // Atomic review creation + reviewsCount +1 ALLOWED once
      await assertSucceeds(
        runTransaction(clientDb, async (tx) => {
          tx.set(doc(clientDb, 'reviews', 'rev_bk_completed'), {
            id: 'rev_bk_completed',
            photographerId: 'photog_1',
            clientId: 'client_1',
            clientName: 'Client One',
            rating: 5,
            comment: 'Amazing session',
            bookingId: 'bk_completed',
            verifiedBooking: true,
            createdAt: NOW,
          });
          tx.update(doc(clientDb, 'photographers', 'photog_1'), {
            rating: 4.5,
            reviewsCount: 1,
            profileRatingsCount: 1,
            lastReviewId: 'rev_bk_completed',
            updatedAt: '2026-12-13T11:03:00.000Z',
          });
        })
      );

      // Duplicate overwrite on already-reviewed booking DENIED
      await assertFails(
        setDoc(doc(clientDb, 'reviews', 'rev_bk_completed'), {
          id: 'rev_bk_completed',
          photographerId: 'photog_1',
          clientId: 'client_1',
          clientName: 'Client One',
          rating: 1,
          bookingId: 'bk_completed',
          verifiedBooking: true,
          createdAt: NOW,
        })
      );
    });
  });

  describe('5. Media Assets & Chat Privacy Hardening', () => {
    it('enforces Cloudinary URL/publicId ownership constraints and strict chat PRIVATE isolation even from Admins', async () => {
      const ownerDb = userDb('user_1');
      const otherDb = userDb('user_2');
      const adminDb = bootstrapAdminDb();

      // Spoofing another user's ownerUid or foreign Cloudinary cloud/folder DENIED
      await assertFails(
        setDoc(doc(ownerDb, 'media_assets', 'med_spoof_uid'), makeMediaAssetDoc('med_spoof_uid', 'user_2', 'post', 'PUBLIC'))
      );
      await assertFails(
        setDoc(
          doc(ownerDb, 'media_assets', 'med_bad_url'),
          makeMediaAssetDoc('med_bad_url', 'user_1', 'post', 'PUBLIC', {
            secureUrl: 'https://res.cloudinary.com/evilcloud/image/upload/v1/x.jpg',
          })
        )
      );
      await assertFails(
        setDoc(
          doc(ownerDb, 'media_assets', 'med_bad_path'),
          makeMediaAssetDoc('med_bad_path', 'user_1', 'post', 'PUBLIC', {
            publicId: 'linsora/users/user_2/post/med_bad_path',
          })
        )
      );

      // Chat attachment with PUBLIC visibility DENIED; PRIVATE ALLOWED
      await assertFails(
        setDoc(doc(ownerDb, 'media_assets', 'med_chat_pub'), makeMediaAssetDoc('med_chat_pub', 'user_1', 'chat', 'PUBLIC'))
      );
      await assertSucceeds(
        setDoc(doc(ownerDb, 'media_assets', 'med_chat_1'), makeMediaAssetDoc('med_chat_1', 'user_1', 'chat', 'PRIVATE'))
      );
      await assertSucceeds(
        setDoc(doc(ownerDb, 'media_assets', 'med_post_1'), makeMediaAssetDoc('med_post_1', 'user_1', 'post', 'PUBLIC'))
      );

      // Chat attachment read/update/delete DENIED to stranger AND DENIED to Admin
      await assertFails(getDoc(doc(otherDb, 'media_assets', 'med_chat_1')));
      await assertFails(getDoc(doc(adminDb, 'media_assets', 'med_chat_1')));
      await assertFails(
        updateDoc(doc(adminDb, 'media_assets', 'med_chat_1'), {
          status: 'linked',
          updatedAt: '2026-12-13T11:10:00.000Z',
        })
      );
      await assertFails(deleteDoc(doc(adminDb, 'media_assets', 'med_chat_1')));

      // Owner cannot downgrade chat asset from PRIVATE to PUBLIC, nor tamper immutable secureUrl
      await assertFails(
        updateDoc(doc(ownerDb, 'media_assets', 'med_chat_1'), {
          visibility: 'PUBLIC',
          updatedAt: '2026-12-13T11:11:00.000Z',
        })
      );
      await assertFails(
        updateDoc(doc(ownerDb, 'media_assets', 'med_post_1'), {
          secureUrl: 'https://res.cloudinary.com/tzj9bpva/image/upload/v1/linsora/users/user_1/post/hijack.jpg',
          updatedAt: '2026-12-13T11:11:00.000Z',
        })
      );

      // Owner can link chat asset while preserving PRIVATE visibility
      await assertSucceeds(
        updateDoc(doc(ownerDb, 'media_assets', 'med_chat_1'), {
          linkedCollection: 'messages',
          linkedRecordId: 'msg_1',
          status: 'linked',
          updatedAt: '2026-12-13T11:12:00.000Z',
        })
      );

      // Admin CAN read/delete public post media assets (not chat)
      await assertSucceeds(getDoc(doc(adminDb, 'media_assets', 'med_post_1')));
      await assertSucceeds(
        getDocs(query(collection(anonDb(), 'media_assets'), where('visibility', '==', 'PUBLIC')))
      );

      // Valid sha256 + folder creation + owner dedup list query ALLOWED; malformed sha256 or sha256 tamper DENIED
      const validSha = 'a'.repeat(64);
      await assertSucceeds(
        setDoc(
          doc(ownerDb, 'media_assets', 'med_dedup_1'),
          makeMediaAssetDoc('med_dedup_1', 'user_1', 'post', 'PUBLIC', {
            folder: 'linsora/users/user_1/post',
            sha256: validSha,
          })
        )
      );
      await assertSucceeds(
        getDocs(query(collection(ownerDb, 'media_assets'), where('ownerUid', '==', 'user_1')))
      );
      await assertFails(
        setDoc(
          doc(ownerDb, 'media_assets', 'med_bad_sha'),
          makeMediaAssetDoc('med_bad_sha', 'user_1', 'post', 'PUBLIC', {
            sha256: 'not-a-valid-sha256',
          })
        )
      );
      await assertFails(
        updateDoc(doc(ownerDb, 'media_assets', 'med_dedup_1'), {
          sha256: 'b'.repeat(64),
          updatedAt: '2026-12-13T11:15:00.000Z',
        })
      );
      await assertFails(
        getDocs(query(collection(otherDb, 'media_assets'), where('ownerUid', '==', 'user_1')))
      );
    });
  });

  describe('6. Conversations & Messages Privacy Isolation', () => {
    it('allows only conversation participants (blocks strangers and admins) and locks participant fields', async () => {
      const clientDb = userDb('client_1');
      const photogDb = userDb('photog_1');
      const adminDb = bootstrapAdminDb();

      // Self-conversation DENIED
      await assertFails(
        setDoc(doc(clientDb, 'conversations', 'conv_self'), {
          id: 'conv_self',
          participantIds: ['client_1', 'client_1'],
          clientId: 'client_1',
          photographerId: 'client_1',
          createdAt: NOW,
        })
      );

      // Valid conversation create ALLOWED
      await assertSucceeds(
        setDoc(doc(clientDb, 'conversations', 'conv_1'), {
          id: 'conv_1',
          participantIds: ['client_1', 'photog_1'],
          clientId: 'client_1',
          photographerId: 'photog_1',
          createdAt: NOW,
        })
      );

      // Participant can send message; senderId spoofing DENIED
      await assertSucceeds(
        setDoc(doc(clientDb, 'conversations', 'conv_1', 'messages', 'msg_1'), {
          id: 'msg_1',
          senderId: 'client_1',
          text: 'Hello!',
          status: 'sent',
          createdAt: NOW,
        })
      );
      await assertFails(
        setDoc(doc(clientDb, 'conversations', 'conv_1', 'messages', 'msg_spoof'), {
          id: 'msg_spoof',
          senderId: 'photog_1',
          text: 'Fake message',
          status: 'sent',
          createdAt: NOW,
        })
      );

      // Recipient can mark message read; admin cannot eavesdrop
      await assertSucceeds(
        updateDoc(doc(photogDb, 'conversations', 'conv_1', 'messages', 'msg_1'), {
          status: 'read',
        })
      );
      await assertFails(getDoc(doc(adminDb, 'conversations', 'conv_1')));
      await assertFails(getDoc(doc(adminDb, 'conversations', 'conv_1', 'messages', 'msg_1')));

      // Participant cannot swap participantIds
      await assertFails(
        updateDoc(doc(clientDb, 'conversations', 'conv_1'), {
          participantIds: ['client_1', 'intruder'],
        })
      );
    });
  });

  describe('7. Bookings, Payment Requests & Promo Codes Integrity', () => {
    it('enforces booking state machine, payment approval isolation, and immutable promo metadata', async () => {
      const clientDb = userDb('client_1');
      const photogDb = userDb('photog_1');
      const strangerDb = userDb('stranger_1');
      const adminDb = bootstrapAdminDb();

      // Self-booking or pre-accepted booking DENIED
      await assertFails(
        setDoc(doc(photogDb, 'bookings', 'bk_self'), {
          id: 'bk_self',
          clientId: 'photog_1',
          clientName: 'Self',
          photographerId: 'photog_1',
          photographerName: 'Self',
          serviceType: 'Event',
          eventDate: '2027-01-15',
          location: 'القاهرة',
          status: 'pending',
          createdAt: NOW,
          updatedAt: NOW,
        })
      );
      await assertFails(
        setDoc(doc(clientDb, 'bookings', 'bk_bad_status'), {
          id: 'bk_bad_status',
          clientId: 'client_1',
          clientName: 'Client',
          photographerId: 'photog_1',
          photographerName: 'Creator',
          serviceType: 'Event',
          eventDate: '2027-01-15',
          location: 'القاهرة',
          status: 'accepted',
          createdAt: NOW,
          updatedAt: NOW,
        })
      );

      // Valid pending booking ALLOWED
      await assertSucceeds(
        setDoc(doc(clientDb, 'bookings', 'bk_1'), {
          id: 'bk_1',
          clientId: 'client_1',
          clientName: 'Client',
          photographerId: 'photog_1',
          photographerName: 'Creator',
          serviceType: 'Wedding',
          eventDate: '2027-01-15',
          location: 'القاهرة',
          status: 'pending',
          createdAt: NOW,
          updatedAt: NOW,
        })
      );

      // Stranger cannot read; client cannot accept or complete; photographer transitions pending -> accepted -> completed
      await assertFails(getDoc(doc(strangerDb, 'bookings', 'bk_1')));
      await assertFails(
        updateDoc(doc(clientDb, 'bookings', 'bk_1'), {
          status: 'accepted',
          updatedAt: '2026-12-13T11:05:00.000Z',
        })
      );
      await assertSucceeds(
        updateDoc(doc(photogDb, 'bookings', 'bk_1'), {
          status: 'accepted',
          updatedAt: '2026-12-13T11:06:00.000Z',
        })
      );
      await assertSucceeds(
        updateDoc(doc(photogDb, 'bookings', 'bk_1'), {
          status: 'completed',
          updatedAt: '2026-12-13T11:07:00.000Z',
        })
      );
      // Terminal completed status cannot be reverted by photographer
      await assertFails(
        updateDoc(doc(photogDb, 'bookings', 'bk_1'), {
          status: 'pending',
          updatedAt: '2026-12-13T11:08:00.000Z',
        })
      );

      // Payment request: client can submit pending only, cannot approve
      await assertFails(
        setDoc(doc(clientDb, 'payment_requests', 'pay_spoof'), {
          id: 'pay_spoof',
          userId: 'client_1',
          userEmail: 'c@example.com',
          userName: 'Client',
          packageId: 'pkg_gold',
          packageNameAr: 'ذهبي',
          packageNameEn: 'Gold',
          amount: 500,
          currency: 'EGP',
          paymentMethodKey: 'instapay',
          paymentMethodLabel: 'InstaPay',
          walletAccount: 'linsora@instapay',
          senderPhoneOrRef: 'TXN123',
          status: 'approved',
          createdAt: NOW,
        })
      );
      await assertSucceeds(
        setDoc(doc(clientDb, 'payment_requests', 'pay_1'), {
          id: 'pay_1',
          userId: 'client_1',
          userEmail: 'c@example.com',
          userName: 'Client',
          packageId: 'pkg_gold',
          packageNameAr: 'ذهبي',
          packageNameEn: 'Gold',
          amount: 500,
          currency: 'EGP',
          paymentMethodKey: 'instapay',
          paymentMethodLabel: 'InstaPay',
          walletAccount: 'linsora@instapay',
          senderPhoneOrRef: 'TXN123',
          status: 'pending',
          createdAt: NOW,
        })
      );
      await assertFails(getDoc(doc(strangerDb, 'payment_requests', 'pay_1')));
      await assertFails(
        updateDoc(doc(clientDb, 'payment_requests', 'pay_1'), { status: 'approved' })
      );
      await assertSucceeds(
        updateDoc(doc(adminDb, 'payment_requests', 'pay_1'), { status: 'approved' })
      );

      // Promo code: only admin creates; standalone usedCount bump without booking/payment proof DENIED
      await assertSucceeds(
        setDoc(doc(adminDb, 'promo_codes', 'promo_1'), {
          id: 'promo_1',
          code: 'EID20',
          titleAr: 'عيد',
          titleEn: 'Eid',
          appliesTo: 'both',
          discountType: 'percent',
          discountValue: 20,
          maxUses: 2,
          usedCount: 0,
          isActive: true,
          createdAt: NOW,
        })
      );
      await assertFails(
        updateDoc(doc(clientDb, 'promo_codes', 'promo_1'), {
          discountValue: 99,
          usedCount: 1,
          updatedAt: '2026-12-13T11:10:00.000Z',
        })
      );
      await assertFails(
        updateDoc(doc(clientDb, 'promo_codes', 'promo_1'), {
          usedCount: 1,
          updatedAt: '2026-12-13T11:10:00.000Z',
        })
      );
      await assertSucceeds(
        runTransaction(clientDb, async (tx) => {
          tx.set(doc(clientDb, 'bookings', 'bk_promo_1'), {
            id: 'bk_promo_1',
            clientId: 'client_1',
            clientName: 'Client',
            photographerId: 'photog_1',
            photographerName: 'Creator',
            serviceType: 'Portrait',
            eventDate: '2027-01-22',
            location: 'القاهرة',
            promoCode: 'EID20',
            status: 'pending',
            createdAt: '2026-12-13T11:10:00.000Z',
            updatedAt: '2026-12-13T11:10:00.000Z',
          });
          tx.update(doc(clientDb, 'promo_codes', 'promo_1'), {
            usedCount: 1,
            lastUsedCollection: 'bookings',
            lastUsedId: 'bk_promo_1',
            updatedAt: '2026-12-13T11:10:00.000Z',
          });
        })
      );
    });
  });

  describe('8. Notifications, Reports & Audit Logs Security', () => {
    it('blocks non-admin system/subscription notifications and enforces reporter/admin boundaries', async () => {
      const user1 = userDb('user_1');
      const user2 = userDb('user_2');
      const adminDb = bootstrapAdminDb();

      // Non-admin spoofing system or subscription notification DENIED
      await assertFails(
        setDoc(doc(user1, 'notifications', 'notif_sys'), {
          id: 'notif_sys',
          recipientId: 'user_2',
          type: 'system',
          titleAr: 'تنبيه نظام',
          titleEn: 'System Alert',
          isRead: false,
          createdAt: NOW,
        })
      );
      await assertFails(
        setDoc(doc(user1, 'notifications', 'notif_sub'), {
          id: 'notif_sub',
          recipientId: 'user_2',
          type: 'subscription',
          titleAr: 'اشتراك',
          titleEn: 'Subscription',
          isRead: false,
          createdAt: NOW,
        })
      );

      // Booking notification allowed (isRead: false)
      await assertSucceeds(
        setDoc(doc(user1, 'notifications', 'notif_bk'), {
          id: 'notif_bk',
          recipientId: 'user_2',
          type: 'booking',
          titleAr: 'حجز جديد',
          titleEn: 'New Booking',
          isRead: false,
          createdAt: NOW,
        })
      );

      // Non-recipient cannot read or mark notification read; recipient can mark isRead: true
      await assertFails(getDoc(doc(user1, 'notifications', 'notif_bk')));
      await assertSucceeds(updateDoc(doc(user2, 'notifications', 'notif_bk'), { isRead: true }));

      // Admin can create system notification
      await assertSucceeds(
        setDoc(doc(adminDb, 'notifications', 'notif_admin_sys'), {
          id: 'notif_admin_sys',
          recipientId: 'user_2',
          type: 'system',
          titleAr: 'إعلان إداري',
          titleEn: 'Admin Notice',
          isRead: false,
          createdAt: NOW,
        })
      );

      // Reports & Audit Logs
      await assertSucceeds(
        setDoc(doc(user1, 'reports', 'rep_1'), {
          id: 'rep_1',
          reporterId: 'user_1',
          targetType: 'post',
          targetId: 'post_1',
          reason: 'Spam',
          status: 'pending',
          createdAt: NOW,
        })
      );
      await assertFails(getDoc(doc(user2, 'reports', 'rep_1')));
      await assertFails(
        setDoc(doc(user1, 'audit_logs', 'log_fake'), {
          id: 'log_fake',
          adminUid: 'user_1',
          adminEmail: 'x@example.com',
          action: 'hack',
          summary: 'fake log',
          createdAt: NOW,
        })
      );
      await assertSucceeds(
        setDoc(doc(adminDb, 'audit_logs', 'log_real'), {
          id: 'log_real',
          adminUid: 'admin_bootstrap',
          adminEmail: ADMIN_EMAIL,
          action: 'approve_payment',
          summary: 'Approved payment request pay_1',
          createdAt: NOW,
        })
      );
    });
  });

  describe('9. Public Catalogs, Comments, Shares, Usernames & Public IDs', () => {
    it('enforces single-share guards, comment ownership, reservation uniqueness, and admin-only catalogs', async () => {
      const user1 = userDb('user_1');
      const user2 = userDb('user_2');
      const adminDb = bootstrapAdminDb();

      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(doc(db, 'posts', 'post_1'), makePostDoc('post_1', 'user_1'));
        await setDoc(doc(db, 'videos', 'vid_1'), makeVideoDoc('vid_1', 'user_1'));
        await setDoc(doc(db, 'portfolio_items', 'item_1'), {
          id: 'item_1',
          photographerId: 'user_1',
          albumTitle: 'Weddings',
          title: 'Sunset Shot',
          imageUrl: 'https://res.cloudinary.com/tzj9bpva/image/upload/v1/linsora/users/user_1/portfolio/i1.jpg',
          sharesCount: 0,
          isHidden: false,
          createdAt: NOW,
        });
      });

      // Catalogs & Platform Settings: public read, non-admin write DENIED, admin write ALLOWED
      await assertFails(
        setDoc(doc(user1, 'platform_settings', 'global'), {
          fallbackPackageId: 'pkg_free',
          enableRatings: true,
        })
      );
      await assertSucceeds(
        setDoc(doc(adminDb, 'platform_settings', 'global'), {
          fallbackPackageId: 'pkg_free',
          enableRatings: true,
        })
      );
      await assertSucceeds(getDoc(doc(anonDb(), 'platform_settings', 'global')));

      await assertFails(
        setDoc(doc(user1, 'feature_definitions', 'neon'), {
          key: 'neon',
          labelAr: 'نيون',
          labelEn: 'Neon',
          category: 'visibility',
          isEnabledGlobally: true,
        })
      );
      await assertSucceeds(
        setDoc(doc(adminDb, 'feature_definitions', 'neon'), {
          key: 'neon',
          labelAr: 'نيون',
          labelEn: 'Neon',
          category: 'visibility',
          isEnabledGlobally: true,
        })
      );

      // Orphan share creates without incrementing parent sharesCount -> DENIED
      await assertFails(
        setDoc(doc(user2, 'portfolio_items', 'item_1', 'shares', 'user_2'), {
          uid: 'user_2',
          createdAt: NOW,
        })
      );
      await assertFails(
        setDoc(doc(user2, 'posts', 'post_1', 'shares', 'user_2'), {
          uid: 'user_2',
          createdAt: NOW,
        })
      );
      await assertFails(
        setDoc(doc(user2, 'videos', 'vid_1', 'shares', 'user_2'), {
          uid: 'user_2',
          createdAt: NOW,
        })
      );

      // Atomic share once on portfolio_item, post, video; second share DENIED
      await assertSucceeds(
        runTransaction(user2, async (tx) => {
          tx.set(doc(user2, 'portfolio_items', 'item_1', 'shares', 'user_2'), {
            uid: 'user_2',
            createdAt: NOW,
          });
          tx.update(doc(user2, 'portfolio_items', 'item_1'), { sharesCount: 1 });
        })
      );
      await assertFails(
        updateDoc(doc(user2, 'portfolio_items', 'item_1'), { sharesCount: 2 })
      );

      await assertSucceeds(
        runTransaction(user2, async (tx) => {
          tx.set(doc(user2, 'posts', 'post_1', 'shares', 'user_2'), {
            uid: 'user_2',
            createdAt: NOW,
          });
          tx.update(doc(user2, 'posts', 'post_1'), { sharesCount: 1, updatedAt: NOW });
        })
      );
      await assertSucceeds(
        runTransaction(user2, async (tx) => {
          tx.set(doc(user2, 'videos', 'vid_1', 'shares', 'user_2'), {
            uid: 'user_2',
            createdAt: NOW,
          });
          tx.update(doc(user2, 'videos', 'vid_1'), { sharesCount: 1 });
        })
      );

      // Post comments: standalone comment or standalone commentsCount bump DENIED; atomic transaction ALLOWED
      await assertFails(
        setDoc(doc(user2, 'posts', 'post_1', 'comments', 'c_orphan'), {
          id: 'c_orphan',
          postId: 'post_1',
          authorId: 'user_2',
          authorName: 'User Two',
          text: 'Orphan comment',
          createdAt: NOW,
        })
      );
      await assertFails(
        updateDoc(doc(user2, 'posts', 'post_1'), {
          commentsCount: 1,
          lastCommentId: 'c_missing',
          updatedAt: NOW,
        })
      );
      await assertSucceeds(
        runTransaction(user2, async (tx) => {
          tx.set(doc(user2, 'posts', 'post_1', 'comments', 'c_1'), {
            id: 'c_1',
            postId: 'post_1',
            authorId: 'user_2',
            authorName: 'User Two',
            text: 'Beautiful lighting!',
            createdAt: NOW,
          });
          tx.update(doc(user2, 'posts', 'post_1'), {
            commentsCount: 1,
            lastCommentId: 'c_1',
            updatedAt: NOW,
          });
        })
      );
      await assertFails(deleteDoc(doc(user1, 'posts', 'post_1', 'comments', 'c_1')));
      await assertSucceeds(deleteDoc(doc(user2, 'posts', 'post_1', 'comments', 'c_1')));

      // Usernames & Public IDs: list blocked, unique claim by owner allowed, hijack by another user DENIED
      await assertFails(getDocs(collection(user1, 'usernames')));
      await assertSucceeds(
        setDoc(doc(user1, 'usernames', 'cairo_lens'), {
          uid: 'user_1',
          username: 'cairo_lens',
          createdAt: NOW,
        })
      );
      await assertFails(
        setDoc(doc(user2, 'usernames', 'cairo_lens'), {
          uid: 'user_2',
          username: 'cairo_lens',
          createdAt: NOW,
        })
      );
      await assertSucceeds(
        setDoc(doc(user1, 'public_ids', 'LNS-1001'), {
          uid: 'user_1',
          publicId: 'LNS-1001',
          createdAt: NOW,
        })
      );
      await assertFails(deleteDoc(doc(user2, 'public_ids', 'LNS-1001')));
    });
  });

  describe('10. Account Suspension & Temp-Ban Enforcement (GAP-03)', () => {
    it('blocks suspended and active temp_banned accounts from mutating domain collections while allowing expired temp-bans and admin overrides', async () => {
      const suspendedUser = userDb('user_suspended');
      const activeBannedUser = userDb('user_temp_active');
      const expiredBannedUser = userDb('user_temp_expired');
      const adminDb = bootstrapAdminDb();
      const nowMs = Date.now();

      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(doc(db, 'users', 'user_suspended'), {
          uid: 'user_suspended',
          email: 'sus@example.com',
          fullName: 'Suspended User',
          role: 'photographer',
          status: 'suspended',
          termsAccepted: true,
          banExpiresAt: '',
          banExpiresAtMs: 0,
          createdAt: NOW,
          updatedAt: NOW,
        });
        await setDoc(doc(db, 'users', 'user_temp_active'), {
          uid: 'user_temp_active',
          email: 'tb1@example.com',
          fullName: 'Active Temp Ban',
          role: 'client',
          status: 'temp_banned',
          termsAccepted: true,
          banExpiresAt: new Date(nowMs + 3600 * 1000).toISOString(),
          banExpiresAtMs: nowMs + 3600 * 1000,
          createdAt: NOW,
          updatedAt: NOW,
        });
        await setDoc(doc(db, 'users', 'user_temp_expired'), {
          uid: 'user_temp_expired',
          email: 'tb2@example.com',
          fullName: 'Expired Temp Ban',
          role: 'photographer',
          status: 'temp_banned',
          termsAccepted: true,
          banExpiresAt: new Date(nowMs - 3600 * 1000).toISOString(),
          banExpiresAtMs: nowMs - 3600 * 1000,
          createdAt: NOW,
          updatedAt: NOW,
        });
        await setDoc(doc(db, 'photographers', 'photog_target'), makePhotographerDoc('photog_target'));
      });

      // Suspended user cannot edit profile, publish post, upload media_asset, or send booking
      await assertFails(
        updateDoc(doc(suspendedUser, 'users', 'user_suspended'), {
          fullName: 'Bypass Name',
          updatedAt: '2026-12-14T00:00:00.000Z',
        })
      );
      await assertFails(
        setDoc(doc(suspendedUser, 'posts', 'post_sus_1'), makePostDoc('post_sus_1', 'user_suspended'))
      );
      await assertFails(
        setDoc(
          doc(suspendedUser, 'media_assets', 'med_sus_1'),
          makeMediaAssetDoc('med_sus_1', 'user_suspended', 'post', 'PUBLIC')
        )
      );

      // Actively temp-banned user cannot create bookings or send reports
      await assertFails(
        setDoc(doc(activeBannedUser, 'bookings', 'bk_tb_1'), {
          id: 'bk_tb_1',
          clientId: 'user_temp_active',
          clientName: 'Active Temp Ban',
          photographerId: 'photog_target',
          photographerName: 'Studio Creator',
          serviceType: 'Wedding',
          eventDate: '2030-06-01T10:00:00.000Z',
          location: 'القاهرة',
          status: 'pending',
          createdAt: NOW,
          updatedAt: NOW,
        })
      );
      await assertFails(
        setDoc(doc(activeBannedUser, 'reports', 'rep_tb_1'), {
          id: 'rep_tb_1',
          reporterId: 'user_temp_active',
          targetType: 'photographer',
          targetId: 'photog_target',
          reason: 'Test',
          status: 'pending',
          createdAt: NOW,
        })
      );

      // Expired temp-ban can create client-allowed docs (e.g., reports) again, while direct post create is server/admin only
      await assertSucceeds(
        setDoc(doc(expiredBannedUser, 'reports', 'rep_exp_1'), {
          id: 'rep_exp_1',
          reporterId: 'user_temp_expired',
          targetType: 'photographer',
          targetId: 'photog_target',
          reason: 'Report after expiry',
          status: 'pending',
          createdAt: NOW,
        })
      );
      await assertFails(
        setDoc(
          doc(expiredBannedUser, 'posts', 'post_exp_1'),
          makePostDoc('post_exp_1', 'user_temp_expired')
        )
      );

      // Admin can reactivate suspended user
      await assertSucceeds(
        updateDoc(doc(adminDb, 'users', 'user_suspended'), {
          status: 'active',
          banExpiresAt: '',
          banExpiresAtMs: 0,
          banReason: '',
          updatedAt: '2026-12-14T01:00:00.000Z',
        })
      );
    });
  });

  describe('11. Server-Authoritative Quota Locks & Image-Only Enforcement', () => {
    it('blocks direct client creation/deletion of studio content, counter tampering, video media_assets, and client tampering of deletion/revocation collections', async () => {
      const photogDb = userDb('photog_1');
      const clientDb = userDb('client_1');
      const adminDb = bootstrapAdminDb();

      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(doc(db, 'photographers', 'photog_1'), makePhotographerDoc('photog_1'));
        await setDoc(doc(db, 'conversations', 'conv_img'), {
          id: 'conv_img',
          participantIds: ['client_1', 'photog_1'],
          clientId: 'client_1',
          photographerId: 'photog_1',
          createdAt: NOW,
        });
        await setDoc(doc(db, 'account_deletion_jobs', 'del_job_1'), {
          id: 'del_job_1',
          targetUid: 'old_uid',
          status: 'pending_retry',
          createdAt: NOW,
        });
      });

      // Photographer cannot manually create posts, portfolio_items, or videos directly (must go through server API)
      await assertFails(
        setDoc(doc(photogDb, 'posts', 'post_direct'), makePostDoc('post_direct', 'photog_1'))
      );
      await assertFails(
        setDoc(doc(photogDb, 'portfolio_items', 'port_direct'), {
          id: 'port_direct',
          photographerId: 'photog_1',
          albumTitle: 'Weddings',
          title: 'Direct Shot',
          imageUrl: 'https://res.cloudinary.com/tzj9bpva/image/upload/v1/linsora/users/photog_1/portfolio/p1.jpg',
          sharesCount: 0,
          isHidden: false,
          createdAt: NOW,
        })
      );
      await assertFails(
        setDoc(doc(photogDb, 'videos', 'vid_direct'), makeVideoDoc('vid_direct', 'photog_1'))
      );

      // Photographer cannot tamper own quota counters (galleryCount, videosCount, postsCount, storageUsedMb)
      for (const patch of [
        { galleryCount: 0 },
        { videosCount: 0 },
        { postsCount: 0 },
        { storageUsedMb: 0 },
      ]) {
        await assertFails(
          updateDoc(doc(photogDb, 'photographers', 'photog_1'), {
            ...patch,
            updatedAt: '2026-12-14T02:00:00.000Z',
          })
        );
      }

      // media_assets rejects video uploads and 'video' purpose
      await assertFails(
        setDoc(
          doc(photogDb, 'media_assets', 'med_vid_1'),
          makeMediaAssetDoc('med_vid_1', 'photog_1', 'video', 'PUBLIC', {
            resourceType: 'video',
            mimeType: 'video/mp4',
          })
        )
      );
      await assertFails(
        setDoc(
          doc(photogDb, 'media_assets', 'med_vid_purpose'),
          makeMediaAssetDoc('med_vid_purpose', 'photog_1', 'video', 'PUBLIC')
        )
      );

      // Chat messages reject video mediaType and non-Cloudinary URLs, accept Cloudinary image
      await assertFails(
        setDoc(doc(clientDb, 'conversations', 'conv_img', 'messages', 'msg_vid'), {
          id: 'msg_vid',
          senderId: 'client_1',
          text: 'Clip',
          mediaType: 'video',
          mediaUrl: 'https://res.cloudinary.com/tzj9bpva/video/upload/v1/linsora/users/client_1/chat/v.mp4',
          status: 'sent',
          createdAt: NOW,
        })
      );
      await assertFails(
        setDoc(doc(clientDb, 'conversations', 'conv_img', 'messages', 'msg_ext'), {
          id: 'msg_ext',
          senderId: 'client_1',
          text: 'External',
          mediaType: 'image',
          mediaUrl: 'https://evil.example.com/payload.jpg',
          status: 'sent',
          createdAt: NOW,
        })
      );
      await assertSucceeds(
        setDoc(doc(clientDb, 'conversations', 'conv_img', 'messages', 'msg_ok_img'), {
          id: 'msg_ok_img',
          senderId: 'client_1',
          text: 'Look',
          mediaType: 'image',
          mediaUrl: 'https://res.cloudinary.com/tzj9bpva/image/upload/v1/linsora/users/client_1/chat/ok.jpg',
          status: 'sent',
          createdAt: NOW,
        })
      );

      // account_deletion_jobs: non-admin denied read, admin allowed read, everyone denied client write; admin_revoked_tokens denied all
      await assertFails(getDoc(doc(clientDb, 'account_deletion_jobs', 'del_job_1')));
      await assertSucceeds(getDoc(doc(adminDb, 'account_deletion_jobs', 'del_job_1')));
      await assertFails(
        setDoc(doc(adminDb, 'account_deletion_jobs', 'del_job_fake'), {
          id: 'del_job_fake',
          targetUid: 'client_1',
        })
      );
      await assertFails(getDoc(doc(adminDb, 'admin_revoked_tokens', 'jti_1')));
      await assertFails(
        setDoc(doc(adminDb, 'admin_revoked_tokens', 'jti_1'), { revokedAt: NOW })
      );
    });
  });
});
