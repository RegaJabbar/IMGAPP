import {
  Check,
  Download,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Link2,
  Layers,
  Loader2,
  ScanSearch,
  Upload,
  X,
  Zap,
} from 'lucide-react';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import type {
  FileSystemDirectoryHandleLike,
  FileSystemFileHandleLike,
} from '../hooks/useDownloadManager';
import type {BuiltInFolderId, Translations} from '../i18n/translations';
import type {
  FolderItem,
  GrabbedLink,
  PendingDownloadRequest,
} from '../types/app';
import {parseBatchUrls, suggestFolderForFilename} from '../utils/downloadLogic';
import {
  extractFilenameFromUrl,
  formatBytes,
  sanitizeFilename,
  validateExternalUrl,
} from '../utils/urlRules';

interface DownloadPromptModalProps {
  request: PendingDownloadRequest | null;
  askBeforeDownload: boolean;
  defaultThreads: 1 | 2 | 4 | 8;
  folders: FolderItem[];
  linkedDirectory: FileSystemDirectoryHandleLike | null;
  t: Translations;
  onClose: () => void;
  onToggleAskNextTime: (value: boolean) => void;
  onCreateFolder: (name: string) => FolderItem | null;
  onLinkDirectory: (dir: FileSystemDirectoryHandleLike | null) => void;
  onConfirmDownload: (params: {
    url: string;
    filename: string;
    folder: string;
    totalBytes: number | null;
    mimeType?: string;
    threads: number;
    acceptRanges?: boolean;
    fileHandle?: FileSystemFileHandleLike | null;
    directoryHandle?: FileSystemDirectoryHandleLike | null;
  }) => void;
  onConfirmBatch: (
    items: Array<{
      url: string;
      filename?: string;
      folder: string;
      threads?: number;
    }>
  ) => void;
  onImportLocalFile: (file: File, folder: string, customName?: string) => void;
}

type ModalMode = 'single' | 'batch' | 'grab';

type ShowSaveFilePickerFn = (options?: {
  suggestedName?: string;
}) => Promise<FileSystemFileHandleLike>;

type ShowDirectoryPickerFn = () => Promise<FileSystemDirectoryHandleLike>;

