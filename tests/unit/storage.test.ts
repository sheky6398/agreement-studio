import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  formatBytes,
  getStorageInfo,
  requestPersistentStorage,
} from '../../src/lib/storage';

describe('storage utilities', () => {
  const originalStorage = Object.getOwnPropertyDescriptor(navigator, 'storage');

  afterEach(() => {
    if (originalStorage) {
      Object.defineProperty(navigator, 'storage', originalStorage);
    } else {
      Object.defineProperty(navigator, 'storage', {
        configurable: true,
        value: undefined,
      });
    }
    vi.restoreAllMocks();
  });

  it('formats byte counts cleanly across units', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(-5)).toBe('0 B');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(1024 * 1024 * 2.5)).toBe('2.5 MB');
    expect(formatBytes(1024 * 1024 * 1024 * 1.25)).toBe('1.25 GB');
  });

  it('reports storage estimate and triggers 80% near-quota warning', async () => {
    Object.defineProperty(navigator, 'storage', {
      configurable: true,
      value: {
        estimate: vi.fn().mockResolvedValue({ usage: 800, quota: 1000 }),
        persisted: vi.fn().mockResolvedValue(true),
        persist: vi.fn().mockResolvedValue(true),
      },
    });

    const info = await getStorageInfo();
    expect(info).toEqual({
      usedBytes: 800,
      quotaBytes: 1000,
      percentUsed: 80,
      isNearQuota: true,
      persisted: true,
    });
    expect(await requestPersistentStorage()).toBe(true);
  });

  it('does not flag near-quota below 80% and handles missing APIs gracefully', async () => {
    Object.defineProperty(navigator, 'storage', {
      configurable: true,
      value: {
        estimate: vi.fn().mockResolvedValue({ usage: 790, quota: 1000 }),
        persisted: vi.fn().mockResolvedValue(false),
      },
    });

    const info = await getStorageInfo();
    expect(info.isNearQuota).toBe(false);
    expect(info.percentUsed).toBe(79);
    expect(info.persisted).toBe(false);
    expect(await requestPersistentStorage()).toBe(false);

    Object.defineProperty(navigator, 'storage', {
      configurable: true,
      value: undefined,
    });
    expect(await getStorageInfo()).toEqual({
      usedBytes: 0,
      quotaBytes: 0,
      percentUsed: 0,
      isNearQuota: false,
      persisted: false,
    });
  });
});
