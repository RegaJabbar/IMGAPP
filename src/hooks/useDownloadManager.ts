import {useCallback, useEffect, useRef, useState} from 'react';
import type {
  AppPreferences,
  DownloadItem,
  SelectedDeviceFolder,
} from '../types/app';
import {calculateEtaSeconds} from '../utils/downloadLogic';
import {
  appendChunk,
  assembleChunksToBlob,
  deleteDownloadChunks,
  getAppStorageStats,
  getBlob,
  getDownloadChunkCount,
  loadDownloadsMetadata,
  permanentlyDeleteDownloadStorage,
  permanentlyDeleteManyStorage,
  permanentlyWipeAllStorage,
  saveBlob,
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
  deviceFolderName?: string;
  deviceFolderUri?: string;
  totalBytes?: number | null;
  mimeType?: string;
  acceptRanges?: boolean;
  fileHandle?: FileSystemFileHandleLike | null;
  directoryHandle?: FileSystemDirectoryHandleLike | null;
}

interface NativeDownloadState {
  id: string;
  url: string;
  filename: string;
  mimeType: string;
  status: 'queued' | 'downloading' | 'paused' | 'completed' | 'failed';
  downloadedBytes: number;
  totalBytes: number | null;
  speedBytesPerSec: number;
  resumable: boolean;
  deviceFolderName: string;
  documentUri: string;
  treeUri: string;
  errorMessage: string;
}

interface AndroidDownloadBridge {
  getSelectedFolder?: () => string;
  chooseDeviceFolder?: () => void;
  startNativeDownload?: (
    id: string,
    url: string,
    filename: string,
    treeUri: string,
    existingDocUri: string,
    resumeBytes: number
  ) => boolean;
  pauseNativeDownload?: (id: string) => void;
  deleteNativeFile?: (id: string, documentUri: string) => boolean;
  getNativeDownloadStates?: () => string;
  beginSave: (id: string, filename: string, mimeType: string) => boolean;
  appendSaveChunk: (id: string, base64Chunk: string) => boolean;
  cancelSave?: (id: string) => void;
  finishSave: (id: string) => string;
}

type ShowDirectoryPickerFn = (options?: {
  mode?: 'read' | 'readwrite';
}) => Promise<FileSystemDirectoryHandleLike>;

function getAndroidBridge(): AndroidDownloadBridge | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as unknown as {IMGWAndroid?: AndroidDownloadBridge})
    .IMGWAndroid;
}

function hasNativeDownloader(
  bridge: AndroidDownloadBridge | undefined
): bridge is AndroidDownloadBridge & {
  startNativeDownload: NonNullable<AndroidDownloadBridge['startNativeDownload']>;
  getNativeDownloadStates: NonNullable<
    AndroidDownloadBridge['getNativeDownloadStates']
  >;
} {
  return Boolean(
    bridge &&
      typeof bridge.startNativeDownload === 'function' &&
      typeof bridge.getNativeDownloadStates === 'function'
  );
}

function readInitialAndroidFolder(): SelectedDeviceFolder | null {
  const bridge = getAndroidBridge();
  if (!bridge || typeof bridge.getSelectedFolder !== 'function') return null;
  try {
    const raw = bridge.getSelectedFolder();
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SelectedDeviceFolder>;
    if (parsed && typeof parsed.uri === 'string' && parsed.uri.length > 0) {
      return {
        uri: parsed.uri,
        name:
          typeof parsed.name === 'string' && parsed.name.trim()
            ? parsed.name.trim()
            : 'Selected Folder',
      };
    }
  } catch {
    // ignore malformed bridge response
  }
  return null;
}

