# AVA recovery notes

This project was recovered from two user-provided artifacts:
- `NOVA-nova-embedded-backend-apk-2026-12 (1).zip` (source archive)
- `app-debug.apk` (known-good compiled Android application)

## Recovery decisions
- Repaired malformed literal `\\n` sequences in `server.js`; `node --check server.js` now passes.
- Renamed the Android display name and Capacitor app name to AVA.
- Changed the Android application ID to `com.ava.assistant`, while preserving the Java namespace `com.nova.assistant` so existing native plugin source paths remain valid. This makes AVA install separately from the old NOVA app.
- Restored the exact compiled web bundle from the supplied APK into `dist/`. The supplied APK contains Fish Audio and Qwen-related UI strings that are absent from the supplied source ZIP, so the APK's compiled bundle is the authoritative UI for this recovery build.
- Preserved the trained wake-word compatibility phrase `HEY NOVA`; the supplied wake-word model assets are trained for that phrase. Do not change the keyword phrase without replacing/retraining the keyword model.
- Added `.github/workflows/ava-android.yml` to build an ARM64 debug APK from the recovered bundle.

## Important limitations
- The supplied source archive and APK are from different code revisions. Some TypeScript source files are older than the compiled web bundle. The current workflow deliberately uses the recovered compiled bundle rather than overwriting it with the older source build.
- The source TypeScript project has not yet passed a fresh `npm ci` / `npm run build` in the current environment because dependency installation timed out. This environment also has no Android SDK installed, so a local APK build could not be run.
- A GitHub Actions build is required to produce and verify the new AVA APK. This repository must receive the contents of this folder first.
- The output is a debug build unless a separate, verified AVA signing key is configured. The NOVA signing key must not be reused or exposed.
