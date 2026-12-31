# AVA recovery notes

## Recovery background

This project was recovered from two user-provided artifacts:
- `NOVA-nova-embedded-backend-apk-2026-12 (1).zip` (source archive)
- `app-debug.apk` (known-good compiled Android application)

The original source archive and APK came from different revisions. The compiled bundle was initially restored from the APK because it contained UI strings and features absent from the source archive. The current CI workflow now installs dependencies and builds the web application from the repository's TypeScript source before syncing Capacitor and assembling the Android APK. The earlier note that CI deliberately builds only the recovered compiled bundle is no longer current.

## Recovery decisions retained

- Repaired malformed literal `\\n` sequences in `server.js`; `node --check server.js` passed at the time of recovery.
- Renamed the Android display name and Capacitor app name to AVA.
- Changed the Android application ID to `com.ava.assistant`, while preserving the Java namespace `com.nova.assistant` so existing native plugin source paths remain valid. This lets AVA install separately from the old NOVA app.
- Preserved the trained wake-word compatibility phrase `HEY NOVA`; the supplied wake-word model assets were trained for that phrase. Do not change the keyword phrase without replacing or retraining the keyword model.

## Current build verification

The GitHub Actions workflow `.github/workflows/ava-android.yml`:
1. Installs dependencies with `npm ci`.
2. Runs `npm run test:nova-in-app-agent`.
3. Builds the web app with `npm run build`.
4. Checks the generated web bundle and Android native source directory.
5. Runs `npx cap sync android`.
6. Builds the Android debug APK with Gradle.
7. Verifies the APK signature and records its SHA-256 digest.
8. Uploads the APK as a 14-day workflow artifact.

A successful CI build verifies these automated steps. It does not replace installation and runtime testing on a physical Android device.

## Known limitations and validation still required

- The uploaded APK is a debug build, not a Play Store release build. A separately verified AVA release-signing key is required for release signing; the old NOVA signing key must not be reused or exposed.
- The local Qwen model download, persistence, loading, memory use and inference must be tested on the target phone. A successful APK build does not prove that model files download or load correctly.
- Fish Audio requires valid user-configured credentials and network access; voice playback needs device testing.
- Free Jina search and page-reading fallbacks depend on an external service and network availability. They may be rate-limited or unavailable.
- Android accessibility operations remain bounded to supported navigation and non-password text entry. Sensitive actions and form submission are not automated through these primitives.
- WhatsApp public-intent handoff still requires the user to tap Send unless a supported official direct-send integration is configured.
- Persistent background execution, PC pairing, full computer-use automation, and some external integrations remain partial or planned in the capability catalogue.
- Web URL checks in the app are not a complete defense against remote-service SSRF or DNS-rebinding behavior. Do not treat the current URL blocklist as a comprehensive network security boundary.
- Physical-device testing is still required for Qwen, reminders/notifications, file workflows, voice, accessibility, and Android lifecycle behavior.
