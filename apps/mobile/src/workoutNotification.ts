import { NativeModules, PermissionsAndroid, Platform } from 'react-native';

type NativeWorkoutNotif = {
  startOrUpdate: (title: string, subtitle: string, startedAtMs: number) => void;
  stop: () => void;
};

const mod = NativeModules.WorkoutNotification as NativeWorkoutNotif | undefined;

let permissionAsked = false;

export async function requestNotificationPermissionOnce(): Promise<void> {
  if (Platform.OS !== 'android' || permissionAsked) return;
  permissionAsked = true;
  if (Number(Platform.Version) < 33) return;
  try {
    const already = await PermissionsAndroid.check(
      PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
    );
    if (!already) {
      await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
    }
  } catch {
    // Permission request failure must never block workout tracking
  }
}

let lastSyncedActive: boolean | null = null;

export function syncWorkoutNotification(
  active: { name: string; created: number; setsCount: number; movesCount: number } | null,
): void {
  if (Platform.OS !== 'android' || !mod) return;
  try {
    if (!active) {
      if (lastSyncedActive === false) return;
      lastSyncedActive = false;
      mod.stop();
      return;
    }
    lastSyncedActive = true;
    const setsLabel =
      active.setsCount === 1 ? 'série' : active.setsCount >= 2 && active.setsCount <= 4 ? 'série' : 'sérií';
    const subtitle = `${active.movesCount} cviků · ${active.setsCount} ${setsLabel} · klepni pro návrat`;
    mod.startOrUpdate(`Trénink: ${active.name}`, subtitle, active.created);
  } catch {
    // Ignore notification errors safely
  }
}
