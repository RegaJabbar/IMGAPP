import express, {type Request, type Response} from 'express';
import http from 'node:http';
import path from 'node:path';
import {Readable} from 'node:stream';
import {fileURLToPath} from 'node:url';
import {
  extractCoolRomPageUrl,
  extractDirectBinaryLinkFromHtml,
  extractFreshCoolRomCdnUrl,
  extractGoogleDriveConfirmUrl,
  extractMediaFireDirectUrl,
  extractMetaRefreshUrl,
  normalizeDirectHostUrl,
  resolveAuthoritativeFilename,
} from './src/utils/downloadResolver.ts';
import {
  extractFilenameFromUrl,
  isAllowedHomeSiteUrl,
  isKnownDirectFileHostUrl,
  isLikelyDownloadUrl,
  validateExternalUrl,
} from './src/utils/urlRules.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36';

interface ResolvedTargetResult {
  resolvedUrl: string;
  extraHeaders: Record<string, string>;
  filename: string;
  fromContentDisposition: boolean;
  contentType: string;
  sizeBytes: number | null;
  acceptRanges: boolean;
  etag: string;
  isHtmlPage: boolean;
}

const resolutionCache = new Map<
  string,
  {value: ResolvedTargetResult; expiresAt: number}
>();

function getHostSpecificHeaders(targetUrl: string): Record<string, string> {
  try {
    const u = new URL(targetUrl);
    if (u.hostname.toLowerCase().endsWith('coolrom.com')) {
      return {Referer: 'https://coolrom.com.au/'};
    }
  } catch {
    // ignore
  }
  return {};
}

