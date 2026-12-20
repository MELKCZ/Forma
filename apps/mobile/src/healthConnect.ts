import { NativeModules, PermissionsAndroid, Platform } from 'react-native';
import type { Draft } from '@forma/domain';
import type { SleepStageSummary, WatchSleepSession } from '@forma/domain/sleep';
import type { WatchStepsDay } from '@forma/domain/steps';
import {
  getSdkStatus,
  initialize,
  openHealthConnectSettings,
  readRecords,
  requestPermission,
  SdkAvailabilityStatus,
} from 'react-native-health-connect';

export type WearableDevice = {
  name: string;
  addressTail: string;
  connected: boolean;
  batteryPct: number | null;
  brand: string;
};

export type WearableScanResult = {
  permissionGranted: boolean;
  bluetoothEnabled: boolean;
  devices: WearableDevice[];
};

export type WatchDashboardSnapshot = {
  available: boolean;
  sourceApp?: string;
  stepsToday?: number;
  stepsHistory: WatchStepsDay[];
  heartRateLatest?: number;
  heartRateAvg?: number;
  heartRateMin?: number;
  activeCalories?: number;
  sleepSessions: WatchSleepSession[];
  latestSleepHours?: number;
  weightKg?: number;
  heightCm?: number;
  workoutsFound: number;
  syncedAt: number;
};

export type HealthSyncResult = {
  available: boolean;
  stepsToday?: number;
  sleepHours?: number;
  weightKg?: number;
  heightCm?: number;
  heartRateAvg?: number;
  activeCalories?: number;
  workoutsFound: number;
  importedCount: number;
  message: string;
};

const watchBridge = NativeModules.WatchBridge as
  | { getConnectedWearables?: () => Promise<WearableScanResult> }
  | undefined;

function mapOriginApp(pkg?: string): string | undefined {
  if (!pkg) return undefined;
  const low = pkg.toLowerCase();
  if (low.includes('sec.android.app.shealth') || low.includes('samsung')) return 'Samsung Health';
  if (low.includes('xiaomi') || low.includes('wearable')) return 'Xiaomi Mi Fitness';
  if (low.includes('huami') || low.includes('zepp')) return 'Zepp / Amazfit';
  if (low.includes('google.android.apps.fitness')) return 'Google Fit';
  if (low.includes('garmin')) return 'Garmin Connect';
  if (low.includes('huawei')) return 'Huawei Health';
  if (low.includes('fitbit')) return 'Fitbit';
  return 'Health Connect';
}

export async function requestWatchBluetoothPermission(): Promise<boolean> {
  if (Platform.OS !== 'android') return false;
  if (Platform.Version < 31) return true;
  try {
    const res = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT, {
      title: 'Připojení chytrých hodinek',
      message: 'Forma přečte název a baterii tvých spárovaných hodinek (např. Galaxy Watch, Xiaomi Band).',
      buttonPositive: 'Povolit',
      buttonNegative: 'Zrušit',
    });
    return res === PermissionsAndroid.RESULTS.GRANTED;
  } catch {
    return false;
  }
}

export async function readConnectedWearables(): Promise<WearableScanResult> {
  if (Platform.OS !== 'android' || !watchBridge?.getConnectedWearables) {
    return { permissionGranted: false, bluetoothEnabled: false, devices: [] };
  }
  try {
    return await watchBridge.getConnectedWearables();
  } catch {
    return { permissionGranted: false, bluetoothEnabled: false, devices: [] };
  }
}

export async function checkHealthConnectAvailable(): Promise<boolean> {
  if (Platform.OS !== 'android') return false;
  try {
    const status = await getSdkStatus();
    return status === SdkAvailabilityStatus.SDK_AVAILABLE;
  } catch {
    return false;
  }
}

export async function openHealthConnectApp(): Promise<void> {
  try {
    openHealthConnectSettings();
  } catch {
    // ignore
  }
}

function parseSleepStages(rawStages: unknown): SleepStageSummary | undefined {
  if (!Array.isArray(rawStages) || rawStages.length === 0) return undefined;
  let deepMs = 0;
  let remMs = 0;
  let lightMs = 0;
  let awakeMs = 0;
  for (const st of rawStages) {
    if (!st || typeof st !== 'object') continue;
    const item = st as { stage?: number; startTime?: string; endTime?: string };
    const s = item.startTime ? Date.parse(item.startTime) : NaN;
    const e = item.endTime ? Date.parse(item.endTime) : NaN;
    if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s) continue;
    const dur = e - s;
    // Health Connect stage enums: 1 AWAKE, 4 LIGHT, 5 DEEP, 6 REM
    if (item.stage === 5) deepMs += dur;
    else if (item.stage === 6) remMs += dur;
    else if (item.stage === 4) lightMs += dur;
    else if (item.stage === 1 || item.stage === 7) awakeMs += dur;
  }
  const total = deepMs + remMs + lightMs + awakeMs;
  if (total <= 0) return undefined;
  return {
    deepMin: Math.round(deepMs / 60000),
    remMin: Math.round(remMs / 60000),
    lightMin: Math.round(lightMs / 60000),
    awakeMin: Math.round(awakeMs / 60000),
  };
}

