import {
  DEFAULT_PREFERENCES,
  type AppPreferences,
  type DownloadItem,
  type FolderItem,
} from '../types/app';

const PREFS_KEY = 'imgw_preferences_v1';
const DOWNLOADS_META_KEY = 'imgw_downloads_meta_v1';
const FOLDERS_KEY = 'imgw_folders_v1';
const DB_NAME = 'imgw_files_db';
const DB_VERSION = 2;
const BLOBS_STORE = 'blobs';
const CHUNKS_STORE = 'chunks';

export interface AppStorageStats {
  appBytes: number;
  blobCount: number;
  chunkCount: number;
  browserUsageBytes: number | null;
  browserQuotaBytes: number | null;
}

function padNum(n: number, width = 6): string {
  return String(Math.max(0, Math.floor(n))).padStart(width, '0');
}

export function makeChunkKey(
  downloadId: string,
  segmentIndex: number,
  seq: number
): string {
  return `${downloadId}:s${padNum(segmentIndex, 3)}:c${padNum(seq, 8)}`;
}

export function loadPreferences(): AppPreferences {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFERENCES;
    const parsed = JSON.parse(raw) as Partial<AppPreferences>;
    const threads =
      parsed.defaultThreads === 1 ||
      parsed.defaultThreads === 2 ||
      parsed.defaultThreads === 4 ||
      parsed.defaultThreads === 8
        ? parsed.defaultThreads
        : DEFAULT_PREFERENCES.defaultThreads;
    const maxConcurrent =
      parsed.maxConcurrentDownloads === 1 ||
      parsed.maxConcurrentDownloads === 2 ||
      parsed.maxConcurrentDownloads === 3
        ? parsed.maxConcurrentDownloads
        : DEFAULT_PREFERENCES.maxConcurrentDownloads;

    return {
      theme: parsed.theme === 'dark' ? 'dark' : 'light',
      language: parsed.language === 'ku' ? 'ku' : 'en',
      askBeforeDownload:
        typeof parsed.askBeforeDownload === 'boolean'
          ? parsed.askBeforeDownload
          : DEFAULT_PREFERENCES.askBeforeDownload,
      autoOpenDownloads:
        typeof parsed.autoOpenDownloads === 'boolean'
          ? parsed.autoOpenDownloads
          : DEFAULT_PREFERENCES.autoOpenDownloads,
      defaultThreads: threads,
      maxConcurrentDownloads: maxConcurrent,
      autoRetryFailed:
        typeof parsed.autoRetryFailed === 'boolean'
          ? parsed.autoRetryFailed
          : DEFAULT_PREFERENCES.autoRetryFailed,
    };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

export function savePreferences(prefs: AppPreferences): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage quota errors
  }
}

export function loadCustomFolders(): FolderItem[] {
  try {
    const raw = localStorage.getItem(FOLDERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as FolderItem[];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (f) =>
        f &&
        typeof f.id === 'string' &&
        typeof f.name === 'string' &&
        !f.isBuiltIn
    );
  } catch {
    return [];
  }
}

export function saveCustomFolders(folders: FolderItem[]): void {
  try {
    const customOnly = folders.filter((f) => !f.isBuiltIn);
    if (customOnly.length === 0) {
      localStorage.removeItem(FOLDERS_KEY);
    } else {
      localStorage.setItem(FOLDERS_KEY, JSON.stringify(customOnly));
    }
  } catch {
    // ignore
  }
}

