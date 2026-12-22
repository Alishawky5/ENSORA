import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { loadServerConfig } from '../server/config/env.ts';
import { CloudinaryService } from '../server/services/cloudinaryService.ts';
import { parseYouTubeUrl } from '../src/lib/youtube.ts';

interface MigrationReport {
  mode: 'dry-run' | 'apply';
  startedAt: string;
  projectId: string;
  databaseId: string;
  backupPath: string | null;
  findings: {
    nonYouTubeVideos: Array<{ id: string; photographerId: string; videoUrl: string }>;
    legacyVideoMediaAssets: Array<{ id: string; ownerUid: string; publicId: string; secureUrl: string }>;
    demoDocuments: Array<{ collection: string; id: string }>;
    photographerCounterDrifts: Array<{
      uid: string;
      before: { galleryCount: number; videosCount: number; postsCount: number; storageUsedMb: number };
      after: { galleryCount: number; videosCount: number; postsCount: number; storageUsedMb: number };
    }>;
  };
  applied: {
    deletedVideos: number;
    deletedVideoAssets: number;
    destroyedCloudinaryAssets: number;
    failedCloudinaryAssets: Array<{ publicId: string; error: string }>;
    deletedDemoDocs: number;
    updatedPhotographerCounters: number;
  };
}

function initAdminFirestore(projectId: string, databaseId: string) {
  const app = getApps()[0] || initializeApp({ projectId });
  return databaseId && databaseId !== '(default)'
    ? getFirestore(app, databaseId)
    : getFirestore(app);
}

function isDemoId(id: string): boolean {
  return (
    id.startsWith('demo_') ||
    id.startsWith('vid_demo_') ||
    id.startsWith('post_demo_') ||
    id.startsWith('port_demo_') ||
    id.startsWith('pkg_demo_')
  );
}

