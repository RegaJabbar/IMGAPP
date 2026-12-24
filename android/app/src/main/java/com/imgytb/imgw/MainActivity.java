package com.imgytb.imgw;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.DocumentsContract;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.MimeTypeMap;
import android.widget.Toast;

import com.getcapacitor.BridgeActivity;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URLDecoder;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MainActivity extends BridgeActivity {
    private static final int REQUEST_CODE_OPEN_TREE = 4091;
    private static final String PREFS_NAME = "imgw_prefs";
    private static final String PREF_TREE_URI = "selected_tree_uri";
    private static final String PREF_TREE_NAME = "selected_tree_name";

    private ImgwAndroidInterface jsInterface;

    @Override
    protected void load() {
        super.load();
        if (this.bridge != null) {
            this.bridge.setWebViewClient(new ImgwBridgeWebViewClient(this.bridge));
            if (this.bridge.getWebView() != null) {
                this.jsInterface = new ImgwAndroidInterface(this);
                this.bridge.getWebView().addJavascriptInterface(
                    this.jsInterface,
                    "IMGWAndroid"
                );
            }
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQUEST_CODE_OPEN_TREE) {
            if (resultCode == Activity.RESULT_OK && data != null && data.getData() != null) {
                Uri treeUri = data.getData();
                int takeFlags = data.getFlags()
                    & (Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
                if (takeFlags == 0) {
                    takeFlags = Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION;
                }
                try {
                    getContentResolver().takePersistableUriPermission(treeUri, takeFlags);
                } catch (SecurityException ignored) {
                    // Some providers do not support persistable grants; URI remains valid for session
                }

                String displayName = extractTreeFolderName(treeUri);
                String uriStr = treeUri.toString();

                SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
                prefs.edit()
                    .putString(PREF_TREE_URI, uriStr)
                    .putString(PREF_TREE_NAME, displayName)
                    .apply();

                dispatchFolderSelectedEvent(uriStr, displayName);
            }
        }
    }

    @Override
    public void onDestroy() {
        if (this.jsInterface != null) {
            this.jsInterface.shutdown();
        }
        super.onDestroy();
    }

    private void dispatchFolderSelectedEvent(final String uri, final String name) {
        runOnUiThread(() -> {
            if (this.bridge != null && this.bridge.getWebView() != null) {
                String js = "window.dispatchEvent(new CustomEvent('imgw-folder-selected',{detail:{uri:"
                    + JSONObject.quote(uri)
                    + ",name:"
                    + JSONObject.quote(name)
                    + "}}));";
                this.bridge.getWebView().evaluateJavascript(js, null);
            }
        });
    }

    private static String extractTreeFolderName(Uri treeUri) {
        try {
            String docId = DocumentsContract.getTreeDocumentId(treeUri);
            if (docId != null && !docId.trim().isEmpty()) {
                int colonIdx = docId.indexOf(':');
                if (colonIdx >= 0) {
                    String pathPart = docId.substring(colonIdx + 1);
                    if (pathPart.isEmpty()) {
                        String vol = docId.substring(0, colonIdx);
                        return "primary".equalsIgnoreCase(vol) ? "Internal Storage" : vol;
                    }
                    return pathPart;
                }
                return docId;
            }
        } catch (Exception ignored) {
            // fallback below
        }
        try {
            String last = treeUri.getLastPathSegment();
            if (last != null && !last.isEmpty()) {
                String decoded = URLDecoder.decode(last, "UTF-8");
                int colonIdx = decoded.indexOf(':');
                return colonIdx >= 0 && colonIdx + 1 < decoded.length()
                    ? decoded.substring(colonIdx + 1)
                    : decoded;
            }
        } catch (Exception ignored) {
            // fallback below
        }
        return "Selected Folder";
    }

    private static String sanitizeSafeFilename(String filename) {
        if (filename == null || filename.trim().isEmpty()) {
            return "download-file";
        }
        String cleaned = filename.replaceAll("[<>:\"/\\\\|?*\\x00-\\x1F]", "_").trim();
        return cleaned.isEmpty() ? "download-file" : cleaned;
    }

    private static String resolveMimeType(String filename, String providedMime) {
        if (providedMime != null && !providedMime.trim().isEmpty()
            && !"application/octet-stream".equalsIgnoreCase(providedMime.trim())) {
            int semi = providedMime.indexOf(';');
            return (semi > 0 ? providedMime.substring(0, semi) : providedMime).trim();
        }
        int dot = filename.lastIndexOf('.');
        if (dot >= 0 && dot + 1 < filename.length()) {
            String ext = filename.substring(dot + 1).toLowerCase(Locale.US);
            String mapped = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
            if (mapped != null && !mapped.isEmpty()) {
                return mapped;
            }
            if ("apk".equals(ext) || "xapk".equals(ext) || "apks".equals(ext)) {
                return "application/vnd.android.package-archive";
            }
            if ("7z".equals(ext)) {
                return "application/x-7z-compressed";
            }
            if ("rar".equals(ext)) {
                return "application/x-rar-compressed";
            }
        }
        return "application/octet-stream";
    }

    private static final class PendingSave {
        OutputStream stream;
        Uri contentUri;
        File legacyFile;
        String displayPath;
        boolean isSafDocument;
    }

    private static final class NativeTaskState {
        final String id;
        volatile String url;
        volatile String filename;
        volatile String mimeType;
        volatile String status; // queued, downloading, paused, completed, failed
        volatile long downloadedBytes;
        volatile long totalBytes = -1L;
        volatile long speedBytesPerSec;
        volatile boolean resumable;
        volatile String deviceFolderName = "";
        volatile String documentUri = "";
        volatile String treeUri = "";
        volatile String errorMessage = "";
        volatile boolean pauseRequested;
        volatile boolean cancelRequested;
        volatile boolean isMediaStorePending;
        File legacyFile;

        NativeTaskState(String id, String url, String filename, String treeUri, long resumeBytes) {
            this.id = id;
            this.url = url;
            this.filename = filename;
            this.treeUri = treeUri != null ? treeUri : "";
            this.downloadedBytes = Math.max(0L, resumeBytes);
            this.status = "queued";
            this.mimeType = "application/octet-stream";
        }

        JSONObject toJson() {
            JSONObject obj = new JSONObject();
            try {
                obj.put("id", id);
                obj.put("url", url);
                obj.put("filename", filename);
                obj.put("mimeType", mimeType);
                obj.put("status", status);
                obj.put("downloadedBytes", downloadedBytes);
                obj.put("totalBytes", totalBytes >= 0L ? totalBytes : JSONObject.NULL);
                obj.put("speedBytesPerSec", speedBytesPerSec);
                obj.put("resumable", resumable);
                obj.put("deviceFolderName", deviceFolderName);
                obj.put("documentUri", documentUri);
                obj.put("treeUri", treeUri);
                obj.put("errorMessage", errorMessage);
            } catch (Exception ignored) {
                // ignore
            }
            return obj;
        }
    }

    private static final class OutputTarget {
        final OutputStream stream;
        final Uri uri;
        final File legacyFile;
        final String displayPath;
        final boolean isMediaStore;
        final boolean isAppended;

        OutputTarget(
            OutputStream stream,
            Uri uri,
            File legacyFile,
            String displayPath,
            boolean isMediaStore,
            boolean isAppended
        ) {
            this.stream = stream;
            this.uri = uri;
            this.legacyFile = legacyFile;
            this.displayPath = displayPath;
            this.isMediaStore = isMediaStore;
            this.isAppended = isAppended;
        }
    }

    public static final class ImgwAndroidInterface {
        private final MainActivity activity;
        private final Map<String, PendingSave> pendingSaves = new ConcurrentHashMap<>();
        private final Map<String, NativeTaskState> taskStates = new ConcurrentHashMap<>();
        private final ExecutorService downloadExecutor = Executors.newSingleThreadExecutor();

        ImgwAndroidInterface(MainActivity activity) {
            this.activity = activity;
        }

        void shutdown() {
            for (NativeTaskState s : taskStates.values()) {
                s.pauseRequested = true;
            }
            downloadExecutor.shutdownNow();
        }

        @JavascriptInterface
        public String getSelectedFolder() {
            SharedPreferences prefs = activity.getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
            String uri = prefs.getString(PREF_TREE_URI, "");
            String name = prefs.getString(PREF_TREE_NAME, "");
            if (uri == null || uri.isEmpty()) {
                return "";
            }
            try {
                return new JSONObject()
                    .put("uri", uri)
                    .put("name", name != null && !name.isEmpty() ? name : "Selected Folder")
                    .toString();
            } catch (Exception e) {
                return "";
            }
        }

        @JavascriptInterface
        public void chooseDeviceFolder() {
            activity.runOnUiThread(() -> {
                try {
                    Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
                    intent.addFlags(
                        Intent.FLAG_GRANT_READ_URI_PERMISSION
                            | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                            | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
                            | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION
                    );
                    activity.startActivityForResult(intent, REQUEST_CODE_OPEN_TREE);
                } catch (Exception e) {
                    Toast.makeText(activity, "Could not open folder picker", Toast.LENGTH_SHORT).show();
                }
            });
        }

        @JavascriptInterface
        public boolean startNativeDownload(
            String id,
            String url,
            String filename,
            String treeUriStr,
            String existingDocUri,
            long resumeBytes
        ) {
            if (id == null || id.isEmpty() || url == null || url.isEmpty()) {
                return false;
            }

            NativeTaskState existing = taskStates.get(id);
            if (existing != null && "downloading".equals(existing.status)) {
                return true;
            }

            String effectiveTree = treeUriStr;
            if (effectiveTree == null || effectiveTree.trim().isEmpty()) {
                SharedPreferences prefs = activity.getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
                effectiveTree = prefs.getString(PREF_TREE_URI, "");
            }

            final NativeTaskState state = new NativeTaskState(
                id,
                url,
                sanitizeSafeFilename(filename),
                effectiveTree,
                resumeBytes
            );
            if (existingDocUri != null && !existingDocUri.isEmpty()) {
                state.documentUri = existingDocUri;
            } else if (existing != null && existing.documentUri != null && !existing.documentUri.isEmpty()) {
                state.documentUri = existing.documentUri;
            }
            if (existing != null && existing.legacyFile != null) {
                state.legacyFile = existing.legacyFile;
            }
            if (existing != null && existing.totalBytes >= 0L) {
                state.totalBytes = existing.totalBytes;
            }
            taskStates.put(id, state);

            downloadExecutor.execute(() -> executeDownload(state));
            return true;
        }

        @JavascriptInterface
        public void pauseNativeDownload(String id) {
            NativeTaskState state = taskStates.get(id);
            if (state != null) {
                state.pauseRequested = true;
                if ("queued".equals(state.status)) {
                    state.status = "paused";
                    state.speedBytesPerSec = 0L;
                }
            }
        }

        @JavascriptInterface
        public boolean deleteNativeFile(String id, String documentUriStr) {
            NativeTaskState state = taskStates.remove(id);
            String targetUri = documentUriStr;
            File legacy = null;
            if (state != null) {
                state.cancelRequested = true;
                state.pauseRequested = true;
                if ((targetUri == null || targetUri.isEmpty()) && !state.documentUri.isEmpty()) {
                    targetUri = state.documentUri;
                }
                legacy = state.legacyFile;
            }

            boolean deleted = false;
            if (targetUri != null && !targetUri.isEmpty()) {
                try {
                    Uri uri = Uri.parse(targetUri);
                    if (DocumentsContract.isDocumentUri(activity, uri)) {
                        deleted = DocumentsContract.deleteDocument(activity.getContentResolver(), uri);
                    } else {
                        deleted = activity.getContentResolver().delete(uri, null, null) > 0;
                    }
                } catch (Exception ignored) {
                    try {
                        deleted = activity.getContentResolver().delete(Uri.parse(targetUri), null, null) > 0;
                    } catch (Exception ignored2) {
                        // ignore
                    }
                }
            }

            if (legacy != null && legacy.exists()) {
                //noinspection ResultOfMethodCallIgnored
                deleted = legacy.delete() || deleted;
            }
            return deleted;
        }

        @JavascriptInterface
        public String getNativeDownloadStates() {
            JSONArray arr = new JSONArray();
            for (NativeTaskState s : taskStates.values()) {
                arr.put(s.toJson());
            }
            return arr.toString();
        }

        private void executeDownload(NativeTaskState state) {
            if (state.cancelRequested) {
                taskStates.remove(state.id);
                return;
            }
            if (state.pauseRequested) {
                state.status = "paused";
                state.speedBytesPerSec = 0L;
                return;
            }

            state.status = "downloading";
            state.errorMessage = "";
            state.speedBytesPerSec = 0L;

            HttpURLConnection conn = null;
            InputStream in = null;
            OutputTarget target = null;

            try {
                ImgwApiHandler.ResolvedTarget resolved = ImgwApiHandler.resolveForNativeDownload(state.url);
                if (state.cancelRequested) {
                    taskStates.remove(state.id);
                    return;
                }
                if (state.pauseRequested) {
                    state.status = "paused";
                    return;
                }

                if (resolved.isHtmlPage && !state.filename.matches("(?i).*\\.(html?|txt)$")) {
                    throw new IOException("Link points to a webpage instead of a direct file. Open it in Home or use Scan Page.");
                }

                state.url = resolved.resolvedUrl;
                if (resolved.filename != null && !resolved.filename.isEmpty()) {
                    if (resolved.fromContentDisposition || "download-file".equalsIgnoreCase(state.filename) || state.filename.isEmpty()) {
                        state.filename = sanitizeSafeFilename(resolved.filename);
                    }
                }
                state.mimeType = resolveMimeType(state.filename, resolved.contentType);
                state.resumable = resolved.acceptRanges;
                if (resolved.sizeBytes != null && resolved.sizeBytes >= 0L) {
                    state.totalBytes = resolved.sizeBytes;
                }

                boolean canResume = state.resumable
                    && state.downloadedBytes > 0L
                    && ((!state.documentUri.isEmpty()) || (state.legacyFile != null && state.legacyFile.exists()))
                    && (state.totalBytes < 0L || state.downloadedBytes < state.totalBytes);

                long resumeFrom = canResume ? state.downloadedBytes : 0L;
                ImgwApiHandler.FetchResult fetch = ImgwApiHandler.openDownloadConnection(resolved, resumeFrom);
                conn = fetch.conn;
                int code = conn.getResponseCode();

                if (code < 200 || code >= 300) {
                    throw new IOException("Server returned HTTP " + code);
                }

                String respCt = conn.getHeaderField("Content-Type");
                String respCd = conn.getHeaderField("Content-Disposition");
                if (respCt != null && respCt.toLowerCase(Locale.US).contains("text/html")
                    && (respCd == null || !respCd.toLowerCase(Locale.US).contains("attachment"))
                    && !state.filename.matches("(?i).*\\.(html?|txt)$")) {
                    throw new IOException("Upstream returned an HTML page instead of the target file.");
                }

                boolean serverHonoredResume = (code == 206 && resumeFrom > 0L);
                if (!serverHonoredResume) {
                    state.downloadedBytes = 0L;
                }

                if (state.totalBytes < 0L) {
                    String contentRange = conn.getHeaderField("Content-Range");
                    if (contentRange != null) {
                        int slash = contentRange.lastIndexOf('/');
                        if (slash >= 0 && slash + 1 < contentRange.length()) {
                            try {
                                state.totalBytes = Long.parseLong(contentRange.substring(slash + 1).trim());
                            } catch (NumberFormatException ignored) {
                                // unknown size
                            }
                        }
                    }
                    if (state.totalBytes < 0L && code == 200) {
                        long cl = conn.getContentLengthLong();
                        if (cl >= 0L) {
                            state.totalBytes = cl;
                        }
                    }
                }

                target = openOutputTarget(state, serverHonoredResume);
                state.deviceFolderName = target.displayPath;
                if (target.uri != null) {
                    state.documentUri = target.uri.toString();
                }
                if (target.legacyFile != null) {
                    state.legacyFile = target.legacyFile;
                }
                state.isMediaStorePending = target.isMediaStore;

                in = conn.getInputStream();
                byte[] buffer = new byte[64 * 1024];
                long lastTickTime = System.currentTimeMillis();
                long lastTickBytes = state.downloadedBytes;
                int bytesRead;

                while ((bytesRead = in.read(buffer)) != -1) {
                    if (state.cancelRequested) {
                        closeQuietly(in);
                        closeQuietly(target.stream);
                        deleteTarget(target);
                        taskStates.remove(state.id);
                        return;
                    }
                    if (state.pauseRequested) {
                        target.stream.flush();
                        closeQuietly(in);
                        closeQuietly(target.stream);
                        state.status = "paused";
                        state.speedBytesPerSec = 0L;
                        return;
                    }

                    target.stream.write(buffer, 0, bytesRead);
                    state.downloadedBytes += bytesRead;

                    long now = System.currentTimeMillis();
                    long elapsed = now - lastTickTime;
                    if (elapsed >= 250L) {
                        long delta = state.downloadedBytes - lastTickBytes;
                        state.speedBytesPerSec = (long) ((delta * 1000.0) / elapsed);
                        lastTickTime = now;
                        lastTickBytes = state.downloadedBytes;
                    }
                }

                target.stream.flush();
                closeQuietly(target.stream);
                target = null;

                if (state.isMediaStorePending && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && !state.documentUri.isEmpty()) {
                    try {
                        ContentValues done = new ContentValues();
                        done.put(MediaStore.Downloads.IS_PENDING, 0);
                        activity.getContentResolver().update(Uri.parse(state.documentUri), done, null, null);
                        state.isMediaStorePending = false;
                    } catch (Exception ignored) {
                        // ignore
                    }
                }

                state.totalBytes = state.downloadedBytes;
                state.speedBytesPerSec = 0L;
                state.status = "completed";

                final String savedLabel = state.deviceFolderName;
                activity.runOnUiThread(() ->
                    Toast.makeText(activity, "Saved to " + savedLabel, Toast.LENGTH_SHORT).show()
                );
            } catch (Exception e) {
                if (target != null) {
                    closeQuietly(target.stream);
                    if (state.cancelRequested || state.downloadedBytes == 0L) {
                        deleteTarget(target);
                    }
                }
                if (state.cancelRequested) {
                    taskStates.remove(state.id);
                } else if (state.pauseRequested) {
                    state.status = "paused";
                    state.speedBytesPerSec = 0L;
                } else {
                    state.status = "failed";
                    state.speedBytesPerSec = 0L;
                    state.errorMessage = (e.getMessage() != null && !e.getMessage().trim().isEmpty())
                        ? e.getMessage()
                        : "Download failed";
                }
            } finally {
                closeQuietly(in);
                if (conn != null) {
                    conn.disconnect();
                }
            }
        }

        private OutputTarget openOutputTarget(NativeTaskState state, boolean append) throws IOException {
            ContentResolver resolver = activity.getContentResolver();

            // 1. If resuming an existing document URI in append mode
            if (append && !state.documentUri.isEmpty()) {
                try {
                    Uri existingUri = Uri.parse(state.documentUri);
                    OutputStream os = resolver.openOutputStream(existingUri, "wa");
                    if (os != null) {
                        return new OutputTarget(
                            os,
                            existingUri,
                            null,
                            !state.deviceFolderName.isEmpty() ? state.deviceFolderName : state.filename,
                            state.isMediaStorePending,
                            true
                        );
                    }
                } catch (Exception ignored) {
                    state.downloadedBytes = 0L;
                }
            }

            // 2. If resuming an existing legacy file
            if (append && state.legacyFile != null && state.legacyFile.exists()) {
                OutputStream os = new FileOutputStream(state.legacyFile, true);
                return new OutputTarget(
                    os,
                    null,
                    state.legacyFile,
                    !state.deviceFolderName.isEmpty() ? state.deviceFolderName : state.legacyFile.getName(),
                    false,
                    true
                );
            }

            // 3. Create file inside user-selected SAF device folder (treeUri)
            if (state.treeUri != null && !state.treeUri.trim().isEmpty()) {
                try {
                    Uri treeUri = Uri.parse(state.treeUri);
                    String parentDocId = DocumentsContract.getTreeDocumentId(treeUri);
                    Uri parentDocUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, parentDocId);
                    Uri docUri = DocumentsContract.createDocument(
                        resolver,
                        parentDocUri,
                        state.mimeType,
                        state.filename
                    );
                    if (docUri != null) {
                        OutputStream os;
                        try {
                            os = resolver.openOutputStream(docUri, "wt");
                        } catch (Exception ex) {
                            os = resolver.openOutputStream(docUri);
                        }
                        if (os != null) {
                            String folderLabel = extractTreeFolderName(treeUri);
                            return new OutputTarget(
                                os,
                                docUri,
                                null,
                                folderLabel + "/" + state.filename,
                                false,
                                false
                            );
                        }
                        DocumentsContract.deleteDocument(resolver, docUri);
                    }
                } catch (Exception ignored) {
                    // Fallback to public Download folder below if SAF grant expired/revoked
                }
            }

            // 4. Fallback: Android public Download folder via MediaStore (API 29+)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentValues values = new ContentValues();
                values.put(MediaStore.Downloads.DISPLAY_NAME, state.filename);
                values.put(MediaStore.Downloads.MIME_TYPE, state.mimeType);
                values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                values.put(MediaStore.Downloads.IS_PENDING, 1);
                Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                if (uri == null) {
                    throw new IOException("Could not create file in Download folder");
                }
                OutputStream os = resolver.openOutputStream(uri);
                if (os == null) {
                    resolver.delete(uri, null, null);
                    throw new IOException("Could not open output stream for Download folder");
                }
                return new OutputTarget(os, uri, null, "Download/" + state.filename, true, false);
            }

            // 5. Fallback: Pre-Android 10 Downloads directory
            File publicDir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
            File targetDir = publicDir;
            if (targetDir == null || (!targetDir.exists() && !targetDir.mkdirs()) || !targetDir.canWrite()) {
                targetDir = activity.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                if (targetDir == null) targetDir = activity.getFilesDir();
                if (!targetDir.exists() && !targetDir.mkdirs()) {
                    throw new IOException("Could not access storage directory");
                }
            }
            File outFile = new File(targetDir, state.filename);
            OutputStream os = new FileOutputStream(outFile, false);
            String label = targetDir.equals(publicDir)
                ? "Download/" + state.filename
                : outFile.getAbsolutePath();
            return new OutputTarget(os, null, outFile, label, false, false);
        }

        private void deleteTarget(OutputTarget target) {
            if (target.uri != null) {
                try {
                    if (DocumentsContract.isDocumentUri(activity, target.uri)) {
                        DocumentsContract.deleteDocument(activity.getContentResolver(), target.uri);
                    } else {
                        activity.getContentResolver().delete(target.uri, null, null);
                    }
                } catch (Exception ignored) {
                    // ignore
                }
            }
            if (target.legacyFile != null && target.legacyFile.exists()) {
                //noinspection ResultOfMethodCallIgnored
                target.legacyFile.delete();
            }
        }

        private static void closeQuietly(java.io.Closeable closeable) {
            if (closeable != null) {
                try {
                    closeable.close();
                } catch (IOException ignored) {
                    // ignore
                }
            }
        }

        // Legacy chunked save bridge retained for exporting imported local files
        @JavascriptInterface
        public boolean beginSave(String id, String filename, String mimeType) {
            try {
                PendingSave entry = new PendingSave();
                String safeName = sanitizeSafeFilename(filename);
                String safeMime = resolveMimeType(safeName, mimeType);
                ContentResolver resolver = activity.getContentResolver();

                SharedPreferences prefs = activity.getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
                String treeUriStr = prefs.getString(PREF_TREE_URI, "");
                if (treeUriStr != null && !treeUriStr.isEmpty()) {
                    try {
                        Uri treeUri = Uri.parse(treeUriStr);
                        String parentDocId = DocumentsContract.getTreeDocumentId(treeUri);
                        Uri parentDocUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, parentDocId);
                        Uri docUri = DocumentsContract.createDocument(resolver, parentDocUri, safeMime, safeName);
                        if (docUri != null) {
                            OutputStream os = resolver.openOutputStream(docUri);
                            if (os != null) {
                                entry.contentUri = docUri;
                                entry.stream = os;
                                entry.isSafDocument = true;
                                entry.displayPath = extractTreeFolderName(treeUri) + "/" + safeName;
                                pendingSaves.put(id, entry);
                                return true;
                            }
                            DocumentsContract.deleteDocument(resolver, docUri);
                        }
                    } catch (Exception ignored) {
                        // fallback to Download folder
                    }
                }

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.Downloads.DISPLAY_NAME, safeName);
                    values.put(MediaStore.Downloads.MIME_TYPE, safeMime);
                    values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                    values.put(MediaStore.Downloads.IS_PENDING, 1);
                    Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    if (uri == null) return false;
                    entry.contentUri = uri;
                    entry.stream = resolver.openOutputStream(uri);
                    entry.displayPath = "Download/" + safeName;
                } else {
                    File publicDir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
                    File targetDir = publicDir;
                    if (targetDir == null || (!targetDir.exists() && !targetDir.mkdirs()) || !targetDir.canWrite()) {
                        targetDir = activity.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                        if (targetDir == null) targetDir = activity.getFilesDir();
                        if (!targetDir.exists() && !targetDir.mkdirs()) return false;
                    }
                    File outFile = new File(targetDir, safeName);
                    entry.legacyFile = outFile;
                    entry.stream = new FileOutputStream(outFile);
                    entry.displayPath = targetDir.equals(publicDir)
                        ? "Download/" + safeName
                        : outFile.getAbsolutePath();
                }

                if (entry.stream == null) {
                    cleanupEntry(entry);
                    return false;
                }
                pendingSaves.put(id, entry);
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean appendSaveChunk(String id, String base64Chunk) {
            PendingSave entry = pendingSaves.get(id);
            if (entry == null || entry.stream == null) return false;
            try {
                byte[] bytes = Base64.decode(base64Chunk, Base64.DEFAULT);
                entry.stream.write(bytes);
                return true;
            } catch (Exception e) {
                cancelSave(id);
                return false;
            }
        }

        @JavascriptInterface
        public void cancelSave(String id) {
            PendingSave entry = pendingSaves.remove(id);
            if (entry != null) {
                cleanupEntry(entry);
            }
        }

        @JavascriptInterface
        public String finishSave(String id) {
            PendingSave entry = pendingSaves.remove(id);
            if (entry == null || entry.stream == null) return "";
            try {
                entry.stream.flush();
                entry.stream.close();
                if (!entry.isSafDocument && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && entry.contentUri != null) {
                    ContentValues done = new ContentValues();
                    done.put(MediaStore.Downloads.IS_PENDING, 0);
                    activity.getContentResolver().update(entry.contentUri, done, null, null);
                }
                final String savedPath = entry.displayPath;
                activity.runOnUiThread(() ->
                    Toast.makeText(activity, "Saved to " + savedPath, Toast.LENGTH_SHORT).show()
                );
                return savedPath;
            } catch (IOException e) {
                cleanupEntry(entry);
                return "";
            }
        }

        private void cleanupEntry(PendingSave entry) {
            closeQuietly(entry.stream);
            try {
                if (entry.contentUri != null) {
                    if (entry.isSafDocument && DocumentsContract.isDocumentUri(activity, entry.contentUri)) {
                        DocumentsContract.deleteDocument(activity.getContentResolver(), entry.contentUri);
                    } else {
                        activity.getContentResolver().delete(entry.contentUri, null, null);
                    }
                }
            } catch (Exception ignored) {
                // ignore
            }
            try {
                if (entry.legacyFile != null && entry.legacyFile.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    entry.legacyFile.delete();
                }
            } catch (Exception ignored) {
                // ignore
            }
        }
    }
}
