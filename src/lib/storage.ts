export interface StorageEstimateInfo {
  usedBytes: number;
  quotaBytes: number;
  percentUsed: number;
  isNearQuota: boolean;
  persisted: boolean;
}

const NEAR_QUOTA_THRESHOLD_PERCENT = 80;

/**
 * Requests persistent browser storage so IndexedDB data is not evicted automatically.
 */
export async function requestPersistentStorage(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.storage) {
    return false;
  }
  if (typeof navigator.storage.persist !== 'function') {
    return false;
  }
  try {
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

/**
 * Reads current browser storage usage, quota, persistence status, and 80% warning state.
 */
export async function getStorageInfo(): Promise<StorageEstimateInfo> {
  let usedBytes = 0;
  let quotaBytes = 0;
  let persisted = false;

  if (typeof navigator !== 'undefined' && navigator.storage) {
    if (typeof navigator.storage.estimate === 'function') {
      try {
        const estimate = await navigator.storage.estimate();
        usedBytes = typeof estimate.usage === 'number' && Number.isFinite(estimate.usage) ? estimate.usage : 0;
        quotaBytes = typeof estimate.quota === 'number' && Number.isFinite(estimate.quota) ? estimate.quota : 0;
      } catch {
        usedBytes = 0;
        quotaBytes = 0;
      }
    }

    if (typeof navigator.storage.persisted === 'function') {
      try {
        persisted = await navigator.storage.persisted();
      } catch {
        persisted = false;
      }
    }
  }

  const rawPercent = quotaBytes > 0 ? (usedBytes / quotaBytes) * 100 : 0;
  const percentUsed = Math.min(100, Math.max(0, Math.round(rawPercent * 10) / 10));
  const isNearQuota = quotaBytes > 0 && rawPercent >= NEAR_QUOTA_THRESHOLD_PERCENT;

  return {
    usedBytes,
    quotaBytes,
    percentUsed,
    isNearQuota,
    persisted,
  };
}

/**
 * Formats a byte count into human-readable units (B, KB, MB, GB).
 */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 B';
  }
  const units = ['B', 'KB', 'MB', 'GB', 'TB'] as const;
  let value = bytes;
  let unitIdx = 0;
  while (value >= 1024 && unitIdx < units.length - 1) {
    value /= 1024;
    unitIdx += 1;
  }
  const formatted = unitIdx === 0 ? String(Math.round(value)) : value.toFixed(value >= 10 ? 1 : 2);
  return `${formatted.replace(/\.0+$/, '').replace(/(\.\d)0$/, '$1')} ${units[unitIdx]}`;
}