export function loadDownloadsMetadata(): DownloadItem[] {
  try {
    const raw = localStorage.getItem(DOWNLOADS_META_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as DownloadItem[];
    if (!Array.isArray(parsed)) return [];
    return parsed.map((item) => {
      const normalizedItem: DownloadItem = {
        ...item,
        etaSeconds: null,
        threads: item.threads || 1,
        resumable: Boolean(item.resumable),
        retryCount: item.retryCount || 0,
      };
      if (
        normalizedItem.status === 'downloading' ||
        normalizedItem.status === 'queued'
      ) {
        return {
          ...normalizedItem,
          status: 'paused',
          speedBytesPerSec: 0,
          etaSeconds: null,
          segments: normalizedItem.segments?.map((seg) =>
            seg.status === 'downloading' ? {...seg, status: 'paused'} : seg
          ),
        };
      }
      return normalizedItem;
    });
  } catch {
    return [];
  }
}

export function saveDownloadsMetadata(items: DownloadItem[]): void {
  try {
    if (items.length === 0) {
      localStorage.removeItem(DOWNLOADS_META_KEY);
    } else {
      localStorage.setItem(DOWNLOADS_META_KEY, JSON.stringify(items));
    }
  } catch {
    // ignore storage quota errors
  }
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(BLOBS_STORE)) {
        db.createObjectStore(BLOBS_STORE);
      }
      if (!db.objectStoreNames.contains(CHUNKS_STORE)) {
        db.createObjectStore(CHUNKS_STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function deleteWholeDatabase(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve();
      return;
    }
    try {
      const req = indexedDB.deleteDatabase(DB_NAME);
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
      req.onblocked = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function deleteOpfsEntries(targetIds?: string[]): Promise<void> {
  try {
    if (
      typeof navigator === 'undefined' ||
      !navigator.storage ||
      typeof navigator.storage.getDirectory !== 'function'
    ) {
      return;
    }
    const root = await navigator.storage.getDirectory();
    if (!targetIds) {
      for await (const [name] of (
        root as unknown as {
          entries: () => AsyncIterable<[string, FileSystemHandle]>;
        }
      ).entries()) {
        await root.removeEntry(name, {recursive: true}).catch(() => {});
      }
      return;
    }

    for (const id of targetIds) {
      await root.removeEntry(id, {recursive: true}).catch(() => {});
    }
  } catch {
    // OPFS may be unavailable in restricted contexts
  }
}

async function deleteMatchingCaches(targetUrls?: string[]): Promise<void> {
  try {
    if (typeof caches === 'undefined') return;
    const keys = await caches.keys();
    for (const cacheName of keys) {
      const cache = await caches.open(cacheName);
      if (!targetUrls || targetUrls.length === 0) {
        const requests = await cache.keys();
        for (const req of requests) {
          if (req.url.includes('/api/download/')) {
            await cache.delete(req);
          }
        }
      } else {
        const requests = await cache.keys();
        for (const req of requests) {
          if (
            req.url.includes('/api/download/') ||
            targetUrls.some((u) => req.url.includes(encodeURIComponent(u)) || req.url === u)
          ) {
            await cache.delete(req);
          }
        }
      }
    }
  } catch {
    // ignore CacheStorage errors
  }
}

export async function saveBlob(id: string, blob: Blob): Promise<void> {
  const db = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(BLOBS_STORE, 'readwrite');
      tx.objectStore(BLOBS_STORE).put(blob, id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function getBlob(id: string): Promise<Blob | null> {
  try {
    const db = await openDatabase();
    try {
      return await new Promise<Blob | null>((resolve, reject) => {
        const tx = db.transaction(BLOBS_STORE, 'readonly');
        const req = tx.objectStore(BLOBS_STORE).get(id);
        req.onsuccess = () => resolve((req.result as Blob | undefined) ?? null);
        req.onerror = () => reject(req.error);
      });
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

export async function appendChunk(
  downloadId: string,
  segmentIndex: number,
  seq: number,
  data: Uint8Array
): Promise<void> {
  const db = await openDatabase();
  try {
    const key = makeChunkKey(downloadId, segmentIndex, seq);
    const bufferCopy = new Uint8Array(data).buffer;
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(CHUNKS_STORE, 'readwrite');
      tx.objectStore(CHUNKS_STORE).put(bufferCopy, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function getDownloadChunkCount(
  downloadId: string,
  segmentIndex: number
): Promise<number> {
  try {
    const db = await openDatabase();
    try {
      const prefix = `${downloadId}:s${padNum(segmentIndex, 3)}:`;
      const range = IDBKeyRange.bound(prefix, `${prefix}\uffff`);
      return await new Promise<number>((resolve, reject) => {
        const tx = db.transaction(CHUNKS_STORE, 'readonly');
        const req = tx.objectStore(CHUNKS_STORE).count(range);
        req.onsuccess = () => resolve(req.result || 0);
        req.onerror = () => reject(req.error);
      });
    } finally {
      db.close();
    }
  } catch {
    return 0;
  }
}

export async function assembleChunksToBlob(
  downloadId: string,
  mimeType: string
): Promise<Blob | null> {
  const db = await openDatabase();
  try {
    const prefix = `${downloadId}:`;
    const range = IDBKeyRange.bound(prefix, `${prefix}\uffff`);
    const parts = await new Promise<ArrayBuffer[]>((resolve, reject) => {
      const collected: ArrayBuffer[] = [];
      const tx = db.transaction(CHUNKS_STORE, 'readonly');
      const req = tx.objectStore(CHUNKS_STORE).openCursor(range);
      req.onsuccess = () => {
        const cursor = req.result;
        if (cursor) {
          if (cursor.value instanceof ArrayBuffer) {
            collected.push(cursor.value);
          } else if (cursor.value instanceof Uint8Array) {
            collected.push(new Uint8Array(cursor.value).buffer);
          }
          cursor.continue();
        } else {
          resolve(collected);
        }
      };
      req.onerror = () => reject(req.error);
    });

    if (parts.length === 0) return null;
    return new Blob(parts, {type: mimeType || 'application/octet-stream'});
  } finally {
    db.close();
  }
}

export async function deleteDownloadChunks(downloadId: string): Promise<void> {
  try {
    const db = await openDatabase();
    try {
      const prefix = `${downloadId}:`;
      const range = IDBKeyRange.bound(prefix, `${prefix}\uffff`);
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(CHUNKS_STORE, 'readwrite');
        tx.objectStore(CHUNKS_STORE).delete(range);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  } catch {
    // ignore
  }
}

export async function permanentlyDeleteDownloadStorage(
  id: string,
  url: string,
  remainingCount: number
): Promise<void> {
  try {
    const db = await openDatabase();
    try {
      const prefix = `${id}:`;
      const range = IDBKeyRange.bound(prefix, `${prefix}\uffff`);
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction([BLOBS_STORE, CHUNKS_STORE], 'readwrite');
        tx.objectStore(BLOBS_STORE).delete(id);
        tx.objectStore(CHUNKS_STORE).delete(range);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  } catch {
    // ignore if db didn't exist
  }

  await deleteOpfsEntries([id]);
  await deleteMatchingCaches(url ? [url] : undefined);

  if (remainingCount <= 0) {
    saveDownloadsMetadata([]);
    await deleteWholeDatabase();
    await deleteOpfsEntries();
  }
}

export async function permanentlyDeleteManyStorage(
  items: Array<{id: string; url: string}>,
  remainingCount: number
): Promise<void> {
  if (remainingCount <= 0) {
    await permanentlyWipeAllStorage();
    return;
  }

  try {
    const db = await openDatabase();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction([BLOBS_STORE, CHUNKS_STORE], 'readwrite');
        const blobs = tx.objectStore(BLOBS_STORE);
        const chunks = tx.objectStore(CHUNKS_STORE);
        for (const item of items) {
          blobs.delete(item.id);
          const prefix = `${item.id}:`;
          chunks.delete(IDBKeyRange.bound(prefix, `${prefix}\uffff`));
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  } catch {
    // ignore
  }

  await deleteOpfsEntries(items.map((i) => i.id));
  await deleteMatchingCaches(items.map((i) => i.url).filter(Boolean));
}

export async function permanentlyWipeAllStorage(): Promise<void> {
  saveDownloadsMetadata([]);

  try {
    const db = await openDatabase();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction([BLOBS_STORE, CHUNKS_STORE], 'readwrite');
        tx.objectStore(BLOBS_STORE).clear();
        tx.objectStore(CHUNKS_STORE).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  } catch {
    // ignore
  }

  await deleteWholeDatabase();
  await deleteOpfsEntries();
  await deleteMatchingCaches();
}

export async function getAppStorageStats(): Promise<AppStorageStats> {
  let appBytes = 0;
  let blobCount = 0;
  let chunkCount = 0;

  try {
    if (typeof indexedDB !== 'undefined') {
      const existingDbs =
        typeof indexedDB.databases === 'function'
          ? await indexedDB.databases()
          : null;
      const dbExists =
        existingDbs === null || existingDbs.some((d) => d.name === DB_NAME);

      if (dbExists) {
        const db = await openDatabase();
        try {
          await new Promise<void>((resolve, reject) => {
            const tx = db.transaction([BLOBS_STORE, CHUNKS_STORE], 'readonly');
            const blobsReq = tx.objectStore(BLOBS_STORE).openCursor();
            blobsReq.onsuccess = () => {
              const cursor = blobsReq.result;
              if (cursor) {
                blobCount += 1;
                const val = cursor.value as Blob | undefined;
                if (val && typeof val.size === 'number') {
                  appBytes += val.size;
                }
                cursor.continue();
              }
            };
            const chunksReq = tx.objectStore(CHUNKS_STORE).openCursor();
            chunksReq.onsuccess = () => {
              const cursor = chunksReq.result;
              if (cursor) {
                chunkCount += 1;
                const val = cursor.value as ArrayBuffer | Uint8Array | undefined;
                if (val && typeof val.byteLength === 'number') {
                  appBytes += val.byteLength;
                }
                cursor.continue();
              }
            };
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
          });
        } finally {
          db.close();
        }
      }
    }
  } catch {
    // ignore
  }

  let browserUsageBytes: number | null = null;
  let browserQuotaBytes: number | null = null;
  try {
    if (
      typeof navigator !== 'undefined' &&
      navigator.storage &&
      typeof navigator.storage.estimate === 'function'
    ) {
      const estimate = await navigator.storage.estimate();
      if (typeof estimate.usage === 'number') {
        browserUsageBytes = estimate.usage;
      }
      if (typeof estimate.quota === 'number') {
        browserQuotaBytes = estimate.quota;
      }
    }
  } catch {
    // ignore
  }

  return {
    appBytes,
    blobCount,
    chunkCount,
    browserUsageBytes,
    browserQuotaBytes,
  };
}
