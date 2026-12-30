# AVA — Advanced Virtual Assistant

AVA is an Android-first personal AI assistant recovered from the supplied NOVA source archive and APK.

## Recovery build
The `dist/` directory contains the compiled web application extracted from the supplied APK. It is kept in version control so the Android workflow can rebuild the same web UI without relying on the older TypeScript source tree to regenerate it.

The Android application ID is `com.ava.assistant`. The Java namespace remains `com.nova.assistant` to preserve compatibility with the recovered native plugin source.

## Build
GitHub Actions builds an ARM64 Android debug APK using `.github/workflows/ava-android.yml`.

For a full source rebuild, install Node.js 24, Java 21, Android SDK, NDK 28.2.13676358 and CMake 3.31.6, then run:
```bash
npm ci
npm run build
npx cap sync android
cd android
./gradlew assembleDebug
```

## Recovery caveat
The supplied source archive and APK are not the same revision. Some newer app functionality is present in the APK's compiled bundle but absent from the TypeScript source archive. See `AVA_RECOVERY_NOTES.md` for the exact recovery decisions and remaining validation.
