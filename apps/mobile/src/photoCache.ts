import { NativeModules } from 'react-native';
import { Paths } from 'expo-file-system';

type ShareCardNative = {
  compressPhotoBase64?: (uriStr: string, maxDim: number, quality: number) => Promise<string>;
  cacheFriendPhoto?: (key: string, base64: string) => Promise<string>;
  pruneFriendPhotoCache?: (keepKeysJson: string, maxAgeHours: number, maxFiles: number) => Promise<string>;
};

const getNative = (): ShareCardNative | undefined =>
  NativeModules.ShareCard as ShareCardNative | undefined;

export function friendPhotoCacheRoot(): string {
  const base = Paths.cache?.uri ?? '';
  if (!base) return '';
  return base.endsWith('/') ? `${base}forma_friend_photos/` : `${base}/forma_friend_photos/`;
}

export async function compressPhotoForCloud(
  uri: string | undefined | null,
  maxDim = 640,
  quality = 68,
): Promise<string | undefined> {
  if (!uri || !uri.trim()) return undefined;
  const mod = getNative();
  if (!mod?.compressPhotoBase64) return undefined;
  try {
    const b64 = await mod.compressPhotoBase64(uri, maxDim, quality);
    if (!b64 || b64.length < 16) return undefined;
    return b64;
  } catch {
    return undefined;
  }
}

export async function compressAvatarForCloud(
  uri: string | undefined | null,
): Promise<string | undefined> {
  return compressPhotoForCloud(uri, 160, 65);
}

export async function materializeFriendPhoto(
  key: string,
  base64: string | undefined | null,
): Promise<string | undefined> {
  if (!key || !base64 || base64.length < 16) return undefined;
  const mod = getNative();
  if (!mod?.cacheFriendPhoto) return undefined;
  try {
    const fileUri = await mod.cacheFriendPhoto(key, base64);
    return fileUri && fileUri.startsWith('file://') ? fileUri : undefined;
  } catch {
    return undefined;
  }
}

export async function pruneFriendPhotoCache(
  keepKeys: readonly string[],
  maxAgeHours = 72,
  maxFiles = 20,
): Promise<void> {
  const mod = getNative();
  if (!mod?.pruneFriendPhotoCache) return;
  try {
    await mod.pruneFriendPhotoCache(JSON.stringify(keepKeys), maxAgeHours, maxFiles);
  } catch {
    // Non-critical cache maintenance
  }
}