export async function readWatchDashboardSnapshot(promptPermissions = false): Promise<WatchDashboardSnapshot> {
  const base: WatchDashboardSnapshot = {
    available: false,
    stepsHistory: [],
    sleepSessions: [],
    workoutsFound: 0,
    syncedAt: Date.now(),
  };
  if (Platform.OS !== 'android') return base;
  const available = await checkHealthConnectAvailable();
  if (!available) return base;
  const ok = await initialize();
  if (!ok) return base;

  if (promptPermissions) {
    try {
      await requestPermission([
        { accessType: 'read', recordType: 'Steps' },
        { accessType: 'read', recordType: 'HeartRate' },
        { accessType: 'read', recordType: 'ActiveCaloriesBurned' },
        { accessType: 'read', recordType: 'SleepSession' },
        { accessType: 'read', recordType: 'Weight' },
        { accessType: 'read', recordType: 'Height' },
        { accessType: 'read', recordType: 'ExerciseSession' },
      ]);
    } catch {
      // user cancelled or partial grants
    }
  }

  const now = new Date();
  const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0);
  const last7d = new Date(now.getTime() - 7 * 24 * 3600 * 1000);
  const last14d = new Date(now.getTime() - 14 * 24 * 3600 * 1000);

  let sourceApp: string | undefined;
  let stepsToday: number | undefined;
  const stepsHistory: WatchStepsDay[] = [];
  let heartRateLatest: number | undefined;
  let heartRateAvg: number | undefined;
  let heartRateMin: number | undefined;
  let activeCalories: number | undefined;
  const sleepSessions: WatchSleepSession[] = [];
  let weightKg: number | undefined;
  let heightCm: number | undefined;
  let workoutsFound = 0;

  try {
    const stepsRes = await readRecords('Steps', {
      timeRangeFilter: { operator: 'between', startTime: last7d.toISOString(), endTime: now.toISOString() },
    });
    const recs = stepsRes.records ?? [];
    const byDay = new Map<string, { steps: number; app?: string }>();
    const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    for (const r of recs) {
      const cnt = r.count ?? 0;
      if (cnt <= 0) continue;
      const app = mapOriginApp(r.metadata?.dataOrigin);
      if (!sourceApp && app) sourceApp = app;
      const ms = Date.parse(r.endTime || r.startTime || '');
      const d = Number.isFinite(ms) ? new Date(ms) : now;
      const dKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const prev = byDay.get(dKey) ?? { steps: 0, app };
      prev.steps += cnt;
      if (!prev.app && app) prev.app = app;
      byDay.set(dKey, prev);
    }
    byDay.forEach((v, day) => {
      stepsHistory.push({ day, steps: Math.round(v.steps), sourceApp: v.app });
    });
    stepsHistory.sort((a, b) => a.day.localeCompare(b.day));
    const todayBucket = byDay.get(todayKey);
    if (todayBucket && todayBucket.steps > 0) stepsToday = Math.round(todayBucket.steps);
  } catch {
    // optional
  }

  try {
    const hrRes = await readRecords('HeartRate', {
      timeRangeFilter: { operator: 'between', startTime: startOfDay.toISOString(), endTime: now.toISOString() },
    });
    const samples: { bpm: number; t: number }[] = [];
    for (const r of hrRes.records ?? []) {
      if (!sourceApp && r.metadata?.dataOrigin) sourceApp = mapOriginApp(r.metadata.dataOrigin);
      for (const s of r.samples ?? []) {
        if (typeof s.beatsPerMinute === 'number' && s.beatsPerMinute > 25 && s.beatsPerMinute < 240) {
          samples.push({ bpm: s.beatsPerMinute, t: Date.parse(s.time) || 0 });
        }
      }
    }
    if (samples.length > 0) {
      samples.sort((a, b) => b.t - a.t);
      heartRateLatest = Math.round(samples[0].bpm);
      heartRateAvg = Math.round(samples.reduce((acc, x) => acc + x.bpm, 0) / samples.length);
      heartRateMin = Math.round(Math.min(...samples.map((x) => x.bpm)));
    }
  } catch {
    // optional
  }

  try {
    const calRes = await readRecords('ActiveCaloriesBurned', {
      timeRangeFilter: { operator: 'between', startTime: startOfDay.toISOString(), endTime: now.toISOString() },
    });
    const totalKcal = (calRes.records ?? []).reduce(
      (acc, r) => acc + (r.energy?.inKilocalories ?? 0),
      0,
    );
    if (totalKcal > 0) activeCalories = Math.round(totalKcal);
  } catch {
    // optional
  }

  try {
    const sleepRes = await readRecords('SleepSession', {
      timeRangeFilter: { operator: 'between', startTime: last7d.toISOString(), endTime: now.toISOString() },
    });
    for (const r of sleepRes.records ?? []) {
      const startMs = Date.parse(r.startTime);
      const endMs = Date.parse(r.endTime);
      if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) continue;
      const hrs = Math.round(((endMs - startMs) / 3600000) * 10) / 10;
      if (hrs <= 0.5 || hrs > 24) continue;
      const app = mapOriginApp(r.metadata?.dataOrigin);
      if (!sourceApp && app) sourceApp = app;
      sleepSessions.push({
        startTime: r.startTime,
        endTime: r.endTime,
        durationHours: hrs,
        sourceApp: app,
        stages: parseSleepStages((r as { stages?: unknown }).stages),
      });
    }
    sleepSessions.sort((a, b) => Date.parse(b.endTime) - Date.parse(a.endTime));
  } catch {
    // optional
  }

  try {
    const weightRes = await readRecords('Weight', {
      timeRangeFilter: { operator: 'between', startTime: last14d.toISOString(), endTime: now.toISOString() },
    });
    const latest = (weightRes.records ?? []).sort((a, b) => Date.parse(b.time) - Date.parse(a.time))[0];
    const kg = latest?.weight?.inKilograms;
    if (typeof kg === 'number' && kg >= 25 && kg <= 250) weightKg = Math.round(kg * 10) / 10;
  } catch {
    // optional
  }

  try {
    const heightRes = await readRecords('Height', {
      timeRangeFilter: { operator: 'between', startTime: last14d.toISOString(), endTime: now.toISOString() },
    });
    const latest = (heightRes.records ?? []).sort((a, b) => Date.parse(b.time) - Date.parse(a.time))[0];
    const meters = latest?.height?.inMeters;
    if (typeof meters === 'number' && meters >= 1 && meters <= 2.5) heightCm = Math.round(meters * 1000) / 10;
  } catch {
    // optional
  }

  try {
    const exRes = await readRecords('ExerciseSession', {
      timeRangeFilter: { operator: 'between', startTime: last14d.toISOString(), endTime: now.toISOString() },
    });
    workoutsFound = (exRes.records ?? []).length;
  } catch {
    // optional
  }

  return {
    available: true,
    sourceApp,
    stepsToday,
    stepsHistory,
    heartRateLatest,
    heartRateAvg,
    heartRateMin,
    activeCalories,
    sleepSessions,
    latestSleepHours: sleepSessions[0]?.durationHours,
    weightKg,
    heightCm,
    workoutsFound,
    syncedAt: Date.now(),
  };
}

