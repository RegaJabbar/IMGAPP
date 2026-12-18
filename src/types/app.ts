import type {BuiltInFolderId, LanguageCode} from '../i18n/translations';

export type AppTab = 'home' | 'downloads' | 'settings';

export type ThemeMode = 'light' | 'dark';

export type DownloadStatus =
  | 'queued'
  | 'downloading'
  | 'paused'
  | 'completed'
  | 'failed';

export type DownloadSortBy = 'newest' | 'name' | 'size' | 'progress';
export type DownloadFilterStatus =
  | 'all'
  | 'active'
  | 'paused'
  | 'completed'
  | 'failed';

export interface FolderItem {
  id: string;
  name: string;
  isBuiltIn: boolean;
  createdAt: number;
}

export interface DownloadSegment {
  index: number;
  start: number;
  end: number;
  downloaded: number;
  status: 'pending' | 'downloading' | 'paused' | 'completed' | 'failed';
}

export interface DownloadItem {
  id: string;
  url: string;
  filename: string;
  folder: string;
  deviceFolderName?: string;
  mimeType: string;
  status: DownloadStatus;
  downloadedBytes: number;
  totalBytes: number | null;
  speedBytesPerSec: number;
  etaSeconds: number | null;
  progress: number;
  threads: number;
  resumable: boolean;
  segments?: DownloadSegment[];
  sha256?: string;
  retryCount: number;
  createdAt: number;
  completedAt: number | null;
  errorMessage?: string;
  hasLocalBlob: boolean;
}

export interface GrabbedLink {
  url: string;
  filename: string;
  label: string;
}

export interface PendingDownloadRequest {
  url: string;
  filename: string;
  folder: string;
  mimeType?: string;
  sizeBytes?: number | null;
  acceptRanges?: boolean;
  fromContentDisposition?: boolean;
  source: 'browser' | 'manual';
  initialMode?: 'single' | 'batch' | 'grab';
  grabPageUrl?: string;
  detectedLinks?: GrabbedLink[];
}

export interface AppPreferences {
  theme: ThemeMode;
  language: LanguageCode;
  askBeforeDownload: boolean;
  autoOpenDownloads: boolean;
  defaultThreads: 1 | 2 | 4 | 8;
  maxConcurrentDownloads: 1 | 2 | 3;
  autoRetryFailed: boolean;
}

export const BUILTIN_HOMEPAGE_URL = 'https://imgytb.blogspot.com/';

export const BUILTIN_FOLDER_IDS: BuiltInFolderId[] = [
  'games',
  'media',
  'documents',
  'general',
];

export const DEFAULT_PREFERENCES: AppPreferences = {
  theme: 'light',
  language: 'en',
  askBeforeDownload: true,
  autoOpenDownloads: false,
  defaultThreads: 4,
  maxConcurrentDownloads: 2,
  autoRetryFailed: true,
};
