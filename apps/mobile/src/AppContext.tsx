import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import type { Draft, Entry } from '@forma/domain';
import { attachAvatarToRarity, normalizeCloudHandle } from '@forma/domain/cloudMedia';
import { mergeJournalRows, type SyncRow } from '@forma/domain/cloudSync';
import { getDietProfile, type DietProfile } from '@forma/domain/diets';
import { computeGamification } from '@forma/domain/gamification';
import {
  computeDailyTargets,
  DEFAULT_USER_PROFILE,
  normalizeUserProfile,
  ONBOARDING_NAME,
  parseUserProfile,
  serializeUserProfile,
  type DailyNutritionTargets,
  type UserProfileConfig,
} from '@forma/domain/onboarding';
import {
  DEFAULT_PREFERENCES,
  normalizePreferences,
  parsePreferences,
  PREFERENCES_NAME,
  serializePreferences,
  type UserPreferences,
} from '@forma/domain/preferences';
import {
  ensureOwnProfileSynced,
  fetchIncomingLiveWorkoutInvites,
  getCloudSession,
  getCloudStorageUsage,
  getProfilesByIds,
  isCloudConfigured,
  isCloudMediaUri,
  listFriendships,
  pullJournalFromCloud,
  pushJournalToCloud,
  refreshCloudSession,
  type CloudFriendship,
  type CloudStorageUsage,
  type IncomingWorkoutInvite,
  type PublicProfile,
  type StoredSession,
} from './cloud';

export type IncomingFriendRequest = {
  friendship: CloudFriendship;
  profile?: PublicProfile;
};
import { appAlert } from './DialogContext';
import {
  readConnectedWearables,
  readWatchDashboardSnapshot,
  requestWatchBluetoothPermission,
  syncFromHealthConnect,
  type WatchDashboardSnapshot,
  type WearableDevice,
  type WearableScanResult,
} from './healthConnect';
import { translate, type I18nKey } from './i18n';
import { compressAvatarForCloud } from './photoCache';
import { resolveTheme, type AppTheme } from './theme';

const watchKeyOf = (d: WearableDevice) => `${d.name}|${d.addressTail}`;

const EMPTY_WEARABLES: WearableScanResult = {
  permissionGranted: false,
  bluetoothEnabled: false,
  devices: [],
};

const todayIsoLocal = (): string => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

export type AppContextValue = {
  prefs: UserPreferences;
  theme: AppTheme;
  profile: UserProfileConfig;
  diet: DietProfile;
  targets: DailyNutritionTargets;
  cloudSession: StoredSession | null;
  cloudProfileHandle: string | null;
  cloudProfileError: string | null;
  cloudProfileSyncing: boolean;
  cloudSyncing: boolean;
  cloudLastSyncAt: number | null;
  cloudSyncError: string | null;
  storageUsage: CloudStorageUsage | null;
  incomingFriendRequests: IncomingFriendRequest[];
  incomingWorkoutInvites: IncomingWorkoutInvite[];
  inboxCount: number;
  inboxLoading: boolean;
  wearables: WearableScanResult;
  watchSnap: WatchDashboardSnapshot | null;
  watchBusy: boolean;
  connectedWatchName?: string;
  updatePrefs: (
    next: Partial<UserPreferences> | ((prev: UserPreferences) => UserPreferences),
  ) => Promise<void>;
  updateProfile: (
    next: Partial<UserProfileConfig> | ((prev: UserProfileConfig) => UserProfileConfig),
  ) => Promise<void>;
  reloadCloudSession: () => Promise<StoredSession | null>;
  syncOwnProfileNow: () => Promise<string | null>;
  syncJournalNow: () => Promise<void>;
  refreshStorageUsage: () => Promise<void>;
  refreshInbox: () => Promise<void>;
  refreshWatchSilent: () => Promise<void>;
  connectWatchBluetooth: () => Promise<void>;
  syncWatchNow: (saveFn?: (draft: Draft) => Promise<Entry>) => Promise<void>;
  t: (key: I18nKey) => string;
};