export async function syncFromHealthConnect(
  save: (draft: Draft) => Promise<unknown>,
): Promise<HealthSyncResult> {
  const snap = await readWatchDashboardSnapshot(true);
  if (!snap.available) {
    return {
      available: false,
      workoutsFound: 0,
      importedCount: 0,
      message: 'Health Connect není na zařízení dostupný.',
    };
  }
  let importedCount = 0;
  if (snap.latestSleepHours !== undefined) {
    await save({ kind: 'sleep', name: 'Spánek (Health Connect)', value: snap.latestSleepHours });
    importedCount += 1;
  }
  if (snap.weightKg !== undefined) {
    await save({ kind: 'mass', name: 'Hmotnost (Health Connect)', value: snap.weightKg });
    importedCount += 1;
  }

  const parts: string[] = [];
  if (snap.stepsToday !== undefined) parts.push(`${snap.stepsToday} kroků dnes`);
  if (snap.heartRateAvg !== undefined) parts.push(`tep ø ${snap.heartRateAvg} bpm`);
  if (snap.activeCalories !== undefined) parts.push(`${snap.activeCalories} kcal aktivně`);
  if (snap.latestSleepHours !== undefined) parts.push(`spánek ${snap.latestSleepHours} h`);
  if (snap.weightKg !== undefined) parts.push(`váha ${snap.weightKg} kg`);
  if (snap.workoutsFound > 0) parts.push(`${snap.workoutsFound} aktivit`);

  return {
    available: true,
    stepsToday: snap.stepsToday,
    sleepHours: snap.latestSleepHours,
    weightKg: snap.weightKg,
    heightCm: snap.heightCm,
    heartRateAvg: snap.heartRateAvg,
    activeCalories: snap.activeCalories,
    workoutsFound: snap.workoutsFound,
    importedCount,
    message: parts.length
      ? `Synchronizováno: ${parts.join(' · ')}.`
      : 'Připojeno k Health Connect. Zkontroluj sdílení dat v Samsung Health / Mi Fitness.',
  };
}
