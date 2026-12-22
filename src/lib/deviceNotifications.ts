import type { Lang, ViewName } from '../types/platform';
import { apiFetchJson, buildApiUrl } from './apiClient';

const DEFAULT_NOTIFICATION_ICON = '/pwa-192x192.png';

const SOUND_PREF_KEY = 'linsora_notif_sound';
const PROMPT_DISMISSED_KEY = 'linsora_notif_prompt_dismissed';

export type BrowserNotifPermission = NotificationPermission | 'unsupported';

export function isBrowserNotificationSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function getBrowserNotificationPermission(): BrowserNotifPermission {
  if (!isBrowserNotificationSupported()) return 'unsupported';
  return window.Notification.permission;
}

export function isNotificationSoundEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  return window.localStorage.getItem(SOUND_PREF_KEY) !== 'off';
}

export function setNotificationSoundEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(SOUND_PREF_KEY, enabled ? 'on' : 'off');
}

export function isNotificationPromptDismissed(): boolean {
  if (typeof window === 'undefined') return false;
  return window.localStorage.getItem(PROMPT_DISMISSED_KEY) === '1';
}

export function dismissNotificationPrompt(): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(PROMPT_DISMISSED_KEY, '1');
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

let cachedSwRegistration: ServiceWorkerRegistration | null = null;

export async function registerNotificationServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }
  try {
    if (cachedSwRegistration && cachedSwRegistration.active) {
      return cachedSwRegistration;
    }

    // Prefer the unified PWA Workbox SW (which imports /push-handler.js) so caching & Web Push share one SW
    const existingReg = await navigator.serviceWorker.getRegistration('/');
    if (existingReg) {
      cachedSwRegistration = existingReg;
      return existingReg;
    }

    // Briefly wait for virtual:pwa-register to attach if booting, otherwise fall back to /sw.js
    const readyOrTimeout = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 1500)),
    ]);
    if (readyOrTimeout) {
      cachedSwRegistration = readyOrTimeout;
      return readyOrTimeout;
    }

    const fallbackReg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    cachedSwRegistration = fallbackReg;
    return fallbackReg;
  } catch {
    return null;
  }
}

export async function syncPushSubscriptionWithServer(
  getIdToken: () => Promise<string | null>
): Promise<{
  swReady: boolean;
  pushSubscribed: boolean;
  vapidConfigured: boolean;
}> {
  const reg = await registerNotificationServiceWorker();
  if (!reg) {
    return { swReady: false, pushSubscribed: false, vapidConfigured: false };
  }

  try {
    const cfg = await apiFetchJson<{
      vapidConfigured?: boolean;
      vapidPublicKey?: string | null;
    }>('/api/notifications/push-config');

    if (!cfg.vapidConfigured || !cfg.vapidPublicKey || !('pushManager' in reg)) {
      return {
        swReady: true,
        pushSubscribed: false,
        vapidConfigured: Boolean(cfg.vapidConfigured),
      };
    }

    const readyReg = await navigator.serviceWorker.ready;
    let sub = await readyReg.pushManager.getSubscription();
    if (!sub) {
      sub = await readyReg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(cfg.vapidPublicKey) as BufferSource,
      });
    }

    const subJson = sub.toJSON();
    const idToken = await getIdToken();
    if (idToken && subJson.endpoint && subJson.keys?.p256dh && subJson.keys?.auth) {
      await fetch(buildApiUrl('/api/notifications/push-subscription'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          endpoint: subJson.endpoint,
          keys: {
            p256dh: subJson.keys.p256dh,
            auth: subJson.keys.auth,
          },
        }),
      });
    }

    return { swReady: true, pushSubscribed: true, vapidConfigured: true };
  } catch {
    return { swReady: true, pushSubscribed: false, vapidConfigured: false };
  }
}

export async function requestDeviceNotificationPermission(
  getIdToken: () => Promise<string | null>
): Promise<{
  permission: BrowserNotifPermission;
  swReady: boolean;
  pushSubscribed: boolean;
  vapidConfigured: boolean;
}> {
  if (!isBrowserNotificationSupported()) {
    return {
      permission: 'unsupported',
      swReady: false,
      pushSubscribed: false,
      vapidConfigured: false,
    };
  }

  const permission = await window.Notification.requestPermission();
  if (permission !== 'granted') {
    return {
      permission,
      swReady: false,
      pushSubscribed: false,
      vapidConfigured: false,
    };
  }

  const synced = await syncPushSubscriptionWithServer(getIdToken);
  return {
    permission,
    ...synced,
  };
}

export async function showDeviceNotification(opts: {
  title: string;
  body: string;
  tag?: string;
  linkView?: ViewName;
  linkTargetId?: string;
  notificationId?: string;
  lang?: Lang;
}): Promise<boolean> {
  if (!isBrowserNotificationSupported() || window.Notification.permission !== 'granted') {
    return false;
  }

  const payload = {
    title: opts.title,
    body: opts.body,
    icon: DEFAULT_NOTIFICATION_ICON,
    badge: DEFAULT_NOTIFICATION_ICON,
    tag: opts.tag || `linsora-${opts.notificationId || Date.now()}`,
    lang: opts.lang || 'ar',
    linkView: opts.linkView || 'chat',
    linkTargetId: opts.linkTargetId || '',
    notificationId: opts.notificationId || '',
  };

  try {
    if ('serviceWorker' in navigator) {
      const reg = (await registerNotificationServiceWorker()) || (await navigator.serviceWorker.ready);
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(payload.title, {
          body: payload.body,
          icon: payload.icon,
          badge: payload.badge,
          tag: payload.tag,
          dir: 'rtl',
          lang: payload.lang,
          data: {
            linkView: payload.linkView,
            linkTargetId: payload.linkTargetId,
            notificationId: payload.notificationId,
          },
        });
        return true;
      }
    }
  } catch {
    // Fallback below to standard Notification constructor
  }

  try {
    const n = new window.Notification(payload.title, {
      body: payload.body,
      icon: payload.icon,
      tag: payload.tag,
      dir: 'rtl',
      lang: payload.lang,
    });
    n.onclick = () => {
      window.focus();
      window.dispatchEvent(
        new CustomEvent('linsora:notification-click', {
          detail: {
            linkView: payload.linkView,
            linkTargetId: payload.linkTargetId,
            notificationId: payload.notificationId,
          },
        })
      );
      n.close();
    };
    return true;
  } catch {
    return false;
  }
}

export function playNotificationChime(): void {
  if (typeof window === 'undefined' || !isNotificationSoundEnabled()) return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const notes = [880, 1174.66]; // A5 -> D6 soft glass chime
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.11);
      gain.gain.setValueAtTime(0.001, now + idx * 0.11);
      gain.gain.exponentialRampToValueAtTime(0.075, now + idx * 0.11 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.11 + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.11);
      osc.stop(now + idx * 0.11 + 0.3);
    });
    setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 650);
  } catch {
    // Ignore autoplay restrictions cleanly
  }
}
