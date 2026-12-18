import type {
  DownloadFilterStatus,
  DownloadItem,
  DownloadSegment,
  DownloadSortBy,
  FolderItem,
} from '../types/app';
import {validateExternalUrl} from './urlRules';

export function computeByteRanges(
  totalBytes: number,
  requestedThreads: number
): DownloadSegment[] {
  if (!Number.isFinite(totalBytes) || totalBytes <= 0) {
    return [];
  }
  const minSegmentBytes = 256 * 1024; // 256 KB minimum per segment
  const maxUsefulThreads = Math.max(1, Math.floor(totalBytes / minSegmentBytes));
  const threads = Math.max(
    1,
    Math.min(Math.round(requestedThreads) || 1, 8, maxUsefulThreads)
  );

  const segmentSize = Math.floor(totalBytes / threads);
  const segments: DownloadSegment[] = [];
  let cursor = 0;

  for (let i = 0; i < threads; i++) {
    const start = cursor;
    const end = i === threads - 1 ? totalBytes - 1 : start + segmentSize - 1;
    segments.push({
      index: i,
      start,
      end,
      downloaded: 0,
      status: 'pending',
    });
    cursor = end + 1;
  }

  return segments;
}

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

export function sanitizeFolderName(raw: string): string {
  return raw
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40);
}

export function createCustomFolder(
  name: string,
  existingFolders: FolderItem[]
): FolderItem | null {
  const clean = sanitizeFolderName(name);
  if (!clean) return null;

  const duplicate = existingFolders.find(
    (f) => f.name.toLowerCase() === clean.toLowerCase()
  );
  if (duplicate) return duplicate;

  const slug = clean
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const id = `custom_${slug || 'folder'}_${Date.now().toString(36)}`;

  return {
    id,
    name: clean,
    isBuiltIn: false,
    createdAt: Date.now(),
  };
}

export function suggestFolderForFilename(filename: string): string {
  const lower = filename.toLowerCase();
  if (/\.(apk|xapk|apks|obb|ipa|7z|zip|rar|iso|exe|msi)$/i.test(lower)) {
    return 'games';
  }
  if (/\.(mp4|mkv|webm|avi|mov|mp3|wav|flac|aac|ogg|m4a|jpg|jpeg|png|webp)$/i.test(lower)) {
    return 'media';
  }
  if (/\.(pdf|doc|docx|xls|xlsx|ppt|pptx|csv|txt)$/i.test(lower)) {
    return 'documents';
  }
  return 'general';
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
    folderFilter: string; // 'all' or FolderItem.id
    searchQuery: string;
    sortBy: DownloadSortBy;
  }
): DownloadItem[] {
  const query = options.searchQuery.trim().toLowerCase();

  const filtered = items.filter((item) => {
    if (options.folderFilter !== 'all' && item.folder !== options.folderFilter) {
      return false;
    }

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
      if (!matchName && !matchUrl) {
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
