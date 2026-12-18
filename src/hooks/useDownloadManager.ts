import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  BUILTIN_FOLDER_IDS,
  type AppPreferences,
  type DownloadItem,
  type DownloadSegment,
  type FolderItem,
} from '../types/app';
import {
  calculateEtaSeconds,
  computeByteRanges,
  createCustomFolder,
} from '../utils/downloadLogic';
import {
  appendChunk,
  assembleChunksToBlob,
  deleteDownloadChunks,
  getAppStorageStats,
  getBlob,
  getDownloadChunkCount,
  loadCustomFolders,
  loadDownloadsMetadata,
  permanentlyDeleteDownloadStorage,
  permanentlyDeleteManyStorage,
  permanentlyWipeAllStorage,
  saveBlob,
  saveCustomFolders,
  saveDownloadsMetadata,
  type AppStorageStats,
} from '../utils/downloadStore';
import {
  isGenericPlaceholderFilename,
  resolveAuthoritativeFilename,
} from '../utils/downloadResolver';
import {
  calculateProgressPercent,
  extractFilenameFromUrl,
  sanitizeFilename,
} from '../utils/urlRules';

export interface FileSystemWritableLike {
  write: (data: Uint8Array | Blob) => Promise<void>;
  close: () => Promise<void>;
  abort: () => Promise<void>;
}

export interface FileSystemFileHandleLike {
  name: string;
  createWritable: () => Promise<FileSystemWritableLike>;
}

export interface FileSystemDirectoryHandleLike {
  name: string;
  getFileHandle: (
    name: string,
    options?: {create?: boolean}
  ) => Promise<FileSystemFileHandleLike>;
}

export interface StartDownloadOptions {
  url: string;
  filename?: string;
  folder: string;
  totalBytes?: number | null;
  mimeType?: string;
  threads?: number;
  acceptRanges?: boolean;
  fileHandle?: FileSystemFileHandleLike | null;
  directoryHandle?: FileSystemDirectoryHandleLike | null;
}

