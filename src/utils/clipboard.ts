import * as Clipboard from 'expo-clipboard';
import { Platform } from 'react-native';

export async function copyToClipboard(value: string): Promise<boolean> {
  const trimmed = value.trim();
  if (!trimmed) {
    return false;
  }

  try {
    await Clipboard.setStringAsync(trimmed);
    return true;
  } catch {
    if (
      Platform.OS === 'web' &&
      typeof navigator !== 'undefined' &&
      navigator.clipboard?.writeText
    ) {
      try {
        await navigator.clipboard.writeText(trimmed);
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }
}
