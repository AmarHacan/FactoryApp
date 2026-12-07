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

## FactoryApp roles (DEC-047, 2026-11-28)

Approved by the product owner for FactoryApp; replaces the generic list above for this app. Roles are **records the admin builds** (Settings → Roles): a name plus views (tabs) and operations (actions) under every process from the access catalog (docs/03 §3a.2). A user has one or more roles plus optional extra access; access = roles + extra. **Admin** is the one locked role (everything, plus Users and Roles) and the only role at the start.

No ready-made job roles (owner, 28 Nov). The owner's staff list (Coil Receiver, Big Slitter, Acid Washing Start, Acid Washing Finish, Cold Rolling, Small Slitting, Pipe manufacturing, CEO, DGM, Manager, Statistics) is a guide for the roles the admin builds. Existing accounts keep full work access as extra access until the admin changes it.

Enforcement: the database is the boundary. Roles and their access are written only by admin functions; every save function calls `private.require_access()` from the first build; per-process read RLS follows in USR-004 (required before go-live). App guards are for the user experience only (FR-USR-016).

Each process card has a Delete operation (FR-DEL-001), off until Admin ticks it per role; deletes run only from the card's Inventory (docs/44).
