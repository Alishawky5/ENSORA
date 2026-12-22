import type {
  DeletionRetrySummary,
  ServerDataStore,
  SubscriptionSweepSummary,
} from '../services/firebaseAdminStore.ts';

export interface MaintenanceRunSummary {
  runCount: number;
  lastRunAt: string | null;
  lastDurationMs: number;
  isRunning: boolean;
  lastError?: string | null;
  lastStats: {
    subscriptions: SubscriptionSweepSummary;
    deletions: DeletionRetrySummary;
  };
}

export class MaintenanceJobRunner {
  private timer: ReturnType<typeof setInterval> | null = null;
  private isRunning = false;
  private runCount = 0;
  private lastRunAt: string | null = null;
  private lastDurationMs = 0;
  private lastError: string | null = null;
  private lastStats: MaintenanceRunSummary['lastStats'] = {
    subscriptions: {
      checkedPhotographers: 0,
      checkedSubscriptions: 0,
      expiredSubscriptionsCount: 0,
      downgradedPhotographersCount: 0,
      notifiedUsersCount: 0,
    },
    deletions: {
      checkedJobs: 0,
      completedJobs: 0,
      retriedAssets: 0,
      remainingPendingJobs: 0,
    },
  };
  private readonly intervalMs: number;
  private readonly serverDataStore?: ServerDataStore;

  constructor(opts: { intervalMs: number; serverDataStore?: ServerDataStore }) {
    this.intervalMs = opts.intervalMs;
    this.serverDataStore = opts.serverDataStore;
  }

  async runOnce(): Promise<MaintenanceRunSummary> {
    if (this.isRunning) {
      return this.getStatus();
    }
    this.isRunning = true;
    const start = Date.now();
    this.lastError = null;
    try {
      const subscriptions = this.serverDataStore
        ? await this.serverDataStore.expireEndedSubscriptions()
        : this.lastStats.subscriptions;
      const deletions = this.serverDataStore
        ? await this.serverDataStore.retryPendingAccountDeletions()
        : this.lastStats.deletions;

      this.lastStats = {
        subscriptions,
        deletions,
      };
      this.runCount += 1;
      this.lastRunAt = new Date().toISOString();
      this.lastDurationMs = Date.now() - start;
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : String(err);
      this.lastDurationMs = Date.now() - start;
    } finally {
      this.isRunning = false;
    }
    return this.getStatus();
  }

  start() {
    if (this.timer) return;
    void this.runOnce();
    this.timer = setInterval(() => {
      void this.runOnce();
    }, this.intervalMs);
    // Prevent interval from keeping Node processes / test runners alive
    this.timer.unref();
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  getStatus(): MaintenanceRunSummary {
    return {
      runCount: this.runCount,
      lastRunAt: this.lastRunAt,
      lastDurationMs: this.lastDurationMs,
      isRunning: this.isRunning,
      lastError: this.lastError,
      lastStats: this.lastStats,
    };
  }
}
