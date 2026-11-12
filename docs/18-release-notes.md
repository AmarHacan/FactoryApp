# FactoryApp Release Notes

This file records user-visible changes included in named builds/releases. A documentation commit alone is not a product release.

## Unreleased

### OTA update foundation
- Added SDK 54-compatible Expo Updates dependency and EAS runtime configuration.
- Added manually dispatched GitHub Actions workflow for preview and production OTA publication.
- Documented setup, release, native-build boundaries, runtime compatibility, rollback, and troubleshooting.

### Setup still required
- Create/link the FactoryApp EAS project and verify its project UUID.
- Add GitHub Actions secrets `EXPO_PROJECT_ID` and `EXPO_TOKEN`.
- Build and install a new OTA-enabled Android APK before expecting installed devices to receive OTA updates.

### Not yet enabled on existing installations
- Existing APKs predate `expo-updates` and cannot receive EAS OTA updates.
- This PR does not publish a production OTA update.

### Documentation and governance
- Added project documentation governance and source-of-truth rules.
- Added baseline PRD and requirement-ID-based FRD.
- Added decision log and feature traceability register.
- Added release-note discipline.
- Added proposed database schema and read-only Supabase security review.

### Not included
- No database migrations applied.
- No Supabase grants, policies, functions, tables or buckets changed.
- No Android APK released.
- No production workflows marked verified.
