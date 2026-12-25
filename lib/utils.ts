import { type ClassValue, clsx } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function buildShareUrl(tabUrl: string, roomId: string): string | null {
  try {
    const url = new URL(tabUrl);
    url.searchParams.delete('liftedSyncRoom');
    url.searchParams.set('liftedSyncRoom', roomId);
    return url.toString();
  } catch (err) {
    console.error('Failed to build share URL:', err);
    return null;
  }
}

export function stripRoomParam(rawUrl: string): string {
  try {
    const url = new URL(rawUrl);
    if (!url.searchParams.has('liftedSyncRoom')) {
      return rawUrl;
    }
    url.searchParams.delete('liftedSyncRoom');
    return url.toString();
  } catch {
    return rawUrl;
  }
}
