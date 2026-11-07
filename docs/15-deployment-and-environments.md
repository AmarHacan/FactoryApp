# 15. Deployment and Environments

## Development
Use a dedicated Supabase development project and local environment variables. Keep `.env.example` limited to variable names and placeholder values. Never commit real credentials.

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
Use EAS Build to produce Android builds. Test installation, authentication, upgrades and permissions on target devices. Keep signing credentials secure.

## Future iOS
Maintain platform-compatible React Native dependencies and validate iOS behavior before starting iOS distribution. Do not let Android-specific assumptions leak into domain logic.

## Free-tier caution
Free resources are appropriate for development and limited pilot experimentation. They do not guarantee production-grade uptime, backup retention, recovery objectives or support. Upgrade before operational dependence when the factory's requirements demand it.
