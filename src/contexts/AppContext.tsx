import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signOut as fbSignOut, User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  setDoc,
  where,
} from 'firebase/firestore';
import {
  AdminUser,
  AppNotification,
  Conversation,
  FeatureDefinition,
  Lang,
  PhotographerProfile,
  PlatformSettings,
  SubscriptionBatch,
  SubscriptionPackage,
  ThemeMode,
  UserAccount,
  ViewName,
} from '../types/platform';
import {
  type BrowserNotifPermission,
  getBrowserNotificationPermission,
  isNotificationSoundEnabled,
  playNotificationChime,
  registerNotificationServiceWorker,
  requestDeviceNotificationPermission,
  setNotificationSoundEnabled,
  showDeviceNotification,
  syncPushSubscriptionWithServer,
} from '../lib/deviceNotifications';
import {
  filterEgyptGovernorates,
  normalizeEgyptGovernorate,
  tryMatchEgyptGovernorate,
} from '../lib/egyptGovernorates';
import { auth, BOOTSTRAP_ADMIN_EMAIL, db, handleFirestoreError, OperationType } from '../lib/firebase';
import { apiFetchJson, buildApiUrl, parseApiJsonResponse } from '../lib/apiClient';
import {
  ensureAdminPhotographerProfile,
  ensureLiveStarterCatalog,
  markConversationRead,
  markNotificationRead,
} from '../lib/firestoreService';
import { computeBatchStatus } from '../lib/permissions';
import {
  buildLiveStarterCatalog,
  buildPrototypeDataset,
  PrototypeDataset,
} from '../lib/prototypeFixtures';

interface ToastMessage {
  id: string;
  text: string;
  tone: 'info' | 'success' | 'error';
}

export interface PopupNotificationAlert {
  id: string;
  notification: AppNotification;
  createdAtMs: number;
}

interface AppContextValue {
  lang: Lang;
  setLang: (l: Lang) => void;
  theme: ThemeMode;
  setTheme: (t: ThemeMode) => void;
  authReady: boolean;
  firebaseUser: User | null;
  userProfile: UserAccount | null;
  setUserProfile: React.Dispatch<React.SetStateAction<UserAccount | null>>;
  refreshMyProfile: () => Promise<void>;
  isAdmin: boolean;
  adminRecord: AdminUser | null;
  adminVaultToken: string | null;
  setAdminVaultToken: (token: string | null) => void;
  lockAdminVault: () => void;
  packages: SubscriptionPackage[];
  featureDefinitions: FeatureDefinition[];
  batches: SubscriptionBatch[];
  photographers: PhotographerProfile[];
  platformSettings: PlatformSettings | null;
  demoEnabled: boolean;
  isUsingDemoData: boolean;
  prototypeData: PrototypeDataset | null;
  toggleDemoMode: (enabled: boolean) => Promise<void>;
  notifications: AppNotification[];
  unreadNotificationsCount: number;
  conversations: Conversation[];
  unreadMessagesCount: number;
  currentView: ViewName;
  navigateTo: (
    view: ViewName,
    opts?: {
      photographerId?: string;
      conversationId?: string;
      videoId?: string;
      profileTab?: 'gallery' | 'posts' | 'videos' | 'reviews';
    }
  ) => void;
  selectedPhotographerId: string | null;
  setSelectedPhotographerId: (id: string | null) => void;
  selectedVideoId: string | null;
  setSelectedVideoId: (id: string | null) => void;
  profileInitialTab: 'gallery' | 'posts' | 'videos' | 'reviews' | null;
  setProfileInitialTab: (tab: 'gallery' | 'posts' | 'videos' | 'reviews' | null) => void;
  activeConversationId: string | null;
  setActiveConversationId: (id: string | null) => void;
  authModalOpen: boolean;
  authModalInitialTab: 'signin' | 'signup';
  openAuthModal: (tab?: 'signin' | 'signup') => void;
  closeAuthModal: () => void;
  needsOnboarding: boolean;
  onboardingModalOpen: boolean;
  openOnboardingModal: () => void;
  closeOnboardingModal: () => void;
  signOut: () => Promise<void>;
  notifyToast: (text: string, tone?: 'info' | 'success' | 'error') => void;
  toasts: ToastMessage[];
  popupAlerts: PopupNotificationAlert[];
  dismissPopupAlert: (id: string) => void;
  openPopupNotification: (alert: PopupNotificationAlert) => void;
  browserNotifPermission: BrowserNotifPermission;
  notifSoundEnabled: boolean;
  toggleNotifSound: () => void;
  pushSubscribed: boolean;
  vapidConfigured: boolean;
  enableDeviceNotifications: () => Promise<BrowserNotifPermission>;
  sendTestDeviceNotification: () => Promise<void>;
  loadingPublicData: boolean;
  searchInitialQuery: string;
  setSearchInitialQuery: (q: string) => void;
  plansGateReason: { ar: string; en: string } | null;
  openPlansWithReason: (reason: { ar: string; en: string }) => void;
  clearPlansGateReason: () => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [lang, setLangState] = useState<Lang>('ar');
  const [theme, setThemeState] = useState<ThemeMode>('light');
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserAccount | null>(null);
  const [adminRecord, setAdminRecord] = useState<AdminUser | null>(null);
  const [adminVaultToken, setAdminVaultToken] = useState<string | null>(null);

