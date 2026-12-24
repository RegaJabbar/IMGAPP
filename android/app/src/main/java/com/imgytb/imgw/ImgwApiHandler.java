package com.imgytb.imgw;

import android.net.Uri;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.URL;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public final class ImgwApiHandler {
    private static final String DEFAULT_USER_AGENT =
        "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36";
    private static final String ALLOWED_HOME_HOST = "imgytb.blogspot.com";
    private static final long CACHE_TTL_MS = 60_000L;

    private static final Set<String> DOWNLOAD_EXTENSIONS = new HashSet<>(Arrays.asList(
        ".apk", ".xapk", ".apks", ".obb", ".ipa",
        ".zip", ".rar", ".7z", ".tar", ".gz", ".bz2", ".xz",
        ".pdf", ".mp3", ".wav", ".flac", ".aac", ".ogg", ".m4a",
        ".mp4", ".mkv", ".webm", ".avi", ".mov",
        ".exe", ".msi", ".dmg", ".iso", ".bin", ".img",
        ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx", ".csv", ".txt"
    ));

    private static final Set<String> GENERIC_FILENAMES = new HashSet<>(Arrays.asList(
        "", "download-file", "download", "view", "uc", "open", "file", "index", "index.html", "index.php", "dlpop.php"
    ));

    private static final ConcurrentHashMap<String, CacheEntry> RESOLUTION_CACHE = new ConcurrentHashMap<>();

    private ImgwApiHandler() {}

    private static final class CacheEntry {
        final ResolvedTarget value;
        final long expiresAt;

        CacheEntry(ResolvedTarget value, long expiresAt) {
            this.value = value;
            this.expiresAt = expiresAt;
        }
    }

    public static final class ResolvedTarget {
        public String resolvedUrl;
        public Map<String, String> extraHeaders = new HashMap<>();
        public String filename;
        public boolean fromContentDisposition;
        public String contentType;
        public Long sizeBytes;
        public boolean acceptRanges;
        public String etag = "";
        public int statusCode = 200;
        public boolean isHtmlPage;
    }

    public static final class FetchResult {
        public final HttpURLConnection conn;
        public final String finalUrl;
        public final String cookies;

        FetchResult(HttpURLConnection conn, String finalUrl, String cookies) {
            this.conn = conn;
            this.finalUrl = finalUrl;
            this.cookies = cookies;
        }
    }

    public static ResolvedTarget resolveForNativeDownload(String rawUrl) throws Exception {
        if (!isValidExternalUrl(rawUrl)) {
            throw new IOException("Invalid or blocked URL");
        }
        return resolveRealDownloadTarget(rawUrl);
    }

    public static FetchResult openDownloadConnection(ResolvedTarget resolved, long resumeFromByte) throws Exception {
        Map<String, String> headers = new HashMap<>(resolved.extraHeaders);
        if (resumeFromByte > 0 && resolved.acceptRanges) {
            headers.put("Range", "bytes=" + resumeFromByte + "-");
        }
        return openWithRedirects(resolved.resolvedUrl, "GET", headers, 25000, 60000, 8);
    }

    public static boolean shouldIntercept(WebResourceRequest request) {
        if (request == null || request.getUrl() == null) return false;
        Uri uri = request.getUrl();
        String path = uri.getPath();
        String host = uri.getHost();
        if (path == null || !path.startsWith("/api/")) return false;
        return host == null || "localhost".equalsIgnoreCase(host) || "127.0.0.1".equals(host);
    }

    public static WebResourceResponse handle(WebResourceRequest request) {
        Uri uri = request.getUrl();
        String path = uri.getPath() != null ? uri.getPath() : "";
        String method = request.getMethod() != null ? request.getMethod().toUpperCase(Locale.US) : "GET";

        if ("OPTIONS".equals(method)) {
            return emptyResponse(204, "No Content", "text/plain", new HashMap<>());
        }

        try {
            switch (path) {
                case "/api/health":
                    return jsonResponse(200, new JSONObject()
                        .put("ok", true)
                        .put("app", "IMGW")
                        .put("version", "0.1 beta")
                        .put("nativeAndroid", true)
                        .toString());
                case "/api/browser/asset":
                    return handleBrowserAsset(uri);
                case "/api/browser/proxy":
                    return handleBrowserProxy(uri);
                case "/api/download/probe":
                    return handleDownloadProbe(uri);
                case "/api/download/stream":
                    return handleDownloadStream(uri, request);
                case "/api/download/grab":
                    return handleDownloadGrab(uri);
                default:
                    return jsonError(404, "Not found");
            }
        } catch (Exception e) {
            String msg = e.getMessage() != null ? e.getMessage() : "Upstream error";
            return jsonError(502, msg);
        }
    }

    private static WebResourceResponse handleBrowserAsset(Uri uri) throws Exception {
        String rawUrl = uri.getQueryParameter("url");
        if (!isValidExternalUrl(rawUrl)) {
            return jsonError(400, "Invalid or blocked URL");
        }
        FetchResult res = openWithRedirects(rawUrl, "GET", null, 12000, 12000, 6);
        int status = res.conn.getResponseCode();
        String contentType = res.conn.getContentType();
        if (contentType == null || contentType.isEmpty()) {
            contentType = "image/svg+xml";
        }
        Map<String, String> headers = baseCorsHeaders();
        headers.put("Cache-Control", "public, max-age=3600");
        InputStream stream = status >= 400 ? res.conn.getErrorStream() : res.conn.getInputStream();
        if (stream == null) {
            res.conn.disconnect();
            stream = new ByteArrayInputStream(new byte[0]);
        } else {
            stream = new DisconnectingInputStream(stream, res.conn);
        }
        return makeStreamResponse(status, reasonPhrase(status), contentType, headers, stream);
    }

    private static WebResourceResponse handleBrowserProxy(Uri uri) throws Exception {
        String rawUrl = uri.getQueryParameter("url");
        if (!isValidExternalUrl(rawUrl)) {
            return jsonError(400, "Invalid or blocked URL");
        }

        if (!isAllowedHomeSiteUrl(rawUrl) && !isKnownDirectFileHostUrl(rawUrl)) {
            return jsonError(403, "Home browser is restricted to https://imgytb.blogspot.com/");
        }

        if (isKnownDirectFileHostUrl(rawUrl)) {
            ResolvedTarget resolved = resolveRealDownloadTarget(rawUrl);
            if (!resolved.isHtmlPage) {
                return htmlResponse(200, buildDownloadInterceptHtml(
                    resolved.resolvedUrl,
                    resolved.filename,
                    resolved.contentType,
                    resolved.sizeBytes,
                    resolved.fromContentDisposition
                ));
            }
        }

        Map<String, String> headers = new HashMap<>(getHostSpecificHeaders(rawUrl));
        headers.put("Accept", "text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8");
        headers.put("Accept-Language", "en-US,en;q=0.9");
        FetchResult res = openWithRedirects(rawUrl, "GET", headers, 15000, 18000, 8);
        int status = res.conn.getResponseCode();
        String finalUrl = res.finalUrl;

        if (!isValidExternalUrl(finalUrl)) {
            res.conn.disconnect();
            return jsonError(400, "Blocked redirect target");
        }

        String contentType = headerOrEmpty(res.conn, "Content-Type");
        String contentDisp = headerOrEmpty(res.conn, "Content-Disposition");
        Long sizeBytes = parseContentLength(res.conn);

        if (isLikelyDownloadUrl(finalUrl, contentType, contentDisp)) {
            res.conn.disconnect();
            ResolvedTarget resolved = resolveRealDownloadTarget(finalUrl);
            return htmlResponse(200, buildDownloadInterceptHtml(
                resolved.resolvedUrl,
                resolved.filename,
                !resolved.contentType.isEmpty() ? resolved.contentType : contentType,
                resolved.sizeBytes != null ? resolved.sizeBytes : sizeBytes,
                resolved.fromContentDisposition
            ));
        }

        if (!isAllowedHomeSiteUrl(finalUrl)) {
            res.conn.disconnect();
            return jsonError(403, "Home browser is restricted to https://imgytb.blogspot.com/");
        }

        String lowerCt = contentType.toLowerCase(Locale.US);
        if (lowerCt.contains("text/html") || lowerCt.contains("application/xhtml+xml") || lowerCt.isEmpty()) {
            String html = readTextAndClose(res.conn, status);
            String rewritten = injectHtmlBridge(html, finalUrl);
            return htmlResponse(status, rewritten);
        }

        InputStream stream = status >= 400 ? res.conn.getErrorStream() : res.conn.getInputStream();
        if (stream == null) {
            res.conn.disconnect();
            stream = new ByteArrayInputStream(new byte[0]);
        } else {
            stream = new DisconnectingInputStream(stream, res.conn);
        }
        return makeStreamResponse(status, reasonPhrase(status), contentType, baseCorsHeaders(), stream);
    }

    private static WebResourceResponse handleDownloadProbe(Uri uri) throws Exception {
        String rawUrl = uri.getQueryParameter("url");
        if (!isValidExternalUrl(rawUrl)) {
            return jsonError(400, "Invalid or blocked URL");
        }

        ResolvedTarget resolved = resolveRealDownloadTarget(rawUrl);
        JSONObject body = new JSONObject();
        body.put("url", rawUrl);
        body.put("resolvedUrl", resolved.resolvedUrl);
        body.put("filename", resolved.filename);
        body.put("fromContentDisposition", resolved.fromContentDisposition);
        body.put("contentType", resolved.contentType);
        body.put("sizeBytes", resolved.sizeBytes != null ? resolved.sizeBytes : JSONObject.NULL);
        body.put("acceptRanges", resolved.acceptRanges);
        body.put("etag", resolved.etag);
        body.put("statusCode", resolved.statusCode);
        body.put("isHtmlPage", resolved.isHtmlPage);
        return jsonResponse(200, body.toString());
    }

    private static WebResourceResponse handleDownloadStream(Uri uri, WebResourceRequest request) throws Exception {
        String rawUrl = uri.getQueryParameter("url");
        if (!isValidExternalUrl(rawUrl)) {
            return jsonError(400, "Invalid or blocked URL");
        }

        ResolvedTarget resolved = resolveRealDownloadTarget(rawUrl);
        if (resolved.isHtmlPage) {
            return jsonError(422, "Upstream returned an interactive HTML page instead of a downloadable file.");
        }

        String requestedName = uri.getQueryParameter("filename");
        String downloadName = sanitizeFilename(
            (requestedName != null && !requestedName.trim().isEmpty())
                ? requestedName
                : resolved.filename
        );

        Map<String, String> headers = new HashMap<>(resolved.extraHeaders);
        String clientRange = uri.getQueryParameter("range");
        if (clientRange == null || clientRange.trim().isEmpty()) {
            Map<String, String> reqHeaders = request.getRequestHeaders();
            if (reqHeaders != null) {
                for (Map.Entry<String, String> entry : reqHeaders.entrySet()) {
                    if ("range".equalsIgnoreCase(entry.getKey())) {
                        clientRange = entry.getValue();
                        break;
                    }
                }
            }
        }
        if (clientRange != null && !clientRange.trim().isEmpty()
            && clientRange.trim().matches("(?i)^bytes=\\d+-\\d*$")) {
            headers.put("Range", clientRange.trim());
        }

        FetchResult res = openWithRedirects(resolved.resolvedUrl, "GET", headers, 20000, 60000, 8);
        int status = res.conn.getResponseCode();
        String contentType = headerOrEmpty(res.conn, "Content-Type");
        String contentDisp = headerOrEmpty(res.conn, "Content-Disposition");

        if (contentType.toLowerCase(Locale.US).contains("text/html")
            && !contentDisp.toLowerCase(Locale.US).contains("attachment")
            && !downloadName.matches("(?i).*\\.(html?|txt)$")) {
            res.conn.disconnect();
            return jsonError(422, "Upstream returned an HTML page instead of the target file.");
        }

        Map<String, String> outHeaders = baseCorsHeaders();
        String finalMime = !contentType.isEmpty() ? contentType : "application/octet-stream";
        outHeaders.put("Content-Type", finalMime);

        if (!contentDisp.isEmpty()) {
            outHeaders.put("Content-Disposition", contentDisp);
        } else {
            String encoded = URLEncoder.encode(downloadName, "UTF-8").replace("+", "%20");
            outHeaders.put("Content-Disposition", "attachment; filename=\"" + downloadName + "\"; filename*=UTF-8''" + encoded);
        }

        String upstreamRange = headerOrEmpty(res.conn, "Content-Range");
        if (!upstreamRange.isEmpty()) outHeaders.put("Content-Range", upstreamRange);
        String contentEncoding = headerOrEmpty(res.conn, "Content-Encoding").toLowerCase(Locale.US).trim();
        String upstreamLen = headerOrEmpty(res.conn, "Content-Length");
        if (!upstreamLen.isEmpty() && (contentEncoding.isEmpty() || "identity".equals(contentEncoding))) {
            outHeaders.put("Content-Length", upstreamLen);
        }
        String acceptRanges = headerOrEmpty(res.conn, "Accept-Ranges");
        if (!acceptRanges.isEmpty()) outHeaders.put("Accept-Ranges", acceptRanges);

        InputStream stream = status >= 400 ? res.conn.getErrorStream() : res.conn.getInputStream();
        if (stream == null) {
            res.conn.disconnect();
            stream = new ByteArrayInputStream(new byte[0]);
        } else {
            stream = new DisconnectingInputStream(stream, res.conn);
        }
        return makeStreamResponse(status, reasonPhrase(status), finalMime, outHeaders, stream);
    }

    private static WebResourceResponse handleDownloadGrab(Uri uri) throws Exception {
        String rawUrl = uri.getQueryParameter("url");
        if (!isValidExternalUrl(rawUrl)) {
            return jsonError(400, "Invalid or blocked URL");
        }

        if (isKnownDirectFileHostUrl(rawUrl)) {
            ResolvedTarget resolved = resolveRealDownloadTarget(rawUrl);
            JSONArray links = new JSONArray();
            if (!resolved.isHtmlPage) {
                links.put(new JSONObject()
                    .put("url", resolved.resolvedUrl)
                    .put("filename", resolved.filename)
                    .put("label", resolved.filename));
            }
            return jsonResponse(200, new JSONObject()
                .put("pageUrl", rawUrl)
                .put("links", links)
                .toString());
        }

        Map<String, String> headers = new HashMap<>(getHostSpecificHeaders(rawUrl));
        headers.put("Accept", "text/html,application/xhtml+xml,*/*;q=0.8");
        FetchResult res = openWithRedirects(rawUrl, "GET", headers, 15000, 15000, 8);
        int status = res.conn.getResponseCode();
        String finalUrl = res.finalUrl;
        String contentType = headerOrEmpty(res.conn, "Content-Type");
        String contentDisp = headerOrEmpty(res.conn, "Content-Disposition");

        if (isLikelyDownloadUrl(finalUrl, contentType, contentDisp)) {
            res.conn.disconnect();
            String fn = extractFilenameFromUrl(finalUrl, contentDisp);
            JSONArray links = new JSONArray();
            links.put(new JSONObject().put("url", finalUrl).put("filename", fn).put("label", fn));
            return jsonResponse(200, new JSONObject()
                .put("pageUrl", finalUrl)
                .put("links", links)
                .toString());
        }

        String html = readTextAndClose(res.conn, status);
        JSONArray links = extractGrabbedLinksFromHtml(html, finalUrl);
        return jsonResponse(200, new JSONObject()
            .put("pageUrl", finalUrl)
            .put("links", links)
            .toString());
    }

    private static ResolvedTarget resolveRealDownloadTarget(String rawUrl) throws Exception {
        CacheEntry cached = RESOLUTION_CACHE.get(rawUrl);
        long now = System.currentTimeMillis();
        if (cached != null && cached.expiresAt > now) {
            return cached.value;
        }

        String candidateUrl = normalizeDirectHostUrl(rawUrl);
        Map<String, String> extraHeaders = new HashMap<>(getHostSpecificHeaders(candidateUrl));

        // CoolROM expired cdn refresh
        String coolromPage = extractCoolRomPageUrl(candidateUrl);
        if (coolromPage != null) {
            String refreshed = refreshCoolRomUrl(coolromPage);
            if (refreshed != null) {
                candidateUrl = refreshed;
                extraHeaders.putAll(getHostSpecificHeaders(candidateUrl));
            }
        }

        ResolvedTarget result = inspectCandidate(candidateUrl, extraHeaders);
        for (int depth = 0; depth < 3 && result.isHtmlPage; depth++) {
            if (extractCoolRomPageUrl(result.resolvedUrl) != null) {
                String refreshed = refreshCoolRomUrl(extractCoolRomPageUrl(result.resolvedUrl));
                if (refreshed != null && !refreshed.equals(result.resolvedUrl)) {
                    extraHeaders.putAll(getHostSpecificHeaders(refreshed));
                    result = inspectCandidate(refreshed, extraHeaders);
                    continue;
                }
            }
            break;
        }

        if (!result.isHtmlPage || result.statusCode < 400) {
            RESOLUTION_CACHE.put(rawUrl, new CacheEntry(result, now + CACHE_TTL_MS));
        }
        return result;
    }

    private static ResolvedTarget inspectCandidate(String candidateUrl, Map<String, String> extraHeaders) throws Exception {
        Map<String, String> reqHeaders = new HashMap<>(extraHeaders);
        reqHeaders.put("Range", "bytes=0-0");

        FetchResult res = openWithRedirects(candidateUrl, "GET", reqHeaders, 15000, 15000, 8);
        int status = res.conn.getResponseCode();
        if (status == 403 || status == 405 || status == 416) {
            res.conn.disconnect();
            Map<String, String> plainHeaders = new HashMap<>(extraHeaders);
            res = openWithRedirects(candidateUrl, "GET", plainHeaders, 15000, 15000, 8);
            status = res.conn.getResponseCode();
        }
        String finalUrl = res.finalUrl;
        String contentType = headerOrEmpty(res.conn, "Content-Type");
        String contentDisp = headerOrEmpty(res.conn, "Content-Disposition");
        String contentRange = headerOrEmpty(res.conn, "Content-Range");
        String acceptRangesHeader = headerOrEmpty(res.conn, "Accept-Ranges");
        String etag = headerOrEmpty(res.conn, "ETag");
        Long contentLength = parseContentLength(res.conn);
        Long totalFromRange = parseTotalFromContentRange(contentRange);

        boolean lowerHtml = contentType.toLowerCase(Locale.US).contains("text/html")
            && !contentDisp.toLowerCase(Locale.US).contains("attachment");

        if (lowerHtml) {
            String html = readTextAndClose(res.conn, status);
            String cookies = res.cookies;
            if (!cookies.isEmpty()) {
                extraHeaders.put("Cookie", cookies);
            }

            String nextUrl = extractGoogleDriveConfirmUrl(html, finalUrl);
            if (nextUrl == null && finalUrl.toLowerCase(Locale.US).contains("mediafire.com")) {
                nextUrl = extractMediaFireDirectUrl(html, finalUrl);
            }
            if (nextUrl == null) {
                nextUrl = extractMetaRefreshUrl(html, finalUrl);
            }
            if (nextUrl == null) {
                nextUrl = extractDirectBinaryLinkFromHtml(html, finalUrl);
            }

            if (nextUrl != null && isValidExternalUrl(nextUrl) && !nextUrl.equals(finalUrl)) {
                return inspectCandidate(nextUrl, extraHeaders);
            }

            ResolvedTarget htmlTarget = new ResolvedTarget();
            htmlTarget.resolvedUrl = finalUrl;
            htmlTarget.extraHeaders = new HashMap<>(extraHeaders);
            htmlTarget.filename = resolveAuthoritativeFilename(finalUrl, contentDisp, "");
            htmlTarget.fromContentDisposition = !contentDisp.isEmpty();
            htmlTarget.contentType = !contentType.isEmpty() ? contentType : "text/html";
            htmlTarget.sizeBytes = totalFromRange != null ? totalFromRange : contentLength;
            htmlTarget.acceptRanges = false;
            htmlTarget.etag = etag;
            htmlTarget.statusCode = status;
            htmlTarget.isHtmlPage = true;
            return htmlTarget;
        }

        res.conn.disconnect();
        Long totalSize = totalFromRange != null
            ? totalFromRange
            : (status == 206 ? null : contentLength);

        ResolvedTarget target = new ResolvedTarget();
        target.resolvedUrl = finalUrl;
        target.extraHeaders = new HashMap<>(extraHeaders);
        target.filename = resolveAuthoritativeFilename(finalUrl, contentDisp, extractFilenameFromUrl(candidateUrl, ""));
        target.fromContentDisposition = !contentDisp.isEmpty() && !target.filename.equals("download-file");
        target.contentType = !contentType.isEmpty() ? contentType : "application/octet-stream";
        target.sizeBytes = totalSize;
        target.acceptRanges = status == 206 || acceptRangesHeader.toLowerCase(Locale.US).contains("bytes");
        target.etag = etag;
        target.statusCode = status == 206 ? 200 : status;
        target.isHtmlPage = false;
        return target;
    }

    private static String refreshCoolRomUrl(String coolromPageUrl) {
        try {
            FetchResult pageRes = openWithRedirects(coolromPageUrl, "GET", getHostSpecificHeaders(coolromPageUrl), 12000, 12000, 5);
            String html = readTextAndClose(pageRes.conn, pageRes.conn.getResponseCode());
            String direct = extractFreshCoolRomCdnUrl(html);
            if (direct != null) return direct;

            Matcher idMatcher = Pattern.compile("/roms/[^/]+/(\\d+)/", Pattern.CASE_INSENSITIVE).matcher(coolromPageUrl);
            if (idMatcher.find()) {
                String dlPop = "https://coolrom.com.au/dlpop.php?id=" + idMatcher.group(1);
                FetchResult popRes = openWithRedirects(dlPop, "GET", getHostSpecificHeaders(dlPop), 12000, 12000, 5);
                String popHtml = readTextAndClose(popRes.conn, popRes.conn.getResponseCode());
                return extractFreshCoolRomCdnUrl(popHtml);
            }
        } catch (Exception ignored) {
            // keep fallback
        }
        return null;
    }

    private static FetchResult openWithRedirects(
        String startUrl,
        String method,
        Map<String, String> headers,
        int connectTimeoutMs,
        int readTimeoutMs,
        int maxRedirects
    ) throws Exception {
        String current = startUrl;
        StringBuilder cookieJar = new StringBuilder();
        if (headers != null && headers.containsKey("Cookie")) {
            cookieJar.append(headers.get("Cookie"));
        }

        for (int i = 0; i <= maxRedirects; i++) {
            URL url = new URL(current);
            HttpURLConnection conn = (HttpURLConnection) url.openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setRequestMethod(method);
            conn.setConnectTimeout(connectTimeoutMs);
            conn.setReadTimeout(readTimeoutMs);
            conn.setRequestProperty("User-Agent", DEFAULT_USER_AGENT);
            conn.setRequestProperty("Accept-Encoding", "identity");
            if (headers != null) {
                for (Map.Entry<String, String> entry : headers.entrySet()) {
                    if (!"Cookie".equalsIgnoreCase(entry.getKey())
                        && !"Accept-Encoding".equalsIgnoreCase(entry.getKey())) {
                        conn.setRequestProperty(entry.getKey(), entry.getValue());
                    }
                }
            }
            if (cookieJar.length() > 0) {
                conn.setRequestProperty("Cookie", cookieJar.toString());
            }

            int code = conn.getResponseCode();
            List<String> setCookies = conn.getHeaderFields().get("Set-Cookie");
            if (setCookies != null) {
                for (String sc : setCookies) {
                    int semi = sc.indexOf(';');
                    String pair = semi > 0 ? sc.substring(0, semi) : sc;
                    if (cookieJar.length() > 0) cookieJar.append("; ");
                    cookieJar.append(pair);
                }
            }

            if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                String location = conn.getHeaderField("Location");
                conn.disconnect();
                if (location == null || location.isEmpty()) {
                    throw new IOException("Redirect without Location header");
                }
                current = new URL(url, location).toString();
                if (!isValidExternalUrl(current)) {
                    throw new IOException("Blocked redirect URL");
                }
                continue;
            }
            return new FetchResult(conn, current, cookieJar.toString());
        }
        throw new IOException("Too many redirects");
    }

    private static boolean isValidExternalUrl(String rawUrl) {
        if (rawUrl == null || rawUrl.trim().isEmpty()) return false;
        try {
            URL parsed = new URL(rawUrl.trim());
            String proto = parsed.getProtocol().toLowerCase(Locale.US);
            if (!"http".equals(proto) && !"https".equals(proto)) return false;
            String host = parsed.getHost().toLowerCase(Locale.US);
            if (host.isEmpty() || "localhost".equals(host) || "127.0.0.1".equals(host) || "0.0.0.0".equals(host) || "::1".equals(host)) {
                return false;
            }
            if (host.endsWith(".local") || host.endsWith(".internal")) return false;
            if (host.matches("\\d+\\.\\d+\\.\\d+\\.\\d+")) {
                InetAddress addr = InetAddress.getByName(host);
                if (addr.isAnyLocalAddress() || addr.isLoopbackAddress() || addr.isSiteLocalAddress() || addr.isLinkLocalAddress()) {
                    return false;
                }
            }
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    private static boolean isAllowedHomeSiteUrl(String rawUrl) {
        if (!isValidExternalUrl(rawUrl)) return false;
        try {
            return ALLOWED_HOME_HOST.equalsIgnoreCase(new URL(rawUrl).getHost());
        } catch (Exception e) {
            return false;
        }
    }

    private static boolean isKnownDirectFileHostUrl(String rawUrl) {
        try {
            URL parsed = new URL(rawUrl);
            String host = parsed.getHost().toLowerCase(Locale.US);
            String path = parsed.getPath();
            String query = parsed.getQuery() != null ? parsed.getQuery() : "";
            if (("drive.google.com".equals(host) || "docs.google.com".equals(host))
                && (Pattern.compile("/file/d/[a-zA-Z0-9_-]{10,}").matcher(path).find()
                || (("/uc".equals(path) || "/open".equals(path)) && query.contains("id=")))) {
                return true;
            }
            if ("drive.usercontent.google.com".equals(host) && "/download".equals(path) && query.contains("id=")) {
                return true;
            }
            if ("dlc.coolrom.com".equals(host) || (host.endsWith("coolrom.com.au") && path.startsWith("/dlpop.php"))) {
                return true;
            }
            if (("www.mediafire.com".equals(host) || "mediafire.com".equals(host)) && Pattern.compile("^/file/[a-zA-Z0-9]+", Pattern.CASE_INSENSITIVE).matcher(path).find()) {
                return true;
            }
        } catch (Exception ignored) {
            return false;
        }
        return false;
    }

    private static boolean isLikelyDownloadUrl(String rawUrl, String contentType, String contentDisp) {
        String lowerDisp = contentDisp != null ? contentDisp.toLowerCase(Locale.US) : "";
        if (lowerDisp.contains("attachment")) return true;
        String lowerCt = contentType != null ? contentType.toLowerCase(Locale.US) : "";
        if (lowerCt.contains("application/vnd.android.package-archive")
            || lowerCt.contains("application/octet-stream")
            || lowerCt.contains("application/zip")
            || lowerCt.contains("application/x-7z-compressed")
            || lowerCt.contains("application/x-rar-compressed")
            || lowerCt.contains("application/pdf")
            || lowerCt.startsWith("audio/")
            || lowerCt.startsWith("video/")) {
            return true;
        }
        if (lowerCt.contains("text/html")) return false;
        if (isKnownDirectFileHostUrl(rawUrl)) return true;
        try {
            URL parsed = new URL(rawUrl);
            String[] segs = parsed.getPath().split("/");
            for (String seg : segs) {
                if (seg.isEmpty()) continue;
                String decoded = URLDecoder.decode(seg, "UTF-8").toLowerCase(Locale.US);
                for (String ext : DOWNLOAD_EXTENSIONS) {
                    if (decoded.endsWith(ext)) return true;
                }
            }
        } catch (Exception ignored) {
            return false;
        }
        return false;
    }

    private static String normalizeDirectHostUrl(String rawUrl) {
        try {
            URL parsed = new URL(rawUrl);
            String host = parsed.getHost().toLowerCase(Locale.US);
            String path = parsed.getPath();
            if ("drive.google.com".equals(host) || "docs.google.com".equals(host)) {
                Matcher m = Pattern.compile("/file/d/([a-zA-Z0-9_-]{10,})").matcher(path);
                String id = m.find() ? m.group(1) : getQueryParam(parsed, "id");
                if (id != null && !id.isEmpty()) {
                    return "https://drive.google.com/uc?export=download&id=" + URLEncoder.encode(id, "UTF-8");
                }
            }
            if (host.endsWith("dropbox.com")) {
                if (rawUrl.contains("dl=0")) return rawUrl.replace("dl=0", "dl=1");
                if (!rawUrl.contains("dl=1")) return rawUrl + (rawUrl.contains("?") ? "&dl=1" : "?dl=1");
            }
        } catch (Exception ignored) {
            // ignore
        }
        return rawUrl;
    }

    private static String extractCoolRomPageUrl(String rawUrl) {
        try {
            URL parsed = new URL(rawUrl);
            if (!"dlc.coolrom.com".equalsIgnoreCase(parsed.getHost())) return null;
            String r = getQueryParam(parsed, "r");
            if (r == null || r.isEmpty()) return null;
            if (r.startsWith("/")) return "https://coolrom.com.au" + r;
            if (r.startsWith("http")) return r;
        } catch (Exception ignored) {
            // ignore
        }
        return null;
    }

    private static String extractFreshCoolRomCdnUrl(String html) {
        Matcher m = Pattern.compile("https?://dlc\\.coolrom\\.com/[^\"'\\s<>\\\\]+", Pattern.CASE_INSENSITIVE).matcher(html);
        if (m.find()) {
            return m.group(0).replace("&amp;", "&");
        }
        return null;
    }

    private static String extractGoogleDriveConfirmUrl(String html, String pageUrl) {
        Matcher formMatcher = Pattern.compile("<form\\b[^>]*id=[\"']download-form[\"'][^>]*>([\\s\\S]*?)</form>", Pattern.CASE_INSENSITIVE).matcher(html);
        if (formMatcher.find()) {
            String formOpen = formMatcher.group(0);
            Matcher actionMatcher = Pattern.compile("action=[\"']([^\"']+)[\"']", Pattern.CASE_INSENSITIVE).matcher(formOpen);
            String action = actionMatcher.find() ? actionMatcher.group(1).replace("&amp;", "&") : "https://drive.usercontent.google.com/download";
            try {
                URL base = new URL(pageUrl);
                StringBuilder target = new StringBuilder(new URL(base, action).toString());
                Matcher inputMatcher = Pattern.compile("<input\\b[^>]*name=[\"']([^\"']+)[\"'][^>]*>", Pattern.CASE_INSENSITIVE).matcher(formMatcher.group(1));
                boolean first = !target.toString().contains("?");
                while (inputMatcher.find()) {
                    String tag = inputMatcher.group(0);
                    String name = inputMatcher.group(1);
                    Matcher valM = Pattern.compile("value=[\"']([^\"']*)[\"']", Pattern.CASE_INSENSITIVE).matcher(tag);
                    String val = valM.find() ? valM.group(1).replace("&amp;", "&") : "";
                    target.append(first ? "?" : "&")
                        .append(URLEncoder.encode(name, "UTF-8"))
                        .append("=")
                        .append(URLEncoder.encode(val, "UTF-8"));
                    first = false;
                }
                return target.toString();
            } catch (Exception ignored) {
                // fallback
            }
        }
        Matcher hrefM = Pattern.compile("href=[\"']([^\"']*drive\\.usercontent\\.google\\.com/download[^\"']+)[\"']", Pattern.CASE_INSENSITIVE).matcher(html);
        if (hrefM.find()) {
            return hrefM.group(1).replace("&amp;", "&");
        }
        return null;
    }

    private static String extractMediaFireDirectUrl(String html, String pageUrl) {
        Matcher m = Pattern.compile("<a\\b[^>]*id=[\"']downloadButton[\"'][^>]*href=[\"']([^\"']+)[\"']", Pattern.CASE_INSENSITIVE).matcher(html);
        if (m.find()) {
            try {
                return new URL(new URL(pageUrl), m.group(1).replace("&amp;", "&")).toString();
            } catch (Exception ignored) {
                // ignore
            }
        }
        return null;
    }

    private static String extractMetaRefreshUrl(String html, String pageUrl) {
        Matcher m = Pattern.compile("<meta\\b[^>]*http-equiv=[\"']?refresh[\"']?[^>]*content=[\"'][^\"']*url=([^\"';\\s]+)[\"']", Pattern.CASE_INSENSITIVE).matcher(html);
        if (m.find()) {
            try {
                return new URL(new URL(pageUrl), m.group(1).replace("&amp;", "&")).toString();
            } catch (Exception ignored) {
                // ignore
            }
        }
        return null;
    }

    private static String extractDirectBinaryLinkFromHtml(String html, String pageUrl) {
        Matcher m = Pattern.compile("href=[\"']([^\"'#]+\\.(?:apk|xapk|apks|obb|zip|rar|7z|iso|mp4|mkv|mp3|pdf)(?:\\?[^\"']*)?)[\"']", Pattern.CASE_INSENSITIVE).matcher(html);
        if (m.find()) {
            try {
                return new URL(new URL(pageUrl), m.group(1).replace("&amp;", "&")).toString();
            } catch (Exception ignored) {
                // ignore
            }
        }
        return null;
    }

    private static Map<String, String> getHostSpecificHeaders(String rawUrl) {
        Map<String, String> map = new HashMap<>();
        try {
            String host = new URL(rawUrl).getHost().toLowerCase(Locale.US);
            if (host.endsWith("coolrom.com") || host.endsWith("coolrom.com.au")) {
                map.put("Referer", "https://coolrom.com.au/");
            }
        } catch (Exception ignored) {
            // ignore
        }
        return map;
    }

    private static String resolveAuthoritativeFilename(String resolvedUrl, String contentDisp, String fallbackName) {
        if (contentDisp != null && !contentDisp.isEmpty()) {
            return extractFilenameFromUrl(resolvedUrl, contentDisp);
        }
        String fromResolved = extractFilenameFromUrl(resolvedUrl, "");
        if (!GENERIC_FILENAMES.contains(fromResolved.toLowerCase(Locale.US))) {
            return fromResolved;
        }
        if (fallbackName != null && !GENERIC_FILENAMES.contains(fallbackName.toLowerCase(Locale.US))) {
            return sanitizeFilename(fallbackName);
        }
        return !fromResolved.isEmpty() ? fromResolved : "download-file";
    }

    private static String extractFilenameFromUrl(String urlString, String contentDisp) {
        if (contentDisp != null && !contentDisp.isEmpty()) {
            Matcher utf8 = Pattern.compile("filename\\*=(?:UTF-8''|utf-8'')([^;\\r\\n]+)", Pattern.CASE_INSENSITIVE).matcher(contentDisp);
            if (utf8.find()) {
                try {
                    return sanitizeFilename(URLDecoder.decode(utf8.group(1).replaceAll("^[\"']|[\"']$", ""), "UTF-8"));
                } catch (Exception ignored) {
                    return sanitizeFilename(utf8.group(1));
                }
            }
            Matcher plain = Pattern.compile("filename=[\"']?([^\"';\\r\\n]+)[\"']?", Pattern.CASE_INSENSITIVE).matcher(contentDisp);
            if (plain.find()) {
                return sanitizeFilename(plain.group(1));
            }
        }
        try {
            URL parsed = new URL(urlString);
            String[] segs = parsed.getPath().split("/");
            for (int i = segs.length - 1; i >= 0; i--) {
                if (segs[i].isEmpty()) continue;
                String decoded = URLDecoder.decode(segs[i], "UTF-8");
                String lower = decoded.toLowerCase(Locale.US);
                for (String ext : DOWNLOAD_EXTENSIONS) {
                    if (lower.endsWith(ext)) return sanitizeFilename(decoded);
                }
            }
            for (int i = segs.length - 1; i >= 0; i--) {
                if (!segs[i].isEmpty()) {
                    return sanitizeFilename(URLDecoder.decode(segs[i], "UTF-8"));
                }
            }
        } catch (Exception ignored) {
            // ignore
        }
        return "download-file";
    }

    private static String sanitizeFilename(String name) {
        if (name == null) return "download-file";
        String cleaned = name.replaceAll("[<>:\"/\\\\|?*\\x00-\\x1F]", "_").replaceAll("\\s+", " ").trim();
        return cleaned.isEmpty() ? "download-file" : cleaned;
    }

    private static JSONArray extractGrabbedLinksFromHtml(String html, String pageUrl) {
        JSONArray links = new JSONArray();
        Set<String> seen = new HashSet<>();
        Pattern p = Pattern.compile("<(?:a|source|video|audio)\\b[^>]*?\\b(?:href|src)=[\"']([^\"']+)[\"'][^>]*>([\\s\\S]*?)</(?:a|source|video|audio)>", Pattern.CASE_INSENSITIVE);
        Matcher m = p.matcher(html);
        while (m.find()) {
            String raw = m.group(1).trim();
            if (raw.isEmpty() || raw.startsWith("#") || raw.startsWith("javascript:") || raw.startsWith("data:")) {
                continue;
            }
            try {
                String resolved = new URL(new URL(pageUrl), raw.replace("&amp;", "&")).toString();
                if (!isValidExternalUrl(resolved)) continue;
                if (!isLikelyDownloadUrl(resolved, "", "") && !isKnownDirectFileHostUrl(resolved)) continue;
                if (!seen.add(resolved)) continue;
                String fn = extractFilenameFromUrl(resolved, "");
                String label = m.group(2).replaceAll("<[^>]+>", " ").replaceAll("\\s+", " ").trim();
                if (label.length() > 80) label = label.substring(0, 80);
                links.put(new JSONObject()
                    .put("url", resolved)
                    .put("filename", fn)
                    .put("label", label.isEmpty() ? fn : label));
            } catch (Exception ignored) {
                // ignore invalid url
            }
        }
        return links;
    }

    private static String injectHtmlBridge(String html, String finalUrl) {
        String cleaned = html
            .replaceAll("(?i)<meta[^>]*http-equiv=[\"']?(?:X-Frame-Options|Content-Security-Policy)[\"']?[^>]*>", "")
            .replaceAll("(?i)<base\\b[^>]*>", "");
        String safeUrl = finalUrl.replace("\"", "&quot;");
        String baseTag = "<base href=\"" + safeUrl + "\" />";
        String bridgeScript = buildInjectedBridgeScript(finalUrl);

        if (Pattern.compile("(?i)<head[^>]*>").matcher(cleaned).find()) {
            cleaned = cleaned.replaceFirst("(?i)<head[^>]*>", "$0\n" + Matcher.quoteReplacement(baseTag));
        } else {
            cleaned = baseTag + "\n" + cleaned;
        }

        if (cleaned.toLowerCase(Locale.US).contains("</body>")) {
            cleaned = cleaned.replaceFirst("(?i)</body>", Matcher.quoteReplacement(bridgeScript + "\n</body>"));
        } else {
            cleaned = cleaned + "\n" + bridgeScript;
        }
        return cleaned;
    }

    private static String buildInjectedBridgeScript(String currentUrl) {
        String safeJsUrl = JSONObject.quote(currentUrl);
        return "<script>(function(){"
            + "var CURRENT_URL=" + safeJsUrl + ";"
            + "var EXTS=/\\.(apk|xapk|apks|obb|ipa|zip|rar|7z|tar|gz|bz2|xz|pdf|mp3|wav|flac|aac|ogg|m4a|mp4|mkv|webm|avi|mov|exe|msi|dmg|iso|bin|img)(?:$|[?#\\/])/i;"
            + "function isDownloadHref(h,el){if(!h)return false;if(el&&el.hasAttribute&&el.hasAttribute('download'))return true;if(EXTS.test(h))return true;"
            + "try{var u=new URL(h,CURRENT_URL);var host=u.hostname.toLowerCase();var p=u.pathname;"
            + "if((host==='drive.google.com'||host==='docs.google.com')&&(/\\/file\\/d\\/[a-zA-Z0-9_-]{10,}/.test(p)||((p==='/uc'||p==='/open')&&u.searchParams.has('id'))))return true;"
            + "if(host==='drive.usercontent.google.com'&&p==='/download'&&u.searchParams.has('id'))return true;"
            + "if(host==='dlc.coolrom.com'||(host.endsWith('coolrom.com.au')&&p.indexOf('/dlpop.php')===0))return true;"
            + "if((host==='www.mediafire.com'||host==='mediafire.com')&&/^\\/file\\/[a-zA-Z0-9]+/i.test(p))return true;"
            + "return u.searchParams.get('dl')==='1'||u.searchParams.get('download')==='1'||u.searchParams.get('export')==='download';"
            + "}catch(e){return false;}}"
            + "function post(p){try{if(window.parent&&window.parent!==window){window.parent.postMessage(p,'*');}}catch(e){}}"
            + "function notify(){var links=[];var seen={};var anchors=document.querySelectorAll('a[href]');"
            + "for(var i=0;i<anchors.length;i++){var a=anchors[i];var raw=a.getAttribute('href');if(!raw||raw[0]==='#'||raw.indexOf('javascript:')===0)continue;"
            + "try{var r=new URL(raw,CURRENT_URL).toString();if(!/^https?:/i.test(r)||!isDownloadHref(r,a)||seen[r])continue;seen[r]=true;"
            + "var lbl=(a.textContent||'').trim().replace(/\\s+/g,' ').slice(0,80);links.push({url:r,label:lbl||r.split('/').pop()||'file',filename:a.getAttribute('download')||''});}catch(e){}}"
            + "post({type:'IMGW_PAGE_LOADED',url:CURRENT_URL,title:document.title||CURRENT_URL,detectedLinks:links});}"
            + "if(document.readyState==='loading'){document.addEventListener('DOMContentLoaded',notify);}else{notify();}window.addEventListener('load',notify);"
            + "document.addEventListener('click',function(e){var t=e.target;while(t&&t.tagName!=='A'){t=t.parentElement;}if(!t)return;"
            + "var raw=t.getAttribute('href');if(!raw||raw[0]==='#'||raw.indexOf('javascript:')===0||raw.indexOf('mailto:')===0||raw.indexOf('tel:')===0)return;"
            + "try{var r=new URL(raw,CURRENT_URL).toString();if(!/^https?:/i.test(r))return;e.preventDefault();e.stopPropagation();"
            + "if(isDownloadHref(r,t)){post({type:'IMGW_DOWNLOAD_REQUEST',url:r,filename:t.getAttribute('download')||''});}"
            + "else{post({type:'IMGW_NAVIGATE',url:r});}}catch(err){}},true);"
            + "document.addEventListener('submit',function(e){var f=e.target;if(!f||f.tagName!=='FORM')return;if(((f.getAttribute('method')||'GET').toUpperCase())!=='GET')return;"
            + "try{var au=new URL(f.getAttribute('action')||CURRENT_URL,CURRENT_URL);var fd=new FormData(f);"
            + "fd.forEach(function(v,k){if(typeof v==='string')au.searchParams.set(k,v);});e.preventDefault();var n=au.toString();"
            + "if(isDownloadHref(n,null)){post({type:'IMGW_DOWNLOAD_REQUEST',url:n,filename:''});}else{post({type:'IMGW_NAVIGATE',url:n});}}catch(err){}},true);"
            + "window.open=function(u){if(!u)return null;try{var r=new URL(String(u),CURRENT_URL).toString();"
            + "if(isDownloadHref(r,null)){post({type:'IMGW_DOWNLOAD_REQUEST',url:r,filename:''});}else{post({type:'IMGW_NAVIGATE',url:r});}}catch(e){}return null;};"
            + "})();</script>";
    }

    private static String buildDownloadInterceptHtml(
        String fileUrl,
        String filename,
        String contentType,
        Long sizeBytes,
        boolean fromContentDisposition
    ) {
        try {
            JSONObject msg = new JSONObject();
            msg.put("type", "IMGW_DOWNLOAD_REQUEST");
            msg.put("url", fileUrl);
            msg.put("filename", filename);
            msg.put("contentType", contentType != null ? contentType : "");
            msg.put("sizeBytes", sizeBytes != null ? sizeBytes : JSONObject.NULL);
            msg.put("fromContentDisposition", fromContentDisposition);
            msg.put("fromRedirect", true);

            String safeName = filename.replaceAll("[<>&\"]", "");
            return "<!doctype html><html><head><meta charset=\"utf-8\"/><title>Starting Download</title></head>"
                + "<body style=\"font-family:sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#f8fafc;color:#0f172a;text-align:center;\">"
                + "<div><h3>Handing off to IMGW Downloader</h3><p>" + safeName + "</p></div>"
                + "<script>(function(){var m=" + msg.toString() + ";if(window.parent&&window.parent!==window){window.parent.postMessage(m,'*');}})();</script>"
                + "</body></html>";
        } catch (Exception e) {
            return "<html><body>Download ready</body></html>";
        }
    }

    private static String getQueryParam(URL url, String key) {
        String q = url.getQuery();
        if (q == null || q.isEmpty()) return null;
        for (String pair : q.split("&")) {
            int eq = pair.indexOf('=');
            String k = eq > 0 ? pair.substring(0, eq) : pair;
            if (key.equals(k) && eq > 0) {
                try {
                    return URLDecoder.decode(pair.substring(eq + 1), "UTF-8");
                } catch (Exception ignored) {
                    return pair.substring(eq + 1);
                }
            }
        }
        return null;
    }

    private static String headerOrEmpty(HttpURLConnection conn, String name) {
        String val = conn.getHeaderField(name);
        return val != null ? val : "";
    }

    private static Long parseContentLength(HttpURLConnection conn) {
        long len = conn.getContentLengthLong();
        return len >= 0 ? len : null;
    }

    private static Long parseTotalFromContentRange(String rangeHeader) {
        if (rangeHeader == null || rangeHeader.isEmpty()) return null;
        Matcher m = Pattern.compile("/(\\d+)$").matcher(rangeHeader.trim());
        if (m.find()) {
            try {
                return Long.parseLong(m.group(1));
            } catch (NumberFormatException ignored) {
                return null;
            }
        }
        return null;
    }

    private static String readTextAndClose(HttpURLConnection conn, int status) throws IOException {
        InputStream in = status >= 400 ? conn.getErrorStream() : conn.getInputStream();
        if (in == null) {
            conn.disconnect();
            return "";
        }
        try (InputStream stream = in) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = stream.read(buf)) != -1) {
                out.write(buf, 0, n);
            }
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        } finally {
            conn.disconnect();
        }
    }

    private static Map<String, String> baseCorsHeaders() {
        Map<String, String> headers = new HashMap<>();
        headers.put("Access-Control-Allow-Origin", "*");
        headers.put("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
        headers.put("Access-Control-Allow-Headers", "Range, Content-Type");
        headers.put("Access-Control-Expose-Headers", "Content-Length, Content-Range, Content-Disposition, Accept-Ranges");
        return headers;
    }

    private static WebResourceResponse jsonResponse(int status, String json) {
        byte[] bytes = json.getBytes(StandardCharsets.UTF_8);
        Map<String, String> headers = baseCorsHeaders();
        headers.put("Content-Type", "application/json; charset=utf-8");
        headers.put("Content-Length", String.valueOf(bytes.length));
        return makeStreamResponse(status, reasonPhrase(status), "application/json", headers, new ByteArrayInputStream(bytes));
    }

    private static WebResourceResponse jsonError(int status, String message) {
        try {
            return jsonResponse(status, new JSONObject().put("error", message).toString());
        } catch (Exception e) {
            return jsonResponse(status, "{\"error\":\"Request failed\"}");
        }
    }

    private static WebResourceResponse htmlResponse(int status, String html) {
        byte[] bytes = html.getBytes(StandardCharsets.UTF_8);
        Map<String, String> headers = baseCorsHeaders();
        headers.put("Content-Type", "text/html; charset=utf-8");
        headers.put("Content-Length", String.valueOf(bytes.length));
        return makeStreamResponse(status, reasonPhrase(status), "text/html", headers, new ByteArrayInputStream(bytes));
    }

    private static WebResourceResponse emptyResponse(int status, String reason, String mime, Map<String, String> extra) {
        Map<String, String> headers = baseCorsHeaders();
        headers.putAll(extra);
        return makeStreamResponse(status, reason, mime, headers, new ByteArrayInputStream(new byte[0]));
    }

    private static WebResourceResponse makeStreamResponse(
        int status,
        String reason,
        String contentTypeHeader,
        Map<String, String> headers,
        InputStream stream
    ) {
        String mime = contentTypeHeader != null && contentTypeHeader.contains(";")
            ? contentTypeHeader.substring(0, contentTypeHeader.indexOf(';')).trim()
            : (contentTypeHeader != null && !contentTypeHeader.isEmpty() ? contentTypeHeader : "application/octet-stream");
        String lowerMime = mime.toLowerCase(Locale.US);
        boolean isText = lowerMime.startsWith("text/")
            || "application/json".equals(lowerMime)
            || "application/javascript".equals(lowerMime)
            || "application/xml".equals(lowerMime)
            || lowerMime.endsWith("+json")
            || lowerMime.endsWith("+xml");
        return new WebResourceResponse(mime, isText ? "UTF-8" : null, status, reason, headers, stream);
    }

    private static String reasonPhrase(int status) {
        switch (status) {
            case 200: return "OK";
            case 204: return "No Content";
            case 206: return "Partial Content";
            case 400: return "Bad Request";
            case 403: return "Forbidden";
            case 404: return "Not Found";
            case 422: return "Unprocessable Entity";
            default: return status >= 500 ? "Upstream Error" : "OK";
        }
    }

    private static final class DisconnectingInputStream extends FilterInputStream {
        private final HttpURLConnection conn;

        DisconnectingInputStream(InputStream in, HttpURLConnection conn) {
            super(in);
            this.conn = conn;
        }

        @Override
        public void close() throws IOException {
            try {
                super.close();
            } finally {
                conn.disconnect();
            }
        }
    }
}
