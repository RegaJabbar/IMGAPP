package com.imgytb.imgw;

import android.content.ContentValues;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.widget.Toast;

import com.getcapacitor.BridgeActivity;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

public class MainActivity extends BridgeActivity {
    @Override
    protected void load() {
        super.load();
        if (this.bridge != null) {
            this.bridge.setWebViewClient(new ImgwBridgeWebViewClient(this.bridge));
            if (this.bridge.getWebView() != null) {
                this.bridge.getWebView().addJavascriptInterface(
                    new ImgwAndroidInterface(this),
                    "IMGWAndroid"
                );
            }
        }
    }

    private static final class PendingSave {
        OutputStream stream;
        Uri contentUri;
        File legacyFile;
        String displayPath;
    }

    public static final class ImgwAndroidInterface {
        private final MainActivity activity;
        private final Map<String, PendingSave> pendingSaves = new ConcurrentHashMap<>();

        ImgwAndroidInterface(MainActivity activity) {
            this.activity = activity;
        }

        @JavascriptInterface
        public boolean beginSave(String id, String filename, String mimeType) {
            try {
                PendingSave entry = new PendingSave();
                String safeName = (filename == null || filename.trim().isEmpty())
                    ? "download-file"
                    : filename.replaceAll("[<>:\"/\\\\|?*\\x00-\\x1F]", "_").trim();
                String safeMime = (mimeType == null || mimeType.trim().isEmpty())
                    ? "application/octet-stream"
                    : mimeType;

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.Downloads.DISPLAY_NAME, safeName);
                    values.put(MediaStore.Downloads.MIME_TYPE, safeMime);
                    values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                    values.put(MediaStore.Downloads.IS_PENDING, 1);
                    Uri uri = activity.getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    if (uri == null) return false;
                    entry.contentUri = uri;
                    entry.stream = activity.getContentResolver().openOutputStream(uri);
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
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && entry.contentUri != null) {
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
            try {
                if (entry.stream != null) entry.stream.close();
            } catch (IOException ignored) {
                // ignore
            }
            try {
                if (entry.contentUri != null) {
                    activity.getContentResolver().delete(entry.contentUri, null, null);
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