async function resolveRealDownloadTarget(
  rawUrl: string,
  signal?: AbortSignal,
  skipCache = false
): Promise<ResolvedTargetResult> {
  const cached = !skipCache ? resolutionCache.get(rawUrl) : undefined;
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  let currentUrl = normalizeDirectHostUrl(rawUrl);
  let extraHeaders = getHostSpecificHeaders(currentUrl);
  let coolRomRetried = false;

  for (let hop = 0; hop < 4; hop++) {
    const check = validateExternalUrl(currentUrl);
    if (!check.valid) {
      throw new Error(check.reason);
    }

    const combinedHeaders: Record<string, string> = {
      'User-Agent': DEFAULT_USER_AGENT,
      'Accept-Encoding': 'identity',
      ...extraHeaders,
    };

    let upstream = await fetch(check.url.toString(), {
      method: 'HEAD',
      redirect: 'follow',
      signal,
      headers: combinedHeaders,
    });

    const headType = (upstream.headers.get('content-type') || '').toLowerCase();
    const headLength = upstream.headers.get('content-length');
    const needsGet =
      upstream.status === 405 ||
      upstream.status === 403 ||
      upstream.status === 501 ||
      upstream.status === 400 ||
      headType.includes('text/html') ||
      !headLength;

    if (needsGet) {
      try {
        await upstream.body?.cancel();
      } catch {
        // ignore
      }
      upstream = await fetch(check.url.toString(), {
        method: 'GET',
        redirect: 'follow',
        signal,
        headers: {
          ...combinedHeaders,
          Range: 'bytes=0-0',
        },
      });
      if (
        upstream.status === 403 ||
        upstream.status === 405 ||
        upstream.status === 416
      ) {
        try {
          await upstream.body?.cancel();
        } catch {
          // ignore
        }
        upstream = await fetch(check.url.toString(), {
          method: 'GET',
          redirect: 'follow',
          signal,
          headers: combinedHeaders,
        });
      }
    }

    const finalUrl = upstream.url || check.url.toString();
    const contentTypeRaw =
      upstream.headers.get('content-type') || 'application/octet-stream';
    const contentType = contentTypeRaw.split(';')[0].trim().toLowerCase();
    const contentDisposition =
      upstream.headers.get('content-disposition') || '';
    const contentRange = upstream.headers.get('content-range') || '';
    const contentLength = upstream.headers.get('content-length');
    const acceptRangesHeader = upstream.headers.get('accept-ranges') || '';
    const etag = upstream.headers.get('etag') || '';

    // CoolROM expired token or forbidden -> refresh from ?r= ROM page
    if (
      !coolRomRetried &&
      (upstream.status === 403 ||
        upstream.status === 404 ||
        contentType.includes('text/html'))
    ) {
      const coolPage =
        extractCoolRomPageUrl(finalUrl) || extractCoolRomPageUrl(rawUrl);
      if (coolPage) {
        coolRomRetried = true;
        try {
          await upstream.body?.cancel();
        } catch {
          // ignore
        }
        const pageRes = await fetch(coolPage, {
          method: 'GET',
          redirect: 'follow',
          signal,
          headers: {'User-Agent': DEFAULT_USER_AGENT},
        });
        if (pageRes.ok) {
          const pageHtml = await pageRes.text();
          const freshCdn = extractFreshCoolRomCdnUrl(pageHtml);
          if (freshCdn && validateExternalUrl(freshCdn).valid) {
            currentUrl = freshCdn;
            extraHeaders = {Referer: 'https://coolrom.com.au/'};
            continue;
          }
        }
      }
    }

    if (contentType.includes('text/html')) {
      // Read HTML body (re-fetch without Range if server gave 206 partial HTML)
      let htmlText = '';
      if (upstream.status === 206) {
        try {
          await upstream.body?.cancel();
        } catch {
          // ignore
        }
        const fullHtmlRes = await fetch(finalUrl, {
          method: 'GET',
          redirect: 'follow',
          signal,
          headers: combinedHeaders,
        });
        htmlText = (await fullHtmlRes.text()).slice(0, 524_288);
      } else {
        htmlText = (await upstream.text()).slice(0, 524_288);
      }

      const nextUrl =
        extractGoogleDriveConfirmUrl(htmlText, finalUrl) ||
        extractMediaFireDirectUrl(htmlText) ||
        extractFreshCoolRomCdnUrl(htmlText) ||
        extractMetaRefreshUrl(htmlText, finalUrl) ||
        extractDirectBinaryLinkFromHtml(htmlText, finalUrl);

      if (
        nextUrl &&
        nextUrl !== finalUrl &&
        validateExternalUrl(nextUrl).valid
      ) {
        currentUrl = nextUrl;
        extraHeaders = {
          ...extraHeaders,
          ...getHostSpecificHeaders(nextUrl),
        };
        continue;
      }

      const {filename, fromContentDisposition} = resolveAuthoritativeFilename({
        url: finalUrl,
        contentDisposition,
        currentFilename: extractFilenameFromUrl(rawUrl),
      });
      return {
        resolvedUrl: finalUrl,
        extraHeaders,
        filename,
        fromContentDisposition,
        contentType,
        sizeBytes: null,
        acceptRanges: false,
        etag,
        isHtmlPage: true,
      };
    }

    try {
      await upstream.body?.cancel();
    } catch {
      // ignore
    }

    let sizeBytes: number | null = null;
    const rangeMatch = /\/(\d+)$/.exec(contentRange);
    if (rangeMatch?.[1]) {
      sizeBytes = Number(rangeMatch[1]);
    } else if (contentLength && Number.isFinite(Number(contentLength))) {
      sizeBytes = Number(contentLength);
    }

    const acceptRanges =
      upstream.status === 206 ||
      acceptRangesHeader.toLowerCase().includes('bytes');

    const {filename, fromContentDisposition} = resolveAuthoritativeFilename({
      url: finalUrl,
      contentDisposition,
      currentFilename: extractFilenameFromUrl(rawUrl),
    });

    const result: ResolvedTargetResult = {
      resolvedUrl: finalUrl,
      extraHeaders: {
        ...extraHeaders,
        ...getHostSpecificHeaders(finalUrl),
      },
      filename,
      fromContentDisposition,
      contentType,
      sizeBytes,
      acceptRanges,
      etag,
      isHtmlPage: false,
    };

    resolutionCache.set(rawUrl, {
      value: result,
      expiresAt: Date.now() + 60_000,
    });
    return result;
  }

  throw new Error('Too many redirects while resolving download link');
}

