import type {
  DownloadFilterStatus,
  DownloadItem,
  DownloadSortBy,
} from '../types/app';
import {validateExternalUrl} from './urlRules';

export function calculateEtaSeconds(
  downloadedBytes: number,
  totalBytes: number | null,
  speedBytesPerSec: number
): number | null {
  if (
    !totalBytes ||
    totalBytes <= 0 ||
    speedBytesPerSec <= 0 ||
    downloadedBytes >= totalBytes
  ) {
    return null;
  }
  const remaining = totalBytes - downloadedBytes;
  return Math.max(1, Math.ceil(remaining / speedBytesPerSec));
}

export function formatEta(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) {
    return '';
  }
  if (seconds < 60) {
    return `${seconds}s`;
  }
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  if (mins < 60) {
    return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
  }
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0 ? `${hours}h ${remMins}m` : `${hours}h`;
}

export function parseBatchUrls(rawText: string): string[] {
  const lines = rawText
    .split(/[\r\n\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const seen = new Set<string>();
  const valid: string[] = [];

  for (const line of lines) {
    const check = validateExternalUrl(line);
    if (check.valid) {
      const normalized = check.url.toString();
      if (!seen.has(normalized)) {
        seen.add(normalized);
        valid.push(normalized);
      }
    }
  }
  return valid;
}

export function filterAndSortDownloads(
  items: DownloadItem[],
  options: {
    statusFilter: DownloadFilterStatus;
    searchQuery: string;
    sortBy: DownloadSortBy;
  }
): DownloadItem[] {
  const query = options.searchQuery.trim().toLowerCase();

  const filtered = items.filter((item) => {
    if (options.statusFilter === 'active') {
      if (item.status !== 'downloading' && item.status !== 'queued') {
        return false;
      }
    } else if (options.statusFilter === 'paused') {
      if (item.status !== 'paused') {
        return false;
      }
    } else if (options.statusFilter === 'completed') {
      if (item.status !== 'completed') {
        return false;
      }
    } else if (options.statusFilter === 'failed') {
      if (item.status !== 'failed') {
        return false;
      }
    }

    if (query) {
      const matchName = item.filename.toLowerCase().includes(query);
      const matchUrl = item.url.toLowerCase().includes(query);
      const matchFolder = (item.deviceFolderName || '')
        .toLowerCase()
        .includes(query);
      if (!matchName && !matchUrl && !matchFolder) {
        return false;
      }
    }

    return true;
  });

  return [...filtered].sort((a, b) => {
    switch (options.sortBy) {
      case 'name':
        return a.filename.localeCompare(b.filename);
      case 'size': {
        const sizeA = a.totalBytes ?? a.downloadedBytes;
        const sizeB = b.totalBytes ?? b.downloadedBytes;
        return sizeB - sizeA;
      }
      case 'progress':
        return b.progress - a.progress;
      case 'newest':
      default:
        return b.createdAt - a.createdAt;
    }
  });
}
