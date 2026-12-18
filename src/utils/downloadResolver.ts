import {extractFilenameFromUrl, isLikelyDownloadUrl, sanitizeFilename} from './urlRules';

export function extractGoogleDriveFileId(urlString: string): string | null {
  try {
    const u = new URL(urlString);
    const host = u.hostname.toLowerCase();
    if (
      host !== 'drive.google.com' &&
      host !== 'docs.google.com' &&
      host !== 'drive.usercontent.google.com'
    ) {
      return null;
    }

    // /file/d/<ID>/view or /uc or /open
    const fileMatch = /\/file\/d\/([a-zA-Z0-9_-]{10,})/.exec(u.pathname);
    if (fileMatch?.[1]) {
      return fileMatch[1];
    }

    if (
      u.pathname === '/uc' ||
      u.pathname === '/open' ||
      u.pathname === '/download'
    ) {
      const idParam = u.searchParams.get('id');
      if (idParam && /^[a-zA-Z0-9_-]{10,}$/.test(idParam)) {
        return idParam;
      }
    }

    return null;
  } catch {
    return null;
  }
}

export function buildGoogleDriveDirectUrl(fileId: string): string {
  return `https://drive.usercontent.google.com/download?id=${encodeURIComponent(fileId)}&export=download&confirm=t`;
}

export function normalizeDirectHostUrl(urlString: string): string {
  const driveId = extractGoogleDriveFileId(urlString);
  if (driveId) {
    return buildGoogleDriveDirectUrl(driveId);
  }

  try {
    const u = new URL(urlString);
    const host = u.hostname.toLowerCase();
    if (host === 'www.dropbox.com' || host === 'dropbox.com') {
      u.searchParams.set('dl', '1');
      return u.toString();
    }
  } catch {
    // ignore malformed URL
  }

  return urlString;
}

export function extractGoogleDriveConfirmUrl(
  html: string,
  baseUrl: string
): string | null {
  // Handle Google Drive virus-scan warning page:
  // <form id="download-form" action="https://drive.usercontent.google.com/download" method="get">
  //   <input type="hidden" name="id" value="...">
  //   <input type="hidden" name="export" value="download">
  //   <input type="hidden" name="confirm" value="t">
  //   <input type="hidden" name="uuid" value="...">
  // </form>
  const formMatch =
    /<form\b[^>]*\bid=["']download-form["'][^>]*\baction=["']([^"']+)["'][^>]*>([\s\S]*?)<\/form>/i.exec(
      html
    ) ||
    /<form\b[^>]*\baction=["']([^"']*drive\.usercontent\.google\.com\/download[^"']*)["'][^>]*>([\s\S]*?)<\/form>/i.exec(
      html
    );

  if (formMatch?.[1]) {
    try {
      const actionUrl = new URL(formMatch[1].replace(/&amp;/g, '&'), baseUrl);
      const formBody = formMatch[2] || '';
      const inputRegex = /<input\b[^>]*>/gi;
      let inputMatch: RegExpExecArray | null;
      while ((inputMatch = inputRegex.exec(formBody)) !== null) {
        const tag = inputMatch[0];
        const nameMatch = /\bname=["']([^"']+)["']/i.exec(tag);
        const valMatch = /\bvalue=["']([^"']*)["']/i.exec(tag);
        if (nameMatch?.[1]) {
          actionUrl.searchParams.set(
            nameMatch[1],
            (valMatch?.[1] ?? '').replace(/&amp;/g, '&')
          );
        }
      }
      if (!actionUrl.searchParams.has('confirm')) {
        actionUrl.searchParams.set('confirm', 't');
      }
      return actionUrl.toString();
    } catch {
      // ignore
    }
  }

  const hrefMatch =
    /href=["']([^"']*?(?:confirm=t|confirm=[a-zA-Z0-9_-]+)[^"']*)["']/i.exec(
      html
    );
  if (hrefMatch?.[1]) {
    try {
      return new URL(hrefMatch[1].replace(/&amp;/g, '&'), baseUrl).toString();
    } catch {
      return null;
    }
  }

  return null;
}

export function extractCoolRomPageUrl(urlString: string): string | null {
  try {
    const u = new URL(urlString);
    const host = u.hostname.toLowerCase();
    if (host.endsWith('coolrom.com') || host.endsWith('coolrom.com.au')) {
      if (host.startsWith('dlc.')) {
        const r = u.searchParams.get('r');
        if (r && r.startsWith('/')) {
          return `https://coolrom.com.au${r}`;
        }
        return null;
      }
      if (u.pathname.includes('/roms/')) {
        return u.toString();
      }
    }
  } catch {
    // ignore
  }
  return null;
}