function buildInjectedBridgeScript(targetUrl: string): string {
  const safeTargetJson = JSON.stringify(targetUrl);
  return `
<script data-imgw-bridge="1">
(function() {
  var CURRENT_URL = ${safeTargetJson};
  var DOWNLOAD_SEG_RE = /\\.(apk|xapk|apks|obb|ipa|zip|rar|7z|tar|gz|bz2|xz|pdf|mp3|wav|flac|aac|ogg|m4a|mp4|mkv|webm|avi|mov|exe|msi|dmg|iso|bin|img|doc|docx|xls|xlsx|ppt|pptx|csv|txt)$/i;

  function isFileHostUrl(u) {
    var host = (u.hostname || '').toLowerCase();
    var p = u.pathname || '';
    if ((host === 'drive.google.com' || host === 'docs.google.com') &&
        (/\\/file\\/d\\/[a-zA-Z0-9_-]{10,}/.test(p) ||
         ((p === '/uc' || p === '/open') && u.searchParams.get('id')))) {
      return true;
    }
    if (host === 'drive.usercontent.google.com' && p === '/download' && u.searchParams.get('id')) {
      return true;
    }
    if (host === 'dlc.coolrom.com' || (host.indexOf('coolrom.com') !== -1 && p.indexOf('/dlpop.php') === 0)) {
      return true;
    }
    if ((host === 'www.mediafire.com' || host === 'mediafire.com') && /^\\/file\\/[a-zA-Z0-9]+/i.test(p)) {
      return true;
    }
    return false;
  }

  function isDownloadHref(urlStr, anchorEl) {
    if (anchorEl && anchorEl.hasAttribute && anchorEl.hasAttribute('download')) return true;
    try {
      var u = new URL(urlStr, CURRENT_URL);
      if (isFileHostUrl(u)) return true;
      var segments = u.pathname.split('/').filter(Boolean);
      for (var i = 0; i < segments.length; i++) {
        var seg = segments[i];
        try { seg = decodeURIComponent(seg); } catch (e) {}
        if (DOWNLOAD_SEG_RE.test(seg)) return true;
      }
      var sp = u.searchParams;
      if (
        sp.get('dl') === '1' ||
        sp.get('dl') === 'true' ||
        sp.get('download') === '1' ||
        sp.get('download') === 'true' ||
        sp.get('export') === 'download'
      ) {
        return true;
      }
    } catch (e) {}
    return false;
  }

  function collectDownloadLinks() {
    var seen = Object.create(null);
    var links = [];
    var anchors = document.querySelectorAll('a[href]');
    for (var i = 0; i < anchors.length; i++) {
      var a = anchors[i];
      var raw = a.getAttribute('href');
      if (!raw || raw.startsWith('#') || raw.startsWith('javascript:')) continue;
      try {
        var resolved = new URL(raw, CURRENT_URL).toString();
        if (!/^https?:/i.test(resolved)) continue;
        if (!isDownloadHref(resolved, a)) continue;
        if (seen[resolved]) continue;
        seen[resolved] = true;
        var label = (a.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 80);
        links.push({
          url: resolved,
          label: label || resolved.split('/').pop() || 'file',
          filename: a.getAttribute('download') || ''
        });
      } catch (e) {}
    }
    return links;
  }

  function postToParent(payload) {
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage(payload, '*');
      }
    } catch (e) {}
  }

  function notifyLoaded() {
    var detectedLinks = collectDownloadLinks();
    postToParent({
      type: 'IMGW_PAGE_LOADED',
      url: CURRENT_URL,
      title: document.title || CURRENT_URL,
      detectedLinks: detectedLinks
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', notifyLoaded);
  } else {
    notifyLoaded();
  }
  window.addEventListener('load', notifyLoaded);

  // Intercept programmatic anchor clicks created in JS (e.g. Gofile / cloud hosts)
  var origAnchorClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function() {
    try {
      var rawHref = this.getAttribute('href') || this.href || '';
      if (rawHref && /^https?:/i.test(new URL(rawHref, CURRENT_URL).toString())) {
        var resolved = new URL(rawHref, CURRENT_URL).toString();
        if (isDownloadHref(resolved, this)) {
          postToParent({
            type: 'IMGW_DOWNLOAD_REQUEST',
            url: resolved,
            filename: this.getAttribute('download') || ''
          });
          return;
        }
      }
    } catch (err) {}
    return origAnchorClick.apply(this, arguments);
  };

  document.addEventListener('click', function(e) {
    var target = e.target;
    while (target && target.tagName !== 'A') {
      target = target.parentElement;
    }
    if (!target) return;
    var rawHref = target.getAttribute('href');
    if (!rawHref || rawHref.startsWith('#') || rawHref.startsWith('javascript:') || rawHref.startsWith('mailto:') || rawHref.startsWith('tel:') || rawHref.startsWith('blob:')) {
      return;
    }

    var resolvedUrl;
    try {
      resolvedUrl = new URL(rawHref, CURRENT_URL).toString();
    } catch (err) {
      return;
    }

    if (!/^https?:/i.test(resolvedUrl)) return;

    e.preventDefault();
    e.stopPropagation();

    if (isDownloadHref(resolvedUrl, target)) {
      postToParent({
        type: 'IMGW_DOWNLOAD_REQUEST',
        url: resolvedUrl,
        filename: target.getAttribute('download') || ''
      });
    } else {
      postToParent({
        type: 'IMGW_NAVIGATE',
        url: resolvedUrl
      });
    }
  }, true);

  document.addEventListener('submit', function(e) {
    var form = e.target;
    if (!form || form.tagName !== 'FORM') return;
    var method = (form.getAttribute('method') || 'GET').toUpperCase();
    if (method !== 'GET') return;
    var action = form.getAttribute('action') || CURRENT_URL;
    try {
      var actionUrl = new URL(action, CURRENT_URL);
      var formData = new FormData(form);
      formData.forEach(function(value, key) {
        if (typeof value === 'string') {
          actionUrl.searchParams.set(key, value);
        }
      });
      e.preventDefault();
      var nextStr = actionUrl.toString();
      if (isDownloadHref(nextStr, null)) {
        postToParent({ type: 'IMGW_DOWNLOAD_REQUEST', url: nextStr, filename: '' });
      } else {
        postToParent({ type: 'IMGW_NAVIGATE', url: nextStr });
      }
    } catch (err) {}
  }, true);

  window.open = function(url) {
    if (!url) return null;
    try {
      var resolved = new URL(String(url), CURRENT_URL).toString();
      if (isDownloadHref(resolved, null)) {
        postToParent({ type: 'IMGW_DOWNLOAD_REQUEST', url: resolved, filename: '' });
      } else {
        postToParent({ type: 'IMGW_NAVIGATE', url: resolved });
      }
    } catch (e) {}
    return null;
  };
})();
</script>`;
}

