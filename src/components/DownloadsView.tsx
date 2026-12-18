import {
  AlertCircle,
  Check,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  FileArchive,
  FileAudio,
  FileText,
  FileVideo,
  Folder,
  FolderDown,
  FolderPlus,
  HardDrive,
  Layers,
  List,
  Pause,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  ScanSearch,
  Search,
  Share2,
  ShieldCheck,
  Smartphone,
  Square,
  Trash2,
  Zap,
} from 'lucide-react';
import {useMemo, useState} from 'react';
import type {BuiltInFolderId, Translations} from '../i18n/translations';
import type {
  DownloadFilterStatus,
  DownloadItem,
  DownloadSortBy,
  FolderItem,
} from '../types/app';
import {
  filterAndSortDownloads,
  formatEta,
} from '../utils/downloadLogic';
import type {AppStorageStats} from '../utils/downloadStore';
import {
  calculateProgressPercent,
  formatBytes,
  formatSpeed,
} from '../utils/urlRules';

interface DownloadsViewProps {
  downloads: DownloadItem[];
  folders: FolderItem[];
  storageStats: AppStorageStats;
  totalSpeedBytesPerSec: number;
  t: Translations;
  onAddNew: () => void;
  onScanPage: () => void;
  onPause: (id: string) => void;
  onResume: (id: string) => void;
  onPauseAll: () => void;
  onResumeAll: () => void;
  onRemove: (id: string) => Promise<void>;
  onRemoveMany: (ids: string[]) => Promise<void>;
  onSaveToDevice: (item: DownloadItem) => Promise<boolean>;
  onShareFile: (item: DownloadItem) => Promise<boolean>;
  onClearCompleted: () => Promise<void>;
  onCreateFolder: (name: string) => FolderItem | null;
  onDeleteFolder: (folderId: string) => void;
  onMoveToFolder: (downloadId: string, folderId: string) => void;
  onMoveManyToFolder: (ids: string[], folderId: string) => void;
  onRenameDownload: (downloadId: string, newName: string) => void;
  onComputeSha256: (downloadId: string) => Promise<string | null>;
}

type ViewMode = 'list' | 'folders';

function FileTypeIcon({filename}: {filename: string}) {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.apk') || lower.endsWith('.xapk') || lower.endsWith('.apks') || lower.endsWith('.ipa')) {
    return <Smartphone className="h-5 w-5" />;
  }
  if (
    lower.endsWith('.zip') ||
    lower.endsWith('.rar') ||
    lower.endsWith('.7z') ||
    lower.endsWith('.tar') ||
    lower.endsWith('.gz') ||
    lower.endsWith('.obb')
  ) {
    return <FileArchive className="h-5 w-5" />;
  }
  if (
    lower.endsWith('.mp4') ||
    lower.endsWith('.mkv') ||
    lower.endsWith('.webm') ||
    lower.endsWith('.mov')
  ) {
    return <FileVideo className="h-5 w-5" />;
  }
  if (
    lower.endsWith('.mp3') ||
    lower.endsWith('.wav') ||
    lower.endsWith('.flac') ||
    lower.endsWith('.aac')
  ) {
    return <FileAudio className="h-5 w-5" />;
  }
  return <FileText className="h-5 w-5" />;
}

