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
                    values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/IMGW");
                    Uri uri = activity.getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    if (uri == null) return false;
                    entry.stream = activity.getContentResolver().openOutputStream(uri);
                    entry.displayPath = "Downloads/IMGW/" + safeName;
                } else {
                    File baseDir = activity.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                    if (baseDir == null) baseDir = activity.getFilesDir();
                    File outDir = new File(baseDir, "IMGW");
                    if (!outDir.exists() && !outDir.mkdirs()) return false;
                    File outFile = new File(outDir, safeName);
                    entry.stream = new FileOutputStream(outFile);
                    entry.displayPath = outFile.getAbsolutePath();
                }

                if (entry.stream == null) return false;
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
                return false;
            }
        }

        @JavascriptInterface
        public String finishSave(String id) {
            PendingSave entry = pendingSaves.remove(id);
            if (entry == null || entry.stream == null) return "";
            try {
                entry.stream.flush();
                entry.stream.close();
                final String savedPath = entry.displayPath;
                activity.runOnUiThread(() ->
                    Toast.makeText(activity, "Saved: " + savedPath, Toast.LENGTH_SHORT).show()
                );
                return savedPath;
            } catch (IOException e) {
                return "";
            }
        }
    }
}