const fallbackValue: AppContextValue = {
  prefs: DEFAULT_PREFERENCES,
  theme: resolveTheme(DEFAULT_PREFERENCES.uiStyle, DEFAULT_PREFERENCES.colorScheme),
  profile: DEFAULT_USER_PROFILE,
  diet: getDietProfile(DEFAULT_USER_PROFILE.dietId),
  targets: computeDailyTargets(DEFAULT_USER_PROFILE),
  cloudSession: null,
  cloudProfileHandle: null,
  cloudProfileError: null,
  cloudProfileSyncing: false,
  cloudSyncing: false,
  cloudLastSyncAt: null,
  cloudSyncError: null,
  storageUsage: null,
  incomingFriendRequests: [],
  incomingWorkoutInvites: [],
  inboxCount: 0,
  inboxLoading: false,
  wearables: EMPTY_WEARABLES,
  watchSnap: null,
  watchBusy: false,
  connectedWatchName: undefined,
  updatePrefs: async () => undefined,
  updateProfile: async () => undefined,
  reloadCloudSession: async () => null,
  syncOwnProfileNow: async () => null,
  syncJournalNow: async () => undefined,
  refreshStorageUsage: async () => undefined,
  refreshInbox: async () => undefined,
  refreshWatchSilent: async () => undefined,
  connectWatchBluetooth: async () => undefined,
  syncWatchNow: async () => undefined,
  t: (key) => translate(DEFAULT_PREFERENCES.locale, key),
};

const AppContext = createContext<AppContextValue>(fallbackValue);

