const DOWNLOAD_EXTENSIONS = new Set([
  '.apk',
  '.xapk',
  '.apks',
  '.obb',
  '.ipa',
  '.zip',
  '.rar',
  '.7z',
  '.tar',
  '.gz',
  '.bz2',
  '.xz',
  '.pdf',
  '.mp3',
  '.wav',
  '.flac',
  '.aac',
  '.ogg',
  '.m4a',
  '.mp4',
  '.mkv',
  '.webm',
  '.avi',
  '.mov',
  '.exe',
  '.msi',
  '.dmg',
  '.iso',
  '.bin',
  '.img',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.ppt',
  '.pptx',
  '.csv',
  '.txt',
]);

const DOWNLOAD_CONTENT_TYPES = [
  'application/vnd.android.package-archive',
  'application/octet-stream',
  'application/zip',
  'application/x-zip-compressed',
  'application/x-7z-compressed',
  'application/x-rar-compressed',
  'application/vnd.rar',
  'application/x-tar',
  'application/gzip',
  'application/pdf',
  'application/x-msdownload',
  'application/x-apple-diskimage',
  'audio/',
  'video/',
];

export type UrlValidationResult =
  | { valid: true; url: URL }
  | { valid: false; reason: string };

function isPrivateOrBlockedHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '0.0.0.0' ||
    lower === '::1' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  ) {
    return true;
  }

  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(lower);
  if (ipv4Match) {
    const [, aStr, bStr] = ipv4Match;
    const a = Number(aStr);
    const b = Number(bStr);
    if (a === 10) return true;
    if (a === 127) return true;
    if (a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
  }

  if (lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80:')) {
    return true;
  }

  return false;
}

export function validateExternalUrl(rawUrl: string): UrlValidationResult {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, reason: 'URL is empty' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, reason: 'Invalid URL format' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { valid: false, reason: 'Only HTTP and HTTPS protocols are allowed' };
  }

  if (isPrivateOrBlockedHostname(parsed.hostname)) {
    return { valid: false, reason: 'Private or local network addresses are not allowed' };
  }

  return { valid: true, url: parsed };
}

export const ALLOWED_HOME_HOSTNAME = 'imgytb.blogspot.com';

export function isAllowedHomeSiteUrl(urlString: string): boolean {
  const check = validateExternalUrl(urlString);
  if (!check.valid) return false;
  return check.url.hostname.toLowerCase() === ALLOWED_HOME_HOSTNAME;
}

export function buildHomeSiteSearchUrl(query: string): string {
  const trimmed = query.trim();
  if (!trimmed) {
    return `https://${ALLOWED_HOME_HOSTNAME}/`;
  }
  return `https://${ALLOWED_HOME_HOSTNAME}/search?q=${encodeURIComponent(trimmed)}`;
}

export function extractHomeSearchQuery(urlString: string): string {
  if (!isAllowedHomeSiteUrl(urlString)) return '';
  try {
    const parsed = new URL(urlString);
    if (parsed.pathname === '/search' || parsed.pathname === '/search/') {
      return parsed.searchParams.get('q')?.trim() || '';
    }
  } catch {
    return '';
  }
  return '';
}

export function addRecentSearch(
  history: string[],
  query: string,
  maxItems = 6
): string[] {
  const trimmed = query.trim();
  if (!trimmed) return history.slice(0, maxItems);
  const lower = trimmed.toLowerCase();
  const deduped = history.filter((item) => item.trim().toLowerCase() !== lower);
  return [trimmed, ...deduped].slice(0, Math.max(1, maxItems));
}

export function removeRecentSearch(history: string[], query: string): string[] {
  const lower = query.trim().toLowerCase();
  return history.filter((item) => item.trim().toLowerCase() !== lower);
}

