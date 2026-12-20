import { NativeModules, Platform } from 'react-native';
import type { ColorSchemeId } from '@forma/domain/preferences';

const mod = NativeModules.AppIcon as { setIcon?: (scheme: string) => Promise<string> } | undefined;

export type AppIconVariant = ColorSchemeId | 'glass';

export async function switchAppIcon(scheme: AppIconVariant): Promise<boolean> {
  if (Platform.OS !== 'android' || !mod?.setIcon) return false;
  try {
    await mod.setIcon(scheme);
    return true;
  } catch {
    return false;
  }
}
