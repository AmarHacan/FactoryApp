# Android Preview Builds

## Purpose

Every pull request targeting `main`, every push to `main`, and a manually dispatched workflow run execute the quality checks and build an standalone Android **preview APK**. The APK is uploaded as a GitHub Actions artifact for 14 days.

Workflow: `.github/workflows/android-preview.yml`.

The workflow uses Node.js 22.14.0 and Java 17 for the Android build. Native dependencies are pinned to Expo SDK 54's bundled compatibility manifest (React 19.1.0, React Native 0.81.5, react-native-screens ~4.16.0, and react-native-safe-area-context ~5.6.0). CI validates these versions with `npx expo install --check`.

## What the build proves

A successful run proves that the checked-out source passed the configured lint, TypeScript and Node test commands, that Expo generated the Android native project, and that Gradle assembled a release-variant preview APK with the JavaScript bundle packaged in the APK. CI installs dependencies with `npm ci` from the committed, synchronized `package-lock.json` (refreshed 2026-11-20), so every run installs the exact reviewed dependency tree. CI also runs `npx expo install --check` to reject SDK-incompatible native dependency versions. Dependency changes must update `package.json` and `package-lock.json` together in the same PR; `npm ci` fails if they disagree.

It does **not** prove that the app has been installed on a physical device, that Supabase authentication works, or that factory workflows are implemented. Those require separate runtime and acceptance tests.

## Supabase configuration for test builds

Add these repository Actions secrets when the development Supabase project is ready:

- `EXPO_PUBLIC_SUPABASE_URL`
- `EXPO_PUBLIC_SUPABASE_ANON_KEY` (or the project's publishable key)

The workflow deliberately falls back to non-functional placeholder values when secrets are absent. This allows a UI/build smoke APK to be produced without embedding credentials, but sign-in cannot work with those placeholders. Never add a service-role key, database password, or production secret to the mobile app.

## Downloading the APK

1. Open the repository's **Actions** tab.
2. Select the successful **Android preview APK** run for the pull request or main commit.
3. Download the artifact named `factoryapp-android-preview-...`.
4. Extract the ZIP and install `app-release.apk` on an Android test device.

The preview APK is built from the Android release variant so it includes the JavaScript bundle and can launch without Metro. It uses the generated development signing configuration for test installation; it is not a production-signed release. Android may require allowing installation from the browser or file manager used to open the APK.

## Versioning

The app's user-facing version remains the value in `app.json`. Pull requests do not independently bump the app version. Each artifact name includes the GitHub run number and source commit SHA so a tester can identify the exact source used to produce it. Android versionCode and signed release versioning must be managed explicitly before distributing release builds.

## Release boundary

Do not distribute this preview APK as a production build. A later release pipeline must use protected signing credentials, a deliberate versionCode/version policy, release notes, and a verified installation/upgrade test.