export function normalizeUserInputUrl(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return 'https://imgytb.blogspot.com/';
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+([/:?#].*)?$/i.test(trimmed)) {
    return `https://${trimmed}`;
  }
  return `https://www.google.com/search?q=${encodeURIComponent(trimmed)}`;
}

function hasDownloadExtension(segment: string): boolean {
  const lower = segment.toLowerCase();
  for (const ext of DOWNLOAD_EXTENSIONS) {
    if (lower.endsWith(ext)) {
      return true;
    }
  }
  return false;
}

export function isKnownDirectFileHostUrl(urlString: string): boolean {
  try {
    const parsed = new URL(urlString);
    const host = parsed.hostname.toLowerCase();
    const path = parsed.pathname;

    if (
      (host === 'drive.google.com' || host === 'docs.google.com') &&
      (/\/file\/d\/[a-zA-Z0-9_-]{10,}/.test(path) ||
        ((path === '/uc' || path === '/open') &&
          Boolean(parsed.searchParams.get('id'))))
    ) {
      return true;
    }

    if (
      host === 'drive.usercontent.google.com' &&
      path === '/download' &&
      Boolean(parsed.searchParams.get('id'))
    ) {
      return true;
    }

    if (host === 'dlc.coolrom.com' || (host.endsWith('coolrom.com.au') && path.startsWith('/dlpop.php'))) {
      return true;
    }

    if (
      (host === 'www.mediafire.com' || host === 'mediafire.com') &&
      /^\/file\/[a-zA-Z0-9]+/i.test(path)
    ) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

export function isLikelyDownloadUrl(
  urlString: string,
  contentType = '',
  contentDisposition = ''
): boolean {
  const lowerDisp = contentDisposition.toLowerCase();
  if (lowerDisp.includes('attachment')) {
    return true;
  }

  const lowerType = contentType.toLowerCase().split(';')[0].trim();
  if (
    lowerType &&
    DOWNLOAD_CONTENT_TYPES.some((prefix) => lowerType.startsWith(prefix))
  ) {
    return true;
  }

  if (lowerDisp.includes('filename') && !lowerType.includes('text/html')) {
    return true;
  }

  // If the server explicitly returned text/html without a binary attachment header,
  // don't treat it as a binary download response.
  if (lowerType.includes('text/html')) {
    return false;
  }

  if (isKnownDirectFileHostUrl(urlString)) {
    return true;
  }

  try {
    const parsed = new URL(urlString);
    const segments = parsed.pathname.split('/').filter(Boolean);
    for (let i = segments.length - 1; i >= 0; i--) {
      try {
        if (hasDownloadExtension(decodeURIComponent(segments[i]))) {
          return true;
        }
      } catch {
        if (hasDownloadExtension(segments[i])) {
          return true;
        }
      }
    }

    if (
      parsed.searchParams.get('dl') === '1' ||
      parsed.searchParams.get('dl') === 'true' ||
      parsed.searchParams.get('download') === '1' ||
      parsed.searchParams.get('download') === 'true' ||
      parsed.searchParams.get('export') === 'download'
    ) {
      return true;
    }
  } catch {
    return false;
  }

  return false;
}

export function sanitizeFilename(name: string): string {
  const cleaned = name
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || 'download-file';
}

export function extractFilenameFromUrl(
  urlString: string,
  contentDisposition = ''
): string {
  if (contentDisposition) {
    const utf8Match = /filename\*=(?:UTF-8''|utf-8'')([^;\r\n]+)/i.exec(
      contentDisposition
    );
    if (utf8Match?.[1]) {
      try {
        return sanitizeFilename(
          decodeURIComponent(utf8Match[1].replace(/^["']|["']$/g, ''))
        );
      } catch {
        return sanitizeFilename(utf8Match[1]);
      }
    }

    const plainMatch = /filename=["']?([^"';\r\n]+)["']?/i.exec(
      contentDisposition
    );
    if (plainMatch?.[1]) {
      return sanitizeFilename(plainMatch[1]);
    }
  }

  try {
    const parsed = new URL(urlString);
    const segments = parsed.pathname.split('/').filter(Boolean);

    // Check segments backwards for a real filename ending with a download extension
    for (let i = segments.length - 1; i >= 0; i--) {
      let decoded = segments[i];
      try {
        decoded = decodeURIComponent(segments[i]);
      } catch {
        // keep raw
      }
      if (hasDownloadExtension(decoded)) {
        return sanitizeFilename(decoded);
      }
    }

    for (const paramKey of ['filename', 'file', 'name']) {
      const paramVal = parsed.searchParams.get(paramKey);
      if (paramVal && paramVal.includes('.')) {
        return sanitizeFilename(paramVal);
      }
    }

    const last = segments[segments.length - 1];
    if (last && last.includes('.')) {
      return sanitizeFilename(decodeURIComponent(last));
    }
    if (last) {
      return sanitizeFilename(decodeURIComponent(last));
    }
  } catch {
    // ignore malformed url
  }

  return 'download-file';
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const exp = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / Math.pow(1024, exp);
  return `${val >= 100 || exp === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[exp]}`;
}

export function formatSpeed(bytesPerSec: number): string {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return '0 KB/s';
  return `${formatBytes(bytesPerSec)}/s`;
}

export function calculateProgressPercent(
  loaded: number,
  total: number | null
): number {
  if (!total || total <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((loaded / total) * 100)));
}
