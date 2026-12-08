import type { NetworkMode } from '../db/schema';

export function isEffectivelyOnline(
  networkMode: NetworkMode,
  navigatorOnLine: boolean = typeof navigator !== 'undefined' ? navigator.onLine : false,
): boolean {
  if (networkMode === 'offline') return false;
  return navigatorOnLine;
}
