# FactoryApp OTA Update and Release Process

## Purpose

FactoryApp uses Expo Application Services (EAS) Update to deliver compatible JavaScript, TypeScript-bundled UI, styling, and asset changes without distributing a new APK for every change.

OTA is not a replacement for an Android binary. Changes to native modules, Expo SDK / React Native versions, Android permissions, native configuration, or other native code require a new APK. Every installed binary must first contain `expo-updates` and the matching EAS project configuration.

## Current architecture

- Expo SDK: 54.
- OTA library: `expo-updates` (SDK-compatible version managed by Expo).
- Runtime policy: `appVersion`.
- Channels: `preview` and `production`.
- The GitHub Actions Android preview APK embeds the `preview` channel explicitly. Production devices need a production-channel APK.
- Publishing: manual GitHub Actions workflow dispatch; no automatic production release on every merge.
- Android APK build remains a separate GitHub Actions workflow.

The app config reads `EXPO_PROJECT_ID` from the build environment. When present, it configures `https://u.expo.dev/<project-id>`, enables Expo Updates and attaches the EAS project ID. It also embeds `expo-channel-name` from `EXPO_UPDATE_CHANNEL` (default `preview`). The GitHub Actions Android preview build sets this to `preview`, so its installed APK receives only preview-channel updates. Without a project ID, OTA is explicitly disabled so CI diagnostics and non-EAS builds remain usable.

## One-time setup

1. Create or select the Expo account/team that will own FactoryApp.
2. From a trusted local checkout, authenticate with EAS CLI and link the project:
   - `npx eas-cli@latest login`
   - `npx eas-cli@latest init`
3. Record the EAS project UUID shown by EAS. Do not invent or commit a placeholder UUID.
4. Create an Expo access token in the Expo account.
5. Add these GitHub repository Actions secrets (Settings → Secrets and variables → Actions):
   - `EXPO_PROJECT_ID`: EAS project UUID.
   - `EXPO_TOKEN`: Expo access token. Treat as a credential; never commit it or print it in logs.
6. Confirm the Expo project slug / owner is the intended FactoryApp project.
7. Create the `preview` channel (and `production` when preparing a production release) with `npx eas-cli@latest channel:create preview` and `npx eas-cli@latest channel:create production`.
8. Build and install a new Android preview APK from main after the project ID and OTA configuration are available. This is mandatory: existing APKs do not contain the native `expo-updates` client and cannot receive EAS OTA updates.

## Release process

### Preview release

1. Merge code to `main` only after PR quality checks pass.
2. GitHub → Actions → Publish EAS Update → Run workflow.
3. Select channel `preview` and enter a meaningful message, e.g. `Preview: improve receiving validation`.
4. Confirm the workflow succeeds and inspect the update in the EAS dashboard.
5. Install a preview-channel APK and verify the change before production.

### Production release

1. Verify the exact commit and feature set in preview.
2. Confirm no native dependency, native config, permission, SDK, or runtime change is included.
3. GitHub → Actions → Publish EAS Update → Run workflow.
4. Select channel `production` and enter a release message.
5. Confirm successful publication in EAS. Devices on the production channel check on app load and download compatible updates. The current GitHub Actions preview APK is pinned to `preview`; do not expect it to receive production-channel updates.
6. The downloaded update is normally applied on the next app restart. Ask users to fully close and reopen FactoryApp if they do not see it immediately.

Production publishing is deliberately manual. A merge to main or a green CI run does not by itself publish an OTA update.

## Native release / new APK required

Create a new APK and distribute it whenever a change includes:
- Adding, removing, or upgrading a native dependency / config plugin.
- Expo SDK, React Native, Android Gradle, or native runtime changes.
- Android manifest permissions, package configuration, or native resources.
- A change that requires a new runtime version.

With the `appVersion` runtime policy, increment `expo.version` whenever the native runtime changes. Increment Android `versionCode` for every newly distributed Android binary. Build and test the new APK before publishing OTA updates targeting that new runtime.

## Compatibility and safety rules

- Never publish a production update before preview validation.
- Never send an update built against a different runtime to production devices.
- Do not use OTA for database schema changes that require coordinated migration unless backward compatibility has been verified.
- Prefer expand/migrate/contract database changes: deploy backward-compatible schema first, then app update, then remove obsolete schema only in a later release.
- Keep the embedded APK bundle functional as a rollback fallback.
- EAS supports republishing a previous update; document the target update ID and rollback reason in the release record.
- OTA cannot guarantee immediate application while the app is open. The default launch check downloads the update and applies it on a subsequent restart.
- Treat secrets and private environment variables as credentials. Only public runtime configuration may be embedded in the app bundle.

## Troubleshooting

- Workflow says credentials missing: verify repository secrets `EXPO_TOKEN` and `EXPO_PROJECT_ID`.
- App reports updates disabled: verify the installed APK was built after OTA setup and has the correct project ID.
- Update not received: confirm the device's channel, runtime version, EAS project, and update platform (Android).
- Update downloaded but not visible: fully close and reopen the app.
- Runtime mismatch: do not force-publish; build and install a new APK with the intended runtime.
- Native change: stop OTA release and use the Android preview APK workflow.

## Acceptance checklist

- [ ] EAS project linked and UUID verified.
- [ ] GitHub secrets configured.
- [ ] `expo-updates` dependency passes SDK compatibility check.
- [ ] New OTA-enabled APK built and installed.
- [ ] Preview-channel update successfully received on device.
- [ ] Production channel update successfully received on device.
- [ ] Native-change decision documented for every release.
- [ ] Rollback procedure exercised at least once before broad rollout.

## Related references

- [Expo Update overview](https://docs.expo.dev/eas-update/)
- [Expo Update setup](https://docs.expo.dev/eas-update/getting-started/)
- [Expo Updates SDK 54 reference](https://docs.expo.dev/versions/v54.0.0/sdk/updates/)
