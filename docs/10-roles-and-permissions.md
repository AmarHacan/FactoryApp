# 10. Roles and Permissions

## Roles named in the supplied guide
- Super Admin
- Boss
- Production Manager
- Operator
- Store Keeper
- QC
- Sales
- Dispatcher
- Accountant

## Authorization model
Use role-based permissions with database-enforced RLS. A user interface may hide unavailable actions for clarity, but database policies and privileged transactional functions must independently enforce authorization.

## Permission matrix to define
For each role, define read/create/update/submit/approve/post/reverse/export permissions per domain and per location where applicable.

Do not infer broad access from role names. Factory management must approve the exact matrix.

## Separation of duties
The guide identifies approval workflows. Confirm whether users may approve their own transactions, which roles can reverse postings, and whether high-risk actions require dual approval.

## Security requirements
- Supabase Auth for identity.
- Profiles linked to authenticated user IDs.
- RLS enabled on every exposed table.
- Least-privilege policies.
- Validate role membership server-side.
- No service-role key in app bundle.
- Test unauthorized direct API access, not just hidden UI controls.