function buildDownloadInterceptHtml(
  fileUrl: string,
  filename: string,
  contentType: string,
  sizeBytes: number | null,
  fromContentDisposition = false
): string {
  const payload = JSON.stringify({
    type: 'IMGW_DOWNLOAD_REQUEST',
    url: fileUrl,
    filename,
    contentType,
    sizeBytes,
    fromContentDisposition,
    fromRedirect: true,
  });
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Starting Download</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; display:flex; align-items:center; justify-content:center; min-height:100vh; margin:0; background:#f8fafc; color:#0f172a; padding:24px; text-align:center; }
    .box { max-width:360px; background:#fff; border:1px solid #e2e8f0; border-radius:16px; padding:24px; box-shadow:0 4px 16px rgba(15,23,42,0.06); }
    h2 { margin:0 0 8px; font-size:16px; }
    p { margin:0; font-size:13px; color:#475569; word-break:break-word; }
  </style>
</head>
<body>
  <div class="box">
    <h2>Handing off to IMGW Downloader</h2>
    <p>${filename.replace(/[<>&"]/g, '')}</p>
  </div>
  <script>
    (function() {
      var msg = ${payload};
      if (window.parent && window.parent !== window) {
        window.parent.postMessage(msg, '*');
      }
    })();
  </script>
</body>
</html>`;
}

function rewriteSvgUseSprites(
  html: string,
  finalUrl: string,
  proxyOrigin: string
): string {
  return html.replace(
    /(<use\b[^>]*\b(?:xlink:href|href)=["'])([^"'#]+\.svg)(#[^"']*)?(["'])/gi,
    (_match, prefix: string, rawPath: string, hash = '', quote: string) => {
      try {
        const resolved = new URL(rawPath, finalUrl).toString();
        return `${prefix}${proxyOrigin}/api/browser/asset?url=${encodeURIComponent(resolved)}${hash}${quote}`;
      } catch {
        return `${prefix}${rawPath}${hash}${quote}`;
      }
    }
  );
}

function injectHtmlBridge(
  html: string,
  finalUrl: string,
  proxyOrigin: string
): string {
  let cleaned = html
    .replace(/<meta[^>]*http-equiv=["']?(?:X-Frame-Options|Content-Security-Policy)["']?[^>]*>/gi, '')
    .replace(/<base\b[^>]*>/gi, '');

  cleaned = rewriteSvgUseSprites(cleaned, finalUrl, proxyOrigin);

  const baseTag = `<base href="${finalUrl.replace(/"/g, '&quot;')}" />`;
  const scriptTag = buildInjectedBridgeScript(finalUrl);

  if (/<head[^>]*>/i.test(cleaned)) {
    cleaned = cleaned.replace(/<head[^>]*>/i, (match) => `${match}\n${baseTag}`);
  } else {
    cleaned = `${baseTag}\n${cleaned}`;
  }

  if (/<\/body>/i.test(cleaned)) {
    cleaned = cleaned.replace(/<\/body>/i, `${scriptTag}\n</body>`);
  } else {
    cleaned = `${cleaned}\n${scriptTag}`;
  }

  return cleaned;
}

function extractGrabbedLinksFromHtml(
  html: string,
  pageUrl: string
): Array<{url: string; filename: string; label: string}> {
  const seen = new Set<string>();
  const results: Array<{url: string; filename: string; label: string}> = [];
  const attrRegex = /<(?:a|source|video|audio)\b[^>]*?\b(?:href|src)=["']([^"']+)["'][^>]*>([\s\S]*?)<\/(?:a|source|video|audio)>/gi;
  const selfClosingRegex = /<(?:source)\b[^>]*?\bsrc=["']([^"']+)["'][^>]*>/gi;

  const pushCandidate = (rawHref: string, innerHtml = '') => {
    const trimmed = rawHref.trim();
    if (
      !trimmed ||
      trimmed.startsWith('#') ||
      trimmed.startsWith('javascript:') ||
      trimmed.startsWith('data:')
    ) {
      return;
    }
    let resolved: string;
    try {
      resolved = new URL(trimmed.replace(/&amp;/g, '&'), pageUrl).toString();
    } catch {
      return;
    }
    const check = validateExternalUrl(resolved);
    if (!check.valid) return;
    if (!isLikelyDownloadUrl(resolved) && !isKnownDirectFileHostUrl(resolved)) {
      return;
    }
    if (seen.has(resolved)) return;
    seen.add(resolved);
    const filename = extractFilenameFromUrl(resolved);
    const labelText = innerHtml
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80);
    results.push({
      url: resolved,
      filename,
      label: labelText || filename,
    });
  };

  let match: RegExpExecArray | null;
  while ((match = attrRegex.exec(html)) !== null) {
    pushCandidate(match[1], match[2] || '');
  }
  while ((match = selfClosingRegex.exec(html)) !== null) {
    pushCandidate(match[1], '');
  }

  return results;
}

async function createApp() {
  const app = express();
  app.disable('x-powered-by');

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ok: true, app: 'IMGW', version: '0.1 beta'});
  });

  app.get('/api/browser/asset', async (req: Request, res: Response) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
    const validation = validateExternalUrl(rawUrl);
    if (!validation.valid) {
      res.status(400).json({error: validation.reason});
      return;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    try {
      const upstream = await fetch(validation.url.toString(), {
        method: 'GET',
        redirect: 'follow',
        signal: controller.signal,
        headers: {'User-Agent': DEFAULT_USER_AGENT},
      });
      const contentType =
        upstream.headers.get('content-type') || 'image/svg+xml';
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.status(upstream.status);
      if (upstream.body) {
        const nodeStream = Readable.fromWeb(
          upstream.body as unknown as import('node:stream/web').ReadableStream
        );
        nodeStream.pipe(res);
      } else {
        res.end();
      }
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Asset fetch failed',
      });
    } finally {
      clearTimeout(timeout);
    }
  });

  app.get('/api/browser/proxy', async (req: Request, res: Response) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
    const validation = validateExternalUrl(rawUrl);
    if (!validation.valid) {
      res.status(400).json({error: validation.reason});
      return;
    }

    if (
      !isAllowedHomeSiteUrl(validation.url.toString()) &&
      !isKnownDirectFileHostUrl(validation.url.toString())
    ) {
      res.status(403).json({
        error: 'Home browser is restricted to https://imgytb.blogspot.com/',
      });
      return;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 18000);

    try {
      if (isKnownDirectFileHostUrl(validation.url.toString())) {
        const resolved = await resolveRealDownloadTarget(
          validation.url.toString(),
          controller.signal
        );
        if (!resolved.isHtmlPage) {
          res
            .status(200)
            .type('text/html; charset=utf-8')
            .send(
              buildDownloadInterceptHtml(
                resolved.resolvedUrl,
                resolved.filename,
                resolved.contentType,
                resolved.sizeBytes,
                resolved.fromContentDisposition
              )
            );
          return;
        }
      }

      const upstream = await fetch(validation.url.toString(), {
        method: 'GET',
        redirect: 'follow',
        signal: controller.signal,
        headers: {
          'User-Agent': DEFAULT_USER_AGENT,
          Accept:
            'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
          ...getHostSpecificHeaders(validation.url.toString()),
        },
      });

      const finalUrl = upstream.url || validation.url.toString();
      const finalCheck = validateExternalUrl(finalUrl);
      if (!finalCheck.valid) {
        res.status(400).json({error: finalCheck.reason});
        return;
      }

      const contentType = upstream.headers.get('content-type') || '';
      const contentDisposition = upstream.headers.get('content-disposition') || '';
      const contentLengthHeader = upstream.headers.get('content-length');
      const sizeBytes = contentLengthHeader ? Number(contentLengthHeader) : null;

      if (isLikelyDownloadUrl(finalUrl, contentType, contentDisposition)) {
        try {
          await upstream.body?.cancel();
        } catch {
          // ignore
        }
        const resolved = await resolveRealDownloadTarget(
          finalUrl,
          controller.signal
        );
        res
          .status(200)
          .type('text/html; charset=utf-8')
          .send(
            buildDownloadInterceptHtml(
              resolved.resolvedUrl,
              resolved.filename,
              resolved.contentType || contentType,
              resolved.sizeBytes ?? (Number.isFinite(sizeBytes) ? sizeBytes : null),
              resolved.fromContentDisposition
            )
          );
        return;
      }

      if (!isAllowedHomeSiteUrl(finalUrl)) {
        try {
          await upstream.body?.cancel();
        } catch {
          // ignore
        }
        res.status(403).json({
          error: 'Home browser is restricted to https://imgytb.blogspot.com/',
        });
        return;
      }

      if (
        contentType.toLowerCase().includes('text/html') ||
        contentType.toLowerCase().includes('application/xhtml+xml') ||
        !contentType
      ) {
        const proto = req.get('x-forwarded-proto') || req.protocol;
        const host = req.get('host');
        const proxyOrigin = host ? `${proto}://${host}` : '';
        const html = await upstream.text();
        const rewritten = injectHtmlBridge(html, finalUrl, proxyOrigin);
        res.status(upstream.status).type('text/html; charset=utf-8').send(rewritten);
        return;
      }

      if (contentType) {
        res.setHeader('Content-Type', contentType);
      }
      res.status(upstream.status);
      if (upstream.body) {
        const nodeStream = Readable.fromWeb(
          upstream.body as unknown as import('node:stream/web').ReadableStream
        );
        nodeStream.pipe(res);
      } else {
        res.end();
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Upstream fetch failed';
      res.status(502).json({error: message});
    } finally {
      clearTimeout(timeout);
    }
  });

  app.get('/api/download/grab', async (req: Request, res: Response) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
    const validation = validateExternalUrl(rawUrl);
    if (!validation.valid) {
      res.status(400).json({error: validation.reason});
      return;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      if (isKnownDirectFileHostUrl(validation.url.toString())) {
        const resolved = await resolveRealDownloadTarget(
          validation.url.toString(),
          controller.signal
        );
        if (!resolved.isHtmlPage) {
          res.json({
            pageUrl: resolved.resolvedUrl,
            title: resolved.filename,
            links: [
              {
                url: resolved.resolvedUrl,
                filename: resolved.filename,
                label: resolved.filename,
              },
            ],
          });
          return;
        }
      }

      const upstream = await fetch(validation.url.toString(), {
        method: 'GET',
        redirect: 'follow',
        signal: controller.signal,
        headers: {
          'User-Agent': DEFAULT_USER_AGENT,
          Accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
        },
      });
      if (!upstream.ok) {
        res.status(upstream.status).json({error: `HTTP ${upstream.status}`});
        return;
      }
      const finalUrl = upstream.url || validation.url.toString();
      const contentType = upstream.headers.get('content-type') || '';
      const contentDisposition = upstream.headers.get('content-disposition') || '';
      if (isLikelyDownloadUrl(finalUrl, contentType, contentDisposition)) {
        try {
          await upstream.body?.cancel();
        } catch {
          // ignore
        }
        const filename = extractFilenameFromUrl(finalUrl, contentDisposition);
        res.json({
          pageUrl: finalUrl,
          title: filename,
          links: [{url: finalUrl, filename, label: filename}],
        });
        return;
      }

      const html = await upstream.text();
      const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
      const title = titleMatch?.[1]?.replace(/\s+/g, ' ').trim() || finalUrl;
      const links = extractGrabbedLinksFromHtml(html, finalUrl);
      res.json({pageUrl: finalUrl, title, links});
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to scan page links',
      });
    } finally {
      clearTimeout(timeout);
    }
  });

  app.get('/api/download/probe', async (req: Request, res: Response) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
    const validation = validateExternalUrl(rawUrl);
    if (!validation.valid) {
      res.status(400).json({error: validation.reason});
      return;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);

    try {
      const resolved = await resolveRealDownloadTarget(
        validation.url.toString(),
        controller.signal
      );
      res.json({
        url: resolved.resolvedUrl,
        filename: resolved.filename,
        fromContentDisposition: resolved.fromContentDisposition,
        contentType: resolved.contentType,
        sizeBytes: resolved.sizeBytes,
        acceptRanges: resolved.acceptRanges,
        etag: resolved.etag,
        isHtmlPage: resolved.isHtmlPage,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Probe failed',
      });
    } finally {
      clearTimeout(timeout);
    }
  });

  app.get('/api/download/stream', async (req: Request, res: Response) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
    const requestedName =
      typeof req.query.filename === 'string' ? req.query.filename : '';
    const validation = validateExternalUrl(rawUrl);
    if (!validation.valid) {
      res.status(400).json({error: validation.reason});
      return;
    }

    const abortController = new AbortController();
    req.on('close', () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    });

    try {
      const resolved = await resolveRealDownloadTarget(
        validation.url.toString(),
        abortController.signal
      );

      if (
        resolved.isHtmlPage &&
        !/\.(?:html?|txt)$/i.test(resolved.filename)
      ) {
        res.status(422).json({
          error:
            'This link opened an interactive webpage instead of a direct file. Open it in Home or use Scan Page to grab the direct download link.',
        });
        return;
      }

      const upstreamHeaders: Record<string, string> = {
        'User-Agent': DEFAULT_USER_AGENT,
        'Accept-Encoding': 'identity',
        ...resolved.extraHeaders,
      };
      const requestedRange =
        typeof req.headers.range === 'string'
          ? req.headers.range
          : typeof req.query.range === 'string'
            ? req.query.range
            : '';
      if (requestedRange && /^bytes=\d+-\d*$/i.test(requestedRange.trim())) {
        upstreamHeaders.Range = requestedRange.trim();
      }

      const upstream = await fetch(resolved.resolvedUrl, {
        method: 'GET',
        redirect: 'follow',
        signal: abortController.signal,
        headers: upstreamHeaders,
      });

      if (!upstream.ok && upstream.status !== 206) {
        res.status(upstream.status).json({
          error: `Upstream responded with ${upstream.status}`,
        });
        return;
      }

      const finalUrl = upstream.url || resolved.resolvedUrl;
      const finalCheck = validateExternalUrl(finalUrl);
      if (!finalCheck.valid) {
        res.status(400).json({error: finalCheck.reason});
        return;
      }

      const contentType =
        upstream.headers.get('content-type') || 'application/octet-stream';
      const contentDisposition =
        upstream.headers.get('content-disposition') || '';

      if (
        contentType.toLowerCase().includes('text/html') &&
        !/\.(?:html?|txt)$/i.test(requestedName || resolved.filename)
      ) {
        try {
          await upstream.body?.cancel();
        } catch {
          // ignore
        }
        resolutionCache.delete(validation.url.toString());
        res.status(422).json({
          error:
            'Upstream returned an HTML page instead of the real file. Please retry or open in Home.',
        });
        return;
      }

      const contentLength = upstream.headers.get('content-length');
      const contentEncoding = (
        upstream.headers.get('content-encoding') || ''
      )
        .toLowerCase()
        .trim();
      const contentRange = upstream.headers.get('content-range');
      const acceptRanges = upstream.headers.get('accept-ranges');
      const etag = upstream.headers.get('etag');

      const {filename: resolvedName} = resolveAuthoritativeFilename({
        url: finalUrl,
        contentDisposition,
        currentFilename: requestedName.trim() || resolved.filename,
      });

      res.status(upstream.status);
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'no-store');
      if (
        contentLength &&
        (!contentEncoding || contentEncoding === 'identity')
      ) {
        res.setHeader('Content-Length', contentLength);
      }
      if (contentRange) {
        res.setHeader('Content-Range', contentRange);
      }
      if (acceptRanges) {
        res.setHeader('Accept-Ranges', acceptRanges);
      }
      if (etag) {
        res.setHeader('ETag', etag);
      }
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${resolvedName.replace(/"/g, '')}"`
      );
      res.setHeader('X-IMGW-Filename', encodeURIComponent(resolvedName));

      if (upstream.body) {
        const nodeStream = Readable.fromWeb(
          upstream.body as unknown as import('node:stream/web').ReadableStream
        );
        nodeStream.on('error', () => {
          if (!res.headersSent) {
            res.status(502).end();
          } else {
            res.end();
          }
        });
        nodeStream.pipe(res);
      } else {
        res.end();
      }
    } catch (err) {
      if (!res.headersSent) {
        res.status(502).json({
          error: err instanceof Error ? err.message : 'Download stream failed',
        });
      }
    }
  });

  const NOOP_VITE_CLIENT = `
const sheetsMap = new Map();
const linkSheetsMap = new Map();
if (typeof document !== 'undefined') {
  document.querySelectorAll('style[data-vite-dev-id]').forEach((el) => {
    sheetsMap.set(el.getAttribute('data-vite-dev-id'), el);
  });
  document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id]').forEach((el) => {
    linkSheetsMap.set(el.getAttribute('data-vite-dev-id'), el);
  });
}
let lastInsertedStyle;
export function updateStyle(id, content) {
  if (typeof document === 'undefined' || linkSheetsMap.has(id)) return;
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    if (!lastInsertedStyle) {
      document.head.appendChild(style);
      setTimeout(() => {
        lastInsertedStyle = undefined;
      }, 0);
    } else {
      lastInsertedStyle.insertAdjacentElement('afterend', style);
    }
    lastInsertedStyle = style;
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
export function removeStyle(id) {
  if (typeof document === 'undefined') return;
  if (linkSheetsMap.has(id)) {
    document
      .querySelectorAll('link[rel="stylesheet"][data-vite-dev-id="' + CSS.escape(id) + '"]')
      .forEach((el) => el.remove());
    linkSheetsMap.delete(id);
  }
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    decline() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (!url || (url[0] !== '.' && url[0] !== '/')) return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + (hash || '');
}
export class ErrorOverlay {}
`;

  const httpServer = http.createServer(app);
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    process.env.DISABLE_HMR = 'true';
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: null,
      },
      appType: 'spa',
    });
    app.get('/@vite/client', (_req: Request, res: Response) => {
      res.type('application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(NOOP_VITE_CLIENT);
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`IMGW server listening on http://0.0.0.0:${port}`);
  });
}

createApp().catch((err) => {
  console.error('Failed to start IMGW server:', err);
  process.exit(1);
});