  const [fsPackages, setFsPackages] = useState<SubscriptionPackage[]>([]);
  const [fsFeatureDefs, setFsFeatureDefs] = useState<FeatureDefinition[]>([]);
  const [fsBatches, setFsBatches] = useState<SubscriptionBatch[]>([]);
  const [fsPhotographers, setFsPhotographers] = useState<PhotographerProfile[]>([]);
  const [fsPlatformSettings, setFsPlatformSettings] = useState<PlatformSettings | null>(null);

  const starterCatalog = useMemo(() => buildLiveStarterCatalog(), []);
  const [demoEnabled, setDemoEnabled] = useState<boolean>(false);
  const [prototypeData, setPrototypeData] = useState<PrototypeDataset | null>(null);

  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [loadingPublicData, setLoadingPublicData] = useState(true);

  const [currentView, setCurrentView] = useState<ViewName>('home');
  const [selectedPhotographerId, setSelectedPhotographerId] = useState<string | null>(null);
  const [selectedVideoId, setSelectedVideoId] = useState<string | null>(null);
  const [profileInitialTab, setProfileInitialTab] = useState<
    'gallery' | 'posts' | 'videos' | 'reviews' | null
  >(null);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalInitialTab, setAuthModalInitialTab] = useState<'signin' | 'signup'>('signin');
  const [onboardingModalOpen, setOnboardingModalOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [popupAlerts, setPopupAlerts] = useState<PopupNotificationAlert[]>([]);
  const [browserNotifPermission, setBrowserNotifPermission] = useState<BrowserNotifPermission>(() =>
    getBrowserNotificationPermission()
  );
  const [notifSoundEnabled, setNotifSoundEnabled] = useState<boolean>(() =>
    isNotificationSoundEnabled()
  );
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [vapidConfigured, setVapidConfigured] = useState(false);
  const [searchInitialQuery, setSearchInitialQuery] = useState('');
  const [plansGateReason, setPlansGateReason] = useState<{ ar: string; en: string } | null>(null);

  const seenNotifIdsRef = useRef<Set<string>>(new Set());
  const notifBootstrappedRef = useRef(false);
  const seenConvTimestampsRef = useRef<Map<string, string>>(new Map());
  const convBootstrappedRef = useRef(false);
  const adminSetupDoneRef = useRef<string | null>(null);
  const promptedOnboardingUidRef = useRef<string | null>(null);
  const currentViewRef = useRef<ViewName>(currentView);
  const activeConversationIdRef = useRef<string | null>(activeConversationId);
  const langRef = useRef<Lang>(lang);
  currentViewRef.current = currentView;
  activeConversationIdRef.current = activeConversationId;
  langRef.current = lang;

  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    document.documentElement.lang = l;
    document.documentElement.dir = l === 'ar' ? 'rtl' : 'ltr';
  }, []);

  const setTheme = useCallback((t: ThemeMode) => {
    setThemeState(t);
    if (t === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, []);

  const notifyToast = useCallback((text: string, tone: 'info' | 'success' | 'error' = 'info') => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev, { id, text, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 4200);
  }, []);

  const dismissPopupAlert = useCallback((id: string) => {
    setPopupAlerts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const pushPopupAlert = useCallback((notif: AppNotification) => {
    const alertId = notif.id || `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setPopupAlerts((prev) => {
      if (prev.some((p) => p.id === alertId)) return prev;
      return [{ id: alertId, notification: notif, createdAtMs: Date.now() }, ...prev].slice(0, 3);
    });
    setTimeout(() => {
      setPopupAlerts((prev) => prev.filter((item) => item.id !== alertId));
    }, 8500);
  }, []);

  const openAuthModal = useCallback((tab: 'signin' | 'signup' = 'signin') => {
    setAuthModalInitialTab(tab);
    setAuthModalOpen(true);
  }, []);

  const closeAuthModal = useCallback(() => {
    setAuthModalOpen(false);
  }, []);

  const openOnboardingModal = useCallback(() => {
    setOnboardingModalOpen(true);
  }, []);

  const closeOnboardingModal = useCallback(() => {
    setOnboardingModalOpen(false);
  }, []);

  const refreshMyProfile = useCallback(async () => {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    try {
      const snap = await getDoc(doc(db, 'users', uid));
      if (snap.exists()) {
        setUserProfile(snap.data() as UserAccount);
      }
    } catch {
      // Ignore refresh failure
    }
  }, []);

  const navigateTo = useCallback(
    (
      view: ViewName,
      opts?: {
        photographerId?: string;
        conversationId?: string;
        videoId?: string;
        profileTab?: 'gallery' | 'posts' | 'videos' | 'reviews';
      }
    ) => {
      if (view !== 'admin') {
        setAdminVaultToken(null);
      }
      if (view !== 'plans') {
        setPlansGateReason(null);
      }
      if (opts?.photographerId) setSelectedPhotographerId(opts.photographerId);
      if (opts?.conversationId) setActiveConversationId(opts.conversationId);
      if (opts?.videoId !== undefined) setSelectedVideoId(opts.videoId || null);
      if (opts?.profileTab !== undefined) {
        setProfileInitialTab(opts.profileTab);
      } else if (view !== 'profile') {
        setProfileInitialTab(null);
      }
      setCurrentView(view);
    },
    []
  );

  const openPlansWithReason = useCallback(
    (reason: { ar: string; en: string }) => {
      setPlansGateReason(reason);
      setAdminVaultToken(null);
      setCurrentView('plans');
    },
    []
  );

  const clearPlansGateReason = useCallback(() => {
    setPlansGateReason(null);
  }, []);

  // Strict immediate auto-lock whenever user is outside the Admin Console
  useEffect(() => {
    if (currentView !== 'admin' && adminVaultToken) {
      setAdminVaultToken(null);
    }
  }, [currentView, adminVaultToken]);

  // Sync HTML lang/dir on initial mount
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }, [lang]);

  // Register Service Worker & handle deep links from notification clicks
  useEffect(() => {
    void registerNotificationServiceWorker();

    const applyDeepLink = (linkView?: string | null, targetId?: string | null, notifId?: string | null) => {
      if (notifId) {
        void markNotificationRead(notifId).catch(() => {});
      }
      if (linkView === 'chat') {
        navigateTo('chat', targetId ? { conversationId: targetId } : undefined);
      } else if (linkView === 'profile' && targetId) {
        navigateTo('profile', { photographerId: targetId });
      } else if (linkView === 'studio' || linkView === 'plans' || linkView === 'search' || linkView === 'admin') {
        navigateTo(linkView);
      }
    };

    const params = new URLSearchParams(window.location.search);
    const qView = params.get('view');
    const qConv = params.get('conversationId');
    if (qView) {
      applyDeepLink(qView, qConv);
      window.history.replaceState({}, '', window.location.pathname);
    }

    const onCustomClick = (ev: Event) => {
      const detail = (ev as CustomEvent<{ linkView?: string; linkTargetId?: string; notificationId?: string }>).detail;
      if (detail) {
        applyDeepLink(detail.linkView, detail.linkTargetId, detail.notificationId);
      }
    };
    window.addEventListener('linsora:notification-click', onCustomClick);

    const swContainer = typeof navigator !== 'undefined' ? navigator.serviceWorker : undefined;
    const onSwMessage = (ev: MessageEvent) => {
      const data = ev.data;
      if (data && data.type === 'LINSORA_NOTIFICATION_CLICK') {
        applyDeepLink(data.linkView, data.linkTargetId, data.notificationId);
      }
    };
    swContainer?.addEventListener('message', onSwMessage);

    return () => {
      window.removeEventListener('linsora:notification-click', onCustomClick);
      swContainer?.removeEventListener('message', onSwMessage);
    };
  }, [navigateTo]);

  // Sync Web Push subscription when signed in and notification permission is already granted
  useEffect(() => {
    setBrowserNotifPermission(getBrowserNotificationPermission());
    if (!firebaseUser) {
      setPushSubscribed(false);
      return;
    }
    if (getBrowserNotificationPermission() === 'granted') {
      void syncPushSubscriptionWithServer(() => firebaseUser.getIdToken()).then((res) => {
        setPushSubscribed(res.pushSubscribed);
        setVapidConfigured(res.vapidConfigured);
      });
    } else {
      apiFetchJson<{ vapidConfigured?: boolean }>('/api/notifications/push-config')
        .then((cfg) => {
          if (cfg) setVapidConfigured(Boolean(cfg.vapidConfigured));
        })
        .catch(() => {});
    }
  }, [firebaseUser]);

  const enableDeviceNotifications = useCallback(async () => {
    const result = await requestDeviceNotificationPermission(async () =>
      firebaseUser ? firebaseUser.getIdToken() : null
    );
    setBrowserNotifPermission(result.permission);
    setPushSubscribed(result.pushSubscribed);
    setVapidConfigured(result.vapidConfigured);

    if (result.permission === 'granted') {
      notifyToast(
        langRef.current === 'ar'
          ? 'تم تفعيل إشعارات المتصفح والجهاز بنجاح'
          : 'Browser & device notifications enabled',
        'success'
      );
      void showDeviceNotification({
        title: langRef.current === 'ar' ? 'تم تفعيل إشعارات LINSORA' : 'LINSORA Notifications Enabled',
        body:
          langRef.current === 'ar'
            ? 'ستصلك تنبيهات فورية على جهازك فور وصول أي رسالة جديدة.'
            : 'You will now receive instant alerts when new messages arrive.',
        linkView: 'chat',
        lang: langRef.current,
      });
    } else if (result.permission === 'denied') {
      notifyToast(
        langRef.current === 'ar'
          ? 'تم حظر الإشعارات في المتصفح. يرجى السماح بها من إعدادات الموقع في المتصفح.'
          : 'Notifications are blocked in browser site settings.',
        'error'
      );
    }
    return result.permission;
  }, [firebaseUser, notifyToast]);

  const toggleNotifSound = useCallback(() => {
    setNotifSoundEnabled((prev) => {
      const next = !prev;
      setNotificationSoundEnabled(next);
      return next;
    });
  }, []);

  const sendTestDeviceNotification = useCallback(async () => {
    if (getBrowserNotificationPermission() !== 'granted') {
      await enableDeviceNotifications();
      return;
    }
    const ok = await showDeviceNotification({
      title: langRef.current === 'ar' ? 'يوجد لديك رسالة جديدة' : 'You have a new message',
      body:
        langRef.current === 'ar'
          ? 'إشعار تجريبي — هكذا ستظهر تنبيهات الرسائل على جهازك حتى خارج تبويب الموقع.'
          : 'Test alert — incoming chat notifications will appear on your device.',
      linkView: 'chat',
      lang: langRef.current,
    });
    if (ok) {
      playNotificationChime();
      notifyToast(
        langRef.current === 'ar' ? 'تم إرسال إشعار تجريبي للجهاز' : 'Test device notification sent',
        'success'
      );
    }
  }, [enableDeviceNotifications, notifyToast]);

  const openPopupNotification = useCallback(
    (alert: PopupNotificationAlert) => {
      dismissPopupAlert(alert.id);
      const n = alert.notification;
      if (!n.isRead) {
        void markNotificationRead(n.id);
      }
      if (n.linkView) {
        navigateTo(
          n.linkView,
          n.linkView === 'chat'
            ? { conversationId: n.linkTargetId }
            : n.linkView === 'profile'
            ? { photographerId: n.linkTargetId }
            : undefined
        );
      }
    },
    [dismissPopupAlert, navigateTo]
  );

  // Keep LINSORA strictly in Live Production Mode out of the box (no forced demo fixtures)
  useEffect(() => {
    setDemoEnabled(false);
    setPrototypeData(null);
  }, []);

  const toggleDemoMode = useCallback(
    async (enabled: boolean) => {
      if (import.meta.env.PROD) {
        setDemoEnabled(false);
        setPrototypeData(null);
        notifyToast(
          lang === 'ar'
            ? 'الوضع التجريبي معطّل نهائياً في بيئة الإنتاج.'
            : 'Demo mode is permanently disabled in production.',
          'error'
        );
        return;
      }
      setDemoEnabled(enabled);
      setPrototypeData(enabled ? buildPrototypeDataset() : null);
      try {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (adminVaultToken) {
          headers['X-Admin-Vault-Token'] = adminVaultToken;
        }
        if (firebaseUser) {
          const idToken = await firebaseUser.getIdToken();
          headers.Authorization = `Bearer ${idToken}`;
        }
        const res = await fetch(buildApiUrl('/api/prototype/toggle'), {
          method: 'POST',
          headers: { ...headers, Accept: 'application/json' },
          body: JSON.stringify({ enabled }),
        });
        if (res.ok) {
          const statePath = '/api/prototype/state';
          const stateRes = await fetch(buildApiUrl(statePath), {
            headers: { Accept: 'application/json' },
          });
          if (stateRes.ok) {
            const payload = await parseApiJsonResponse<{
              demoEnabled?: boolean;
              data?: unknown;
            }>(stateRes, statePath);
            setDemoEnabled(Boolean(payload.demoEnabled));
            setPrototypeData((payload.data as ReturnType<typeof buildPrototypeDataset>) || null);
          }
        } else {
          setDemoEnabled(false);
          setPrototypeData(null);
        }
        const isBootAdmin =
          Boolean(BOOTSTRAP_ADMIN_EMAIL) &&
          (firebaseUser?.email || '').toLowerCase() === BOOTSTRAP_ADMIN_EMAIL &&
          Boolean(firebaseUser?.emailVerified);
        const canWriteAdminSettings = Boolean(adminRecord || isBootAdmin);
        if (canWriteAdminSettings) {
          const baseSettings = fsPlatformSettings || {
            fallbackPackageId: 'pkg_free',
            enableRatings: true,
            siteTitleAr: 'LINSORA — لينسورا للتصوير الاحترافي',
            siteTitleEn: 'LINSORA — Photographers · Photoshoots · Creators',
          };
          await setDoc(doc(db, 'platform_settings', 'global'), {
            ...baseSettings,
            demoEnabled: enabled,
            updatedAt: new Date().toISOString(),
          });
        }
      } catch {
        // Ignore network failure in dev toggle
      }
      notifyToast(
        enabled
          ? lang === 'ar'
            ? 'تم تفعيل البيانات التجريبية الوهمية'
            : 'Prototype demo data enabled'
          : lang === 'ar'
          ? 'تم إخفاء البيانات الوهمية — عرض البيانات الفعلية فقط'
          : 'Demo data hidden — showing live database only',
        'info'
      );
    },
    [adminRecord, adminVaultToken, firebaseUser, fsPlatformSettings, lang, notifyToast]
  );

  // Auth listener & real-time User/Admin account enforcement listeners
  useEffect(() => {
    let unsubUserDoc: (() => void) | null = null;
    let unsubAdminDoc: (() => void) | null = null;

    const cleanupDocListeners = () => {
      if (unsubUserDoc) {
        unsubUserDoc();
        unsubUserDoc = null;
      }
      if (unsubAdminDoc) {
        unsubAdminDoc();
        unsubAdminDoc = null;
      }
    };

    const unsubAuth = onAuthStateChanged(auth, (user) => {
      cleanupDocListeners();
      setFirebaseUser(user);
      if (!user) {
        setUserProfile(null);
        setAdminRecord(null);
        setAuthReady(true);
        return;
      }

      unsubUserDoc = onSnapshot(
        doc(db, 'users', user.uid),
        (userSnap) => {
          setUserProfile(userSnap.exists() ? (userSnap.data() as UserAccount) : null);
          setAuthReady(true);
        },
        (err) => {
          console.error('Failed listening to user record:', err);
          setAuthReady(true);
        }
      );

      unsubAdminDoc = onSnapshot(
        doc(db, 'admins', user.uid),
        (adminSnap) => {
          if (adminSnap.exists()) {
            setAdminRecord(adminSnap.data() as AdminUser);
          } else if (
            Boolean(BOOTSTRAP_ADMIN_EMAIL) &&
            (user.email || '').toLowerCase() === BOOTSTRAP_ADMIN_EMAIL &&
            user.emailVerified
          ) {
            setAdminRecord({
              uid: user.uid,
              email: user.email || BOOTSTRAP_ADMIN_EMAIL,
              name: user.displayName || 'Platform Owner',
              permissions: ['all'],
              createdAt: new Date().toISOString(),
            });
          } else {
            setAdminRecord(null);
          }
        },
        (err) => {
          console.error('Failed listening to admin record:', err);
          if (
            Boolean(BOOTSTRAP_ADMIN_EMAIL) &&
            (user.email || '').toLowerCase() === BOOTSTRAP_ADMIN_EMAIL &&
            user.emailVerified
          ) {
            setAdminRecord({
              uid: user.uid,
              email: user.email || BOOTSTRAP_ADMIN_EMAIL,
              name: user.displayName || 'Platform Owner',
              permissions: ['all'],
              createdAt: new Date().toISOString(),
            });
          } else {
            setAdminRecord(null);
          }
        }
      );
    });

    return () => {
      cleanupDocListeners();
      unsubAuth();
    };
  }, []);

  // Public real-time Firestore listeners (bounded with limit)
  useEffect(() => {
    const unsubs: Array<() => void> = [];

    unsubs.push(
      onSnapshot(
        query(collection(db, 'packages'), limit(30)),
        (snap) => {
          const list = snap.docs.map((d) => d.data() as SubscriptionPackage);
          list.sort((a, b) => (a.homeOrder ?? 99) - (b.homeOrder ?? 99));
          setFsPackages(list);
          setLoadingPublicData(false);
        },
        (err) => {
          setLoadingPublicData(false);
          handleFirestoreError(err, OperationType.LIST, 'packages');
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'feature_definitions'), limit(50)),
        (snap) => {
          setFsFeatureDefs(snap.docs.map((d) => d.data() as FeatureDefinition));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'feature_definitions')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'batches'), limit(50)),
        (snap) => {
          const list = snap.docs.map((d) => {
            const raw = d.data() as SubscriptionBatch;
            return { ...raw, status: computeBatchStatus(raw) };
          });
          list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
          setFsBatches(list);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'batches')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'photographers'), limit(100)),
        (snap) => {
          setFsPhotographers(snap.docs.map((d) => d.data() as PhotographerProfile));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'photographers')
      )
    );

    unsubs.push(
      onSnapshot(
        doc(db, 'platform_settings', 'global'),
        (snap) => {
          if (snap.exists()) {
            const data = snap.data() as PlatformSettings;
            setFsPlatformSettings(data);
          } else {
            setFsPlatformSettings(null);
          }
        },
        (err) => handleFirestoreError(err, OperationType.GET, 'platform_settings/global')
      )
    );

    return () => {
      unsubs.forEach((u) => u());
    };
  }, []);

  // Live catalog: use Firestore packages & feature definitions, or built-in live starter tiers until persisted
  const packages = useMemo(() => {
    if (fsPackages.length > 0) return fsPackages;
    return starterCatalog.packages;
  }, [fsPackages, starterCatalog.packages]);

  const featureDefinitions = useMemo(() => {
    if (fsFeatureDefs.length > 0) return fsFeatureDefs;
    return starterCatalog.featureDefinitions;
  }, [fsFeatureDefs, starterCatalog.featureDefinitions]);

  const batches = useMemo(() => fsBatches, [fsBatches]);

  const photographers = useMemo(() => {
    const rawList = fsPhotographers.filter((p) => !p.uid.startsWith('demo_photog_'));
    return rawList.map((p) => {
      const normalizedCity = normalizeEgyptGovernorate(p.city, 'القاهرة');
      return {
        ...p,
        city: normalizedCity,
        workAreas: filterEgyptGovernorates(p.workAreas, normalizedCity),
      };
    });
  }, [fsPhotographers]);

  const platformSettings: PlatformSettings | null = useMemo(() => {
    const baseSettings: PlatformSettings = fsPlatformSettings
      ? {
          ...fsPlatformSettings,
          demoEnabled: false,
          announcementAr: fsPlatformSettings.announcementAr?.startsWith('الوضع التجريبي مفعل')
            ? ''
            : fsPlatformSettings.announcementAr,
          announcementEn: fsPlatformSettings.announcementEn?.startsWith('Prototype Demo Mode')
            ? ''
            : fsPlatformSettings.announcementEn,
        }
      : starterCatalog.settings;

    if (!baseSettings.searchConfig) return baseSettings;

    const sc = baseSettings.searchConfig;
    const normalizedDefaultCity = sc.defaultCity
      ? tryMatchEgyptGovernorate(sc.defaultCity)?.ar || ''
      : '';
    const normalizedAllowedCities = Array.isArray(sc.allowedCities)
      ? filterEgyptGovernorates(sc.allowedCities)
      : [];

    return {
      ...baseSettings,
      searchConfig: {
        ...sc,
        defaultCity: normalizedDefaultCity,
        allowedCities: normalizedAllowedCities,
      },
    };
  }, [fsPlatformSettings, starterCatalog.settings]);

  const isUsingDemoData = false;

  // User-scoped live notifications listener (excludes direct messages — messages have their own live badge)
  useEffect(() => {
    const uid = firebaseUser?.uid;
    seenNotifIdsRef.current = new Set();
    notifBootstrappedRef.current = false;

    if (!authReady || !uid) {
      setNotifications([]);
      setPopupAlerts([]);
      return;
    }

    const q = query(
      collection(db, 'notifications'),
      where('recipientId', '==', uid),
      limit(60)
    );

    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as AppNotification)
          .filter((n) => n.type !== 'message')
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

        if (!notifBootstrappedRef.current) {
          list.forEach((n) => seenNotifIdsRef.current.add(n.id));
          notifBootstrappedRef.current = true;
          setNotifications(list);
          return;
        }

        const newlyArrivedUnread: AppNotification[] = [];
        for (const n of list) {
          if (!seenNotifIdsRef.current.has(n.id)) {
            seenNotifIdsRef.current.add(n.id);
            if (!n.isRead) {
              newlyArrivedUnread.push(n);
            }
          }
        }

        setNotifications(list);

        if (newlyArrivedUnread.length > 0) {
          const isTabFocused =
            typeof document !== 'undefined' &&
            document.visibilityState === 'visible' &&
            document.hasFocus();

          for (const n of newlyArrivedUnread) {
            pushPopupAlert(n);
            playNotificationChime();

            if (!isTabFocused && getBrowserNotificationPermission() === 'granted') {
              const activeLang = langRef.current;
              void showDeviceNotification({
                title: activeLang === 'ar' ? n.titleAr : n.titleEn,
                body: (activeLang === 'ar' ? n.bodyAr : n.bodyEn) || '',
                tag: `linsora-${n.type}-${n.linkTargetId || n.id}`,
                linkView: n.linkView,
                linkTargetId: n.linkTargetId,
                notificationId: n.id,
                lang: activeLang,
              });
            }
          }
        }
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'notifications');
      }
    );

    return unsub;
  }, [authReady, firebaseUser?.uid, pushPopupAlert]);

  // Live conversations listener for dedicated unread messages count & instant chat popups
  useEffect(() => {
    const uid = firebaseUser?.uid;
    seenConvTimestampsRef.current = new Map();
    convBootstrappedRef.current = false;

    if (!authReady || !uid) {
      setConversations([]);
      return;
    }

    const q = query(
      collection(db, 'conversations'),
      where('participantIds', 'array-contains', uid),
      limit(40)
    );

    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as Conversation)
          .sort((a, b) => (b.lastMessageAt || '').localeCompare(a.lastMessageAt || ''));

        setConversations(list);

        if (!convBootstrappedRef.current) {
          list.forEach((c) => seenConvTimestampsRef.current.set(c.id, c.lastMessageAt || ''));
          convBootstrappedRef.current = true;
          return;
        }

        const isTabFocused =
          typeof document !== 'undefined' &&
          document.visibilityState === 'visible' &&
          document.hasFocus();

        for (const c of list) {
          const prevTs = seenConvTimestampsRef.current.get(c.id) || '';
          const currTs = c.lastMessageAt || '';
          if (currTs && currTs !== prevTs) {
            seenConvTimestampsRef.current.set(c.id, currTs);
            const myUnread =
              c.clientId === uid
                ? c.clientUnreadCount || 0
                : c.photographerUnreadCount || 0;

            if (c.lastSenderId && c.lastSenderId !== uid && myUnread > 0) {
              const viewingSameChat =
                isTabFocused &&
                currentViewRef.current === 'chat' &&
                activeConversationIdRef.current === c.id;

              if (viewingSameChat) {
                void markConversationRead(c, uid);
                continue;
              }

              const otherName =
                c.clientId === uid ? c.photographerName : c.clientName;
              const syntheticNotif: AppNotification = {
                id: `chatmsg_${c.id}_${currTs}`,
                recipientId: uid,
                type: 'message',
                titleAr: `رسالة جديدة من ${otherName}`,
                titleEn: `New message from ${otherName}`,
                bodyAr: c.lastMessageText || 'لديك رسالة جديدة',
                bodyEn: c.lastMessageText || 'You have a new message',
                linkView: 'chat',
                linkTargetId: c.id,
                isRead: false,
                createdAt: currTs,
              };

              pushPopupAlert(syntheticNotif);
              playNotificationChime();

              if (!isTabFocused && getBrowserNotificationPermission() === 'granted') {
                const activeLang = langRef.current;
                void showDeviceNotification({
                  title: activeLang === 'ar' ? syntheticNotif.titleAr : syntheticNotif.titleEn,
                  body:
                    (activeLang === 'ar' ? syntheticNotif.bodyAr : syntheticNotif.bodyEn) || '',
                  tag: `linsora-chat-${c.id}`,
                  linkView: 'chat',
                  linkTargetId: c.id,
                  lang: activeLang,
                });
              }
            }
          }
        }
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'conversations');
      }
    );

    return unsub;
  }, [authReady, firebaseUser?.uid, pushPopupAlert]);

  const isAdmin = Boolean(
    adminRecord ||
      (Boolean(BOOTSTRAP_ADMIN_EMAIL) &&
        (firebaseUser?.email || '').toLowerCase() === BOOTSTRAP_ADMIN_EMAIL &&
        firebaseUser?.emailVerified)
  );

  // Auto-provision admin studio access, live starter catalog (no fake users), & adminNotifyUids
  useEffect(() => {
    const uid = firebaseUser?.uid;
    if (!authReady || !uid || !isAdmin) return;
    if (adminSetupDoneRef.current === uid) return;
    if (loadingPublicData) return;

    adminSetupDoneRef.current = uid;
    const hasPhotographer = fsPhotographers.some((p) => p.uid === uid);
    if (!hasPhotographer) {
      void ensureAdminPhotographerProfile({
        uid,
        userProfile,
        displayName: firebaseUser.displayName || undefined,
        avatarUrl: firebaseUser.photoURL || undefined,
        fallbackPackageId: fsPlatformSettings?.fallbackPackageId || 'pkg_vip',
      }).catch(() => {});
    }

    const needsPackages = fsPackages.length === 0;
    const needsFeatures = fsFeatureDefs.length === 0;
    const needsSettingsClean =
      !fsPlatformSettings ||
      fsPlatformSettings.demoEnabled === true ||
      Boolean(fsPlatformSettings.announcementAr?.startsWith('الوضع التجريبي مفعل')) ||
      !(fsPlatformSettings.adminNotifyUids || []).includes(uid);

    if (needsPackages || needsFeatures || needsSettingsClean) {
      const nextNotifyUids = Array.from(
        new Set([...(fsPlatformSettings?.adminNotifyUids || []), uid])
      ).slice(0, 30);
      void ensureLiveStarterCatalog({
        writePackages: needsPackages,
        writeFeatures: needsFeatures,
        writeSettings: needsSettingsClean,
        existingSettings: {
          ...(fsPlatformSettings || starterCatalog.settings),
          adminNotifyUids: nextNotifyUids,
        },
      }).catch(() => {});
    }
  }, [
    authReady,
    firebaseUser,
    isAdmin,
    loadingPublicData,
    fsPackages.length,
    fsFeatureDefs.length,
    fsPhotographers,
    fsPlatformSettings,
    starterCatalog.settings,
    userProfile,
  ]);

  const needsOnboarding = Boolean(
    authReady &&
      firebaseUser &&
      (!userProfile || !userProfile.username || userProfile.onboardingCompleted === false)
  );

  useEffect(() => {
    const uid = firebaseUser?.uid;
    if (!uid) {
      promptedOnboardingUidRef.current = null;
      setOnboardingModalOpen(false);
      return;
    }
    if (needsOnboarding && !authModalOpen && promptedOnboardingUidRef.current !== uid) {
      promptedOnboardingUidRef.current = uid;
      setOnboardingModalOpen(true);
    }
  }, [firebaseUser?.uid, needsOnboarding, authModalOpen]);

  const lockAdminVault = useCallback(() => {
    const tok = adminVaultToken;
    const fbUser = firebaseUser;
    setAdminVaultToken(null);
    if (tok && fbUser) {
      void fbUser
        .getIdToken()
        .then((idToken) =>
          fetch(buildApiUrl('/api/admin/auth/logout'), {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${idToken}`,
              'X-Admin-Vault-Token': tok,
              Accept: 'application/json',
            },
          })
        )
        .catch(() => {});
    }
  }, [adminVaultToken, firebaseUser]);

  const signOut = useCallback(async () => {
    if (adminVaultToken && firebaseUser) {
      try {
        const idToken = await firebaseUser.getIdToken();
        await fetch(buildApiUrl('/api/admin/auth/logout'), {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${idToken}`,
            'X-Admin-Vault-Token': adminVaultToken,
            Accept: 'application/json',
          },
        }).catch(() => {});
      } catch {
        // Ignore vault logout error during Firebase signOut
      }
    }
    await fbSignOut(auth);
    setUserProfile(null);
    setAdminRecord(null);
    setAdminVaultToken(null);
    setOnboardingModalOpen(false);
    setCurrentView('home');
    notifyToast(lang === 'ar' ? 'تم تسجيل الخروج بنجاح' : 'Signed out successfully', 'info');
  }, [adminVaultToken, firebaseUser, lang, notifyToast]);

  const unreadNotificationsCount = notifications.filter((n) => !n.isRead).length;
  const unreadMessagesCount = useMemo(() => {
    const uid = firebaseUser?.uid;
    if (!uid) return 0;
    return conversations.reduce((sum, c) => {
      const unread =
        c.clientId === uid ? c.clientUnreadCount || 0 : c.photographerUnreadCount || 0;
      return sum + Math.max(0, unread);
    }, 0);
  }, [conversations, firebaseUser?.uid]);

  useEffect(() => {
    const baseTitle = 'LINSORA | لينسورا — Photographers · Photoshoots · Creators';
    const total = unreadNotificationsCount + unreadMessagesCount;
    if (total > 0) {
      const countText = total > 9 ? '9+' : String(total);
      document.title = `(${countText}) ${
        unreadMessagesCount > 0
          ? lang === 'ar'
            ? 'رسالة جديدة'
            : 'New Message'
          : lang === 'ar'
          ? 'إشعار جديد'
          : 'New Notification'
      } — LINSORA`;
    } else {
      document.title = baseTitle;
    }
  }, [unreadNotificationsCount, unreadMessagesCount, lang]);

  return (
    <AppContext.Provider
      value={{
        lang,
        setLang,
        theme,
        setTheme,
        authReady,
        firebaseUser,
        userProfile,
        setUserProfile,
        refreshMyProfile,
        isAdmin,
        adminRecord,
        adminVaultToken,
        setAdminVaultToken,
        lockAdminVault,
        packages,
        featureDefinitions,
        batches,
        photographers,
        platformSettings,
        demoEnabled,
        isUsingDemoData,
        prototypeData,
        toggleDemoMode,
        notifications,
        unreadNotificationsCount,
        conversations,
        unreadMessagesCount,
        currentView,
        navigateTo,
        selectedPhotographerId,
        setSelectedPhotographerId,
        selectedVideoId,
        setSelectedVideoId,
        profileInitialTab,
        setProfileInitialTab,
        activeConversationId,
        setActiveConversationId,
        authModalOpen,
        authModalInitialTab,
        openAuthModal,
        closeAuthModal,
        needsOnboarding,
        onboardingModalOpen,
        openOnboardingModal,
        closeOnboardingModal,
        signOut,
        notifyToast,
        toasts,
        popupAlerts,
        dismissPopupAlert,
        openPopupNotification,
        browserNotifPermission,
        notifSoundEnabled,
        toggleNotifSound,
        pushSubscribed,
        vapidConfigured,
        enableDeviceNotifications,
        sendTestDeviceNotification,
        loadingPublicData,
        searchInitialQuery,
        setSearchInitialQuery,
        plansGateReason,
        openPlansWithReason,
        clearPlansGateReason,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
