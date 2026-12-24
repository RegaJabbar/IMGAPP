# IMGW (Version 1.0.0)

Mobile-first in-app browser locked to `https://imgytb.blogspot.com/`, paired with a simple resumable download manager in English and Kurdish.

## Build APK on GitHub Actions

1. Push this repository to GitHub (branch `main` or `master`, or trigger **Actions -> Build IMGW Android APK -> Run workflow**).
2. Open the completed workflow run and download the **`IMGW-1.0.0-APK`** artifact.
3. Install **`IMGW-1.0.0-debug.apk`** directly on Android (it is debug-signed and install-ready).
4. Optional signed release APK: add repository secrets `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, and `ANDROID_KEY_PASSWORD`.

## Local Development & APK Build

```bash
npm install
npm run dev          # Run web app + proxy server on port 3000
npm run android:apk  # Requires JDK 21 and Android SDK 35
```