export function useDownloadManager(preferences: AppPreferences) {
  const [downloads, setDownloads] = useState<DownloadItem[]>(() =>
    loadDownloadsMetadata()
  );
  const [customFolders, setCustomFolders] = useState<FolderItem[]>(() =>
    loadCustomFolders()
  );
  const [storageStats, setStorageStats] = useState<AppStorageStats>({
    appBytes: 0,
    blobCount: 0,
    chunkCount: 0,
    browserUsageBytes: null,
    browserQuotaBytes: null,
  });
  const [linkedDirectory, setLinkedDirectory] =
    useState<FileSystemDirectoryHandleLike | null>(null);

  const downloadsRef = useRef<DownloadItem[]>(downloads);
  downloadsRef.current = downloads;

  const prefsRef = useRef<AppPreferences>(preferences);
  prefsRef.current = preferences;

  const controllersRef = useRef<Map<string, AbortController>>(new Map());
  const pausedIdsRef = useRef<Set<string>>(new Set());
  const deletedIdsRef = useRef<Set<string>>(new Set());
  const fileHandlesRef = useRef<Map<string, FileSystemFileHandleLike>>(new Map());
  const dirHandlesRef = useRef<Map<string, FileSystemDirectoryHandleLike>>(
    new Map()
  );
  const activeRunnersRef = useRef<Set<string>>(new Set());

  const refreshStorageStats = useCallback(async () => {
    const stats = await getAppStorageStats();
    setStorageStats(stats);
  }, []);

  useEffect(() => {
    saveDownloadsMetadata(downloads);
  }, [downloads]);

  useEffect(() => {
    saveCustomFolders(customFolders);
  }, [customFolders]);

  useEffect(() => {
    void refreshStorageStats();
  }, [refreshStorageStats]);

  const allFolders = useMemo<FolderItem[]>(() => {
    const builtIn: FolderItem[] = BUILTIN_FOLDER_IDS.map((id) => ({
      id,
      name: id,
      isBuiltIn: true,
      createdAt: 0,
    }));
    return [...builtIn, ...customFolders];
  }, [customFolders]);

  const updateItem = useCallback(
    (id: string, updater: (prev: DownloadItem) => DownloadItem) => {
      if (deletedIdsRef.current.has(id)) return;
      setDownloads((prevList) =>
        prevList.map((item) => (item.id === id ? updater(item) : item))
      );
    },
    []
  );

  const writeCompletedToTargetHandle = useCallback(
    async (
      itemId: string,
      filename: string,
      blob: Blob
    ): Promise<string | undefined> => {
      const fileHandle = fileHandlesRef.current.get(itemId);
      if (fileHandle) {
        try {
          const writable = await fileHandle.createWritable();
          await writable.write(blob);
          await writable.close();
          return fileHandle.name;
        } catch {
          // ignore native write failure; blob remains saved in IMGW
        }
      }

      const dirHandle = dirHandlesRef.current.get(itemId);
      if (dirHandle) {
        try {
          const targetFile = await dirHandle.getFileHandle(filename, {
            create: true,
          });
          const writable = await targetFile.createWritable();
          await writable.write(blob);
          await writable.close();
          return `${dirHandle.name}/${filename}`;
        } catch {
          // ignore native write failure
        }
      }
      return undefined;
    },
    []
  );

  const runDownloadWorker = useCallback(
    async (itemId: string) => {
      if (activeRunnersRef.current.has(itemId)) return;
      const snapshot = downloadsRef.current.find((d) => d.id === itemId);
      if (!snapshot || deletedIdsRef.current.has(itemId)) return;

      activeRunnersRef.current.add(itemId);
      const controller = new AbortController();
      controllersRef.current.set(itemId, controller);
      pausedIdsRef.current.delete(itemId);

      try {
        let totalBytes = snapshot.totalBytes;
        let resumable = snapshot.resumable;
        let mimeType = snapshot.mimeType || 'application/octet-stream';
        let resolvedFilename = snapshot.filename;
        let resolvedUrl = snapshot.url;

        // 1. Always resolve real target URL, Content-Disposition filename, size & range support before fresh transfer
        if (!totalBytes || snapshot.downloadedBytes === 0) {
          try {
            const probeRes = await fetch(
              `/api/download/probe?url=${encodeURIComponent(snapshot.url)}`,
              {signal: controller.signal}
            );
            if (probeRes.ok) {
              const probe = (await probeRes.json()) as {
                url?: string;
                filename?: string;
                fromContentDisposition?: boolean;
                contentType?: string;
                sizeBytes?: number | null;
                acceptRanges?: boolean;
                isHtmlPage?: boolean;
              };
              if (
                probe.isHtmlPage &&
                !/\.(?:html?|txt)$/i.test(probe.filename || snapshot.filename)
              ) {
                throw new Error(
                  'Link points to a webpage instead of a direct file. Open it in Home or use Scan Page.'
                );
              }
              if (typeof probe.sizeBytes === 'number' && probe.sizeBytes > 0) {
                totalBytes = probe.sizeBytes;
              }
              if (typeof probe.acceptRanges === 'boolean') {
                resumable = probe.acceptRanges;
              }
              if (probe.contentType) {
                mimeType = probe.contentType;
              }
              if (probe.url) {
                resolvedUrl = probe.url;
              }
              if (probe.filename) {
                const preferProbe =
                  Boolean(probe.fromContentDisposition) ||
                  isGenericPlaceholderFilename(snapshot.filename) ||
                  !snapshot.filename;
                if (preferProbe) {
                  resolvedFilename = sanitizeFilename(probe.filename);
                }
              }
            }
          } catch (err) {
            if (err instanceof DOMException && err.name === 'AbortError') {
              throw err;
            }
            if (
              err instanceof Error &&
              err.message.includes('webpage instead of a direct file')
            ) {
              throw err;
            }
          }
        }

        const requestedThreads = Math.max(1, snapshot.threads || 1);
        const canMultiThread =
          resumable &&
          totalBytes !== null &&
          totalBytes >= 256 * 1024 &&
          requestedThreads > 1;

        let segments: DownloadSegment[] =
          snapshot.segments && snapshot.segments.length > 0 && resumable
            ? snapshot.segments.map((s) => ({...s}))
            : canMultiThread && totalBytes
              ? computeByteRanges(totalBytes, requestedThreads)
              : [
                  {
                    index: 0,
                    start: 0,
                    end: totalBytes ? totalBytes - 1 : -1,
                    downloaded: resumable ? snapshot.downloadedBytes : 0,
                    status: 'pending',
                  },
                ];

        if (!resumable && snapshot.downloadedBytes > 0) {
          await deleteDownloadChunks(itemId);
        }

        const initialDownloaded = segments.reduce(
          (sum, seg) => sum + seg.downloaded,
          0
        );

        updateItem(itemId, (prev) => ({
          ...prev,
          url: resolvedUrl,
          filename: resolvedFilename,
          mimeType,
          totalBytes,
          resumable,
          threads: segments.length,
          segments,
          downloadedBytes: initialDownloaded,
          progress: totalBytes
            ? calculateProgressPercent(initialDownloaded, totalBytes)
            : prev.progress,
          status: 'downloading',
          errorMessage: undefined,
        }));

        // Track live progress across all segments smoothly
        let lastUiTime = performance.now();
        let lastUiBytes = initialDownloaded;

        const emitProgress = (force = false) => {
          if (deletedIdsRef.current.has(itemId)) return;
          const now = performance.now();
          const elapsed = now - lastUiTime;
          if (!force && elapsed < 180) return;

          const totalDownloaded = segments.reduce(
            (sum, seg) => sum + seg.downloaded,
            0
          );
          const deltaBytes = Math.max(0, totalDownloaded - lastUiBytes);
          const speed =
            elapsed > 0 ? Math.round((deltaBytes / elapsed) * 1000) : 0;
          lastUiTime = now;
          lastUiBytes = totalDownloaded;

          const pct = totalBytes
            ? calculateProgressPercent(totalDownloaded, totalBytes)
            : Math.min(95, Math.round((totalDownloaded / (1024 * 1024)) * 12));
          const eta = calculateEtaSeconds(totalDownloaded, totalBytes, speed);

          updateItem(itemId, (prev) => ({
            ...prev,
            downloadedBytes: totalDownloaded,
            speedBytesPerSec: speed,
            etaSeconds: eta,
            progress: pct,
            segments: segments.map((s) => ({...s})),
          }));
        };

        const runSegment = async (seg: DownloadSegment) => {
          const targetLength =
            seg.end >= seg.start ? seg.end - seg.start + 1 : null;
          if (targetLength !== null && seg.downloaded >= targetLength) {
            seg.status = 'completed';
            return;
          }

          seg.status = 'downloading';
          const rangeStart = seg.start + seg.downloaded;
          const isPartialResume = rangeStart > 0 || seg.end >= 0;
          const rangeParam =
            resumable && isPartialResume
              ? `&range=${encodeURIComponent(
                  seg.end >= 0
                    ? `bytes=${rangeStart}-${seg.end}`
                    : `bytes=${rangeStart}-`
                )}`
              : '';

          const streamUrl = `/api/download/stream?url=${encodeURIComponent(
            resolvedUrl
          )}&filename=${encodeURIComponent(resolvedFilename)}${rangeParam}`;

          const response = await fetch(streamUrl, {
            signal: controller.signal,
          });

          if (!response.ok && response.status !== 206) {
            let errMsg = `HTTP ${response.status}`;
            try {
              const errJson = (await response.json()) as {error?: string};
              if (errJson?.error) errMsg = errJson.error;
            } catch {
              // ignore non-JSON body
            }
            throw new Error(errMsg);
          }

          const streamDisp = response.headers.get('content-disposition') || '';
          const streamNameHeader = response.headers.get('x-imgw-filename');
          const {filename: headerName, fromContentDisposition: hasHeaderCd} =
            resolveAuthoritativeFilename({
              url: resolvedUrl,
              contentDisposition: streamDisp,
              currentFilename: streamNameHeader
                ? decodeURIComponent(streamNameHeader)
                : resolvedFilename,
            });
          if (
            hasHeaderCd &&
            headerName &&
            headerName !== resolvedFilename &&
            isGenericPlaceholderFilename(resolvedFilename)
          ) {
            resolvedFilename = headerName;
            updateItem(itemId, (prev) => ({...prev, filename: headerName}));
          }

          // If server ignored Range and returned 200 full body when we had partial bytes:
          if (
            response.status === 200 &&
            seg.index === 0 &&
            seg.downloaded > 0
          ) {
            await deleteDownloadChunks(itemId);
            seg.downloaded = 0;
            lastUiBytes = 0;
          }

          if (totalBytes === null) {
            const cl = response.headers.get('content-length');
            if (cl && Number.isFinite(Number(cl))) {
              totalBytes = Number(cl);
              updateItem(itemId, (prev) => ({...prev, totalBytes}));
            }
          }

          let seq = await getDownloadChunkCount(itemId, seg.index);

          if (!response.body) {
            const buf = new Uint8Array(await response.arrayBuffer());
            if (buf.byteLength > 0) {
              await appendChunk(itemId, seg.index, seq++, buf);
              seg.downloaded += buf.byteLength;
            }
            seg.status = 'completed';
            emitProgress(true);
            return;
          }

          const reader = response.body.getReader();
          let pendingBuffer: Uint8Array[] = [];
          let pendingSize = 0;
          const FLUSH_THRESHOLD = 128 * 1024; // Batch IDB writes in 128KB blocks for speed & clean pause

          const flushBuffer = async () => {
            if (pendingSize === 0) return;
            const merged = new Uint8Array(pendingSize);
            let offset = 0;
            for (const part of pendingBuffer) {
              merged.set(part, offset);
              offset += part.byteLength;
            }
            pendingBuffer = [];
            pendingSize = 0;
            await appendChunk(itemId, seg.index, seq++, merged);
          };

          while (true) {
            const {done, value} = await reader.read();
            if (done) break;
            if (value && value.byteLength > 0) {
              pendingBuffer.push(value);
              pendingSize += value.byteLength;
              seg.downloaded += value.byteLength;

              if (pendingSize >= FLUSH_THRESHOLD) {
                await flushBuffer();
              }
              emitProgress(false);
            }
          }

          await flushBuffer();
          seg.status = 'completed';
          emitProgress(true);
        };

        await Promise.all(segments.map((seg) => runSegment(seg)));

        if (deletedIdsRef.current.has(itemId)) {
          await permanentlyDeleteDownloadStorage(
            itemId,
            resolvedUrl,
            downloadsRef.current.length
          );
          return;
        }

        const totalDownloaded = segments.reduce(
          (sum, seg) => sum + seg.downloaded,
          0
        );
        const assembledBlob =
          (await assembleChunksToBlob(itemId, mimeType)) ??
          new Blob([], {type: mimeType});

        await saveBlob(itemId, assembledBlob);
        await deleteDownloadChunks(itemId);

        const savedDevicePath = await writeCompletedToTargetHandle(
          itemId,
          resolvedFilename,
          assembledBlob
        );

        updateItem(itemId, (prev) => ({
          ...prev,
          downloadedBytes: totalDownloaded || assembledBlob.size,
          totalBytes: prev.totalBytes ?? (totalDownloaded || assembledBlob.size),
          progress: 100,
          speedBytesPerSec: 0,
          etaSeconds: null,
          status: 'completed',
          completedAt: Date.now(),
          hasLocalBlob: true,
          segments: segments.map((s) => ({...s, status: 'completed'})),
          deviceFolderName: savedDevicePath || prev.deviceFolderName,
        }));

        await refreshStorageStats();
      } catch (err) {
        if (deletedIdsRef.current.has(itemId)) return;

        const wasPaused = pausedIdsRef.current.has(itemId);
        if (
          wasPaused ||
          (err instanceof DOMException && err.name === 'AbortError')
        ) {
          updateItem(itemId, (prev) => ({
            ...prev,
            status: 'paused',
            speedBytesPerSec: 0,
            etaSeconds: null,
            segments: prev.segments?.map((s) =>
              s.status === 'downloading' ? {...s, status: 'paused'} : s
            ),
          }));
          await refreshStorageStats();
        } else {
          const currentItem = downloadsRef.current.find((d) => d.id === itemId);
          const canRetry =
            prefsRef.current.autoRetryFailed &&
            currentItem &&
            currentItem.retryCount < 2;

          updateItem(itemId, (prev) => ({
            ...prev,
            status: 'failed',
            speedBytesPerSec: 0,
            etaSeconds: null,
            retryCount: prev.retryCount + 1,
            errorMessage:
              err instanceof Error ? err.message : 'Download failed',
            segments: prev.segments?.map((s) =>
              s.status === 'downloading' ? {...s, status: 'failed'} : s
            ),
          }));

          if (canRetry) {
            setTimeout(() => {
              if (
                !deletedIdsRef.current.has(itemId) &&
                !pausedIdsRef.current.has(itemId)
              ) {
                updateItem(itemId, (prev) =>
                  prev.status === 'failed'
                    ? {...prev, status: 'queued', errorMessage: undefined}
                    : prev
                );
              }
            }, 1500);
          }
        }
      } finally {
        controllersRef.current.delete(itemId);
        activeRunnersRef.current.delete(itemId);
      }
    },
    [refreshStorageStats, updateItem, writeCompletedToTargetHandle]
  );

  // Queue dispatcher: automatically start queued items up to maxConcurrentDownloads
  useEffect(() => {
    const runningCount = downloads.filter(
      (d) => d.status === 'downloading'
    ).length;
    const maxConcurrent = Math.max(1, preferences.maxConcurrentDownloads);
    if (runningCount >= maxConcurrent) return;

    const slotsAvailable = maxConcurrent - runningCount;
    const queuedItems = downloads
      .filter((d) => d.status === 'queued' && !activeRunnersRef.current.has(d.id))
      .slice(-slotsAvailable)
      .reverse();

    for (const item of queuedItems) {
      void runDownloadWorker(item.id);
    }
  }, [downloads, preferences.maxConcurrentDownloads, runDownloadWorker]);

  const startDownload = useCallback(
    (options: StartDownloadOptions): string => {
      const id = `dl_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const cleanName = sanitizeFilename(
        options.filename?.trim() || extractFilenameFromUrl(options.url)
      );

      if (options.fileHandle) {
        fileHandlesRef.current.set(id, options.fileHandle);
      }
      const dirToUse = options.directoryHandle ?? linkedDirectory;
      if (dirToUse) {
        dirHandlesRef.current.set(id, dirToUse);
      }

      const newItem: DownloadItem = {
        id,
        url: options.url,
        filename: cleanName,
        folder: options.folder || 'general',
        deviceFolderName:
          options.fileHandle?.name || dirToUse?.name || undefined,
        mimeType: options.mimeType || 'application/octet-stream',
        status: 'queued',
        downloadedBytes: 0,
        totalBytes: options.totalBytes ?? null,
        speedBytesPerSec: 0,
        etaSeconds: null,
        progress: 0,
        threads: options.threads ?? preferences.defaultThreads,
        resumable: Boolean(options.acceptRanges),
        retryCount: 0,
        createdAt: Date.now(),
        completedAt: null,
        hasLocalBlob: false,
      };

      setDownloads((prev) => [newItem, ...prev]);
      return id;
    },
    [linkedDirectory, preferences.defaultThreads]
  );

  const startBatchDownloads = useCallback(
    (
      items: Array<{
        url: string;
        filename?: string;
        folder: string;
        threads?: number;
      }>
    ) => {
      const createdIds: string[] = [];
      const newItems: DownloadItem[] = items.map((opt, idx) => {
        const id = `dl_${Date.now()}_${idx}_${Math.random()
          .toString(36)
          .slice(2, 6)}`;
        createdIds.push(id);
        if (linkedDirectory) {
          dirHandlesRef.current.set(id, linkedDirectory);
        }
        return {
          id,
          url: opt.url,
          filename: sanitizeFilename(
            opt.filename?.trim() || extractFilenameFromUrl(opt.url)
          ),
          folder: opt.folder || 'general',
          deviceFolderName: linkedDirectory?.name,
          mimeType: 'application/octet-stream',
          status: 'queued',
          downloadedBytes: 0,
          totalBytes: null,
          speedBytesPerSec: 0,
          etaSeconds: null,
          progress: 0,
          threads: opt.threads ?? preferences.defaultThreads,
          resumable: false,
          retryCount: 0,
          createdAt: Date.now() - idx,
          completedAt: null,
          hasLocalBlob: false,
        };
      });

      setDownloads((prev) => [...newItems, ...prev]);
      return createdIds;
    },
    [linkedDirectory, preferences.defaultThreads]
  );

  const importLocalFile = useCallback(
    async (file: File, folder: string, customName?: string) => {
      const id = `dl_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const cleanName = sanitizeFilename(customName?.trim() || file.name);
      await saveBlob(id, file);
      const item: DownloadItem = {
        id,
        url: `local://${cleanName}`,
        filename: cleanName,
        folder: folder || 'general',
        mimeType: file.type || 'application/octet-stream',
        status: 'completed',
        downloadedBytes: file.size,
        totalBytes: file.size,
        speedBytesPerSec: 0,
        etaSeconds: null,
        progress: 100,
        threads: 1,
        resumable: false,
        retryCount: 0,
        createdAt: Date.now(),
        completedAt: Date.now(),
        hasLocalBlob: true,
      };
      setDownloads((prev) => [item, ...prev]);
      await refreshStorageStats();
      return id;
    },
    [refreshStorageStats]
  );

  const pauseDownload = useCallback((id: string) => {
    pausedIdsRef.current.add(id);
    const controller = controllersRef.current.get(id);
    if (controller) {
      controller.abort();
    } else {
      updateItem(id, (prev) =>
        prev.status === 'queued' ? {...prev, status: 'paused'} : prev
      );
    }
  }, [updateItem]);

  const resumeDownload = useCallback(
    (id: string) => {
      const target = downloadsRef.current.find((d) => d.id === id);
      if (!target || target.url.startsWith('local://')) return;
      pausedIdsRef.current.delete(id);
      updateItem(id, (prev) => ({
        ...prev,
        status: 'queued',
        errorMessage: undefined,
      }));
    },
    [updateItem]
  );

  const pauseAll = useCallback(() => {
    for (const item of downloadsRef.current) {
      if (item.status === 'downloading' || item.status === 'queued') {
        pauseDownload(item.id);
      }
    }
  }, [pauseDownload]);

  const resumeAll = useCallback(() => {
    for (const item of downloadsRef.current) {
      if (item.status === 'paused' || item.status === 'failed') {
        resumeDownload(item.id);
      }
    }
  }, [resumeDownload]);

  const removeDownload = useCallback(
    async (id: string) => {
      deletedIdsRef.current.add(id);
      const target = downloadsRef.current.find((d) => d.id === id);
      const controller = controllersRef.current.get(id);
      if (controller) {
        controller.abort();
        controllersRef.current.delete(id);
      }
      fileHandlesRef.current.delete(id);
      dirHandlesRef.current.delete(id);

      const nextList = downloadsRef.current.filter((item) => item.id !== id);
      downloadsRef.current = nextList;
      saveDownloadsMetadata(nextList);
      setDownloads(nextList);

      await permanentlyDeleteDownloadStorage(
        id,
        target?.url || '',
        nextList.length
      );
      await refreshStorageStats();
    },
    [refreshStorageStats]
  );

  const removeManyDownloads = useCallback(
    async (ids: string[]) => {
      const idSet = new Set(ids);
      const removedItems = downloadsRef.current.filter((d) => idSet.has(d.id));
      for (const id of ids) {
        deletedIdsRef.current.add(id);
        const controller = controllersRef.current.get(id);
        if (controller) {
          controller.abort();
          controllersRef.current.delete(id);
        }
        fileHandlesRef.current.delete(id);
        dirHandlesRef.current.delete(id);
      }

      const nextList = downloadsRef.current.filter((d) => !idSet.has(d.id));
      downloadsRef.current = nextList;
      saveDownloadsMetadata(nextList);
      setDownloads(nextList);

      await permanentlyDeleteManyStorage(
        removedItems.map((i) => ({id: i.id, url: i.url})),
        nextList.length
      );
      await refreshStorageStats();
    },
    [refreshStorageStats]
  );

  const clearCompleted = useCallback(async () => {
    const completedIds = downloadsRef.current
      .filter((d) => d.status === 'completed')
      .map((d) => d.id);
    if (completedIds.length === 0) return;
    await removeManyDownloads(completedIds);
  }, [removeManyDownloads]);

  const clearAll = useCallback(async () => {
    for (const item of downloadsRef.current) {
      deletedIdsRef.current.add(item.id);
    }
    controllersRef.current.forEach((ctrl) => ctrl.abort());
    controllersRef.current.clear();
    fileHandlesRef.current.clear();
    dirHandlesRef.current.clear();
    downloadsRef.current = [];
    setDownloads([]);

    await permanentlyWipeAllStorage();
    await refreshStorageStats();
  }, [refreshStorageStats]);

  const createFolder = useCallback(
    (name: string): FolderItem | null => {
      const created = createCustomFolder(name, [
        ...BUILTIN_FOLDER_IDS.map((id) => ({
          id,
          name: id,
          isBuiltIn: true,
          createdAt: 0,
        })),
        ...customFolders,
      ]);
      if (!created) return null;
      if (!created.isBuiltIn) {
        setCustomFolders((prev) =>
          prev.some((f) => f.id === created.id) ? prev : [...prev, created]
        );
      }
      return created;
    },
    [customFolders]
  );

  const deleteCustomFolder = useCallback((folderId: string) => {
    setCustomFolders((prev) => prev.filter((f) => f.id !== folderId));
    setDownloads((prev) =>
      prev.map((d) =>
        d.folder === folderId ? {...d, folder: 'general'} : d
      )
    );
  }, []);

  const moveToFolder = useCallback(
    (downloadId: string, folderId: string) => {
      updateItem(downloadId, (prev) => ({...prev, folder: folderId}));
    },
    [updateItem]
  );

  const moveManyToFolder = useCallback(
    (ids: string[], folderId: string) => {
      const idSet = new Set(ids);
      setDownloads((prev) =>
        prev.map((d) => (idSet.has(d.id) ? {...d, folder: folderId} : d))
      );
    },
    []
  );

  const renameDownload = useCallback(
    (downloadId: string, newName: string) => {
      const clean = sanitizeFilename(newName);
      if (!clean) return;
      updateItem(downloadId, (prev) => ({...prev, filename: clean}));
    },
    [updateItem]
  );

  const computeSha256 = useCallback(
    async (downloadId: string): Promise<string | null> => {
      const blob = await getBlob(downloadId);
      if (!blob || typeof crypto === 'undefined' || !crypto.subtle) {
        return null;
      }
      const buffer = await blob.arrayBuffer();
      const digest = await crypto.subtle.digest('SHA-256', buffer);
      const hex = Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
      updateItem(downloadId, (prev) => ({...prev, sha256: hex}));
      return hex;
    },
    [updateItem]
  );

  const saveCompletedToDevice = useCallback(
    async (item: DownloadItem) => {
      const blob = await getBlob(item.id);
      if (blob) {
        const androidBridge = (
          window as unknown as {
            IMGWAndroid?: {
              beginSave: (id: string, filename: string, mimeType: string) => boolean;
              appendSaveChunk: (id: string, base64Chunk: string) => boolean;
              finishSave: (id: string) => string;
            };
          }
        ).IMGWAndroid;

        if (androidBridge) {
          try {
            const started = androidBridge.beginSave(
              item.id,
              item.filename,
              item.mimeType || 'application/octet-stream'
            );
            if (started) {
              const CHUNK_SIZE = 384 * 1024;
              for (let offset = 0; offset < blob.size; offset += CHUNK_SIZE) {
                const slice = blob.slice(offset, offset + CHUNK_SIZE);
                const bytes = new Uint8Array(await slice.arrayBuffer());
                let binary = '';
                for (let i = 0; i < bytes.length; i += 0x8000) {
                  binary += String.fromCharCode(
                    ...bytes.subarray(i, i + 0x8000)
                  );
                }
                if (!androidBridge.appendSaveChunk(item.id, btoa(binary))) {
                  throw new Error('Chunk write failed');
                }
              }
              const savedPath = androidBridge.finishSave(item.id);
              if (savedPath) {
                updateItem(item.id, (prev) => ({
                  ...prev,
                  deviceFolderName: savedPath,
                }));
                return true;
              }
            }
          } catch {
            // fallback to web download below
          }
        }

        if (linkedDirectory) {
          try {
            const targetFile = await linkedDirectory.getFileHandle(
              item.filename,
              {create: true}
            );
            const writable = await targetFile.createWritable();
            await writable.write(blob);
            await writable.close();
            updateItem(item.id, (prev) => ({
              ...prev,
              deviceFolderName: `${linkedDirectory.name}/${item.filename}`,
            }));
            return true;
          } catch {
            // fallback to standard download
          }
        }

        const blobUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = blobUrl;
        a.download = item.filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(blobUrl), 2500);
        return true;
      }

      if (!item.url.startsWith('local://')) {
        const a = document.createElement('a');
        a.href = `/api/download/stream?url=${encodeURIComponent(
          item.url
        )}&filename=${encodeURIComponent(item.filename)}`;
        a.download = item.filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        return true;
      }
      return false;
    },
    [linkedDirectory, updateItem]
  );

  const shareCompletedFile = useCallback(
    async (item: DownloadItem): Promise<boolean> => {
      const blob = await getBlob(item.id);
      if (!blob) return false;
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        try {
          const file = new File([blob], item.filename, {
            type: item.mimeType || 'application/octet-stream',
          });
          if (
            typeof navigator.canShare !== 'function' ||
            navigator.canShare({files: [file]})
          ) {
            await navigator.share({
              title: item.filename,
              files: [file],
            });
            return true;
          }
        } catch {
          return false;
        }
      }
      return false;
    },
    []
  );

  const activeCount = downloads.filter(
    (d) => d.status === 'downloading' || d.status === 'queued'
  ).length;

  const totalSpeedBytesPerSec = downloads.reduce(
    (sum, d) =>
      d.status === 'downloading' ? sum + (d.speedBytesPerSec || 0) : sum,
    0
  );

  return {
    downloads,
    allFolders,
    activeCount,
    totalSpeedBytesPerSec,
    storageStats,
    linkedDirectory,
    setLinkedDirectory,
    startDownload,
    startBatchDownloads,
    importLocalFile,
    pauseDownload,
    resumeDownload,
    pauseAll,
    resumeAll,
    removeDownload,
    removeManyDownloads,
    clearCompleted,
    clearAll,
    createFolder,
    deleteCustomFolder,
    moveToFolder,
    moveManyToFolder,
    renameDownload,
    computeSha256,
    saveCompletedToDevice,
    shareCompletedFile,
    refreshStorageStats,
  };
}