async function runMigration() {
  const applyMode = process.argv.includes('--apply');
  const config = loadServerConfig();
  const db = initAdminFirestore(config.firebaseProjectId, config.firestoreDatabaseId);
  const cloudinary = new CloudinaryService({
    config: config.cloudinary,
    maxImageMb: config.maxImageMb,
  });

  const report: MigrationReport = {
    mode: applyMode ? 'apply' : 'dry-run',
    startedAt: new Date().toISOString(),
    projectId: config.firebaseProjectId,
    databaseId: config.firestoreDatabaseId,
    backupPath: null,
    findings: {
      nonYouTubeVideos: [],
      legacyVideoMediaAssets: [],
      demoDocuments: [],
      photographerCounterDrifts: [],
    },
    applied: {
      deletedVideos: 0,
      deletedVideoAssets: 0,
      destroyedCloudinaryAssets: 0,
      failedCloudinaryAssets: [],
      deletedDemoDocs: 0,
      updatedPhotographerCounters: 0,
    },
  };

  const backupSnapshot: Record<string, Record<string, unknown>[]> = {
    videos: [],
    media_assets: [],
    demo_docs: [],
    photographers_before: [],
  };

  // 1. Scan videos for non-YouTube URLs
  const videosSnap = await db.collection('videos').get();
  const validVideosByPhotographer = new Map<string, number>();

  for (const docSnap of videosSnap.docs) {
    const data = docSnap.data() || {};
    const videoUrl = String(data.videoUrl || '');
    const photographerId = String(data.photographerId || '');

    if (isDemoId(docSnap.id)) {
      report.findings.demoDocuments.push({ collection: 'videos', id: docSnap.id });
      backupSnapshot.demo_docs.push({ collection: 'videos', id: docSnap.id, ...data });
      continue;
    }

    if (!parseYouTubeUrl(videoUrl)) {
      report.findings.nonYouTubeVideos.push({
        id: docSnap.id,
        photographerId,
        videoUrl,
      });
      backupSnapshot.videos.push({ id: docSnap.id, ...data });
    } else if (photographerId) {
      validVideosByPhotographer.set(
        photographerId,
        (validVideosByPhotographer.get(photographerId) || 0) + 1
      );
    }
  }

  // 2. Scan media_assets for legacy uploaded videos (resourceType == 'video' or purpose == 'video')
  const mediaSnap = await db.collection('media_assets').get();
  const activeImageStorageByOwner = new Map<string, number>();

  for (const docSnap of mediaSnap.docs) {
    const data = docSnap.data() || {};
    const ownerUid = String(data.ownerUid || '');
    const resourceType = String(data.resourceType || '');
    const purpose = String(data.purpose || '');
    const publicId = String(data.publicId || '');
    const secureUrl = String(data.secureUrl || '');
    const sizeMb = Number(data.sizeMb || 0) || 0;

    if (resourceType === 'video' || purpose === 'video') {
      report.findings.legacyVideoMediaAssets.push({
        id: docSnap.id,
        ownerUid,
        publicId,
        secureUrl,
      });
      backupSnapshot.media_assets.push({ id: docSnap.id, ...data });
    } else if (ownerUid) {
      activeImageStorageByOwner.set(
        ownerUid,
        Number(((activeImageStorageByOwner.get(ownerUid) || 0) + sizeMb).toFixed(3))
      );
    }
  }

  // 3. Scan portfolio_items & posts for demo docs and actual counts
  const [portfolioSnap, postsSnap, photographersSnap] = await Promise.all([
    db.collection('portfolio_items').get(),
    db.collection('posts').get(),
    db.collection('photographers').get(),
  ]);

  const portfolioCountByPhotographer = new Map<string, number>();
  for (const docSnap of portfolioSnap.docs) {
    const data = docSnap.data() || {};
    const photographerId = String(data.photographerId || '');
    if (isDemoId(docSnap.id)) {
      report.findings.demoDocuments.push({ collection: 'portfolio_items', id: docSnap.id });
      backupSnapshot.demo_docs.push({ collection: 'portfolio_items', id: docSnap.id, ...data });
      continue;
    }
    if (photographerId) {
      portfolioCountByPhotographer.set(
        photographerId,
        (portfolioCountByPhotographer.get(photographerId) || 0) + 1
      );
    }
  }

  const postsCountByPhotographer = new Map<string, number>();
  for (const docSnap of postsSnap.docs) {
    const data = docSnap.data() || {};
    const photographerId = String(data.photographerId || '');
    if (isDemoId(docSnap.id)) {
      report.findings.demoDocuments.push({ collection: 'posts', id: docSnap.id });
      backupSnapshot.demo_docs.push({ collection: 'posts', id: docSnap.id, ...data });
      continue;
    }
    if (photographerId) {
      postsCountByPhotographer.set(
        photographerId,
        (postsCountByPhotographer.get(photographerId) || 0) + 1
      );
    }
  }

  for (const docSnap of photographersSnap.docs) {
    const data = docSnap.data() || {};
    if (isDemoId(docSnap.id)) {
      report.findings.demoDocuments.push({ collection: 'photographers', id: docSnap.id });
      backupSnapshot.demo_docs.push({ collection: 'photographers', id: docSnap.id, ...data });
      continue;
    }

    const before = {
      galleryCount: Number(data.galleryCount || 0) || 0,
      videosCount: Number(data.videosCount || 0) || 0,
      postsCount: Number(data.postsCount || 0) || 0,
      storageUsedMb: Number(data.storageUsedMb || 0) || 0,
    };
    const after = {
      galleryCount: portfolioCountByPhotographer.get(docSnap.id) || 0,
      videosCount: validVideosByPhotographer.get(docSnap.id) || 0,
      postsCount: postsCountByPhotographer.get(docSnap.id) || 0,
      storageUsedMb: activeImageStorageByOwner.get(docSnap.id) || 0,
    };

    if (
      before.galleryCount !== after.galleryCount ||
      before.videosCount !== after.videosCount ||
      before.postsCount !== after.postsCount ||
      Math.abs(before.storageUsedMb - after.storageUsedMb) > 0.01
    ) {
      report.findings.photographerCounterDrifts.push({
        uid: docSnap.id,
        before,
        after,
      });
      backupSnapshot.photographers_before.push({ id: docSnap.id, ...data });
    }
  }

  if (applyMode) {
    const backupsDir = path.resolve(process.cwd(), 'backups');
    fs.mkdirSync(backupsDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupFile = path.join(backupsDir, `migration-${stamp}.json`);
    fs.writeFileSync(backupFile, JSON.stringify(backupSnapshot, null, 2), 'utf8');
    report.backupPath = backupFile;

    // Delete legacy non-YouTube video documents
    for (const v of report.findings.nonYouTubeVideos) {
      await db.collection('videos').doc(v.id).delete();
      report.applied.deletedVideos += 1;
    }

    // Delete legacy Cloudinary video assets
    for (const asset of report.findings.legacyVideoMediaAssets) {
      if (asset.publicId && cloudinary.isConfigured()) {
        try {
          await cloudinary.destroyAsset({
            publicId: asset.publicId,
            resourceType: 'video',
            invalidate: true,
          });
          report.applied.destroyedCloudinaryAssets += 1;
        } catch (err: any) {
          report.applied.failedCloudinaryAssets.push({
            publicId: asset.publicId,
            error: err?.message || 'Unknown Cloudinary destroy error',
          });
        }
      }
      await db.collection('media_assets').doc(asset.id).delete();
      report.applied.deletedVideoAssets += 1;
    }

    // Delete prototype demo docs
    for (const demo of report.findings.demoDocuments) {
      await db.collection(demo.collection).doc(demo.id).delete();
      report.applied.deletedDemoDocs += 1;
    }

    // Sync drifted photographer counters
    const nowIso = new Date().toISOString();
    for (const drift of report.findings.photographerCounterDrifts) {
      await db.collection('photographers').doc(drift.uid).update({
        galleryCount: drift.after.galleryCount,
        videosCount: drift.after.videosCount,
        postsCount: drift.after.postsCount,
        storageUsedMb: drift.after.storageUsedMb,
        updatedAt: nowIso,
      });
      report.applied.updatedPhotographerCounters += 1;
    }
  }

  console.log(JSON.stringify(report, null, 2));
}

runMigration().catch((err) => {
  console.error('Migration cleanup failed:', err);
  process.exit(1);
});