export function DownloadsView({
  downloads,
  folders,
  storageStats,
  totalSpeedBytesPerSec,
  t,
  onAddNew,
  onScanPage,
  onPause,
  onResume,
  onPauseAll,
  onResumeAll,
  onRemove,
  onRemoveMany,
  onSaveToDevice,
  onShareFile,
  onClearCompleted,
  onCreateFolder,
  onDeleteFolder,
  onMoveToFolder,
  onMoveManyToFolder,
  onRenameDownload,
  onComputeSha256,
}: DownloadsViewProps) {
  const [statusFilter, setStatusFilter] = useState<DownloadFilterStatus>('all');
  const [folderFilter, setFolderFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<DownloadSortBy>('newest');
  const [viewMode, setViewMode] = useState<ViewMode>('list');

  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [hashingId, setHashingId] = useState<string | null>(null);
  const [editingNameId, setEditingNameId] = useState<string | null>(null);
  const [editingNameValue, setEditingNameValue] = useState('');
  const [showNewFolderForm, setShowNewFolderForm] = useState(false);
  const [newFolderInput, setNewFolderInput] = useState('');

  const supportsWebShare =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const counts = useMemo(() => {
    const active = downloads.filter(
      (d) => d.status === 'downloading' || d.status === 'queued'
    ).length;
    const paused = downloads.filter((d) => d.status === 'paused').length;
    const completed = downloads.filter((d) => d.status === 'completed').length;
    const failed = downloads.filter((d) => d.status === 'failed').length;
    return {active, paused, completed, failed, total: downloads.length};
  }, [downloads]);

  const folderSummaries = useMemo(() => {
    return folders.map((f) => {
      const items = downloads.filter((d) => d.folder === f.id);
      const totalSize = items.reduce(
        (sum, i) => sum + (i.totalBytes ?? i.downloadedBytes),
        0
      );
      return {
        folder: f,
        count: items.length,
        totalSize,
      };
    });
  }, [downloads, folders]);

  const filteredDownloads = useMemo(
    () =>
      filterAndSortDownloads(downloads, {
        statusFilter,
        folderFilter,
        searchQuery,
        sortBy,
      }),
    [downloads, folderFilter, searchQuery, sortBy, statusFilter]
  );

  const getFolderName = (folderId: string): string => {
    const found = folders.find((f) => f.id === folderId);
    if (!found) return folderId;
    if (found.isBuiltIn) {
      return t.downloads.folders[found.id as BuiltInFolderId] ?? found.name;
    }
    return found.name;
  };

  const getStatusDisplay = (item: DownloadItem) => {
    switch (item.status) {
      case 'downloading':
        return {
          label: t.downloads.statusDownloading,
          className: 'text-sky-600 dark:text-sky-400',
          Icon: Download,
        };
      case 'queued':
        return {
          label: t.downloads.statusQueued,
          className: 'text-sky-600 dark:text-sky-400',
          Icon: Download,
        };
      case 'paused':
        return {
          label: t.downloads.statusPaused,
          className: 'text-amber-600 dark:text-amber-400',
          Icon: Pause,
        };
      case 'completed':
        return {
          label: t.downloads.statusCompleted,
          className: 'text-emerald-600 dark:text-emerald-400',
          Icon: CheckCircle2,
        };
      case 'failed':
        return {
          label: t.downloads.statusFailed,
          className: 'text-rose-600 dark:text-rose-400',
          Icon: AlertCircle,
        };
    }
  };

  const handleCreateFolderSubmit = () => {
    const created = onCreateFolder(newFolderInput);
    if (created) {
      setNewFolderInput('');
      setShowNewFolderForm(false);
      setFolderFilter(created.id);
    }
  };

  const handleCopyUrl = async (item: DownloadItem) => {
    try {
      await navigator.clipboard.writeText(item.url);
      setCopiedId(item.id);
      setTimeout(() => setCopiedId((prev) => (prev === item.id ? null : prev)), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleHash = async (id: string) => {
    setHashingId(id);
    try {
      await onComputeSha256(id);
    } finally {
      setHashingId(null);
    }
  };

  const toggleSelectId = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  return (
    <section
      aria-label={t.downloads.title}
      className="mx-auto w-full max-w-6xl px-4 pb-24 pt-5 sm:px-6 sm:pt-7"
    >
      {/* Header + Primary Actions */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            {t.downloads.title}
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {t.downloads.subtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {counts.active > 0 && (
            <button
              type="button"
              onClick={onPauseAll}
              className="flex min-h-[42px] items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <Pause className="h-3.5 w-3.5" />
              <span>{t.downloads.pauseAll}</span>
            </button>
          )}

          {(counts.paused > 0 || counts.failed > 0) && (
            <button
              type="button"
              onClick={onResumeAll}
              className="flex min-h-[42px] items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <Play className="h-3.5 w-3.5" />
              <span>{t.downloads.resumeAll}</span>
            </button>
          )}

          {counts.completed > 0 && (
            <button
              type="button"
              onClick={() => void onClearCompleted()}
              className="min-h-[42px] whitespace-nowrap rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              {t.downloads.clearCompleted}
            </button>
          )}

          {downloads.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setSelectMode((v) => !v);
                setSelectedIds(new Set());
              }}
              className="min-h-[42px] whitespace-nowrap rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              {selectMode ? t.downloads.doneSelecting : t.downloads.selectMode}
            </button>
          )}

          <button
            type="button"
            onClick={onScanPage}
            className="flex min-h-[42px] items-center gap-2 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 active:scale-[0.98] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <ScanSearch className="h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400" />
            <span>{t.downloads.scanPage}</span>
          </button>

          <button
            type="button"
            onClick={onAddNew}
            className="flex min-h-[42px] items-center gap-2 whitespace-nowrap rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-sky-700 active:scale-[0.98] dark:bg-sky-500 dark:hover:bg-sky-600"
          >
            <Plus className="h-4 w-4 shrink-0" />
            <span>{t.downloads.addDownload}</span>
          </button>
        </div>
      </div>

      {/* Live Engine & App Storage Status Strip */}
      <div className="mt-4 grid grid-cols-1 gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900 sm:grid-cols-3">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-600 dark:bg-sky-950/60 dark:text-sky-400">
            <Zap className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              {t.downloads.filterActive} / {t.downloads.filterPaused}
            </p>
            <p className="font-mono-tabular text-sm font-bold text-slate-900 dark:text-slate-100">
              {counts.active} · {counts.paused}
              {totalSpeedBytesPerSec > 0
                ? ` (${formatSpeed(totalSpeedBytesPerSec)})`
                : ''}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400">
            <CheckCircle2 className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              {t.downloads.filterCompleted}
            </p>
            <p className="font-mono-tabular text-sm font-bold text-slate-900 dark:text-slate-100">
              {counts.completed} / {counts.total}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
            <HardDrive className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              {t.downloads.storageUsedLabel}
            </p>
            <p
              data-testid="storage-used-value"
              className="font-mono-tabular text-sm font-bold text-slate-900 dark:text-slate-100"
            >
              {storageStats.appBytes === 0
                ? t.downloads.storageCleanLabel
                : formatBytes(storageStats.appBytes)}
            </p>
          </div>
        </div>
      </div>

      {/* Bulk Selection Bar */}
      {selectMode && selectedIds.size > 0 && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-sky-200 bg-sky-50 px-4 py-3 dark:border-sky-900 dark:bg-sky-950/40">
          <span className="text-xs font-bold text-sky-800 dark:text-sky-200">
            {selectedIds.size} {t.downloads.selectedCount}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label={t.downloads.moveSelected}
              defaultValue=""
              onChange={(e) => {
                if (!e.target.value) return;
                onMoveManyToFolder(Array.from(selectedIds), e.target.value);
                e.target.value = '';
              }}
              className="min-h-[38px] rounded-xl border border-sky-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <option value="" disabled>
                {t.downloads.moveSelected}...
              </option>
              {folders.map((f) => (
                <option key={f.id} value={f.id}>
                  {getFolderName(f.id)}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={async () => {
                await onRemoveMany(Array.from(selectedIds));
                setSelectedIds(new Set());
                setSelectMode(false);
              }}
              className="flex min-h-[38px] items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-700"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{t.downloads.deleteSelected}</span>
            </button>
          </div>
        </div>
      )}

      {/* Search, Sort, View Mode & Filters */}
      <div className="mt-4 flex flex-col gap-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-800 dark:bg-slate-900">
            <Search className="h-4 w-4 shrink-0 text-slate-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t.downloads.searchPlaceholder}
              aria-label={t.downloads.searchPlaceholder}
              className="min-w-0 flex-1 bg-transparent text-xs font-medium text-slate-900 outline-none placeholder:text-slate-400 dark:text-slate-100"
            />
          </div>

          <div className="flex items-center justify-between gap-2 sm:justify-end">
            <select
              aria-label={t.downloads.sortLabel}
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as DownloadSortBy)}
              className="min-h-[40px] flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 outline-none sm:flex-initial dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
            >
              <option value="newest">{t.downloads.sortNewest}</option>
              <option value="name">{t.downloads.sortName}</option>
              <option value="size">{t.downloads.sortSize}</option>
              <option value="progress">{t.downloads.sortProgress}</option>
            </select>

            <div className="inline-flex shrink-0 rounded-xl border border-slate-200 bg-white p-0.5 dark:border-slate-800 dark:bg-slate-900">
              <button
                type="button"
                onClick={() => setViewMode('list')}
                aria-label={t.downloads.viewList}
                className={`flex min-h-[36px] items-center gap-1 rounded-lg px-2.5 text-xs font-semibold ${
                  viewMode === 'list'
                    ? 'bg-sky-600 text-white'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <List className="h-3.5 w-3.5" />
                <span>{t.downloads.viewList}</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('folders')}
                aria-label={t.downloads.viewFolders}
                className={`flex min-h-[36px] items-center gap-1 rounded-lg px-2.5 text-xs font-semibold ${
                  viewMode === 'folders'
                    ? 'bg-sky-600 text-white'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <Layers className="h-3.5 w-3.5" />
                <span>{t.downloads.viewFolders}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Status Filter Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex flex-wrap items-center gap-1 rounded-xl bg-slate-200/70 p-1 dark:bg-slate-800/80">
            {(
              [
                ['all', t.downloads.filterAll],
                ['active', t.downloads.filterActive],
                ['paused', t.downloads.filterPaused],
                ['completed', t.downloads.filterCompleted],
                ['failed', t.downloads.filterFailed],
              ] as Array<[DownloadFilterStatus, string]>
            ).map(([mode, label]) => {
              const active = statusFilter === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setStatusFilter(mode)}
                  className={`min-h-[34px] whitespace-nowrap rounded-lg px-3 py-1 text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          {/* Folder Filter Dropdown + Quick Create */}
          <div className="flex items-center gap-1.5">
            <select
              aria-label={t.downloads.folderLabel}
              value={folderFilter}
              onChange={(e) => setFolderFilter(e.target.value)}
              className="min-h-[38px] rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
            >
              <option value="all">{t.downloads.allFolders}</option>
              {folders.map((f) => (
                <option key={f.id} value={f.id}>
                  {getFolderName(f.id)}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setShowNewFolderForm((v) => !v)}
              aria-label={t.downloads.createFolderBtn}
              className="flex min-h-[38px] items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-sky-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-sky-400"
            >
              <FolderPlus className="h-4 w-4" />
            </button>
          </div>
        </div>

        {showNewFolderForm && (
          <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-2.5 dark:border-slate-800 dark:bg-slate-900">
            <input
              type="text"
              value={newFolderInput}
              onChange={(e) => setNewFolderInput(e.target.value)}
              placeholder={t.downloads.newFolderPlaceholder}
              aria-label={t.downloads.newFolderPlaceholder}
              className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
            <button
              type="button"
              onClick={handleCreateFolderSubmit}
              disabled={!newFolderInput.trim()}
              className="min-h-[38px] rounded-lg bg-sky-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
            >
              {t.downloads.createFolderBtn}
            </button>
          </div>
        )}
      </div>

      {/* Folders Browser View */}
      {viewMode === 'folders' && (
        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {folderSummaries.map(({folder, count, totalSize}) => {
            const active = folderFilter === folder.id;
            return (
              <div
                key={folder.id}
                className={`flex flex-col justify-between rounded-2xl border p-3.5 transition-colors ${
                  active
                    ? 'border-sky-600 bg-sky-50/70 dark:border-sky-400 dark:bg-sky-950/30'
                    : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setFolderFilter(folder.id);
                    setViewMode('list');
                  }}
                  className="flex flex-col items-start text-start"
                >
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-50 text-sky-600 dark:bg-sky-950/60 dark:text-sky-400">
                    <Folder className="h-5 w-5" />
                  </div>
                  <span className="mt-2.5 truncate text-sm font-bold text-slate-900 dark:text-slate-100">
                    {getFolderName(folder.id)}
                  </span>
                  <span className="mt-0.5 font-mono-tabular text-xs text-slate-500 dark:text-slate-400">
                    {count} · {formatBytes(totalSize)}
                  </span>
                </button>
                {!folder.isBuiltIn && (
                  <button
                    type="button"
                    onClick={() => {
                      if (folderFilter === folder.id) {
                        setFolderFilter('all');
                      }
                      onDeleteFolder(folder.id);
                    }}
                    className="mt-2 self-end text-[11px] font-semibold text-rose-600 hover:underline dark:text-rose-400"
                  >
                    {t.downloads.deleteFolderBtn}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Download List or Empty State */}
      {filteredDownloads.length === 0 ? (
        <div className="mt-6 flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white px-6 py-14 text-center dark:border-slate-800 dark:bg-slate-900">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-sky-50 text-sky-600 dark:bg-sky-950/60 dark:text-sky-400">
            <FolderDown className="h-7 w-7" />
          </div>
          <h2 className="mt-4 text-base font-semibold text-slate-900 dark:text-slate-100">
            {t.downloads.emptyTitle}
          </h2>
          <p className="mt-1.5 max-w-md text-sm text-slate-600 dark:text-slate-400">
            {t.downloads.emptyDesc}
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={onAddNew}
              className="flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-xl bg-sky-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-sky-700 dark:bg-sky-500 dark:hover:bg-sky-600"
            >
              <Plus className="h-4 w-4 shrink-0" />
              <span>{t.downloads.addDownload}</span>
            </button>
            <button
              type="button"
              onClick={onScanPage}
              className="flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
            >
              <ScanSearch className="h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400" />
              <span>{t.downloads.scanPage}</span>
            </button>
          </div>
        </div>
      ) : (
        <ul className="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-2">
          {filteredDownloads.map((item) => {
            const status = getStatusDisplay(item);
            const StatusIcon = status.Icon;
            const showProgress =
              item.status === 'downloading' ||
              item.status === 'queued' ||
              item.status === 'paused';
            const isExpanded = expandedId === item.id;
            const isSelected = selectedIds.has(item.id);
            const etaText = formatEta(item.etaSeconds);

            return (
              <li
                key={item.id}
                data-testid={`download-item-${item.id}`}
                className={`flex flex-col justify-between rounded-2xl border bg-white p-4 shadow-xs transition-colors dark:bg-slate-900 ${
                  isSelected
                    ? 'border-sky-500 ring-1 ring-sky-500/40 dark:border-sky-400'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="flex items-start gap-3">
                  {selectMode && (
                    <button
                      type="button"
                      onClick={() => toggleSelectId(item.id)}
                      aria-label={`Select ${item.filename}`}
                      className="mt-1 text-sky-600 dark:text-sky-400"
                    >
                      {isSelected ? (
                        <CheckSquare className="h-5 w-5" />
                      ) : (
                        <Square className="h-5 w-5 text-slate-400" />
                      )}
                    </button>
                  )}

                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                    <FileTypeIcon filename={item.filename} />
                  </div>

                  <div className="min-w-0 flex-1">
                    <h3
                      dir="ltr"
                      title={item.filename}
                      className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100"
                    >
                      {item.filename}
                    </h3>

                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                      <span className="font-medium text-slate-700 dark:text-slate-300">
                        {getFolderName(item.folder)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular">
                        {item.status === 'completed'
                          ? formatBytes(item.totalBytes ?? item.downloadedBytes)
                          : `${formatBytes(item.downloadedBytes)} / ${
                              item.totalBytes
                                ? formatBytes(item.totalBytes)
                                : t.downloads.unknownSize
                            }`}
                      </span>
                      {item.threads > 1 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono-tabular text-sky-600 dark:text-sky-400">
                            {item.threads} {t.downloads.threadsUnit}
                          </span>
                        </>
                      )}
                      {item.status === 'downloading' &&
                        item.speedBytesPerSec > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono-tabular text-sky-600 dark:text-sky-400">
                              {formatSpeed(item.speedBytesPerSec)}
                            </span>
                          </>
                        )}
                      {item.status === 'downloading' && etaText && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono-tabular text-slate-600 dark:text-slate-300">
                            {etaText} {t.downloads.etaLeft}
                          </span>
                        </>
                      )}
                    </div>

                    <div
                      className={`mt-1.5 flex flex-wrap items-center gap-2 text-xs font-medium ${status.className}`}
                    >
                      <span className="flex items-center gap-1">
                        <StatusIcon className="h-3.5 w-3.5 shrink-0" />
                        <span>{status.label}</span>
                      </span>
                      {item.resumable && item.status !== 'completed' && (
                        <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                          · {t.downloads.resumableBadge}
                        </span>
                      )}
                      {item.errorMessage && (
                        <span className="truncate text-rose-500 dark:text-rose-400">
                          — {item.errorMessage}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Progress Bar + Multi-Segment Visualizer */}
                {showProgress && (
                  <div className="mt-3.5">
                    <div className="mb-1 flex items-center justify-between text-xs">
                      <span className="text-slate-500 dark:text-slate-400">
                        {status.label}
                      </span>
                      <span className="font-mono-tabular font-semibold text-slate-700 dark:text-slate-200">
                        {item.progress}%
                      </span>
                    </div>

                    {item.segments && item.segments.length > 1 ? (
                      <div
                        role="progressbar"
                        aria-label={`${item.filename} progress`}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={item.progress}
                        className="grid h-2 w-full gap-0.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"
                        style={{
                          gridTemplateColumns: `repeat(${item.segments.length}, minmax(0, 1fr))`,
                        }}
                      >
                        {item.segments.map((seg) => {
                          const segTotal =
                            seg.end >= seg.start ? seg.end - seg.start + 1 : 0;
                          const segPct = segTotal
                            ? calculateProgressPercent(seg.downloaded, segTotal)
                            : 0;
                          return (
                            <div
                              key={seg.index}
                              className="h-full overflow-hidden bg-slate-200/70 dark:bg-slate-800"
                            >
                              <div
                                className={`h-full transition-[width] duration-200 ${
                                  item.status === 'paused'
                                    ? 'bg-amber-500'
                                    : 'bg-sky-600 dark:bg-sky-500'
                                }`}
                                style={{width: `${segPct}%`}}
                              />
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div
                        role="progressbar"
                        aria-label={`${item.filename} progress`}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={item.progress}
                        className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"
                      >
                        <div
                          className={`h-full rounded-full transition-[width] duration-200 ${
                            item.status === 'paused'
                              ? 'bg-amber-500'
                              : 'bg-sky-600 dark:bg-sky-500'
                          }`}
                          style={{width: `${item.progress}%`}}
                        />
                      </div>
                    )}
                  </div>
                )}

                {/* Expandable Pro Details Drawer */}
                {isExpanded && (
                  <div className="mt-3.5 space-y-3 rounded-xl border border-slate-100 bg-slate-50/80 p-3 text-xs dark:border-slate-800 dark:bg-slate-800/50">
                    {/* Parallel Segment Bars */}
                    {item.segments && item.segments.length > 0 && (
                      <div>
                        <p className="mb-1.5 font-semibold text-slate-700 dark:text-slate-200">
                          {t.downloads.segmentsTitle} ({item.segments.length})
                        </p>
                        <div className="grid grid-cols-2 gap-2">
                          {item.segments.map((seg) => {
                            const segTotal =
                              seg.end >= seg.start
                                ? seg.end - seg.start + 1
                                : item.totalBytes;
                            const pct = segTotal
                              ? calculateProgressPercent(seg.downloaded, segTotal)
                              : item.progress;
                            return (
                              <div
                                key={seg.index}
                                className="rounded-lg bg-white p-2 dark:bg-slate-900"
                              >
                                <div className="flex justify-between font-mono-tabular text-[11px] text-slate-600 dark:text-slate-300">
                                  <span>
                                    {t.downloads.segmentLabel} {seg.index + 1}
                                  </span>
                                  <span>{pct}%</span>
                                </div>
                                <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                                  <div
                                    className="h-full rounded-full bg-sky-600 dark:bg-sky-500"
                                    style={{width: `${pct}%`}}
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Source URL + Copy */}
                    <div>
                      <span className="font-semibold text-slate-700 dark:text-slate-200">
                        {t.downloads.sourceUrlLabel}
                      </span>
                      <div className="mt-1 flex items-center gap-2">
                        <p
                          dir="ltr"
                          className="min-w-0 flex-1 truncate rounded-lg bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-600 dark:bg-slate-900 dark:text-slate-300"
                        >
                          {item.url}
                        </p>
                        <button
                          type="button"
                          onClick={() => void handleCopyUrl(item)}
                          className="flex min-h-[32px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                        >
                          {copiedId === item.id ? (
                            <>
                              <Check className="h-3 w-3 text-emerald-500" />
                              <span>{t.downloads.copied}</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" />
                              <span>{t.downloads.copyUrl}</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>

                    {/* Move to Folder + Rename */}
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <div>
                        <label
                          htmlFor={`move-folder-${item.id}`}
                          className="block font-semibold text-slate-700 dark:text-slate-200"
                        >
                          {t.downloads.moveToFolderLabel}
                        </label>
                        <select
                          id={`move-folder-${item.id}`}
                          value={item.folder}
                          onChange={(e) =>
                            onMoveToFolder(item.id, e.target.value)
                          }
                          className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        >
                          {folders.map((f) => (
                            <option key={f.id} value={f.id}>
                              {getFolderName(f.id)}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <span className="block font-semibold text-slate-700 dark:text-slate-200">
                          {t.downloads.renameLabel}
                        </span>
                        {editingNameId === item.id ? (
                          <div className="mt-1 flex items-center gap-1.5">
                            <input
                              type="text"
                              dir="ltr"
                              value={editingNameValue}
                              onChange={(e) =>
                                setEditingNameValue(e.target.value)
                              }
                              className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                onRenameDownload(item.id, editingNameValue);
                                setEditingNameId(null);
                              }}
                              className="rounded-lg bg-sky-600 px-2.5 py-1 text-[11px] font-semibold text-white"
                            >
                              {t.downloads.renameSave}
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingNameId(item.id);
                              setEditingNameValue(item.filename);
                            }}
                            className="mt-1 flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                          >
                            <Pencil className="h-3 w-3" />
                            <span>{t.downloads.renameLabel}</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* SHA-256 Verification */}
                    {item.status === 'completed' && item.hasLocalBlob && (
                      <div className="pt-1">
                        {item.sha256 ? (
                          <div>
                            <span className="font-semibold text-slate-700 dark:text-slate-200">
                              {t.downloads.sha256Label}:
                            </span>
                            <p
                              dir="ltr"
                              className="mt-1 break-all rounded-lg bg-white px-2.5 py-1.5 font-mono text-[10px] text-emerald-700 dark:bg-slate-900 dark:text-emerald-400"
                            >
                              {item.sha256}
                            </p>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={hashingId === item.id}
                            onClick={() => void handleHash(item.id)}
                            className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                          >
                            <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                            <span>
                              {hashingId === item.id
                                ? t.downloads.computingSha256
                                : t.downloads.verifySha256}
                            </span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Action Row */}
                <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedId((prev) => (prev === item.id ? null : item.id))
                    }
                    className="flex min-h-[38px] items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
                  >
                    {isExpanded ? (
                      <>
                        <ChevronUp className="h-3.5 w-3.5" />
                        <span>{t.downloads.hideDetails}</span>
                      </>
                    ) : (
                      <>
                        <ChevronDown className="h-3.5 w-3.5" />
                        <span>{t.downloads.details}</span>
                      </>
                    )}
                  </button>

                  <div className="flex flex-wrap items-center gap-2">
                    {(item.status === 'downloading' ||
                      item.status === 'queued') && (
                      <button
                        type="button"
                        onClick={() => onPause(item.id)}
                        aria-label={`${t.downloads.pause} ${item.filename}`}
                        className="flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <Pause className="h-3.5 w-3.5" />
                        <span>{t.downloads.pause}</span>
                      </button>
                    )}

                    {item.status === 'paused' && (
                      <button
                        type="button"
                        onClick={() => onResume(item.id)}
                        aria-label={`${t.downloads.resume} ${item.filename}`}
                        className="flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-xl bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-700 dark:bg-sky-500 dark:hover:bg-sky-600"
                      >
                        <Play className="h-3.5 w-3.5" />
                        <span>{t.downloads.resume}</span>
                      </button>
                    )}

                    {item.status === 'failed' && (
                      <button
                        type="button"
                        onClick={() => onResume(item.id)}
                        aria-label={`${t.downloads.retry} ${item.filename}`}
                        className="flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-xl bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-700 dark:bg-sky-500 dark:hover:bg-sky-600"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>{t.downloads.retry}</span>
                      </button>
                    )}

                    {item.status === 'completed' && (
                      <>
                        <button
                          type="button"
                          onClick={() => void onSaveToDevice(item)}
                          aria-label={`${t.downloads.saveToDevice} ${item.filename}`}
                          className="flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-xl bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-700 dark:bg-sky-500 dark:hover:bg-sky-600"
                        >
                          <Download className="h-3.5 w-3.5" />
                          <span>{t.downloads.saveToDevice}</span>
                        </button>
                        {supportsWebShare && item.hasLocalBlob && (
                          <button
                            type="button"
                            onClick={() => void onShareFile(item)}
                            aria-label={`${t.downloads.shareFile} ${item.filename}`}
                            className="flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                          >
                            <Share2 className="h-3.5 w-3.5" />
                            <span>{t.downloads.shareFile}</span>
                          </button>
                        )}
                      </>
                    )}

                    <button
                      type="button"
                      onClick={() => void onRemove(item.id)}
                      aria-label={`${t.downloads.remove} ${item.filename}`}
                      className="flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:border-slate-700 dark:text-rose-400 dark:hover:bg-rose-950/40"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>{t.downloads.remove}</span>
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
