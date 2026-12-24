import type {LanguageCode} from '../i18n/translations';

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

export interface SelectedDeviceFolder {
  uri: string;
  name: string;
}

export interface DownloadItem {
  id: string;
  url: string;
  filename: string;
  deviceFolderName?: string;
  deviceFolderUri?: string;
  documentUri?: string;
  isNativeAndroid?: boolean;
  mimeType: string;
  status: DownloadStatus;
  downloadedBytes: number;
  totalBytes: number | null;
  speedBytesPerSec: number;
  etaSeconds: number | null;
  progress: number;
  resumable: boolean;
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
  deviceFolderName?: string;
  deviceFolderUri?: string;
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
  autoRetryFailed: boolean;
}

export const BUILTIN_HOMEPAGE_URL = 'https://imgytb.blogspot.com/';

export const DEFAULT_PREFERENCES: AppPreferences = {
  theme: 'light',
  language: 'en',
  askBeforeDownload: true,
  autoOpenDownloads: false,
  autoRetryFailed: true,
};
