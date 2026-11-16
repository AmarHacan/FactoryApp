# FactoryApp OTA release configuration

## Overview

FactoryApp uses Expo SDK 54 and Expo Update for JavaScript-only Android releases. GitHub Actions validates every OTA release before publishing it to the `production` channel. Native dependency, Android configuration, app config, and SDK changes still require a new APK.

## One-time bootstrap

1. Create or sign in to an Expo account at https://expo.dev.
2. From a local clone of this repository, run `npx eas-cli login` and then `npx eas-cli init` to create/link the Expo project for the existing `factory-app` slug.
3. Copy the Expo project UUID from the Expo dashboard or the generated app config. Do not use the account name or project slug as the ID.
4. Add the GitHub repository variable `EXPO_PROJECT_ID` with that UUID.
5. Generate an Expo access token and add it as the GitHub Actions secret `EXPO_TOKEN`.
6. Confirm the existing Supabase secrets `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` are present. These are required because their values are embedded when the JavaScript bundle is exported; the OTA workflow deliberately refuses to publish if either is absent.
7. Merge the OTA bootstrap PR and install the first OTA-enabled APK from the main-branch Android workflow. Existing APKs without `expo-updates` cannot receive OTA updates.

## GitHub configuration

Repository: Settings → Secrets and variables → Actions.

### Secrets

| Name | Value source | Required |
|---|---|---|
| `EXPO_TOKEN` | Expo dashboard → Account settings → Access tokens. Create a dedicated token for CI. | New |
| `EXPO_PUBLIC_SUPABASE_URL` | Existing Supabase project URL; keep the existing repository secret. | Existing |
| `EXPO_PUBLIC_SUPABASE_ANON_KEY` | Existing Supabase publishable/anon client key; keep the existing repository secret. | Existing |

Create the token in Expo, then paste it directly into GitHub's `EXPO_TOKEN` secret field. Never commit it, put it in app config, or paste it into chat.

### Repository variable

Under the **Variables** tab (not Secrets), add:

| Name | Value |
|---|---|
| `EXPO_PROJECT_ID` | UUID of the Expo project linked to this repository |

The project ID is an identifier, not a credential, so it belongs in Variables.

## Workflow behavior

- `.github/workflows/publish-ota.yml` runs for TypeScript/JavaScript changes under `app/` and `src/`, or by manual dispatch on `main`.
- It checks all required configuration, regenerates the npm lockfile, installs dependencies, checks Expo SDK compatibility, runs lint, typecheck and tests, then publishes an Android update to `production`.
- `.github/workflows/android-preview.yml` skips main-branch APK builds for those JS-only paths. Native/config changes continue to use the standalone APK workflow.
- The APK workflow requires `EXPO_PROJECT_ID` and embeds the OTA update URL and production channel in the native binary.

## Runtime and first OTA-enabled APK

- Expo SDK: 54
- `expo-updates`: `~29.0.20` (SDK 54 bundled version)
- App version: `0.1.2`
- Android versionCode: `81`
- Runtime policy: `appVersion`
- Runtime version for the first OTA-enabled APK: `0.1.2`
- Update channel: `production`
- Platform published: Android

The first OTA-enabled APK is mandatory because the previous APK does not contain the native `expo-updates` client. Install that APK once; subsequent compatible JavaScript and asset changes can arrive OTA.

## What requires a new APK

Create a new native binary and increment app version/versionCode when changing native dependencies, Expo SDK, Android permissions, config plugins, native app configuration, or any other native API/runtime contract. With `appVersion` runtime policy, changing the app version creates a new update runtime. Do not publish native changes as an OTA-only update.

## Rollback

Use the Expo dashboard to republish a previously known-good update to the same production channel/runtime, or publish a corrective OTA update. If the native binary itself is defective, distribute a new APK.

## Security

Only the Expo token is a new secret. The project UUID is a repository variable. Never put the Expo token in `app.json`, `app.config.js`, source code, build artifacts, or logs.


