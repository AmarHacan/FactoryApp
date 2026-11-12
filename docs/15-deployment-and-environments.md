# 15. Deployment and Environments

## Development

Use a dedicated Supabase development project and local environment variables. Keep `.env.example` limited to variable names and placeholder values. Never commit real credentials.

## Automated Android preview builds

The GitHub Actions workflow at `.github/workflows/android-preview.yml` runs lint, TypeScript checks, Node tests and assembles an installable Android debug APK for pull requests to `main` and pushes to `main`. Artifacts are retained for 14 days. See [Android preview builds](20-android-preview-builds.md).

The preview workflow can build without credentials by using non-functional Supabase placeholders. Configure the repository Actions secrets `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` to enable real development-project authentication in the APK. Never use a service-role key.

A debug APK is not a signed production release. Production distribution requires protected signing credentials, an explicit versionCode/version policy, release notes, and installation/upgrade verification.

## Pilot

Use a separate pilot/staging environment where practical. Test with representative users and realistic workflows, but avoid production-sensitive data unless approved and protected.

## Production

Before factory-wide reliance:
- Select an appropriate Supabase plan and capacity.
- Define uptime and support expectations.
- Configure backups and retention.
- Test restoration and document recovery procedures.
- Monitor database, API, auth and application errors.
- Establish release and rollback procedures.
- Review RLS and privileged functions.
- Define who can deploy and access production data.

## Android delivery

Use the automated debug APK workflow for development testing. Use EAS Build or a controlled native release pipeline for signed production builds. Test installation, authentication, upgrades and permissions on target devices. Keep signing credentials secure.

## Future iOS

Maintain platform-compatible React Native dependencies and validate iOS behavior before starting iOS distribution. Do not let Android-specific assumptions leak into domain logic.

## Free-tier caution

Free resources are appropriate for development and limited pilot experimentation. They do not guarantee production-grade uptime, backup retention, recovery objectives or support. Upgrade before operational dependence when the factory's requirements demand it.


## OTA delivery

See [Over-the-air updates](22-over-the-air-updates.md) for EAS project setup, GitHub secrets, preview/production publication, runtime compatibility, rollback and the rule for when a new APK is required. Existing APKs require one replacement build containing `expo-updates` before OTA delivery can work.