export function extractFreshCoolRomCdnUrl(html: string): string | null {
  const dlcMatch = /https?:\/\/dlc\.coolrom\.com[^"'\s<>]+/i.exec(html);
  if (dlcMatch?.[0]) {
    return dlcMatch[0].replace(/&amp;/g, '&');
  }
  const popMatch = /["'](\/dlpop\.php\?[^"']+)["']/i.exec(html);
  if (popMatch?.[1]) {
    return `https://coolrom.com.au${popMatch[1].replace(/&amp;/g, '&')}`;
  }
  return null;
}

export function extractMediaFireDirectUrl(html: string): string | null {
  const btnMatch =
    /<a\b[^>]*\bid=["']downloadButton["'][^>]*\bhref=["']([^"']+)["']/i.exec(
      html
    ) ||
    /<a\b[^>]*\bhref=["'](https?:\/\/download\d*\.mediafire\.com\/[^"']+)["']/i.exec(
      html
    );
  if (btnMatch?.[1] && /^https?:\/\//i.test(btnMatch[1])) {
    return btnMatch[1].replace(/&amp;/g, '&');
  }
  return null;
}

export function extractMetaRefreshUrl(
  html: string,
  baseUrl: string
): string | null {
  const match =
    /<meta\b[^>]*http-equiv=["']?refresh["']?[^>]*\bcontent=["'][^"']*url=([^"';>\s]+)/i.exec(
      html
    );
  if (!match?.[1]) return null;
  try {
    return new URL(match[1].replace(/&amp;/g, '&'), baseUrl).toString();
  } catch {
    return null;
  }
}

export function isGenericPlaceholderFilename(name: string): boolean {
  const trimmed = name.trim().toLowerCase();
  if (!trimmed) return true;
  if (/^\d+$/.test(trimmed)) return true;
  const genericSet = new Set([
    'download',
    'download-file',
    'uc',
    'view',
    'open',
    'index',
    'file',
    'get',
    'dl',
    'dlpop.php',
  ]);
  if (genericSet.has(trimmed)) return true;
  // Google Drive raw ID or random token without extension
  if (!trimmed.includes('.') && /^[a-z0-9_-]{8,}$/i.test(trimmed)) {
    return true;
  }
  return false;
}

export function hasContentDispositionFilename(contentDisposition = ''): boolean {
  return /filename\*?=/i.test(contentDisposition);
}

export function resolveAuthoritativeFilename(params: {
  url: string;
  contentDisposition?: string;
  currentFilename?: string;
}): {filename: string; fromContentDisposition: boolean} {
  const fromCd = hasContentDispositionFilename(params.contentDisposition);
  if (fromCd) {
    const cdName = extractFilenameFromUrl(
      params.url,
      params.contentDisposition || ''
    );
    return {
      filename: sanitizeFilename(cdName),
      fromContentDisposition: true,
    };
  }

  const fromUrl = extractFilenameFromUrl(params.url, '');
  if (
    params.currentFilename &&
    !isGenericPlaceholderFilename(params.currentFilename) &&
    isGenericPlaceholderFilename(fromUrl)
  ) {
    return {
      filename: sanitizeFilename(params.currentFilename),
      fromContentDisposition: false,
    };
  }

  return {
    filename: sanitizeFilename(fromUrl),
    fromContentDisposition: false,
  };
}

export function extractDirectBinaryLinkFromHtml(
  html: string,
  baseUrl: string
): string | null {
  const anchorRegex =
    /<a\b[^>]*\bhref=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let match: RegExpExecArray | null;
  while ((match = anchorRegex.exec(html)) !== null) {
    const rawHref = match[1]?.trim();
    if (!rawHref || rawHref.startsWith('#') || rawHref.startsWith('javascript:')) {
      continue;
    }
    try {
      const resolved = new URL(rawHref.replace(/&amp;/g, '&'), baseUrl).toString();
      if (
        /^https?:\/\//i.test(resolved) &&
        isLikelyDownloadUrl(resolved) &&
        !extractGoogleDriveFileId(resolved)
      ) {
        return resolved;
      }
    } catch {
      // ignore invalid anchor
    }
  }
  return null;
}