export function DownloadPromptModal({
  request,
  askBeforeDownload,
  defaultThreads,
  folders,
  linkedDirectory,
  t,
  onClose,
  onToggleAskNextTime,
  onCreateFolder,
  onLinkDirectory,
  onConfirmDownload,
  onConfirmBatch,
  onImportLocalFile,
}: DownloadPromptModalProps) {
  const [mode, setMode] = useState<ModalMode>('single');
  const [url, setUrl] = useState('');
  const [filename, setFilename] = useState('');
  const [selectedFolder, setSelectedFolder] = useState<string>('games');
  const [userTouchedFolder, setUserTouchedFolder] = useState(false);
  const [userTouchedFilename, setUserTouchedFilename] = useState(false);
  const [threads, setThreads] = useState<1 | 2 | 4 | 8>(defaultThreads);
  const [detectedSize, setDetectedSize] = useState<number | null>(null);
  const [detectedMime, setDetectedMime] = useState('application/octet-stream');
  const [acceptRanges, setAcceptRanges] = useState(false);
  const [isProbing, setIsProbing] = useState(false);
  const [isHtmlWarning, setIsHtmlWarning] = useState(false);
  const [urlError, setUrlError] = useState('');
  const [fileHandle, setFileHandle] = useState<FileSystemFileHandleLike | null>(
    null
  );

  const [showNewFolderInput, setShowNewFolderInput] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');

  // Batch URLs state
  const [batchText, setBatchText] = useState('');

  // Page Grabber state
  const [grabUrl, setGrabUrl] = useState('');
  const [grabbedLinks, setGrabbedLinks] = useState<GrabbedLink[]>([]);
  const [selectedGrabUrls, setSelectedGrabUrls] = useState<Set<string>>(
    new Set()
  );
  const [isScanning, setIsScanning] = useState(false);
  const [scanDone, setScanDone] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const isTopLevelWindow =
    typeof window !== 'undefined' && window.self === window.top;
  const supportsSaveFilePicker =
    isTopLevelWindow &&
    typeof (window as unknown as {showSaveFilePicker?: ShowSaveFilePickerFn})
      .showSaveFilePicker === 'function';
  const supportsDirPicker =
    isTopLevelWindow &&
    typeof (window as unknown as {showDirectoryPicker?: ShowDirectoryPickerFn})
      .showDirectoryPicker === 'function';

  useEffect(() => {
    if (!request) return;
    setMode(request.initialMode ?? 'single');
    setUrl(request.url);
    const initialName =
      request.filename ||
      (request.url ? extractFilenameFromUrl(request.url) : '');
    setFilename(initialName);
    setSelectedFolder(
      request.folder ||
        (initialName ? suggestFolderForFilename(initialName) : 'games')
    );
    setUserTouchedFolder(false);
    setUserTouchedFilename(false);
    setThreads(defaultThreads);
    setDetectedSize(request.sizeBytes ?? null);
    setDetectedMime(request.mimeType || 'application/octet-stream');
    setAcceptRanges(Boolean(request.acceptRanges));
    setIsHtmlWarning(false);
    setUrlError('');
    setFileHandle(null);
    setShowNewFolderInput(false);
    setNewFolderName('');
    setBatchText('');
    setGrabUrl(request.grabPageUrl || 'https://imgytb.blogspot.com/');
    const initialGrab = request.detectedLinks || [];
    setGrabbedLinks(initialGrab);
    setSelectedGrabUrls(new Set(initialGrab.map((l) => l.url)));
    setScanDone(initialGrab.length > 0);
  }, [defaultThreads, request]);

  useEffect(() => {
    if (!request || mode !== 'single' || !url.trim()) return;
    const validation = validateExternalUrl(url);
    if (!validation.valid) return;

    let cancelled = false;
    const timer = setTimeout(async () => {
      setIsProbing(true);
      setIsHtmlWarning(false);
      try {
        const res = await fetch(
          `/api/download/probe?url=${encodeURIComponent(validation.url.toString())}`
        );
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as {
          url?: string;
          filename?: string;
          fromContentDisposition?: boolean;
          sizeBytes?: number | null;
          contentType?: string;
          acceptRanges?: boolean;
          isHtmlPage?: boolean;
        };
        if (cancelled) return;
        if (data.isHtmlPage && !/\.(?:html?|txt)$/i.test(data.filename || '')) {
          setIsHtmlWarning(true);
          setDetectedSize(null);
        } else if (typeof data.sizeBytes === 'number') {
          setDetectedSize(data.sizeBytes);
        }
        if (data.contentType) {
          setDetectedMime(data.contentType);
        }
        setAcceptRanges(Boolean(data.acceptRanges));
        if (
          data.filename &&
          !userTouchedFilename &&
          (data.fromContentDisposition ||
            !request.fromContentDisposition ||
            request.source === 'manual')
        ) {
          setFilename(data.filename);
          if (!userTouchedFolder) {
            setSelectedFolder(suggestFolderForFilename(data.filename));
          }
        }
      } catch {
        // ignore probe failure
      } finally {
        if (!cancelled) setIsProbing(false);
      }
    }, 220);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [mode, request, url, userTouchedFilename, userTouchedFolder]);

  const parsedBatchUrls = useMemo(() => parseBatchUrls(batchText), [batchText]);

  if (!request) return null;

  const resolveFolderDisplayName = (folder: FolderItem): string => {
    if (folder.isBuiltIn) {
      const builtInKey = folder.id as BuiltInFolderId;
      return t.downloads.folders[builtInKey] ?? folder.name;
    }
    return folder.name;
  };

  const handleChooseSaveLocation = async () => {
    if (!supportsSaveFilePicker) return;
    try {
      const picker = (
        window as unknown as {showSaveFilePicker: ShowSaveFilePickerFn}
      ).showSaveFilePicker;
      const handle = await picker({
        suggestedName: sanitizeFilename(
          filename || extractFilenameFromUrl(url)
        ),
      });
      setFileHandle(handle);
      if (handle.name) {
        setFilename(handle.name);
        setUserTouchedFilename(true);
      }
    } catch {
      // cancelled
    }
  };

  const handlePickDeviceDirectory = async () => {
    if (!supportsDirPicker) return;
    try {
      const picker = (
        window as unknown as {showDirectoryPicker: ShowDirectoryPickerFn}
      ).showDirectoryPicker;
      const dir = await picker();
      onLinkDirectory(dir);
    } catch {
      // cancelled
    }
  };

  const handleCreateNewFolder = () => {
    const created = onCreateFolder(newFolderName);
    if (created) {
      setSelectedFolder(created.id);
      setUserTouchedFolder(true);
      setNewFolderName('');
      setShowNewFolderInput(false);
    }
  };

  const handleLocalFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    onImportLocalFile(file, selectedFolder, file.name);
    onClose();
  };

  const handleScanPage = async () => {
    const validation = validateExternalUrl(grabUrl);
    if (!validation.valid) {
      setUrlError(t.downloads.modal.invalidUrl);
      return;
    }
    setUrlError('');
    setIsScanning(true);
    setScanDone(false);
    try {
      const res = await fetch(
        `/api/download/grab?url=${encodeURIComponent(validation.url.toString())}`
      );
      if (!res.ok) {
        setGrabbedLinks([]);
        setSelectedGrabUrls(new Set());
        setScanDone(true);
        return;
      }
      const data = (await res.json()) as {links?: GrabbedLink[]};
      const found = Array.isArray(data.links) ? data.links : [];
      setGrabbedLinks(found);
      setSelectedGrabUrls(new Set(found.map((l) => l.url)));
      setScanDone(true);
    } catch {
      setGrabbedLinks([]);
      setScanDone(true);
    } finally {
      setIsScanning(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();

    if (mode === 'batch') {
      if (parsedBatchUrls.length === 0) {
        setUrlError(t.downloads.modal.invalidUrl);
        return;
      }
      onConfirmBatch(
        parsedBatchUrls.map((link) => ({
          url: link,
          filename: extractFilenameFromUrl(link),
          folder: selectedFolder,
          threads,
        }))
      );
      onClose();
      return;
    }

    if (mode === 'grab') {
      const chosen = grabbedLinks.filter((l) => selectedGrabUrls.has(l.url));
      if (chosen.length === 0) return;
      onConfirmBatch(
        chosen.map((l) => ({
          url: l.url,
          filename: l.filename,
          folder: selectedFolder,
          threads,
        }))
      );
      onClose();
      return;
    }

    const validation = validateExternalUrl(url);
    if (!validation.valid) {
      setUrlError(t.downloads.modal.invalidUrl);
      return;
    }

    const finalName = sanitizeFilename(
      filename.trim() || extractFilenameFromUrl(validation.url.toString())
    );
    onConfirmDownload({
      url: validation.url.toString(),
      filename: finalName,
      folder: selectedFolder,
      totalBytes: detectedSize,
      mimeType: detectedMime,
      threads,
      acceptRanges,
      fileHandle,
      directoryHandle: linkedDirectory,
    });
    onClose();
  };

  const threadOptions: Array<1 | 2 | 4 | 8> = [1, 2, 4, 8];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="imgw-download-modal-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 backdrop-blur-xs sm:items-center sm:p-4"
    >
      <div className="max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-t-3xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900 sm:rounded-3xl sm:p-6">
        <div
          aria-hidden="true"
          className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-slate-300 dark:bg-slate-700 sm:hidden"
        />

        <div className="flex items-center justify-between gap-4">
          <h2
            id="imgw-download-modal-title"
            className="text-lg font-bold text-slate-900 dark:text-slate-100"
          >
            {request.source === 'browser' && mode === 'single'
              ? t.downloads.modal.titleConfirm
              : t.downloads.modal.titleNew}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.downloads.modal.cancel}
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Mode Switcher */}
        <div className="mt-3 grid grid-cols-3 gap-1.5 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
          {(
            [
              ['single', t.downloads.modal.modeSingle, Link2],
              ['batch', t.downloads.modal.modeBatch, Layers],
              ['grab', t.downloads.modal.modeGrab, ScanSearch],
            ] as Array<[ModalMode, string, typeof Link2]>
          ).map(([m, label, Icon]) => {
            const active = mode === m;
            return (
              <button
                key={m}
                type="button"
                onClick={() => {
                  setMode(m);
                  setUrlError('');
                }}
                className={`flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{label}</span>
              </button>
            );
          })}
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          {mode === 'single' && (
            <>
              <div>
                <label
                  htmlFor="dl-url-input"
                  className="block text-xs font-semibold text-slate-600 dark:text-slate-300"
                >
                  {t.downloads.modal.urlLabel}
                </label>
                <input
                  id="dl-url-input"
                  type="url"
                  dir="ltr"
                  value={url}
                  onChange={(e) => {
                    setUrl(e.target.value);
                    setUrlError('');
                  }}
                  placeholder={t.downloads.modal.urlPlaceholder}
                  className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-sky-500 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:border-sky-400"
                />
                {urlError && (
                  <p className="mt-1 text-xs font-medium text-rose-600 dark:text-rose-400">
                    {urlError}
                  </p>
                )}
                {!urlError && isHtmlWarning && (
                  <p className="mt-1 text-xs font-medium text-amber-600 dark:text-amber-400">
                    {t.downloads.modal.htmlPageWarning}
                  </p>
                )}
              </div>

              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="dl-filename-input"
                    className="block text-xs font-semibold text-slate-600 dark:text-slate-300"
                  >
                    {t.downloads.modal.filenameLabel}
                  </label>
                  <div className="flex items-center gap-2 font-mono-tabular text-xs text-slate-500 dark:text-slate-400">
                    {isProbing ? (
                      <span>{t.downloads.modal.checkingFile}</span>
                    ) : (
                      <>
                        {detectedSize ? (
                          <span>
                            {t.downloads.modal.sizeDetected}:{' '}
                            {formatBytes(detectedSize)}
                          </span>
                        ) : null}
                        {acceptRanges ? (
                          <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                            · {t.downloads.resumableBadge}
                          </span>
                        ) : null}
                      </>
                    )}
                  </div>
                </div>
                <input
                  id="dl-filename-input"
                  type="text"
                  dir="ltr"
                  value={filename}
                  onChange={(e) => {
                    setFilename(e.target.value);
                    setUserTouchedFilename(true);
                  }}
                  placeholder={t.downloads.modal.filenamePlaceholder}
                  className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-sky-500 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:border-sky-400"
                />
              </div>
            </>
          )}

          {mode === 'batch' && (
            <div>
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="dl-batch-input"
                  className="block text-xs font-semibold text-slate-600 dark:text-slate-300"
                >
                  {t.downloads.modal.batchUrlsLabel}
                </label>
                <span className="font-mono-tabular text-xs font-semibold text-sky-600 dark:text-sky-400">
                  {parsedBatchUrls.length} {t.downloads.modal.batchValidCount}
                </span>
              </div>
              <textarea
                id="dl-batch-input"
                dir="ltr"
                rows={4}
                value={batchText}
                onChange={(e) => {
                  setBatchText(e.target.value);
                  setUrlError('');
                }}
                placeholder={t.downloads.modal.batchUrlsPlaceholder}
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-mono text-slate-900 outline-none focus:border-sky-500 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
              {urlError && (
                <p className="mt-1 text-xs font-medium text-rose-600 dark:text-rose-400">
                  {urlError}
                </p>
              )}
            </div>
          )}

          {mode === 'grab' && (
            <div className="space-y-3">
              <div>
                <label
                  htmlFor="dl-grab-url-input"
                  className="block text-xs font-semibold text-slate-600 dark:text-slate-300"
                >
                  {t.downloads.modal.grabUrlLabel}
                </label>
                <div className="mt-1.5 flex items-center gap-2">
                  <input
                    id="dl-grab-url-input"
                    type="url"
                    dir="ltr"
                    value={grabUrl}
                    onChange={(e) => setGrabUrl(e.target.value)}
                    className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-sky-500 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                  <button
                    type="button"
                    onClick={() => void handleScanPage()}
                    disabled={isScanning}
                    className="flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-60"
                  >
                    {isScanning ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <ScanSearch className="h-4 w-4" />
                    )}
                    <span>
                      {isScanning
                        ? t.downloads.modal.grabScanning
                        : t.downloads.modal.grabScanBtn}
                    </span>
                  </button>
                </div>
                {urlError && (
                  <p className="mt-1 text-xs font-medium text-rose-600 dark:text-rose-400">
                    {urlError}
                  </p>
                )}
              </div>

              {grabbedLinks.length > 0 ? (
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 dark:border-slate-700 dark:bg-slate-800/60">
                  <div className="mb-2 flex items-center justify-between px-1">
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                      {selectedGrabUrls.size} / {grabbedLinks.length}{' '}
                      {t.downloads.selectedCount}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        if (selectedGrabUrls.size === grabbedLinks.length) {
                          setSelectedGrabUrls(new Set());
                        } else {
                          setSelectedGrabUrls(
                            new Set(grabbedLinks.map((l) => l.url))
                          );
                        }
                      }}
                      className="text-xs font-semibold text-sky-600 hover:underline dark:text-sky-400"
                    >
                      {t.downloads.modal.grabSelectAll}
                    </button>
                  </div>
                  <div className="max-h-40 space-y-1.5 overflow-y-auto">
                    {grabbedLinks.map((link) => {
                      const checked = selectedGrabUrls.has(link.url);
                      return (
                        <label
                          key={link.url}
                          className="flex cursor-pointer items-center gap-2.5 rounded-lg bg-white px-2.5 py-2 text-xs dark:bg-slate-900"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => {
                              setSelectedGrabUrls((prev) => {
                                const next = new Set(prev);
                                if (next.has(link.url)) {
                                  next.delete(link.url);
                                } else {
                                  next.add(link.url);
                                }
                                return next;
                              });
                            }}
                            className="h-4 w-4 rounded border-slate-300 text-sky-600"
                          />
                          <div className="min-w-0 flex-1">
                            <p
                              dir="ltr"
                              className="truncate font-semibold text-slate-800 dark:text-slate-100"
                            >
                              {link.filename}
                            </p>
                            <p
                              dir="ltr"
                              className="truncate text-[11px] text-slate-500 dark:text-slate-400"
                            >
                              {link.label}
                            </p>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>
              ) : scanDone ? (
                <p className="rounded-xl border border-dashed border-slate-200 px-3 py-4 text-center text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
                  {t.downloads.modal.grabEmpty}
                </p>
              ) : null}
            </div>
          )}

          {/* Working Destination Folder Selector + Inline Folder Creation */}
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                {t.downloads.modal.folderLabel}
              </span>
              <button
                type="button"
                onClick={() => setShowNewFolderInput((v) => !v)}
                className="flex items-center gap-1 text-xs font-semibold text-sky-600 hover:underline dark:text-sky-400"
              >
                <FolderPlus className="h-3.5 w-3.5" />
                <span>{t.downloads.createFolderBtn}</span>
              </button>
            </div>

            {showNewFolderInput && (
              <div className="mt-2 flex items-center gap-2">
                <input
                  type="text"
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  placeholder={t.downloads.newFolderPlaceholder}
                  aria-label={t.downloads.newFolderPlaceholder}
                  className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
                <button
                  type="button"
                  onClick={handleCreateNewFolder}
                  disabled={!newFolderName.trim()}
                  className="flex min-h-[38px] items-center gap-1 rounded-xl bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
                >
                  <Check className="h-3.5 w-3.5" />
                  <span>{t.downloads.createFolderBtn}</span>
                </button>
              </div>
            )}

            <div className="mt-2 grid grid-cols-2 gap-2">
              {folders.map((folder) => {
                const selected = selectedFolder === folder.id;
                const displayName = resolveFolderDisplayName(folder);
                return (
                  <button
                    key={folder.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => {
                      setSelectedFolder(folder.id);
                      setUserTouchedFolder(true);
                    }}
                    className={`flex min-h-[44px] items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs font-medium transition-colors ${
                      selected
                        ? 'border-sky-600 bg-sky-50 text-sky-700 dark:border-sky-400 dark:bg-sky-950/60 dark:text-sky-300'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700/70'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      <FolderOpen className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{displayName}</span>
                    </span>
                    {selected && <Check className="h-3.5 w-3.5 shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Parallel Threads Selector */}
          <div>
            <div className="flex items-center gap-1.5">
              <Zap className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                {t.downloads.modal.threadsLabel}
              </span>
            </div>
            <div className="mt-1.5 grid grid-cols-4 gap-2">
              {threadOptions.map((count) => {
                const active = threads === count;
                return (
                  <button
                    key={count}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setThreads(count)}
                    className={`min-h-[40px] rounded-xl border text-xs font-semibold transition-colors ${
                      active
                        ? 'border-sky-600 bg-sky-50 text-sky-700 dark:border-sky-400 dark:bg-sky-950/60 dark:text-sky-300'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {count}x
                  </button>
                );
              })}
            </div>
          </div>

          {/* Device Save Picker / Local File Import */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              {supportsSaveFilePicker && mode === 'single' && (
                <button
                  type="button"
                  onClick={handleChooseSaveLocation}
                  className="flex min-h-[42px] flex-1 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <HardDrive className="h-4 w-4 shrink-0" />
                  <span className="truncate">
                    {fileHandle
                      ? `${t.downloads.modal.saveLocationChosen}: ${fileHandle.name}`
                      : t.downloads.modal.selectSaveLocation}
                  </span>
                </button>
              )}

              {supportsDirPicker && (
                <button
                  type="button"
                  onClick={handlePickDeviceDirectory}
                  className="flex min-h-[42px] flex-1 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <HardDrive className="h-4 w-4 shrink-0" />
                  <span className="truncate">
                    {linkedDirectory
                      ? `${t.downloads.deviceFolderConnected}: ${linkedDirectory.name}`
                      : t.downloads.deviceFolderBtn}
                  </span>
                </button>
              )}

              {request.source === 'manual' && mode === 'single' && (
                <>
                  <input
                    ref={fileInputRef}
                    type="file"
                    onChange={handleLocalFileChange}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="flex min-h-[42px] flex-1 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    <Upload className="h-4 w-4 shrink-0" />
                    <span className="truncate">
                      {t.downloads.modal.selectLocalFile}
                    </span>
                  </button>
                </>
              )}
            </div>

            {!supportsSaveFilePicker && !supportsDirPicker && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {t.downloads.modal.pickerBlockedHint}
              </p>
            )}
          </div>

          <label className="flex cursor-pointer items-center gap-2.5 rounded-xl bg-slate-50 px-3 py-2.5 text-xs text-slate-700 dark:bg-slate-800/70 dark:text-slate-300">
            <input
              type="checkbox"
              checked={askBeforeDownload}
              onChange={(e) => onToggleAskNextTime(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500"
            />
            <span>{t.downloads.modal.askNextTimeLabel}</span>
          </label>

          <div className="flex items-center gap-3 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[48px] flex-1 whitespace-nowrap rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              {t.downloads.modal.cancel}
            </button>
            <button
              type="submit"
              disabled={
                (mode === 'batch' && parsedBatchUrls.length === 0) ||
                (mode === 'grab' && selectedGrabUrls.size === 0)
              }
              className="flex min-h-[48px] flex-[1.5] items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-sky-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-sky-700 active:scale-[0.98] disabled:opacity-50 dark:bg-sky-500 dark:hover:bg-sky-600"
            >
              <Download className="h-4 w-4 shrink-0" />
              <span>
                {mode === 'batch'
                  ? `${t.downloads.modal.startBatchDownload} (${parsedBatchUrls.length})`
                  : mode === 'grab'
                    ? `${t.downloads.modal.grabDownloadSelected} (${selectedGrabUrls.size})`
                    : t.downloads.modal.startDownload}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