## CI workflow maintenance

The Android workflow now generates the temporary lockfile once in the quality job, uploads it for the duration of that run, and reuses it in the APK job. The APK job no longer regenerates the same lockfile or repeats the autolinking diagnostic already collected by the quality job.

The generated-lockfile artifact is intentionally retained for now: the repository's committed `package-lock.json` predates the current `package.json` dependency set and does not yet contain all current direct dependencies (including `expo-updates`). Removing lockfile generation and switching immediately to the committed lockfile with `npm ci` would make CI fail. Once a synchronized lockfile is committed, a separate cleanup can remove the regeneration and temporary artifact entirely.

The OTA workflow's lockfile handling is unchanged in this PR for the same compatibility reason. This PR reduces duplicate work without weakening reproducibility or silently relying on an out-of-date lockfile.


## Android CI performance architecture

The Android workflow uses two execution modes:

- Pull requests and manual diagnostics run the quality checks and Android autolinking diagnostics, but do not assemble an APK.
- A push to `main` runs quality checks and then continues to Android prebuild, Gradle assembly, checksum generation, and artifact upload in the same job/runner.

This avoids a second runner checkout, Node setup, npm installation, and lockfile artifact transfer for each APK release.

### Gradle caching

The release job uses `gradle/actions/setup-gradle@v6` with `cache-provider: basic`. The Basic provider uses the open-source GitHub Actions cache implementation and caches Gradle distributions, dependencies, and the local build cache. Gradle's task output cache is enabled for release assembly using `--build-cache` and the generated Android `gradle.properties` setting `org.gradle.caching=true`.

Configuration Cache is intentionally not enabled yet. It must first be tested against the exact Gradle wrapper, Android Gradle Plugin, Expo-generated project, and native plugins used by this repository. Enabling it with warning-only behavior is not a production substitute for fixing incompatibilities.

### APK integrity

Each uploaded APK is accompanied by a SHA-256 checksum file. The artifact retention period remains 14 days.

### Lockfile status

The repository's committed `package-lock.json` is currently behind `package.json`. Until a synchronized lockfile is generated, reviewed, and committed, the quality job regenerates a temporary lockfile and installs from it. This happens once per run; the generated lockfile is no longer uploaded and transferred to another job because the APK build now runs in the same job.

### Expected performance characteristics

The workflow removes one checkout, one Node setup, one npm install, and one cross-job artifact transfer from each main-branch APK build. Gradle dependency and build outputs can be reused on subsequent main-branch builds. Actual time savings depend on cache hit rate, dependency changes, and how much of the native build remains invalidated.

### Configuration references

- Gradle GitHub Actions integration: https://docs.gradle.org/current/userguide/github-actions.html
- Gradle Build Cache: https://docs.gradle.org/current/userguide/build_cache.html
- Gradle Configuration Cache adoption: https://docs.gradle.org/current/userguide/configuration_cache_adoption.html


## Android Gradle memory safeguards

A main-branch Android build exposed repeated `java.lang.OutOfMemoryError: Metaspace` errors during the release task graph. The release workflow now configures Gradle with a 3 GiB heap and 1 GiB metaspace, caps Gradle workers at two, and disables parallel project execution. This trades some parallel throughput for a bounded memory footprint on standard GitHub-hosted runners. Gradle's build cache remains enabled. The next main-branch APK build is the required validation of these limits; if it still fails, inspect the full Gradle daemon log before increasing memory further.


## Expo project identity correction

The linked Expo project is `@factoryapp/factoryapp` with project UUID `27de042e-c918-41e6-9839-8fe3b9b117fb`. The app configuration must use the matching slug `factoryapp`; the previous `factory-app` slug caused EAS Update to reject publication even though the project UUID and credentials were valid.

This correction does not change the app display name, Android application ID (`com.factoryapp.mobile`), app version, or Android versionCode.