export function AppProvider({
  all,
  save,
  listRawForSync,
  applyRemoteRows,
  onAfterSync,
  children,
}: {
  all: Entry[];
  save: (draft: Draft) => Promise<Entry>;
  listRawForSync?: () => Promise<SyncRow[]>;
  applyRemoteRows?: (rows: readonly SyncRow[]) => Promise<number>;
  onAfterSync?: () => Promise<void>;
  children: React.ReactNode;
}): React.ReactElement {
  const existingPrefs = useMemo(
    () => all.find((e) => e.kind === 'planner' && e.name === PREFERENCES_NAME),
    [all],
  );
  const existingProfile = useMemo(
    () => all.find((e) => e.kind === 'planner' && e.name === ONBOARDING_NAME),
    [all],
  );
  const existingPubProfile = useMemo(
    () => all.find((e) => e.kind === 'planner' && e.name === 'Profil v1'),
    [all],
  );

  const prefs = useMemo(
    () => parsePreferences(existingPrefs?.settings),
    [existingPrefs?.settings],
  );
  const profile = useMemo(
    () => parseUserProfile(existingProfile?.settings),
    [existingProfile?.settings],
  );
  const theme = useMemo(
    () => resolveTheme(prefs.uiStyle, prefs.colorScheme),
    [prefs.uiStyle, prefs.colorScheme],
  );
  const diet = useMemo(() => getDietProfile(profile.dietId), [profile.dietId]);
  const targets = useMemo(() => computeDailyTargets(profile), [profile]);

  const [cloudSession, setCloudSession] = useState<StoredSession | null>(null);
  const [cloudProfileHandle, setCloudProfileHandle] = useState<string | null>(null);
  const [cloudProfileError, setCloudProfileError] = useState<string | null>(null);
  const [cloudProfileSyncing, setCloudProfileSyncing] = useState(false);
  const [cloudSyncing, setCloudSyncing] = useState(false);
  const [cloudLastSyncAt, setCloudLastSyncAt] = useState<number | null>(null);
  const [cloudSyncError, setCloudSyncError] = useState<string | null>(null);
  const [storageUsage, setStorageUsage] = useState<CloudStorageUsage | null>(null);
  const syncBusyRef = useRef(false);
  const [incomingFriendRequests, setIncomingFriendRequests] = useState<IncomingFriendRequest[]>([]);
  const [incomingWorkoutInvites, setIncomingWorkoutInvites] = useState<IncomingWorkoutInvite[]>([]);
  const [inboxLoading, setInboxLoading] = useState(false);
  const lastProfileSyncSigRef = useRef<string>('');

  // Shared Watch & Health Connect live snapshot (visible across Today, Progress, Growth)
  const [wearables, setWearables] = useState<WearableScanResult>(EMPTY_WEARABLES);
  const [watchSnap, setWatchSnap] = useState<WatchDashboardSnapshot | null>(null);
  const [watchBusy, setWatchBusy] = useState(false);

  const reloadCloudSession = useCallback(async () => {
    const s = (await refreshCloudSession()) ?? (await getCloudSession());
    setCloudSession(s);
    if (!s) {
      setCloudProfileHandle(null);
      setCloudProfileError(null);
      setIncomingFriendRequests([]);
      setIncomingWorkoutInvites([]);
      lastProfileSyncSigRef.current = '';
    }
    return s;
  }, []);

  useEffect(() => {
    void reloadCloudSession();
  }, [reloadCloudSession]);

  const refreshWatchSilent = useCallback(async () => {
    const [bt, hc] = await Promise.all([
      readConnectedWearables().catch(() => EMPTY_WEARABLES),
      readWatchDashboardSnapshot(false).catch(() => null),
    ]);
    setWearables(bt);
    if (hc) setWatchSnap(hc);
  }, []);

  useEffect(() => {
    void refreshWatchSilent();
    const timer = setInterval(() => {
      void refreshWatchSilent();
    }, 180000);
    const subState = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void refreshWatchSilent();
      }
    });
    return () => {
      clearInterval(timer);
      subState.remove();
    };
  }, [refreshWatchSilent]);

  const connectWatchBluetooth = useCallback(async () => {
    const granted = await requestWatchBluetoothPermission();
    const bt = await readConnectedWearables().catch(() => EMPTY_WEARABLES);
    setWearables(bt);
    if (!granted) {
      appAlert('Bluetooth oprávnění', 'Bez povolení nelze zobrazit název a baterii hodinek.');
    } else if (!bt.bluetoothEnabled) {
      appAlert('Bluetooth vypnutý', 'Zapni Bluetooth v telefonu pro načtení spárovaných hodinek.');
    }
  }, []);

  const syncWatchNow = useCallback(
    async (saveFn?: (draft: Draft) => Promise<Entry>) => {
      if (watchBusy) return;
      setWatchBusy(true);
      try {
        const res = await syncFromHealthConnect(saveFn ?? save);
        await refreshWatchSilent();
        appAlert(res.available ? 'Hodinky synchronizovány' : 'Health Connect', res.message);
      } catch {
        appAlert('Chyba synchronizace', 'Nepodařilo se načíst data z Health Connect.');
      } finally {
        setWatchBusy(false);
      }
    },
    [refreshWatchSilent, save, watchBusy],
  );

  const connectedWatchName = useMemo(() => {
    const devices = wearables.devices;
    const picked = prefs.selectedWatchKey
      ? devices.find((d) => watchKeyOf(d) === prefs.selectedWatchKey)
      : undefined;
    const active = picked ?? devices.find((d) => d.connected) ?? devices[0];
    if (active) {
      const k = watchKeyOf(active);
      return prefs.watchAliases?.[k] || active.name;
    }
    return watchSnap?.sourceApp;
  }, [wearables.devices, prefs.selectedWatchKey, prefs.watchAliases, watchSnap?.sourceApp]);

  const refreshStorageUsage = useCallback(async () => {
    if (!isCloudConfigured() || !cloudSession) {
      setStorageUsage(null);
      return;
    }
    try {
      const usage = await getCloudStorageUsage();
      if (usage) setStorageUsage(usage);
    } catch {
      // Offline safe
    }
  }, [cloudSession]);

  const syncJournalNow = useCallback(async () => {
    if (!isCloudConfigured() || !cloudSession || !listRawForSync || !applyRemoteRows) return;
    if (syncBusyRef.current) return;
    syncBusyRef.current = true;
    setCloudSyncing(true);
    try {
      const [localRows, pulled] = await Promise.all([
        listRawForSync(),
        pullJournalFromCloud(0),
      ]);
      const { toApplyLocally, toPushRemotely } = mergeJournalRows(localRows, pulled.entries);
      if (toPushRemotely.length > 0) {
        for (let i = 0; i < toPushRemotely.length; i += 200) {
          await pushJournalToCloud(toPushRemotely.slice(i, i + 200));
        }
      }
      if (toApplyLocally.length > 0) {
        await applyRemoteRows(toApplyLocally);
        if (onAfterSync) await onAfterSync();
      }
      setCloudLastSyncAt(Date.now());
      setCloudSyncError(null);
      void refreshStorageUsage();
    } catch (err) {
      setCloudSyncError(err instanceof Error ? err.message : 'Synchronizace se serverem selhala.');
    } finally {
      syncBusyRef.current = false;
      setCloudSyncing(false);
    }
  }, [applyRemoteRows, cloudSession, listRawForSync, onAfterSync, refreshStorageUsage]);

  useEffect(() => {
    if (!isCloudConfigured() || !cloudSession) return;
    const timer = setTimeout(() => {
      void syncJournalNow();
    }, 1800);
    return () => clearTimeout(timer);
  }, [all, cloudSession, syncJournalNow]);

  useEffect(() => {
    if (!isCloudConfigured() || !cloudSession) return;
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') void syncJournalNow();
    });
    return () => sub.remove();
  }, [cloudSession, syncJournalNow]);

  const syncOwnProfileNow = useCallback(async (): Promise<string | null> => {
    if (!isCloudConfigured()) return null;
    const session = (await refreshCloudSession()) ?? cloudSession;
    if (!session) return null;

    setCloudProfileSyncing(true);
    try {
      let rawHandle = profile.handle;
      let rawDisplayName = profile.displayName;
      let bio = '';
      let avatarStyle = 'ice';
      let avatarUri: string | undefined;

      if (existingPubProfile?.settings) {
        try {
          const parsed = JSON.parse(existingPubProfile.settings) as Record<string, unknown>;
          if (typeof parsed.handle === 'string' && parsed.handle.trim()) rawHandle = parsed.handle;
          if (typeof parsed.displayName === 'string' && parsed.displayName.trim()) {
            rawDisplayName = parsed.displayName;
          }
          if (typeof parsed.bio === 'string') bio = parsed.bio;
          if (typeof parsed.avatarStyle === 'string' && parsed.avatarStyle.trim()) {
            avatarStyle = parsed.avatarStyle;
          }
          if (typeof parsed.avatarUri === 'string' && (parsed.avatarUri.startsWith('file://') || isCloudMediaUri(parsed.avatarUri))) {
            avatarUri = parsed.avatarUri;
          }
        } catch {
          // ignore invalid local json
        }
      }

      const displayName = (rawDisplayName || session.email?.split('@')[0] || 'Můj profil').trim();
      const handle = normalizeCloudHandle(rawHandle, displayName || session.email);
      const gami = computeGamification(all, todayIsoLocal());
      const avatarUrl = typeof avatarUri === 'string' && isCloudMediaUri(avatarUri) ? avatarUri : undefined;
      const avatarB64 = !avatarUrl && avatarUri ? await compressAvatarForCloud(avatarUri) : undefined;
      const raritySummary = attachAvatarToRarity(gami.rarityCounts, avatarB64);

      const syncedHandle = await ensureOwnProfileSynced({
        handle,
        display_name: displayName.slice(0, 48),
        bio: bio.slice(0, 280),
        avatar_style: avatarStyle,
        avatar_url: avatarUrl ?? null,
        level: gami.level,
        rarity_summary: raritySummary,
      });
      if (syncedHandle) {
        setCloudProfileHandle(syncedHandle);
        setCloudProfileError(null);
        lastProfileSyncSigRef.current = `${session.user_id}|${handle}|${displayName}|${bio}|${avatarStyle}|${gami.level}|${avatarUri ?? ''}`;
      }
      return syncedHandle;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Nepodařilo se synchronizovat veřejný profil.';
      setCloudProfileError(msg);
      throw err;
    } finally {
      setCloudProfileSyncing(false);
    }
  }, [all, cloudSession, existingPubProfile?.settings, profile.displayName, profile.handle]);

  // Automatically register/sync signed-in user into Supabase public_profiles so @handle always exists!
  useEffect(() => {
    if (!isCloudConfigured() || !cloudSession) return;

    let rawHandle = profile.handle ?? '';
    let rawDisplayName = profile.displayName ?? '';
    let bio = '';
    let avatarStyle = 'ice';
    let avatarUri = '';
    if (existingPubProfile?.settings) {
      try {
        const parsed = JSON.parse(existingPubProfile.settings) as Record<string, unknown>;
        if (typeof parsed.handle === 'string' && parsed.handle.trim()) rawHandle = parsed.handle;
        if (typeof parsed.displayName === 'string' && parsed.displayName.trim()) {
          rawDisplayName = parsed.displayName;
        }
        if (typeof parsed.bio === 'string') bio = parsed.bio;
        if (typeof parsed.avatarStyle === 'string') avatarStyle = parsed.avatarStyle;
        if (typeof parsed.avatarUri === 'string') avatarUri = parsed.avatarUri;
      } catch {
        // ignore
      }
    }
    const gami = computeGamification(all, todayIsoLocal());
    const sig = `${cloudSession.user_id}|${rawHandle}|${rawDisplayName}|${bio}|${avatarStyle}|${gami.level}|${avatarUri}`;
    if (sig === lastProfileSyncSigRef.current) return;

    let alive = true;
    const timer = setTimeout(() => {
      void syncOwnProfileNow()
        .then((h) => {
          if (alive && h) lastProfileSyncSigRef.current = sig;
        })
        .catch(() => {
          // cloudProfileError is already populated for visible status / retry button
        });
    }, 500);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [all, cloudSession, existingPubProfile?.settings, profile.displayName, profile.handle, syncOwnProfileNow]);

  const updatePrefs = useCallback(
    async (
      next: Partial<UserPreferences> | ((prev: UserPreferences) => UserPreferences),
    ) => {
      const merged = typeof next === 'function' ? next(prefs) : { ...prefs, ...next };
      const normalized = normalizePreferences(merged);
      await save({
        id: existingPrefs?.id,
        kind: 'planner',
        name: PREFERENCES_NAME,
        settings: serializePreferences(normalized),
      });
    },
    [existingPrefs?.id, prefs, save],
  );

  const updateProfile = useCallback(
    async (
      next: Partial<UserProfileConfig> | ((prev: UserProfileConfig) => UserProfileConfig),
    ) => {
      const merged = typeof next === 'function' ? next(profile) : { ...profile, ...next };
      const normalized = normalizeUserProfile(merged);
      await save({
        id: existingProfile?.id,
        kind: 'planner',
        name: ONBOARDING_NAME,
        settings: serializeUserProfile(normalized),
      });
    },
    [existingProfile?.id, profile, save],
  );

  const t = useCallback(
    (key: I18nKey) => translate(prefs.locale, key),
    [prefs.locale],
  );

  const activeLiveRoomId = useMemo(() => {
    const activeW = all.find((e) => e.kind === 'workout' && !e.ended);
    if (!activeW?.settings) return null;
    try {
      const cfg = JSON.parse(activeW.settings) as { liveRoomId?: unknown };
      return typeof cfg.liveRoomId === 'string' && cfg.liveRoomId.trim() ? cfg.liveRoomId.trim() : null;
    } catch {
      return null;
    }
  }, [all]);

  const refreshInbox = useCallback(async () => {
    if (!isCloudConfigured() || !cloudSession) {
      setIncomingFriendRequests([]);
      setIncomingWorkoutInvites([]);
      return;
    }
    setInboxLoading(true);
    try {
      const [friendships, invites] = await Promise.all([
        listFriendships().catch(() => [] as CloudFriendship[]),
        fetchIncomingLiveWorkoutInvites(activeLiveRoomId).catch(() => [] as IncomingWorkoutInvite[]),
      ]);
      const pendingReqs = friendships.filter(
        (f) => f.status === 'pending' && f.addressee_id === cloudSession.user_id,
      );
      const reqIds = Array.from(new Set(pendingReqs.map((r) => r.requester_id)));
      const reqProfs = reqIds.length > 0 ? await getProfilesByIds(reqIds).catch(() => [] as PublicProfile[]) : [];
      const reqMap = new Map<string, PublicProfile>();
      for (const p of reqProfs) reqMap.set(p.id, p);
      setIncomingFriendRequests(pendingReqs.map((f) => ({ friendship: f, profile: reqMap.get(f.requester_id) })));
      setIncomingWorkoutInvites(invites);
    } catch {
      // Offline-safe: keep existing inbox state
    } finally {
      setInboxLoading(false);
    }
  }, [activeLiveRoomId, cloudSession]);

  useEffect(() => {
    if (!isCloudConfigured() || !cloudSession) return;
    void refreshInbox();
    const timer = setInterval(() => {
      void refreshInbox();
    }, 15000);
    const subState = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void refreshInbox();
      }
    });
    return () => {
      clearInterval(timer);
      subState.remove();
    };
  }, [cloudSession, refreshInbox]);

  const inboxCount = incomingFriendRequests.length + incomingWorkoutInvites.length;

  const value = useMemo<AppContextValue>(
    () => ({
      prefs,
      theme,
      profile,
      diet,
      targets,
      cloudSession,
      cloudProfileHandle,
      cloudProfileError,
      cloudProfileSyncing,
      cloudSyncing,
      cloudLastSyncAt,
      cloudSyncError,
      storageUsage,
      incomingFriendRequests,
      incomingWorkoutInvites,
      inboxCount,
      inboxLoading,
      wearables,
      watchSnap,
      watchBusy,
      connectedWatchName,
      updatePrefs,
      updateProfile,
      reloadCloudSession,
      syncOwnProfileNow,
      syncJournalNow,
      refreshStorageUsage,
      refreshInbox,
      refreshWatchSilent,
      connectWatchBluetooth,
      syncWatchNow,
      t,
    }),
    [
      prefs,
      theme,
      profile,
      diet,
      targets,
      cloudSession,
      cloudProfileHandle,
      cloudProfileError,
      cloudProfileSyncing,
      cloudSyncing,
      cloudLastSyncAt,
      cloudSyncError,
      storageUsage,
      incomingFriendRequests,
      incomingWorkoutInvites,
      inboxCount,
      inboxLoading,
      wearables,
      watchSnap,
      watchBusy,
      connectedWatchName,
      updatePrefs,
      updateProfile,
      reloadCloudSession,
      syncOwnProfileNow,
      syncJournalNow,
      refreshStorageUsage,
      refreshInbox,
      refreshWatchSilent,
      connectWatchBluetooth,
      syncWatchNow,
      t,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  return useContext(AppContext);
}