async function saveBlobToAndroidDownloads(
  bridge: AndroidDownloadBridge,
  id: string,
  filename: string,
  mimeType: string,
  blob: Blob
): Promise<string | undefined> {
  const started = bridge.beginSave(
    id,
    filename,
    mimeType || 'application/octet-stream'
  );
  if (!started) return undefined;

  try {
    const CHUNK_SIZE = 384 * 1024;
    for (let offset = 0; offset < blob.size; offset += CHUNK_SIZE) {
      const slice = blob.slice(offset, offset + CHUNK_SIZE);
      const bytes = new Uint8Array(await slice.arrayBuffer());
      let binary = '';
      for (let i = 0; i < bytes.length; i += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      }
      if (!bridge.appendSaveChunk(id, btoa(binary))) {
        throw new Error('Chunk write failed');
      }
    }
    const savedPath = bridge.finishSave(id);
    return savedPath || undefined;
  } catch {
    bridge.cancelSave?.(id);
    return undefined;
  }
}

export function useDownloadManager(preferences: AppPreferences) {
  const [downloads, setDownloads] = useState<DownloadItem[]>(() =>
    loadDownloadsMetadata()
  );
  const [storageStats, setStorageStats] = useState<AppStorageStats>({
    appBytes: 0,
    blobCount: 0,
    chunkCount: 0,
    browserUsageBytes: null,
    browserQuotaBytes: null,
  });
  const [selectedDeviceFolder, setSelectedDeviceFolder] =
    useState<SelectedDeviceFolder | null>(() => readInitialAndroidFolder());
  const [linkedDirectory, setLinkedDirectory] =
    useState<FileSystemDirectoryHandleLike | null>(null);

  const isAndroidNative = hasNativeDownloader(getAndroidBridge());
  const isTopLevelWindow =
    typeof window !== 'undefined' && window.self === window.top;
  const supportsPcDirectoryPicker =
    !isAndroidNative &&
    isTopLevelWindow &&
    typeof window !== 'undefined' &&
    typeof (window as unknown as {showDirectoryPicker?: ShowDirectoryPickerFn})
      .showDirectoryPicker === 'function';
  const supportsPcSaveFilePicker =
    !isAndroidNative &&
    isTopLevelWindow &&
    typeof window !== 'undefined' &&
    typeof (window as unknown as {showSaveFilePicker?: unknown})
      .showSaveFilePicker === 'function';

  const downloadsRef = useRef<DownloadItem[]>(downloads);
  downloadsRef.current = downloads;

  const prefsRef = useRef<AppPreferences>(preferences);
  prefsRef.current = preferences;

  const selectedFolderRef = useRef<SelectedDeviceFolder | null>(
    selectedDeviceFolder
  );
  selectedFolderRef.current = selectedDeviceFolder;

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
    void refreshStorageStats();
  }, [refreshStorageStats]);

  // Listen for native Android SAF folder selection events
  useEffect(() => {
    const handleAndroidFolderSelected = (event: Event) => {
      const detail = (event as CustomEvent<SelectedDeviceFolder>).detail;
      if (detail && detail.uri) {
        setSelectedDeviceFolder({
          uri: detail.uri,
          name: detail.name || 'Selected Folder',
        });
      }
    };
    window.addEventListener(
      'imgw-folder-selected',
      handleAndroidFolderSelected
    );
    return () => {
      window.removeEventListener(
        'imgw-folder-selected',
        handleAndroidFolderSelected
      );
    };
  }, []);

  const updateItem = useCallback(
    (id: string, updater: (prev: DownloadItem) => DownloadItem) => {
      if (deletedIdsRef.current.has(id)) return;
      setDownloads((prevList) =>
        prevList.map((item) => (item.id === id ? updater(item) : item))
      );
    },
    []
  );

  // Choose a real folder on device storage (Android SAF or PC showDirectoryPicker)
  const chooseDeviceFolder =
    useCallback(async (): Promise<SelectedDeviceFolder | null> => {
      const bridge = getAndroidBridge();
      if (bridge && typeof bridge.chooseDeviceFolder === 'function') {
        bridge.chooseDeviceFolder();
        return null; // Result arrives via 'imgw-folder-selected' event
      }

      if (supportsPcDirectoryPicker) {
        try {
          const picker = (
            window as unknown as {showDirectoryPicker: ShowDirectoryPickerFn}
          ).showDirectoryPicker;
          const handle = await picker({mode: 'readwrite'});
          setLinkedDirectory(handle);
          const chosen: SelectedDeviceFolder = {
            uri: `pc://${handle.name}`,
            name: handle.name,
          };
          setSelectedDeviceFolder(chosen);
          return chosen;
        } catch {
          return null;
        }
      }

      return null;
    }, [supportsPcDirectoryPicker]);

  // Poll native Android background downloader states reliably
  useEffect(() => {
    const bridge = getAndroidBridge();
    if (!hasNativeDownloader(bridge)) return;

    const hasActiveNative = downloads.some(
      (d) =>
        d.isNativeAndroid &&
        (d.status === 'queued' || d.status === 'downloading')
    );
    if (!hasActiveNative) return;

    const interval = window.setInterval(() => {
      try {
        const raw = bridge.getNativeDownloadStates();
        if (!raw) return;
        const states = JSON.parse(raw) as NativeDownloadState[];
        if (!Array.isArray(states) || states.length === 0) return;

        const stateById = new Map<string, NativeDownloadState>();
        for (const s of states) {
          if (s && s.id && !deletedIdsRef.current.has(s.id)) {
            stateById.set(s.id, s);
          }
        }
        if (stateById.size === 0) return;

        setDownloads((prevList) => {
          let changed = false;
          const nextList = prevList.map((item) => {
            const ns = stateById.get(item.id);
            if (!ns || !item.isNativeAndroid) return item;

            const total =
              typeof ns.totalBytes === 'number' && ns.totalBytes >= 0
                ? ns.totalBytes
                : item.totalBytes;
            const downloaded = Math.max(0, ns.downloadedBytes || 0);
            const speed = Math.max(0, ns.speedBytesPerSec || 0);
            const pct =
              ns.status === 'completed'
                ? 100
                : total && total > 0
                  ? calculateProgressPercent(downloaded, total)
                  : Math.min(
                      95,
                      Math.round((downloaded / (1024 * 1024)) * 10)
                    );
            const eta =
              ns.status === 'downloading'
                ? calculateEtaSeconds(downloaded, total, speed)
                : null;

            const nextFolder = ns.deviceFolderName || item.deviceFolderName;
            const nextDocUri = ns.documentUri || item.documentUri;
            const nextErr =
              ns.status === 'failed'
                ? ns.errorMessage || 'Download failed'
                : undefined;

            if (
              item.status === ns.status &&
              item.downloadedBytes === downloaded &&
              item.totalBytes === total &&
              item.speedBytesPerSec === speed &&
              item.filename === (ns.filename || item.filename) &&
              item.deviceFolderName === nextFolder &&
              item.documentUri === nextDocUri &&
              item.errorMessage === nextErr
            ) {
              return item;
            }

            changed = true;
            return {
              ...item,
              url: ns.url || item.url,
              filename: ns.filename || item.filename,
              mimeType: ns.mimeType || item.mimeType,
              status: ns.status,
              downloadedBytes: downloaded,
              totalBytes: total,
              speedBytesPerSec: speed,
              etaSeconds: eta,
              progress: pct,
              resumable: Boolean(ns.resumable),
              deviceFolderName: nextFolder,
              documentUri: nextDocUri,
              errorMessage: nextErr,
              completedAt:
                ns.status === 'completed'
                  ? item.completedAt ?? Date.now()
                  : item.completedAt,
              hasLocalBlob: false,
            };
          });
          return changed ? nextList : prevList;
        });
      } catch {
        // ignore polling parse errors
      }
    }, 300);

    return () => window.clearInterval(interval);
  }, [downloads]);

  const runDownloadWorker = useCallback(
    async (itemId: string) => {
      if (activeRunnersRef.current.has(itemId)) return;
      const snapshot = downloadsRef.current.find((d) => d.id === itemId);
      if (!snapshot || deletedIdsRef.current.has(itemId)) return;

      // Native Android background thread handles downloads directly to SAF / Downloads folder
      const bridge = getAndroidBridge();
      if (snapshot.isNativeAndroid && hasNativeDownloader(bridge)) {
        const treeUri =
          snapshot.deviceFolderUri || selectedFolderRef.current?.uri || '';
        const started = bridge.startNativeDownload(
          snapshot.id,
          snapshot.url,
          snapshot.filename,
          treeUri,
          snapshot.documentUri || '',
          snapshot.downloadedBytes || 0
        );
        if (started) {
          updateItem(itemId, (prev) => ({
            ...prev,
            status: 'downloading',
            errorMessage: undefined,
          }));
        } else {
          updateItem(itemId, (prev) => ({
            ...prev,
            status: 'failed',
            errorMessage: 'Failed to start Android download service.',
          }));
        }
        return;
      }

      activeRunnersRef.current.add(itemId);
      const controller = new AbortController();
      controllersRef.current.set(itemId, controller);
      pausedIdsRef.current.delete(itemId);

      let directWritable: FileSystemWritableLike | null = null;
      let directTargetLabel: string | undefined;

      try {
        let totalBytes = snapshot.totalBytes;
        let resumable = snapshot.resumable;
        let mimeType = snapshot.mimeType || 'application/octet-stream';
        let resolvedFilename = snapshot.filename;
        let resolvedUrl = snapshot.url;
        let downloadedBytes = snapshot.downloadedBytes || 0;

        // 1. Probe real file URL, Content-Disposition filename, size & range support
        if (!totalBytes || downloadedBytes === 0) {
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

        // Check if we can stream directly to a user-selected PC folder/file handle
        const explicitFileHandle = fileHandlesRef.current.get(itemId);
        const explicitDirHandle = dirHandlesRef.current.get(itemId);
        if (explicitFileHandle && downloadedBytes === 0) {
          try {
            directWritable = await explicitFileHandle.createWritable();
            directTargetLabel = explicitFileHandle.name;
          } catch {
            directWritable = null;
          }
        } else if (explicitDirHandle && downloadedBytes === 0) {
          try {
            const targetFile = await explicitDirHandle.getFileHandle(
              resolvedFilename,
              {create: true}
            );
            directWritable = await targetFile.createWritable();
            directTargetLabel = `${explicitDirHandle.name}/${resolvedFilename}`;
          } catch {
            directWritable = null;
          }
        }

        if (
          directWritable ||
          !resumable ||
          (totalBytes !== null && downloadedBytes > totalBytes)
        ) {
          if (downloadedBytes > 0 && !directWritable) {
            await deleteDownloadChunks(itemId);
          }
          if (directWritable) {
            downloadedBytes = 0;
          } else if (
            !resumable ||
            (totalBytes !== null && downloadedBytes > totalBytes)
          ) {
            downloadedBytes = 0;
          }
        }

        let seq = directWritable ? 0 : await getDownloadChunkCount(itemId, 0);
        if (!directWritable && downloadedBytes > 0 && seq === 0) {
          downloadedBytes = 0;
        }

        updateItem(itemId, (prev) => ({
          ...prev,
          url: resolvedUrl,
          filename: resolvedFilename,
          mimeType,
          totalBytes,
          resumable: directWritable ? false : resumable,
          downloadedBytes,
          deviceFolderName: directTargetLabel || prev.deviceFolderName,
          progress: totalBytes
            ? calculateProgressPercent(downloadedBytes, totalBytes)
            : 0,
          status: 'downloading',
          errorMessage: undefined,
        }));

        const rangeParam =
          !directWritable && resumable && downloadedBytes > 0
            ? `&range=${encodeURIComponent(`bytes=${downloadedBytes}-`)}`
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

        if (response.status === 200 && downloadedBytes > 0 && !directWritable) {
          await deleteDownloadChunks(itemId);
          downloadedBytes = 0;
          seq = 0;
        }

        if (totalBytes === null) {
          const contentRange = response.headers.get('content-range') || '';
          const rangeTotalMatch = /\/(\d+)$/.exec(contentRange);
          if (rangeTotalMatch?.[1]) {
            totalBytes = Number(rangeTotalMatch[1]);
            updateItem(itemId, (prev) => ({...prev, totalBytes}));
          } else if (response.status === 200) {
            const cl = response.headers.get('content-length');
            if (cl && Number.isFinite(Number(cl)) && Number(cl) > 0) {
              totalBytes = Number(cl);
              updateItem(itemId, (prev) => ({...prev, totalBytes}));
            }
          }
        }

        let lastUiTime = performance.now();
        let lastUiBytes = downloadedBytes;

        const emitProgress = (force = false) => {
          if (deletedIdsRef.current.has(itemId)) return;
          const now = performance.now();
          const elapsed = now - lastUiTime;
          if (!force && elapsed < 180) return;

          const deltaBytes = Math.max(0, downloadedBytes - lastUiBytes);
          const speed =
            elapsed > 0 ? Math.round((deltaBytes / elapsed) * 1000) : 0;
          lastUiTime = now;
          lastUiBytes = downloadedBytes;

          const pct = totalBytes
            ? calculateProgressPercent(downloadedBytes, totalBytes)
            : Math.min(95, Math.round((downloadedBytes / (1024 * 1024)) * 12));
          const eta = calculateEtaSeconds(downloadedBytes, totalBytes, speed);

          updateItem(itemId, (prev) => ({
            ...prev,
            downloadedBytes,
            speedBytesPerSec: speed,
            etaSeconds: eta,
            progress: pct,
          }));
        };

        if (!response.body) {
          const buf = new Uint8Array(await response.arrayBuffer());
          if (buf.byteLength > 0) {
            if (directWritable) {
              await directWritable.write(buf);
            } else {
              await appendChunk(itemId, 0, seq++, buf);
            }
            downloadedBytes += buf.byteLength;
          }
          emitProgress(true);
        } else {
          const reader = response.body.getReader();
          let pendingBuffer: Uint8Array[] = [];
          let pendingSize = 0;
          const FLUSH_THRESHOLD = 128 * 1024;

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
            if (directWritable) {
              await directWritable.write(merged);
            } else {
              await appendChunk(itemId, 0, seq++, merged);
            }
          };

          while (true) {
            const {done, value} = await reader.read();
            if (done) break;
            if (value && value.byteLength > 0) {
              pendingBuffer.push(value);
              pendingSize += value.byteLength;
              downloadedBytes += value.byteLength;

              if (pendingSize >= FLUSH_THRESHOLD) {
                await flushBuffer();
              }
              emitProgress(false);
            }
          }

          await flushBuffer();
          emitProgress(true);
        }

        if (deletedIdsRef.current.has(itemId)) {
          if (directWritable) {
            await directWritable.abort().catch(() => {});
            directWritable = null;
          }
          await permanentlyDeleteDownloadStorage(
            itemId,
            resolvedUrl,
            downloadsRef.current.length
          );
          return;
        }

        // Direct disk stream on PC finished! Zero RAM/IndexedDB retention.
        if (directWritable) {
          await directWritable.close();
          directWritable = null;

          updateItem(itemId, (prev) => ({
            ...prev,
            downloadedBytes,
            totalBytes: downloadedBytes,
            progress: 100,
            speedBytesPerSec: 0,
            etaSeconds: null,
            status: 'completed',
            completedAt: Date.now(),
            hasLocalBlob: false,
            deviceFolderName: directTargetLabel || prev.deviceFolderName,
          }));
          await refreshStorageStats();
          return;
        }

        const assembledBlob =
          (await assembleChunksToBlob(itemId, mimeType)) ??
          new Blob([], {type: mimeType});

        await saveBlob(itemId, assembledBlob);
        await deleteDownloadChunks(itemId);

        const actualSize = assembledBlob.size;

        // If running inside a legacy Android WebView without native runner, write via chunked bridge
        let savedDevicePath: string | undefined;
        const legacyBridge = getAndroidBridge();
        if (legacyBridge && !hasNativeDownloader(legacyBridge)) {
          savedDevicePath = await saveBlobToAndroidDownloads(
            legacyBridge,
            itemId,
            resolvedFilename,
            mimeType,
            assembledBlob
          );
        } else {
          // Standard browser fallback: trigger Save As download automatically
          const blobUrl = URL.createObjectURL(assembledBlob);
          const a = document.createElement('a');
          a.href = blobUrl;
          a.download = resolvedFilename;
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(blobUrl), 2500);
          savedDevicePath = 'Downloads';
        }

        updateItem(itemId, (prev) => ({
          ...prev,
          downloadedBytes: actualSize,
          totalBytes: actualSize,
          progress: 100,
          speedBytesPerSec: 0,
          etaSeconds: null,
          status: 'completed',
          completedAt: Date.now(),
          hasLocalBlob: true,
          deviceFolderName: savedDevicePath || prev.deviceFolderName,
        }));

        await refreshStorageStats();
      } catch (err) {
        if (directWritable) {
          await directWritable.abort().catch(() => {});
          directWritable = null;
        }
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
    [refreshStorageStats, updateItem]
  );

  // Single-stream queue: download one file at a time for reliability and exact sizes
  useEffect(() => {
    const isRunning = downloads.some((d) => d.status === 'downloading');
    if (isRunning || activeRunnersRef.current.size > 0) return;

    const nextQueued = [...downloads]
      .reverse()
      .find((d) => d.status === 'queued' && !activeRunnersRef.current.has(d.id));

    if (nextQueued) {
      void runDownloadWorker(nextQueued.id);
    }
  }, [downloads, runDownloadWorker]);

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

      const bridge = getAndroidBridge();
      const useNativeAndroid = hasNativeDownloader(bridge);
      const effectiveFolderName =
        options.deviceFolderName ||
        options.fileHandle?.name ||
        dirToUse?.name ||
        selectedFolderRef.current?.name ||
        (useNativeAndroid ? 'Download' : undefined);
      const effectiveFolderUri =
        options.deviceFolderUri || selectedFolderRef.current?.uri || undefined;

      const newItem: DownloadItem = {
        id,
        url: options.url,
        filename: cleanName,
        deviceFolderName: effectiveFolderName,
        deviceFolderUri: effectiveFolderUri,
        isNativeAndroid: useNativeAndroid,
        mimeType: options.mimeType || 'application/octet-stream',
        status: 'queued',
        downloadedBytes: 0,
        totalBytes: options.totalBytes ?? null,
        speedBytesPerSec: 0,
        etaSeconds: null,
        progress: 0,
        resumable: Boolean(options.acceptRanges),
        retryCount: 0,
        createdAt: Date.now(),
        completedAt: null,
        hasLocalBlob: false,
      };

      setDownloads((prev) => [newItem, ...prev]);
      return id;
    },
    [linkedDirectory]
  );

  const startBatchDownloads = useCallback(
    (
      items: Array<{
        url: string;
        filename?: string;
        deviceFolderName?: string;
        deviceFolderUri?: string;
      }>,
      directoryHandle?: FileSystemDirectoryHandleLike | null
    ) => {
      const bridge = getAndroidBridge();
      const useNativeAndroid = hasNativeDownloader(bridge);
      const dirToUse = directoryHandle ?? linkedDirectory;
      const createdIds: string[] = [];

      const newItems: DownloadItem[] = items.map((opt, idx) => {
        const id = `dl_${Date.now()}_${idx}_${Math.random()
          .toString(36)
          .slice(2, 6)}`;
        createdIds.push(id);
        if (dirToUse) {
          dirHandlesRef.current.set(id, dirToUse);
        }
        return {
          id,
          url: opt.url,
          filename: sanitizeFilename(
            opt.filename?.trim() || extractFilenameFromUrl(opt.url)
          ),
          deviceFolderName:
            opt.deviceFolderName ||
            dirToUse?.name ||
            selectedFolderRef.current?.name ||
            (useNativeAndroid ? 'Download' : undefined),
          deviceFolderUri:
            opt.deviceFolderUri || selectedFolderRef.current?.uri || undefined,
          isNativeAndroid: useNativeAndroid,
          mimeType: 'application/octet-stream',
          status: 'queued',
          downloadedBytes: 0,
          totalBytes: null,
          speedBytesPerSec: 0,
          etaSeconds: null,
          progress: 0,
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
    [linkedDirectory]
  );

  const importLocalFile = useCallback(
    async (file: File, customName?: string) => {
      const id = `dl_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const cleanName = sanitizeFilename(customName?.trim() || file.name);
      await saveBlob(id, file);
      const item: DownloadItem = {
        id,
        url: `local://${cleanName}`,
        filename: cleanName,
        deviceFolderName: selectedFolderRef.current?.name || 'Local',
        mimeType: file.type || 'application/octet-stream',
        status: 'completed',
        downloadedBytes: file.size,
        totalBytes: file.size,
        speedBytesPerSec: 0,
        etaSeconds: null,
        progress: 100,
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

  const pauseDownload = useCallback(
    (id: string) => {
      pausedIdsRef.current.add(id);
      const target = downloadsRef.current.find((d) => d.id === id);
      const bridge = getAndroidBridge();
      if (target?.isNativeAndroid && bridge?.pauseNativeDownload) {
        bridge.pauseNativeDownload(id);
        updateItem(id, (prev) =>
          prev.status === 'queued' || prev.status === 'downloading'
            ? {...prev, status: 'paused', speedBytesPerSec: 0, etaSeconds: null}
            : prev
        );
        return;
      }

      const controller = controllersRef.current.get(id);
      if (controller) {
        controller.abort();
      } else {
        updateItem(id, (prev) =>
          prev.status === 'queued' ? {...prev, status: 'paused'} : prev
        );
      }
    },
    [updateItem]
  );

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
      const bridge = getAndroidBridge();
      if (target?.isNativeAndroid && bridge?.deleteNativeFile) {
        try {
          bridge.deleteNativeFile(id, target.documentUri || '');
        } catch {
          // ignore
        }
      }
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
      const bridge = getAndroidBridge();
      for (const item of removedItems) {
        deletedIdsRef.current.add(item.id);
        if (item.isNativeAndroid && bridge?.deleteNativeFile) {
          try {
            bridge.deleteNativeFile(item.id, item.documentUri || '');
          } catch {
            // ignore
          }
        }
        const controller = controllersRef.current.get(item.id);
        if (controller) {
          controller.abort();
          controllersRef.current.delete(item.id);
        }
        fileHandlesRef.current.delete(item.id);
        dirHandlesRef.current.delete(item.id);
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
    const bridge = getAndroidBridge();
    for (const item of downloadsRef.current) {
      deletedIdsRef.current.add(item.id);
      if (item.isNativeAndroid && bridge?.deleteNativeFile) {
        try {
          bridge.deleteNativeFile(item.id, item.documentUri || '');
        } catch {
          // ignore
        }
      }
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
        const androidBridge = getAndroidBridge();
        if (androidBridge) {
          const savedPath = await saveBlobToAndroidDownloads(
            androidBridge,
            item.id,
            item.filename,
            item.mimeType || 'application/octet-stream',
            blob
          );
          if (savedPath) {
            updateItem(item.id, (prev) => ({
              ...prev,
              deviceFolderName: savedPath,
            }));
            return true;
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
      if (
        typeof navigator !== 'undefined' &&
        typeof navigator.share === 'function'
      ) {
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
    activeCount,
    totalSpeedBytesPerSec,
    storageStats,
    isAndroidNative,
    supportsPcDirectoryPicker,
    supportsPcSaveFilePicker,
    selectedDeviceFolder,
    linkedDirectory,
    chooseDeviceFolder,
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
    renameDownload,
    computeSha256,
    saveCompletedToDevice,
    shareCompletedFile,
    refreshStorageStats,
  };
}
