# FactoryApp Functional Requirements Specification (FRD)

**Index rule (2026-11-28, owner-approved):** for production stages with a stage doc (25–29 and 35), the full requirement text lives only in that doc; this file lists each ID with a one-line summary and a link. Edit the stage doc, never this summary alone. **Exception:** IDs that no stage doc defines (for example FR-REC-001–012 and the Big Slitting base rules FR-SLT-001–008) keep their full text here.  
**Version:** 0.2 — coil-to-pipe workflow baseline added  
**Status:** Existing baseline requirements remain subject to review; coil-to-pipe workflow and field requirements in this revision are approved as the product-owner baseline. Unresolved operating rules remain open.  
**Requirement statuses:** See decision log and feature traceability; approval of requirements does not mean implementation exists.

## 1. Requirement conventions

Each requirement has a stable ID. Priority:
- **P0:** required for safe core operation.
- **P1:** important initial product capability.
- **P2:** later enhancement or dependent capability.

Verification:
- **DB:** database/constraint/RLS test.
- **API:** integration test through Supabase API/RPC.
- **UI:** Android workflow test.
- **E2E:** end-to-end factory scenario.

A requirement marked Proposed is not permission to invent its detailed behavior.

## 2. Application release identification

| ID | Requirement | Priority | Verification |
|---|---|---:|---|
| FR-APP-001 | Settings shall display the installed application release version and Android build number so users can identify the exact installed release when reporting issues. | P1 | UI |

## 2a. Home (V2)

Design page: `User Flow Design/home/home-flow.html` (outside the repo). Home is the first screen for every user (revised 5 Dec, owner: "Start on Home"; FR-USR-010, FR-PIP-016c).

| ID | Requirement | Priority | Verification |
|---|---|---:|---|
| FR-APP-002 | Home shall list all six processes in route order (1 HR coil receiving, 2 Big slitting, 3 Washing, 4 Cold rolling, 5 Small slitting, 6 Pipe making). Each row shows the number, name, now line and today figures, and every row can be tapped. Home shall show no welcome text, account card or explanatory text under the list. | P1 | UI |
| FR-APP-003 | The now line of each row shall equal the count on that process screen's first tab (plus its in-process tab where one exists): Receiving "{n} coils available"; Big slitting "{n} coils to slit", and "{n} to slit · {k} not finished" with the second part in amber when a legacy in-progress operation exists; Washing "{a} ready · {b} in washing"; Cold rolling "{a} ready · {b} in rolling"; Small slitting "{n} coils to slit"; Pipe making "{a} ready · {b} running". A part with 0 is left out; when everything is 0 the line reads "Nothing waiting", with no dot. | P1 | UI / API |
| FR-APP-004 | The today column shall show the output saved today: Receiving coils and kg received; Big slitting child coils and kg (waste not counted); Washing coils weighed out and their washed kg; Cold rolling coils finished and their kg; Small slitting strips and kg (waste not counted); Pipe making pipes and kg of bundles saved today (rejected pipes not counted). With nothing today it shows "–" over "none yet". Singular forms: "1 coil", "1 strip", "1 pipe". Under today's figure, a muted line "{kg} waste" when the process recorded waste today: Big slitting (waste children), Cold rolling (`rolling_runs.waste_kg`), Small slitting (waste outputs, including tolerance waste), Pipe making (`pipe_run_strips.waste_kg`; each completed process counted once, from `pipe_runs.waste_weight_kg` on its finished day). Nothing when it is 0. Washing and Receiving are unchanged. Waste stays out of the output figures (HOM-002, FR-ANL-017). **Changed by ANL-009 (12 Dec, FR-ANL-031):** "today" is the record's own date, not the save time: Big slitting and Small slitting by their operation date, Washing by the washed time, Pipe making by the bundle day (pipe making waste stays on the process's finished day). | P1 | UI / API |
| FR-APP-005 | Tapping a row shall open that process screen on its first tab. | P1 | UI |
| FR-APP-006 | Withdrawn in V2: each process row shows its own waiting work, so no separate "waiting for the next process" line is shown. | – | – |
| FR-APP-007 | Home shall show "Today, {d MMM}" and "Updated {HH:mm}". Figures refresh when Home opens, on pull-down, and after any save in a process. | P1 | UI |
| FR-APP-008 | If figures can't be loaded, every figure shall show "–" (never 0), the banner "Couldn't load today's figures. Check your connection." with Retry shall appear, and every row shall stay tappable. | P1 | UI |
| FR-APP-009 | The app bar shall show the Forest Steel header logo with no title text; its accessible label is "Forest Steel" (branding, BRD-001). Until BRD-001 ships, the app bar shows the title "Home". | P1 | UI |
| FR-APP-010 | A process whose tables are not yet available (Pipe making until PROP-014) shall show "–" in both columns and still open its screen (or its current placeholder). One failing figure shall not blank the other rows. | P1 | UI |
| FR-APP-011 | Home counts and the process tab counts shall come from the same query functions, so they cannot differ. | P1 | Unit |
| FR-APP-012 | With roles (future), a worker sees only the rows of their assigned processes, keeping route numbers; admins see all six. Until roles exist, everyone sees all six. | P2 | UI |

Data (read-only, no migration): Receiving now = `parent_coils` with `status = 'available'`, not deleted; today = `receiving_drafts` with `entry_date` = today, not deleted (count, sum `weight_kg`). Big slitting now = Available coils tab count; not finished = `big_slitting_operations` with `status = 'in_progress'`; today = `big_slitting_children` with `child_type = 'coil'` and `created_at` today. Washing = Ready to wash and In washing counts; today = `washing_run_coils` with `weighed_at` today (count, sum `weight_after_kg`). Cold rolling = Ready to roll and In rolling counts; today = `rolling_runs` with `status = 'finished'` and `finished_at` today (kg = washed weight). Small slitting = Available coils count; today = `small_slitting_outputs` with `output_type = 'strip'` and `created_at` today. Pipe making = "–" until PROP-014 (then `pipe_bundles` with `created_at` today: sum `pipes_qty`, sum `weight_kg`). "Today" is the phone's local date, converted to a UTC range.

## 3. Authentication and identity

| ID | Requirement | Priority | Verification |
|---|---|---:|---|
| FR-AUTH-001 | Users shall authenticate through Supabase Auth. | P0 | API/UI |
| FR-AUTH-002 | The app shall maintain and restore an authenticated session securely. | P0 | UI |
| FR-AUTH-003 | Each application user shall have a profile linked to the Auth user ID. | P0 | DB/API |
| FR-AUTH-004 | Access shall be restricted to active users and authorized site memberships. | P0 | DB |
| FR-AUTH-005 | Role assignment shall be controlled by a trusted administrative workflow. | P0 | DB/API |

## 3a. Users, roles and access (DEC-047)

The admin builds **roles** (a name plus views and operations under every process; only Admin exists at first) and adds or edits **users** on one screen (first name, last name, username, password, roles, extra access). A user's access = their roles + their extra access. Everyone signs in with username and password. Migration PROP-015; Edge Function `admin-users`. Design pages: User Flow Design/roles/roles-flow.html and users/users-flow.html.

| ID | Requirement | Priority | Verify by |
|---|---|---|---|
| FR-USR-001 | *Changed by USR-010 (13 Dec): the Users row reads "{n} online · {n} active · {n} disabled" (FR-USR-026).* **Settings → Users** ("{n} active") and **Settings → Roles** ("{n} roles") rows, admin only. Other users don't see them, and the database refuses them every user and role action. | P0 | UI / DB |
| FR-USR-002 | *Changed by USR-010 (13 Dec): each row gets a status mark and the line "{status} · {roles}", active first, then away; a filter All · Active · Away · No login with a legend; pull-down refresh (FR-USR-025, 026). The old "{username} · {roles}" line and green/grey dot stay until the migration is applied.* *Changed by USR-009 (12 Dec): deleted users leave the list and the count (FR-USR-022).* **Users list:**<br>- sorted by first name, disabled users last;<br>- each row: initials, full name, "{username} · {roles}", with " + extra" when the user has access beyond the roles ("Extra access only" with no role; "No access" with neither);<br>- dot: green active, grey disabled;<br>- search by name or username;<br>- header "{n} active · {m} disabled";<br>- **Add user** at the bottom. | P0 | UI |
| FR-USR-003 | **Add user** is the user screen in add mode (FR-USR-006):<br>- fields: First name (1–40), Last name (1–40), Username (rules in §1), Password (≥ 8, eye toggle); all required;<br>- then Roles and Access, as in FR-USR-005;<br>- on **Create**, errors show under each field and the typed values and ticks stay.<br>Messages:<br>- "“{username}” is already used. Try another username."<br>- "Use 3–20 lowercase letters, numbers, dot or underscore."<br>- "Use at least 8 characters."<br>- "Enter a first name." / "Enter a last name."<br>- "Give a role or tick at least one view." | P0 | UI / API |
| FR-USR-004 | **After Create:** the toast "{full name} added. Username: {username}" and the same screen stays open in edit mode (FR-USR-006). The user is active. | P0 | UI |
| FR-USR-005 | **Roles and access on the user screen:**<br>- **Roles:** chips with ✕, plus **+ Add role**, which opens the roles list (name and summary, A–Z) for one or more roles.<br>- **Access:** every process listed by name, each with its **Views** and **Operations** tick boxes, exactly like the role screen (FR-ACC-002).<br>- Every view and operation given by a picked role shows **ticked, locked and grey**, with the role's name beside it. It can't be unticked here; the admin removes the role or edits the role.<br>- Any other box can be ticked as **extra access** for this person (normal green tick). An operation needs its view (greyed until the view is on, whether from a role or extra).<br>- Removing a role unlocks its ticks. Ticks the person also had as extra stay; the rest go off.<br>- **Admin** can't be combined with other roles or extra access: picking it clears them after the dialog "Admin can do everything. Other roles and extra access are removed."<br>- Save → toast "Saved."<br>- A user with no access sees "No access yet. Ask your admin." after sign-in. | P0 | UI / DB |
| FR-USR-006 | *Changed by USR-010 (13 Dec): an existing user's screen opens with a read-only Activity card (FR-USR-027).* **One user screen for add and edit** (owner 28 Nov):<br>- the same layout in both modes: names, username, roles, access;<br>- in add mode: Password field and **Create user**;<br>- in edit mode: the username is read-only; **Reset password** replaces the Password field; **Disable user** / **Enable user** sits at the end, apart from Save; "Added {d MMM} by {name}". | P0 | UI |
| FR-USR-007 | **Reset password:** dialog "New password for {first name}" with one password field (≥ 8).<br>- **Set password** signs the person out everywhere.<br>- Toast "Password changed. Give it to {first name}." | P0 | API |
| FR-USR-008 | *Changed by USR-009 (12 Dec): Disable is for someone who may come back; Delete (FR-USR-020) for someone who left for good. "No delete of users" is replaced.* **Disable:** dialog "Disable {full name}?" with "They are signed out and can't sign in. Everything they saved stays, with their name. You can enable them again later."<br>- Disabling blocks sign-in, ends sessions and makes every save refuse them.<br>- **Enable** reverses it. | P0 | API / DB |
| FR-USR-009 | *Changed by USR-009 (12 Dec): the same rules cover Delete (FR-USR-023).* **Safety:** refuses with "There must be at least one admin." when the last active Admin-role user would lose the role or be disabled; "You can't disable yourself."; "You can't remove your own Admin role." | P0 | DB |
| FR-USR-010 | **Sign in:** Username and Password fields, then **Sign in**.<br>- A username maps to the internal sign-in email; text with "@" is used as an email (existing accounts).<br>- Errors: "Wrong username or password.", "This account is disabled. Ask your admin."<br>- After sign-in: Home, for every user (revised 5 Dec, owner: "Start on Home"; was: My machines when the only process is Pipe making with Load strip). | P0 | UI / API |
| FR-USR-011 | *Changed by USR-009 (12 Dec): a delete is logged with its reason (FR-USR-023).* **Audit:** every user create, name change, role change, password reset, disable and enable is logged: who, when, old → new. Role changes are logged too (FR-ACC-006). Passwords are never logged. | P1 | DB |
| FR-USR-012 | **Pipe making rights from roles:** the Pipe making functions check catalog operations, not lists:<br>- Load strip, Add bundle, End & complete: operator actions (also machine assignment, FR-PIP-018);<br>- Correct bundle, Set mold & gauge, Assign operators: the former DGM rights;<br>- Add / edit machines, Add / edit molds, Add / edit gauges: the former admin right.<br>`my_pipe_access()` derives the view from the keys:<br>- edit setup → admin view;<br>- set setup or assign → DGM view;<br>- Load strip with a machine → operator;<br>- any Pipe making section → viewer.<br>Operator candidates for a machine: active users with Load strip. | P0 | DB |
| FR-USR-013 | **One access module:** the app loads `my_access()` once after sign-in (one cached query, cleared on user change) into `useAccess()` / `useCan(key)`.<br>- Screens, tabs, buttons and Settings rows show or hide only through it.<br>- No screen is copied per role and no screen checks role names.<br>- Admin-only screens (Users, Roles) are guarded by `<RequireAdmin>`.<br>- A user without access sees "You don't have access to this screen." | P0 | Unit / UI |
| FR-USR-014 | **Access catalog:** one list of sections and operations per process (`../roles/roles-frd.md` §2). The role screen, `useAccess()` and the database all read it.<br>- A new tab or operation gets a catalog entry in the same change, off in every role except Admin.<br>- Keys are never deleted; a removed key is made inactive. | P0 | DB / Unit |
| FR-USR-015 | **Catalog kept automatically** (developer design):<br>1. The code registry `src/features/access/catalog.ts` is the one source; `AccessKey` is a const union generated from it.<br>2. **Sections:** process tabs come from the shared `CountBar` (src/features/slitting/ui.tsx), with a `process` prop and a required `accessKey` per item, filtered by `useAccess()`.<br>3. **Operations:**<br>&nbsp;&nbsp;- Operation screens (slitting-record, washing-start, washing-weigh, rolling-start, rolling-finish, small-slitting-record) guard themselves with `<RequireAccess op>`, which also covers deep links.<br>&nbsp;&nbsp;- List rows use `useCan(op)`.<br>&nbsp;&nbsp;- `<Operation>` is only for in-screen buttons (Receive coil, Record more).<br>&nbsp;&nbsp;- Pipe making uses `useCan` on the machine screen.<br>4. **CI:**<br>&nbsp;&nbsp;- typecheck fails on a missing or misspelled key;<br>&nbsp;&nbsp;- a route-inventory test fails if an `app/(app)/*.tsx` is neither a registered operation nor allowlisted, or if an operation screen lacks `<RequireAccess>`.<br>5. **Database:**<br>&nbsp;&nbsp;- `npm run access:sql` writes a **new** migration only when the registry changes (upserts; removed keys set inactive), plus the snapshot `supabase/tests/access_catalog.expected.sql`;<br>&nbsp;&nbsp;- a unit test checks registry = snapshot, and pgTAP checks DB = snapshot.<br>6. Every save function calls `private.require_access('<operation key>')`. pgTAP checks that every active operation key is checked by at least one function. | P0 | Unit / DB / CI |
| FR-USR-016 | *Changed by USR-011 (13 Dec): while an Admin views the app as another user, every write is refused with VIW01 (FR-USR-031).* **Security boundary.** App guards are for the user experience only. The database is the protection:<br>- roles, role access and user extra access are written only by the admin functions;<br>- every save function calls `private.require_access()` from this first build;<br>- reads become per-process in USR-004 (RLS), required before go-live; *built in USR-004 (FR-ACS-001 to 008, DEC-070)*.<br>Existing accounts keep full work access as extra access until the admin changes it (back-fill), so nothing breaks on the day this ships. | P0 | DB |
| FR-USR-017 | **Access edge cases** (PM):<br>(a) Detail screens reached from lists (big-slitting-operation, small-slitting-operation) open with **any section** of that process.<br>(b) Receiving audit history belongs to the History section.<br>(c) **Home** shows a process row when the user has any section of it (FR-APP-012). Settings rows follow access: Users and Roles for an admin; **Molds**, **Gauges** and **Manage machines** each when the user has that process's list view (`molds.list`, `gauges.list`, `machines.list`; owner 28 and 30 Nov, Pipe making decisions 63–67).<br>(d) **Tab fallback:** open the usual first tab if allowed, else the first allowed tab; with none, "You don't have access to this screen."<br>(e) **Loading:** tabs render only after access is loaded (no flash). | P0 | UI / Unit |
| FR-USR-018 | **Withdrawn** (28 Nov): job presets, then starting roles, were replaced by roles the admin builds plus per-user extra access (decision 11). | – | – |
| FR-USR-020 | *Changed by USR-011 (13 Dec): an eye icon beside the bin opens View as (FR-USR-029).* **Delete user at the top** (USR-009; owner 12 Dec: "DELETE USER OPTION", "do the same for user delete bin"; users-flow step 12; numbered FR-USR-016 in users-frd). A red bin at the top right of the user screen's app bar (label "Delete user"), Admin only. Hidden on your own user, on the last active Admin, and in add mode. Opens FR-USR-021. | P1 | UI |
| FR-USR-021 | **Confirm** (step 13; users-frd FR-USR-017). "Delete {full name}?" / "They are signed out, can't sign in, and leave the Users list and every picker. Everything they saved stays, with their name. The username "{username}" can't be used again. This can't be undone." A reason is required; Delete stays off until it is typed. Back on Users: "{name} deleted." | P1 | UI |
| FR-USR-022 | **What delete does** (U2–U4; users-frd FR-USR-018). A soft delete: `app_users.is_deleted`, `deleted_at`, `deleted_by`, `delete_reason`; the user is made inactive, sessions end and admin-users bans the login (as Disable). Left out of the Users list and count (RLS), role screens and counts (their roles and extra access are removed; the audit keeps them) and the operator pickers; machine assignments end. Past records keep their name. The username stays reserved (the row and login are kept), so a new user with it is "already used". A deleted user can't be changed, enabled or restored. | P1 | DB / API |
| FR-USR-023 | **Safety and audit** (U5–U6; users-frd FR-USR-019). The database refuses deleting yourself ("You can't delete yourself.") and the last active Admin ("There must be at least one admin."), and a missing reason. Each delete is logged in the users audit with who, when, the reason and what the user had (roles, extra access, machines). | P1 | DB |
| FR-USR-024 | **Presence signal** (USR-010; owner 13 Dec: "USER ONLINE STATUS AND LAST ACTIVITY"; users-flow O2, O3; users-frd FR-USR-024). While signed in, the app sends a heartbeat when it opens, when it comes back to the front, and every 2 minutes while in front; nothing in the background. It stores the time, the screen (route key plus a record name, e.g. "pipe-machine › M2", never field contents) and the platform, one row per user (`app_user_presence`), no history, through `save_presence` (own row only; a disabled user writes nothing; the same screen within 30 seconds writes nothing). Offline or before the apply it fails silently. | P1 | DB + UI |
| FR-USR-025 | *Fixed 13 Dec (P1, owner screenshot): last active is the latest of the heartbeat, the sign-in and the last saved record, so people who haven't opened the new app aren't "Never signed in"; "Never" only with no sign-in and no heartbeat (`private.user_last_active`).* **Status marks** (owner 12 Dec design comments; users-frd FR-USR-025). On server time: green dot = active now (a heartbeat in the last 5 minutes); yellow dot = away (earlier in the factory day, Asia/Karachi from midnight); dark cross = no sign-in today (before today, never, or disabled). Time text: today "09:42", yesterday "Yesterday 17:05", older "12 Dec", none "Never signed in", disabled "Disabled {date}" (the day from the users audit). | P1 | DB + UI |
| FR-USR-026 | **Users list and Settings row** (users-flow steps 15–16; users-frd FR-USR-026). Row line: "Online · {roles}", "Last active 09:42 · {roles}", "Yesterday 17:05 · {roles}", "Never signed in · {roles}", "Disabled 2 Dec · {roles}" (owner 12 Dec: "keep the role name here for all"). Filter All · Active · Away · No login with counts, and a legend. Sort: active, away, the rest by first name, disabled last. Refreshes on open and on pull-down. Settings Users row: "{n} online · {n} active · {n} disabled". | P1 | UI |
| FR-USR-027 | *Changed by USR-011 (13 Dec): adds "Last viewed as: {admin} · {time}" (FR-USR-034).* **Activity card** (users-flow step 17; users-frd FR-USR-027). On an existing user's screen, read only: status, the screen while active, last active, last sign-in and platform, and last saved: the latest record the user saved in any process (received coil, washed coil, slitting, rolled coil, small slitting, bundle, order, dispatch; deleted records left out) with its code and time; tapping opens it. One function: `user_activity`. | P1 | DB + UI |
| FR-USR-028 | **Privacy and scope** (O1, O6; users-frd FR-USR-028). Only Admin can read presence (`user_presence`, `user_activity`; lead and PM 13 Dec: not the Users list view, which keeps the old list line and Settings count); the table is closed to direct reads. No screen history, no location, no alerts. | P1 | DB |
| FR-USR-029 | **View as: entry** (USR-011; owner 13 Dec: "just for user login as as readonly and option to exit view"; full text in `User Flow Design/view-as-user/view-as-user-frd.md`). An eye icon beside the bin on the user screen, for Admin only and only for an active user who is not you; a confirm sheet "View the app as {name}?". | P1 |
| FR-USR-030 | **View session** (USR-011). `start_view_as(user)` (Admin only, active, not self) logs a session (30 minutes, server time) and returns the user's access; `end_view_as()` closes it; one per Admin. The Admin keeps their own sign-in; the user's access overlays the Admin's and only narrows. | P1 |
| FR-USR-031 | **Read only** (USR-011). While a view is on, the database refuses every write from that Admin with VIW01 (VIEW01 in the FRD): a guard on every public table, the access checks, storage and the admin-users function. The heartbeat stays the Admin's, labelled "Viewing as {name}". | P1 |
| FR-USR-032 | **App in View as** (USR-011). Every screen, tab and button uses the viewed user's access; no write is sent ("Read only. You are viewing as {first name}, so nothing is saved."); per-person lists (My machines, process flags) read as the viewed user; notifications and language stay the Admin's. | P1 |
| FR-USR-033 | **Banner and Exit** (USR-011). A dark amber bar with Exit and an amber frame on every screen. The view ends on Exit, after 30 minutes, at the next app start, or on sign-out; Exit always works. | P1 |
| FR-USR-034 | **Log and tests** (USR-011). Every view is logged (admin, user, start, end; no delete, closed once); the Activity card shows the last one. | P1 |
| FR-ACS-001 | **Own records** (USR-004, owner 8 Dec "approve access locks", DEC-070). A user reads a process's records only with at least one tick in that process (any view or operation). Admins read everything. Processes: Receiving, Big slitting, Washing, Cold rolling, Small slitting, Pipe making; the shared `parent_coils` and `coil_movements` rows follow their stage. Read map: design panel ACC-READ-MAP (`User Flow Design/access/access-flow.html`). | P0 | DB |
| FR-ACS-002 | **Waiting items from the step before (A1).** Each process also reads the items waiting for it: Big slitting ← received coils still Available; Washing ← slit coils not washed; Cold rolling ← washed coils not rolled; Small slitting ← rolled coils not small slit; Pipe making ← strips available. Rows only, with what its lists show (ID, size, kg, the parent coil's code and size); not the step before's history or waste. | P0 | DB |
| FR-ACS-003 | **History locked (A4).** With any tick a process reads its current records; its past records need the History tick, or Inventory where that is the list: Receiving `receiving.history` (posted coils no longer Available, audit); Big slitting `big_slitting.history` (finished operations whose coils moved on); Washing `washing.inventory` (coils already rolled); Cold rolling `cold_rolling.inventory` (coils already small slit); Small slitting `small_slitting.history` (operations with no strip left). Pipe making has no History tab: any Pipe making tick reads it all. Detail screens follow FR-USR-017(a). | P0 | DB |
| FR-ACS-004 | **Coil journey (A2).** For steps outside the user's processes, a journey shows the step name and date only; full detail needs that process's History tick or Admin. No journey screen exists today, so the row rules of FR-ACS-001 to 003 cover it. | P1 | DB |
| FR-ACS-005 | **Settings lists.** Molds, gauges and machines are readable with `molds.list` / `gauges.list` / `machines.list` or any Pipe making tick; machines and their operators also with `operators.assign` and `opening_stock.list` (the opening stock machine picker); molds and gauges (the pipe sizes) also with any Sales or Dispatch key. | P0 | DB |
| FR-ACS-006 | **Analytics (A3).** `analytics.view` keeps factory-wide totals and the export through the analytics server functions (`analytics_range_totals`, `analytics_daily_report`), and reads only the current stock rows its Stock report lists (coils waiting at each stage, available and loaded strips, machines, bundles with pipes left); never history, waste, done records or people's names (DEC-070 note). Home card figures come only for the user's processes. | P0 | DB / UI |
| FR-ACS-007 | **Access changed (A5).** The lock is immediate in the database. When a read or save is refused for access (42501) or a process tick is gone on the next load, the app reloads `my_access()` and shows "Your access changed." / "You no longer have access to {process}. Ask your admin if this is wrong." with **Back to Home**, instead of the connection error. Unsaved input is kept; no forced sign-out. | P0 | UI |
| FR-ACS-008 | **Disabled account.** All reads are refused; the app signs out with the existing "This account is disabled. Ask your admin." | P0 | DB / UI |

### 3a.1 Roles

| ID | Requirement | Priority | Verify by |
|---|---|---|---|
| FR-ACC-001 | **Roles list** (Settings → Roles): Admin, and read-only for anyone with **Roles list**; adding and editing stay Admin only (FR-ACC-009):<br>- **Admin** first and locked;<br>- every other role A–Z, each row: name, a one-line summary (process names, "Views all" when it has every view and no operation, plus "setup" for Pipe making setup, plus the admin features it has, FR-ACC-011), "{n} users";<br>- with no other roles yet, the empty state reads "No other roles yet. Add one for each kind of job, e.g. “Coil receiver”.";<br>- search by name;<br>- **Add role** at the bottom. | P0 | UI |
| FR-ACC-002 | **Add / edit role:**<br>- **Name:** 1–30 characters, unique ignoring case.<br>- **Every process is listed by name** (Receiving, Big slitting, Washing, Cold rolling, Small slitting, Pipe making, Molds, Gauges, Manage machines), always open, each with its **Views** and **Operations** tick boxes from the catalog (§2), ticked one by one (owner 28 Nov). Nothing is ticked on a new role.<br>- An operation needs its view (greyed until the view is ticked). At least one view is required.<br>- Messages: "“{name}” is already a role.", "Enter a role name.", "Tick at least one view."<br>- Save → toast "Saved. {n} users have this role." Users get the change at their next app start or pull-to-refresh. | P0 | UI / DB |
| FR-ACC-003 | *Changed by FR-ACC-012 (12 Dec): Delete role is a bin in the app bar; the dialog and rules are unchanged.* **Delete role:**<br>- only when no user has it: dialog "Delete “{name}”?" / "No user has this role. This can't be undone.";<br>- with users, the button is disabled with "{n} users have this role. Change their roles first.";<br>- **Admin** can't be edited, renamed or deleted. | P0 | UI / DB |
| FR-ACC-004 | **Starting roles:** only **Admin** (locked: everything; adding and changing users and roles is Admin only, while anyone with Users list or Roles list views them read-only, FR-ACC-009). No ready-made job roles (owner 28 Nov, decision 11); the admin builds them. | P0 | DB |
| FR-ACC-005 | **A user's access** = the union of the keys of their roles **plus** their extra keys. An Admin-role user has every active key. `my_access()` returns `is_admin`, `roles` (names), `extra_keys` and `access_keys` (the union). | P0 | DB / Unit |
| FR-ACC-006 | **Audit:** role create, rename, access change and delete are logged (who, when, old → new keys). | P1 | DB |
| FR-ACC-007 | **Admin features group** on Add / edit role (and the user's extra access), after the processes, using the same cards and tick boxes. Cards: **Users** (view: Users list), **Roles** (view: Roles list), **Opening stock** (view: Opening stock; operation: Enter opening stock), **Slitting planner** (view: Slitting planner). An operation needs its view, as today. Nothing is ticked on existing or new roles. | P1 | UI |
| FR-ACC-008 | **Pipe making › All machines** view: with it, My machines lists every active machine, as Admin sees it today (replaces the `isAdmin` check in `useMyMachines`). | P1 | UI / DB |
| FR-ACC-009 | **Admin stays locked:** add, edit, disable, enable and reset password for users, and add, edit and delete roles, stay Admin only. They are not tick boxes. A person with Users list or Roles list sees the list and opens a row read-only: no Add, Save, Disable, Reset password or Delete. | P1 | UI / DB |
| FR-ACC-010 | **Settings Admin group** shows to anyone with at least one admin-feature view, with only the rows they have (Users, Roles, Opening stock, Slitting planner). The screens use the keys instead of "is Admin" (`RequireAdmin` becomes a key check per screen). | P1 | UI |
| FR-ACC-011 | **Database:** catalog rows for `pipe_making.all_machines`, `users.list`, `roles.list`, `opening_stock.list`, `opening_stock.enter`, `slitting_planner.use`; the list/read functions accept the view key or Admin; Opening stock save, update and delete (`open_stock_update`, `open_stock_delete`) accept `opening_stock.enter` or Admin (lead 6 Dec, #102: the screen already offers fixing and deleting entries); user and role save functions stay Admin only. Roles list summary names the admin features (e.g. "Views all · Users, Roles, Opening stock, Planner"). | P1 | DB / pgTAP |
| FR-ACC-012 | **Delete role at the top** (owner 12 Dec: "IN ROLE MOVE THE DELETE BUTTON AT THE TOP"; roles-flow step 5; numbered FR-ACC-010 in roles-frd). On an existing role, Delete role is a bin at the top right of the app bar (label "Delete role") opening the same dialog. While users have the role it is grey and tapping it shows "{n} users have this role. Change their roles first." No bin on Admin (it can't be opened) or in add mode. | P2 | UI |

### 3a.2 Access catalog (first version)

The starting content of the code registry (FR-USR-015). After build, the registry in the code is the source; this table is only the first version. The role and user screens list every item with an empty tick box.

| Process | Views (sections) | Operations (view needed) |
|---|---|---|
| Receiving | Available, History | Receive coil (Available) |
| Big slitting | Available coils, Inventory, History | Slit coil (Available coils) |
| Washing | Ready to wash, In washing, Inventory | Start washing (Ready to wash), Weigh out (In washing) |
| Cold rolling | Ready to roll, In rolling, Inventory | Start rolling (Ready to roll), Finish rolling (In rolling) |
| Small slitting | Available coils, Inventory, History | Slit coil (Available coils) |
| Pipe making | My machines, On machine, Inventory | Load strip, Add bundle, End & complete (My machines); Correct bundle (Inventory) |
| Molds | Molds list | Add / edit molds |
| Gauges | Gauges list | Add / edit gauges |
| Manage machines | Machines list | Add / edit machines, Set mold & gauge, Assign operators |

## 3. Master data

| ID | Requirement | Priority | Verification |
|---|---|---:|---|
| FR-MD-001 | Authorized users shall maintain material/product records. | P1 | API/UI |
| FR-MD-002 | Authorized users shall maintain grade records. | P1 | API/UI |
| FR-MD-003 | Authorized users shall maintain supplier and customer records. | P1 | API/UI |
| FR-MD-004 | Authorized users shall maintain stock locations. | P1 | API/UI |
| FR-MD-005 | Master records referenced by posted transactions shall not be hard-deleted. | P0 | DB |

## 4. Receiving

| ID | Requirement | Priority | Verification |
|---|---|---:|---|
| FR-REC-001 | Authorized users shall create a receipt with supplier, date and source reference. | P1 | UI/API |
| FR-REC-002 | Receipt lines shall identify material, grade, received quantity/weight and applicable batch/coil details. | P1 | DB/UI |
| FR-REC-003 | A posted receipt shall create stock ledger movements atomically. | P0 | DB/E2E |
| FR-REC-004 | Receipt posting shall be idempotent and safe to retry. | P0 | DB |
| FR-REC-005 | Receipt and source-batch history shall be auditable. | P0 | DB/API |
| FR-REC-006 | A received coil shall have a unique coil/material identifier, required thickness, width, weight and entry date. | P0 | DB/UI |
| FR-REC-007 | Source, bilty/delivery number and coil certification reference shall be optional receiving fields. | P1 | UI/API |
| FR-REC-008 | Receiving shall preserve original coil measurements and associate the coil with its receipt/source record. | P0 | DB/E2E |
| FR-REC-009 | The shared receiving register shall display coil entries in a tabular/grid layout with serial number, thickness, width, weight and entry date; default ordering shall be newest entry date first, with a deterministic secondary order for ties. | P1 | UI/API |
| FR-REC-010 | **Replaced by FR-REC-025–031 (REC-001, DEC-072, 9 Dec 2026): a user with the Receiving Edit key edits a coil with a reason.** A coil entry shall not be directly edited by its owner or another ordinary user. A correction must be submitted as a support ticket/request linked to the coil entry; direct self-service editing is not an allowed workflow. | P0 | DB/API/UI |
| FR-REC-011 | A coil entry owner shall not be able to delete the entry. Deletion/archive permissions and any exceptional removal workflow require a separately approved policy; do not infer owner deletion rights. | P0 | DB/API/UI |
| FR-REC-012 | Authenticated users shall be able to submit a support correction request for a shared coil entry, with a required explanation and requester attribution. | P1 | DB/API/UI (UI deferred in current preview) |

### 4.1 Receiving redesign (2026-11-20)

| ID | Summary (full requirement in the linked doc) |
|---|---|
| [FR-REC-013](25-raw-coil-receiving-redesign.md) | Saving a received coil shall finish receiving and make the coil available for Big Slitting in the same action |
| [FR-REC-014](25-raw-coil-receiving-redesign.md) | Before a coil is saved, the app shall show a summary of every entered value, warn that the entry can't be … |
| [FR-REC-015](25-raw-coil-receiving-redesign.md) | Coil ID shall be a single text field, empty by default |
| [FR-REC-016](25-raw-coil-receiving-redesign.md) | Two tabs with counts: Available (default) lists only coils whose parent coil status is `available`, each with … |
| [FR-REC-017](25-raw-coil-receiving-redesign.md) | The four-way count bar is replaced by the two tabs |
| [FR-REC-018](25-raw-coil-receiving-redesign.md) | Mistakes shall be shown under the field as the operator types or leaves the field |
| [FR-REC-019](25-raw-coil-receiving-redesign.md) | Coil weight shall also be displayed in tonnes (kg ÷ 1000, 3 decimals) while typing and on the review screen |
| [FR-REC-020](25-raw-coil-receiving-redesign.md) | The received date is one line: "Received Today, 23 Nov · 10:42 · Change" |
| [FR-REC-021](25-raw-coil-receiving-redesign.md) | Tapping a register row shall open a read-only history: who saved the coil and when, and when it was received … |
| [FR-REC-022](25-raw-coil-receiving-redesign.md) | Save shall be protected against double taps and retries with one idempotency key per attempt, so only one … |
| [FR-REC-023](25-raw-coil-receiving-redesign.md) | Check before saving: top row Save & add next (primary) and Back to edit; below, full width, Save & close |
| [FR-REC-024](25-raw-coil-receiving-redesign.md) | A receiving operator sees only Available: no tab bar and no History; a line "{n} coils available · Newest … |
| [FR-REC-025](25-raw-coil-receiving-redesign.md) | Edit key |
| [FR-REC-026](25-raw-coil-receiving-redesign.md) | Coil screen (REC-COIL) |
| [FR-REC-027](25-raw-coil-receiving-redesign.md) | Edit form (REC-EDIT) |
| [FR-REC-028](25-raw-coil-receiving-redesign.md) | Check and save (REC-EDIT-CHECK) |
| [FR-REC-029](25-raw-coil-receiving-redesign.md) | Database |
| [FR-REC-030](25-raw-coil-receiving-redesign.md) | History (REC-COIL-HISTORY, REC-ACTIVITY) |
| [FR-REC-031](25-raw-coil-receiving-redesign.md) | Language and tests |

Full screens, messages, data mapping and acceptance criteria: [25-raw-coil-receiving-redesign.md](25-raw-coil-receiving-redesign.md).

## 5. Inventory and stock ledger

| ID | Requirement | Priority | Verification |
|---|---|---:|---|
| FR-INV-001 | The system shall maintain an authoritative append-only stock movement ledger. | P0 | DB |
| FR-INV-002 | Stock shall be traceable by site, location, batch and inventory state as approved. | P0 | DB/API |
| FR-INV-003 | The system shall display current stock balances derived from posted movements. | P0 | API/UI |
| FR-INV-004 | Stock quantities shall use KG as the base weight unit and display tonnes by conversion. | P0 | DB/UI |
| FR-INV-005 | The database shall prevent negative available stock. | P0 | DB |
| FR-INV-006 | Concurrent postings shall serialize or lock affected stock so balances remain correct. | P0 | DB |
| FR-INV-007 | Duplicate posting requests shall not create duplicate movements. | P0 | DB/API |
| FR-INV-008 | Posted movements shall not be edited/deleted; corrections shall use authorized reversals. | P0 | DB |
| FR-INV-009 | Stock balances shall reconcile to the ledger and be rebuildable. | P0 | DB |

## 6. Production

| ID | Requirement | Priority | Verification |
|---|---|---:|---|
| FR-PROD-001 | Authorized users shall create and track production orders. | P1 | API/UI |
| FR-PROD-002 | Authorized users shall record process runs for configured process stages. | P1 | API/UI |
| FR-PROD-003 | A process run shall record input batches and input KG. | P0 | DB/UI |
| FR-PROD-004 | A process run shall record output batches and output KG. | P0 | DB/UI |
| FR-PROD-005 | Production posting shall atomically consume inputs, create outputs and post stock movements. | P0 | DB |
| FR-PROD-006 | Production posting shall create genealogy links in the same transaction. | P0 | DB |
| FR-PROD-007 | Production records shall identify responsible users and timestamps. | P1 | DB/API |
| FR-PROD-008 | Process loss/variance shall be recorded using approved stage-specific rules. | P0 | DB/UI |
| FR-PROD-009 | The baseline coil-to-pipe route shall support receiving, big slitting, acid pickling/washing, cold rolling, small slitting and pipe making as distinct recorded stages. | P0 | DB/API/UI/E2E |
| FR-PROD-010 | Big slitting shall support one input coil producing one or more uniquely identified child coils, with parent and root genealogy. | P0 | DB/API/UI |
| FR-PROD-011 | Washing records shall include a completion flag/status, post-wash weight and washing time. | P1 | DB/UI |
| FR-PROD-012 | Cold rolling records shall preserve input thickness, required target thickness, actual achieved thickness and rolling time. **Cold rolling V2 (DEC-040, 2026-11-26): no target thickness is asked or stored; see FR-ROL-004.** | P0 | DB/UI |
| FR-PROD-013 | Small slitting shall record input width, target/actual strip width, output strip identities and remaining width. | P0 | DB/UI |
| FR-PROD-014 | Pipe-making runs shall identify their input strip material and link produced pipe output to the strip genealogy. | P0 | DB/API/E2E |
| FR-PROD-015 | Each process run shall preserve its input and output dimensions/weights as separate historical measurements. | P0 | DB |
| FR-PROD-016 | Production records shall capture process start/end time or the stage-specific duration required by the approved workflow. | P1 | DB/UI |

### 6.1 Big Slitting (V1 2026-11-20, V2 2026-11-23)

**Base rules (FR-SLT-001–008).** These were cited in older traceability rows but never written down. They describe rules the database already enforces (`20261114024840`, `20261123170000`); defining them here is documentation only.

| ID | Requirement | Priority | Verify by |
|---|---|---|---|
| FR-SLT-001 | A parent coil has at most one Big Slitting operation; later records are appended to it. | P0 | DB |
| FR-SLT-002 | Only a parent coil with status `available` or `reserved` (operation in progress) can receive records. | P0 | DB |
| FR-SLT-003 | Parent coil ID, thickness, width and original weight are immutable after receiving. | P0 | DB |
| FR-SLT-004 | Each record is a child coil or a waste record with width > 0 and weight > 0, in mm and kg as NUMERIC. | P0 | DB |
| FR-SLT-005 | Child coil IDs are unique, ignoring case, across receiving entries, parent coils and child coils. | P0 | DB |
| FR-SLT-006 | ~~The total child and waste weight can never exceed the parent's original weight;~~ **Changed by SLT-003 (2026-12-11, DEC-073):** the total may be over or under the parent's original weight ([FR-SLT-032](26-big-slitting-redesign.md)). Remaining weight and the difference are derived, never stored. | P0 | DB |
| FR-SLT-007 | Saving records locks the parent, is one transaction, and is idempotent per request key. The parent becomes `reserved` while weight remains and `consumed` when the operation completes. | P0 | DB |
| FR-SLT-008 | Saved child records are immutable and cannot be deleted; every save adds coil movement ledger rows. | P0 | DB |

**Screens and behaviour (V2).** Full detail: [26-big-slitting-redesign.md](26-big-slitting-redesign.md).

| ID | Summary (full requirement in the linked doc) |
|---|---|
| [FR-SLT-009](26-big-slitting-redesign.md) | The Big Slitting screen shall have three tabs with counts: Available coils (default), Inventory and History |
| [FR-SLT-010](26-big-slitting-redesign.md) | Available coils shall list, first, parents left unfinished before the bookkeeping rule ("Not finished · kg … |
| [FR-SLT-011](26-big-slitting-redesign.md) | Records are entered one line each: type (Coil / Waste), child ID, width (mm, above 0), measured weight (kg, … |
| [FR-SLT-012](26-big-slitting-redesign.md) | A new child coil line suggests `{parent}-{letter}`, continuing after the highest letter already used (CCC-A … … |
| [FR-SLT-013](26-big-slitting-redesign.md) | A new waste line suggests `{parent}-W{n}` (CCC-W1 …), sent as `child_code` |
| [FR-SLT-014](26-big-slitting-redesign.md) | A balance panel shows, live and including records already saved, weight used of the parent weight with kg left |
| [FR-SLT-015](26-big-slitting-redesign.md) | An operation completes when the weight left (parent original weight − all child coil and waste weights) is 0 … |
| [FR-SLT-016](26-big-slitting-redesign.md) | Every accepted save completes the operation (FR-SLT-030) and sets the parent to `consumed` in the same … |
| [FR-SLT-017](26-big-slitting-redesign.md) | Check before saving shows: the warning; a parent card (ID, date, reference, size, weight); the records; "This … |
| [FR-SLT-018](26-big-slitting-redesign.md) | Save is disabled until every line is valid and the save finishes the coil; its label names the first problem … |
| [FR-SLT-019](26-big-slitting-redesign.md) | The operation screen shows the parent (size, weight, start date, reference), the weight bar and the ledger … |
| [FR-SLT-020](26-big-slitting-redesign.md) | Operation date (default today), reference and remarks are collected only with the first records, folded under … |
| [FR-SLT-021](26-big-slitting-redesign.md) | Save sends one idempotency key per attempt; a double tap or retry doesn't duplicate records |
| [FR-SLT-022](26-big-slitting-redesign.md) | Withdrawn |
| [FR-SLT-023](26-big-slitting-redesign.md) | Child widths are not checked against the parent width; their total may be more than the parent width |
| [FR-SLT-024](26-big-slitting-redesign.md) | History lists every operation, newest first, grouped with its slit coils, always open |
| [FR-SLT-025](26-big-slitting-redesign.md) | When a save completes within the tolerance with weight still left, the database adds one waste record in the … |
| [FR-SLT-026](26-big-slitting-redesign.md) | The tolerance is an admin setting (percent of the parent weight, default 1%) |
| [FR-SLT-027](26-big-slitting-redesign.md) | Complete within tolerance |
| [FR-SLT-028](26-big-slitting-redesign.md) | Waste IDs are unique like coil IDs: ignoring case, across receiving entries, parent coils, child coils and … |
| [FR-SLT-030](26-big-slitting-redesign.md) | Bookkeeping only |
| [FR-SLT-029](26-big-slitting-redesign.md) | A completed operation can never be reopened or undone |
| [FR-SLT-031](26-big-slitting-redesign.md) | Inventory lists slit child coils that aren't acid washed yet: `child_type = 'coil'`, status `available`, and … |
| [FR-SLT-032](26-big-slitting-redesign.md) | Any total saves, over or under the received weight; every save completes the operation (SLT-003) |
| [FR-SLT-033](26-big-slitting-redesign.md) | Weight bar is information only: amber over or under, green at 0, never blocks |
| [FR-SLT-034](26-big-slitting-redesign.md) | Difference shown on Review, the completed screen and History; no automatic Tolerance waste |
| [FR-SLT-035](26-big-slitting-redesign.md) | Next processes use the slit coil weights |
| [FR-SLT-036](26-big-slitting-redesign.md) | Old Not finished coils complete whatever is left; tolerance no longer shown; old records kept |

### 6.2 Acid pickling / washing (V2, 2026-11-26)

V2 (DEC-038) replaces the V1 list of 2026-11-21 and follows the numbering of the V2 design FRD; canonical detail and the V1 → V2 changes are in [27-acid-pickling-washing.md](27-acid-pickling-washing.md).

| ID | Summary (full requirement in the linked doc) |
|---|---|
| [FR-WSH-001](27-acid-pickling-washing.md) | The Washing screen shall have three tabs, in this order, each with a count in coils: Ready to wash (first, … |
| [FR-WSH-002](27-acid-pickling-washing.md) | A wash is one coil with its own start time, out time, reference and remarks |
| [FR-WSH-003](27-acid-pickling-washing.md) | Ready to wash shall list child coils (`child_type = 'coil'`, status `available`) that have never been washed |
| [FR-WSH-004](27-acid-pickling-washing.md) | Weight before washing is the slitting weight (`big_slitting_children.weight_kg`) |
| [FR-WSH-005](27-acid-pickling-washing.md) | Start washing {coil} shows the coil (ID, parent, size, kg before), start time (defaults to now, not in the … |
| [FR-WSH-006](27-acid-pickling-washing.md) | Tapping a coil in In washing opens Weigh {coil}: start time, time in the tank, kg before, out time (fills … |
| [FR-WSH-007](27-acid-pickling-washing.md) | The weight difference (after − before, kg and %) and the time in the tank are shown as the weight is typed |
| [FR-WSH-008](27-acid-pickling-washing.md) | A washed coil keeps its child coil ID. Once saved, its status reads Washed and its current weight is the … |
| [FR-WSH-009](27-acid-pickling-washing.md) | Check before saving shows the coil (before, after, difference, out time, time in the tank), the reference and … |
| [FR-WSH-010](27-acid-pickling-washing.md) | Withdrawn |
| [FR-WSH-011](27-acid-pickling-washing.md) | Cold rolling shall accept only washed coils |
| [FR-WSH-012](27-acid-pickling-washing.md) | The operator is the signed-in user; there's no operator field |
| [FR-WSH-013](27-acid-pickling-washing.md) | Start and save send one idempotency key per attempt, so a double tap or retry doesn't start or save twice |
| [FR-WSH-014](27-acid-pickling-washing.md) | A washed coil is read-only |
| [FR-WSH-015](27-acid-pickling-washing.md) | Saving the coil's weight finishes its wash in the same transaction: status Washed (database value … |
| [FR-WSH-016](27-acid-pickling-washing.md) | A coil is washed only once |
| [FR-WSH-017](27-acid-pickling-washing.md) | If the weight after washing is more than the weight before, saving is allowed, but an amber warning shows … |
| [FR-WSH-018](27-acid-pickling-washing.md) | One coil per wash |
| [FR-WSH-019](27-acid-pickling-washing.md) | Any number of coils can be In washing at the same time; starting one doesn't wait for another to finish |
| [FR-WSH-020](27-acid-pickling-washing.md) | Inventory (renamed from Washed, 25 Nov) lists washed coils waiting for Cold rolling: finished wash, coil … |

Full detail: [27-acid-pickling-washing.md](27-acid-pickling-washing.md).

### 6.3 Cold rolling (V2, 2026-11-27)

Canonical detail: [28-cold-rolling.md](28-cold-rolling.md) (DEC-040, PROP-012).

| ID | Summary (full requirement in the linked doc) |
|---|---|
| [FR-ROL-001](28-cold-rolling.md) | The Cold rolling screen shall have three tabs, in this order, each with a count in coils: Ready to roll … |
| [FR-ROL-002](28-cold-rolling.md) | A rolling record covers exactly one coil |
| [FR-ROL-003](28-cold-rolling.md) | Ready to roll shall list child coils with a finished wash, not in an open wash, and with no rolling record |
| [FR-ROL-004](28-cold-rolling.md) | Start rolling shall show the coil (ID, parent, thickness × width in, weight after washing) and ask only for … |
| [FR-ROL-005](28-cold-rolling.md) | Tapping a coil in In rolling opens Finish {coil}, with the thickness in large at the top and the width in and … |
| [FR-ROL-006](28-cold-rolling.md) | Finish shall ask for end time (defaults to now, after the start, not in the future), actual thickness (once; … |
| [FR-ROL-007](28-cold-rolling.md) | The thickness reduction is shown as the actual thickness is typed ("0.98 mm thinner (−39.2%)"), and before vs … |
| [FR-ROL-008](28-cold-rolling.md) | The coil keeps its child coil ID; one coil in is one coil out |
| [FR-ROL-009](28-cold-rolling.md) | Withdrawn |
| [FR-ROL-010](28-cold-rolling.md) | Check before finishing shall show before / after / change for thickness and width, the carried weight, the … |
| [FR-ROL-011](28-cold-rolling.md) | The operator is the signed-in user |
| [FR-ROL-012](28-cold-rolling.md) | Start and Finish each send one idempotency key per attempt |
| [FR-ROL-013](28-cold-rolling.md) | The coil is weighed once, at Finish |
| [FR-ROL-014](28-cold-rolling.md) | Any number of coils can be in rolling at the same time, each its own rolling |
| [FR-ROL-015](28-cold-rolling.md) | Withdrawn |
| [FR-ROL-016](28-cold-rolling.md) | A coil is rolled once |
| [FR-ROL-017](28-cold-rolling.md) | Inventory (renamed from Rolled, 26 Nov) lists only rolled coils not yet small slit and available for Small … |
| [FR-ROL-018](28-cold-rolling.md) | Rolling waste = weight in − weight after rolling, stored, never edited |
| [FR-ROL-019](28-cold-rolling.md) | All test process data removed at every stage before the rolling weight ships (DAT-001) |

### 6.4 Small slitting (V2, 2026-11-27)

Canonical detail: [29-small-slitting.md](29-small-slitting.md) (DEC-041, PROP-013).

| ID | Summary (full requirement in the linked doc) |
|---|---|
| [FR-SSL-001](29-small-slitting.md) | Three tabs with counts: Available coils (default), Inventory and History |
| [FR-SSL-002](29-small-slitting.md) | Available coils lists rolled coils (finished rolling, status `available`, no operation) as "Rolled {date}" … |
| [FR-SSL-003](29-small-slitting.md) | History lists every operation with its strips and their status (Available, In pipe making, Used, Waste) |
| [FR-SSL-004](29-small-slitting.md) | Record outputs: one line per record: type (Strip / Waste), ID, width (mm, > 0; strips only), weight (kg, > … |
| [FR-SSL-005](29-small-slitting.md) | A new strip line suggests `{coil}{n}`: the coil ID followed by a number, continuing after the highest number … |
| [FR-SSL-006](29-small-slitting.md) | Strip and waste thickness = the rolled coil's actual thickness (`rolling_runs.actual_thickness_mm`), copied; … |
| [FR-SSL-007](29-small-slitting.md) | Weight bar, live: weight recorded of the coil weight with kg left and %; over → red with the amount; 0 kg or … |
| [FR-SSL-008](29-small-slitting.md) | Save is disabled until every line is valid; the label names the first problem ("Enter width on record 2", … |
| [FR-SSL-009](29-small-slitting.md) | Bookkeeping only; completion in the same save: every save records the whole coil and completes the operation; … |
| [FR-SSL-010](29-small-slitting.md) | Check before saving: warning; coil card (ID, date, reference, size, weight); the records; "This save" (count, … |
| [FR-SSL-011](29-small-slitting.md) | Operation screen (always completed): coil (size, weight, date, reference), weight bar, ledger (ID, type or … |
| [FR-SSL-012](29-small-slitting.md) | Operation date (default today), reference and remarks only with the first records, folded under "Operation … |
| [FR-SSL-013](29-small-slitting.md) | Save sends one idempotency key per attempt; a double tap or retry doesn't duplicate |
| [FR-SSL-014](29-small-slitting.md) | Strip and waste codes are unique ignoring case across receiving entries, parent coils, Big Slitting children … |
| [FR-SSL-015](29-small-slitting.md) | Not applicable (25 Nov): no Small slitting operation is ever left part-recorded, so there is no Complete … |
| [FR-SSL-016](29-small-slitting.md) | A completed operation can never be reopened |
| [FR-SSL-017](29-small-slitting.md) | On completion the rolled coil becomes Used up (`consumed`); its strips are `available` for Pipe making; waste … |
| [FR-SSL-018](29-small-slitting.md) | Inventory lists strips not yet used in Pipe making (`output_type = 'strip'`, `status = 'available'`), newest … |
| [FR-SSL-019](29-small-slitting.md) | Strip weights from widths (26 Nov; differs from Big Slitting) |
| [FR-SSL-020](29-small-slitting.md) | Waste has no width (26 Nov: "WASTE DOES NOT REQUIRE WIDTH") |
| [FR-SSL-021](29-small-slitting.md) | Width filter on Inventory (26 Nov), shown as a dropdown ("14 15 options as a dropdown?") |
| [FR-SSL-022](29-small-slitting.md) | Inventory grouped by width (26 Nov) |
| [FR-SSL-023](29-small-slitting.md) | Sort on Inventory (26 Nov: "option to sort by width and then by thickness") |
| [FR-SSL-024](29-small-slitting.md) | Width bar on Record outputs, information only |

## Pipe making (docs/35)

Full text: `docs/35-pipe-making.md`. Migration PROP-014.

| ID | Summary | Full text |
|---|---|---|
| FR-PIP-001 | One Pipe making screen for every role: My machines first, then Ready strips, On machine, Inventory, each with its view. | [docs/35](35-pipe-making.md) |
| FR-PIP-002 | Ready strips: available Small slitting strips the machine can take. | [docs/35](35-pipe-making.md) |
| FR-PIP-003 | Replaced 30 Nov by FR-PIP-004 / FR-PIP-041 (Load never starts the process). | [docs/35](35-pipe-making.md) |
| FR-PIP-004 | Load strip puts a strip on the machine at once, with Undo; never starts the process. | [docs/35](35-pipe-making.md) |
| FR-PIP-004a | Load button on each ready strip, with Undo until the next bundle. | [docs/35](35-pipe-making.md) |
| FR-PIP-005 | One running process per machine for the whole day. | [docs/35](35-pipe-making.md) |
| FR-PIP-006 | On machine tab lists running processes. | [docs/35](35-pipe-making.md) |
| FR-PIP-007 | Add bundle (pipes, weight) saves to pipe inventory at once. | [docs/35](35-pipe-making.md) |
| FR-PIP-008 | Cancel process only while no bundle is saved. | [docs/35](35-pipe-making.md) |
| FR-PIP-009 | End & complete at end of day. | [docs/35](35-pipe-making.md) |
| FR-PIP-010 | A process past midnight stays running, shown in amber. | [docs/35](35-pipe-making.md) |
| FR-PIP-011 | Optional rejected pipes with a reason. | [docs/35](35-pipe-making.md) |
| FR-PIP-012 | Waste weight: required, kg ≥ 0. | [docs/35](35-pipe-making.md) |
| FR-PIP-013 | Check before completing. | [docs/35](35-pipe-making.md) |
| FR-PIP-014 | Bundle ID DDMMYY-n (Asia/Karachi date, counted across all machines). | [docs/35](35-pipe-making.md) |
| FR-PIP-015 | Completing in one transaction. | [docs/35](35-pipe-making.md) |
| FR-PIP-016 | Inventory tab: pipe bundles (changed by PIP-040: grouped, FR-PIP-043). | [docs/35](35-pipe-making.md) |
| FR-PIP-016a | Bundle corrections with Correct bundle, with a reason. | [docs/35](35-pipe-making.md) |
| FR-PIP-016b | Bundle history kept and shown. | [docs/35](35-pipe-making.md) |
| FR-PIP-016c | My machines cards (everyone starts on Home, revised 5 Dec). | [docs/35](35-pipe-making.md) |
| FR-PIP-017 | Discard confirmation on close. | [docs/35](35-pipe-making.md) |
| FR-PIP-018 | Actions record the signed-in user; any operator of the machine can act. | [docs/35](35-pipe-making.md) |
| FR-PIP-019 | Operator machine screen. | [docs/35](35-pipe-making.md) |
| FR-PIP-020 | Permissions: admin, DGM, Machine Operator. | [docs/35](35-pipe-making.md) |
| FR-PIP-021 | Settings → Manage machines list (mold, gauge, operators, status); tapping a machine opens its setup. | [docs/38](38-manage-machines.md) |
| FR-PIP-022 | Machine form (Add / edit machines). | [docs/38](38-manage-machines.md) |
| FR-PIP-023 | Operators on machine setup (Assign operators). | [docs/38](38-manage-machines.md) |
| FR-PIP-025 | Mold of a machine, as a dropdown (Set mold & gauge). | [docs/38](38-manage-machines.md) |
| FR-PIP-026 | Gauge of a machine, a dropdown of the selected mold's gauges (Set mold & gauge). | [docs/38](38-manage-machines.md) |
| FR-PIP-040 | Changes to machines, molds and assignments are logged. | [docs/38](38-manage-machines.md) |
| FR-PIP-041 | Start process starts the day's process; Unload strip until Start. | [docs/35](35-pipe-making.md) |
| FR-PIP-042 | Add pipe production: add bundles on any running machine from On machine. | [docs/35](35-pipe-making.md) |
| FR-PIP-043 | Inventory grouped by pipe size, totals on top (PIP-040). | [docs/35](35-pipe-making.md) |
| FR-PIP-044 | Inventory filter chips: Size, Free to sell, Off weight, Opening. | [docs/35](35-pipe-making.md) |
| FR-PIP-045 | Inventory filter line with Clear. | [docs/35](35-pipe-making.md) |
| FR-PIP-046 | Size screen carries the filter, with Show all. | [docs/35](35-pipe-making.md) |
| FR-PIP-047 | Inventory filters: language and tests. | [docs/35](35-pipe-making.md) |
| FR-SET-003 | Machine list shows mold with size, gauge, operators and status. | [docs/38](38-manage-machines.md) |
| FR-SET-006 | Setup changes are kept on the phone until Save {machine}. | [docs/38](38-manage-machines.md) |
| FR-SET-007 | Confirm before leaving a machine with no operator. | [docs/38](38-manage-machines.md) |
| FR-SET-008 | Busy machine: note that the process keeps running. | [docs/38](38-manage-machines.md) |
| FR-SET-009 | Message when nobody can load strips. | [docs/38](38-manage-machines.md) |
| FR-SET-010 | Inactive machine: setup locked, only Edit machine. | [docs/38](38-manage-machines.md) |
| FR-SET-011 | After Save the screen stays on the machine. | [docs/38](38-manage-machines.md) |
| FR-SET-012 | Messages for empty Gauge and Assign operator pickers. | [docs/38](38-manage-machines.md) |
| FR-SET-013 | Ask before leaving machine setup with unsaved changes. | [docs/38](38-manage-machines.md) |
| FR-PIP-024 | Operator with no machine. | [docs/35](35-pipe-making.md) |
| FR-PIP-027 | Weight left in the process: loaded − in bundles. | [docs/35](35-pipe-making.md) |
| FR-PIP-028 | Bundles use up strips in load order. | [docs/35](35-pipe-making.md) |
| FR-PIP-029 | Weight left at completion stays loaded on the machine. | [docs/35](35-pipe-making.md) |
| FR-PIP-030 | Settings → Molds list. | [docs/36](36-molds.md) |
| FR-PIP-031 | Mold form (Add / edit molds). | [docs/36](36-molds.md) |
| FR-PIP-032 | Each process copies the mold and gauge values at start. | [docs/36](36-molds.md) |
| FR-SET-001 | A mold attached to a machine can't be made inactive. | [docs/36](36-molds.md) |
| FR-SET-004 | After Add mold the list highlights it with a toast. | [docs/36](36-molds.md), [docs/37](37-gauges.md), [docs/38](38-manage-machines.md) |
| FR-PIP-033 | Settings → Gauges list. | [docs/37](37-gauges.md) |
| FR-PIP-034 | Gauge form (Add / edit gauges): mold, limits, optional standard weight and tolerance. | [docs/37](37-gauges.md) |
| FR-SET-002 | A gauge set on a machine can't be made inactive; a saved gauge's mold can't change. | [docs/37](37-gauges.md) |

## Slitting planner (docs/40)

| ID | Requirement | Details |
|---|---|---|
| FR-SPL-002 | Settings › Admin › Slitting planner entry, admin only. | [docs/40](40-slitting-planner.md) |
| FR-SPL-003 | Pipes = active molds with their active gauges. | [docs/40](40-slitting-planner.md) |
| FR-SPL-004 | Planner form: coil width, thickness, pipe size, gauge, scrap min / max. | [docs/40](40-slitting-planner.md) |
| FR-SPL-005 | A gauge fits when thickness and 20 ft weight are inside its limits. | [docs/40](40-slitting-planner.md) |
| FR-SPL-006 | Plan: most needed strips, rest filled with other fitting sizes, scrap in range. | [docs/40](40-slitting-planner.md) |
| FR-SPL-007 | Up to 3 plans with cut bar, lines and weight working. | [docs/40](40-slitting-planner.md) |
| FR-SPL-008 | Left out counts and sizes not usable at this thickness. | [docs/40](40-slitting-planner.md) |
| FR-SPL-009 | Results footer: Change coil or pipe; nothing saved. | [docs/40](40-slitting-planner.md) |
| FR-SPL-010 | Last inputs kept on the phone. | [docs/40](40-slitting-planner.md) |
| FR-SPL-011 | Message when there are no sizes. | [docs/40](40-slitting-planner.md) |
| FR-SPL-012 | Access: Admin role only. | [docs/40](40-slitting-planner.md) |
| FR-SPL-013 | Size chart loaded into Molds and Gauges (data migration). | [docs/40](40-slitting-planner.md) |
| FR-SPL-014 | Gauge weight tolerance % for the other sizes. | [docs/40](40-slitting-planner.md) |

## Opening stock (docs/39)

Full text: `docs/39-opening-stock.md`. Migration PROP-016.

| ID | Summary | Full text |
|---|---|---|
| FR-OPN-001 | Settings → Admin group → Opening stock; Admin role only (database checks it too). | [docs/39](39-opening-stock.md) |
| FR-OPN-002 | Stage list by process; tapping a stage opens its Add screen. | [docs/39](39-opening-stock.md) |
| FR-OPN-003 | Nine stages and the list each one joins. | [docs/39](39-opening-stock.md) |
| FR-OPN-004 | Add screen with lines: ID, thickness, width, weight labelled per stage; up to 50 lines. | [docs/39](39-opening-stock.md) |
| FR-OPN-005 | In the tank / On the mill items join the in-progress lists; finished normally. | [docs/39](39-opening-stock.md) |
| FR-OPN-006 | Strip on a machine: one line per machine; starts or joins its process. | [docs/39](39-opening-stock.md) |
| FR-OPN-007 | Pipe bundles: mold and gauge once, lines of ID (optional), pipes, weight; app-form IDs dated today or later refused. | [docs/39](39-opening-stock.md) |
| FR-OPN-008 | Save {n} items: all lines in one transaction; problems per line. | [docs/39](39-opening-stock.md) |
| FR-OPN-009 | See {n}: edit and delete until normal work uses the item. | [docs/39](39-opening-stock.md) |
| FR-OPN-010 | No Finish and no lock; every save is live at once. | [docs/39](39-opening-stock.md) |
| FR-OPN-011 | Opening tag in every list; no loss or yield before an opening item. | [docs/39](39-opening-stock.md) |
| FR-OPN-012 | Save protected against double taps (idempotency key). | [docs/39](39-opening-stock.md) |

## Swipe between tabs (DEC-057)

Process screens' tabs, NAV-001. Design: `User Flow Design/swipe-tabs/` (approved 6 Dec 2026).

| ID | Requirement | Pri |
|---|---|---|
| FR-NAV-001 | On every tabbed process screen (HR coil receiving, Big slitting, Acid washing, Cold rolling, Small slitting, Pipe making), a horizontal swipe on the list area moves to the next tab (swipe left) or the previous tab (swipe right). It never moves to another process. | P2 |
| FR-NAV-002 | Strictly no design change: no new animation, hint, indicator or words. A swipe does exactly what tapping the next or previous tab does today. No wrap: nothing happens past the first or last tab. | P1 |
| FR-NAV-003 | Only tabs the user can see (access) are in the swipe order; hidden tabs are skipped. | P2 |
| FR-NAV-004 | A swiped tab behaves exactly as a tapped tab (counts, search, filters, scroll position). Tapping tabs is unchanged. | P2 |
| FR-NAV-005 | No clash: vertical scroll and pull-to-refresh are unchanged; horizontally scrolling content (wide tables, Width/Sort lists, chips) scrolls first; a swipe starting at the left screen edge stays the phone's back gesture. Single screens (Start, Finish, Record, Check, detail) don't swipe. | P1 |

## Analytics (docs/42)

Full text: `docs/42-analytics.md`. DEC-060; access keys PROP-032.

| ID | Summary | Pri | Full text |
|---|---|---|---|
| FR-ANL-001 | Analytics tab between Home and Settings, shown with the Analytics view; Admin always. | P0 | [docs/42](42-analytics.md) |
| FR-ANL-002 | Dashboard: five tiles, then the Reports list. | P0 | [docs/42](42-analytics.md) |
| FR-ANL-003 | Stock report: stock now, one row per stage with count, kg and share bar. | P0 | [docs/42](42-analytics.md) |
| FR-ANL-004 | Coil stage size list: width × thickness, count, kg, oldest date; tap lists coil IDs. | P1 | [docs/42](42-analytics.md) |
| FR-ANL-005 | Ready strips size list with the machine that takes them. | P1 | [docs/42](42-analytics.md) |
| FR-ANL-006 | Pipe inventory by pipe size, gauges under each size. | P1 | [docs/42](42-analytics.md) |
| FR-ANL-007 | Counting rules: each stage matches its process screen. | P0 | [docs/42](42-analytics.md) |
| FR-ANL-008 | Dashboard tiles: material at site, HR, pipes, pipe and CR production this month. | P0 | [docs/42](42-analytics.md) |
| FR-ANL-009 | Pipes made per day chart. | P1 | [docs/42](42-analytics.md) |
| FR-ANL-010 | How long HR coils wait. | P1 | [docs/42](42-analytics.md) |
| FR-ANL-011 | Pipe stock by size bars. | P2 | [docs/42](42-analytics.md) |
| FR-ANL-012 | Yield and waste report. | P1 | [docs/42](42-analytics.md) |
| FR-ANL-013 | Machine use report. | P1 | [docs/42](42-analytics.md) |
| FR-ANL-014 | Daily production report, Excel. | P1 | [docs/42](42-analytics.md) |
| FR-ANL-015 | Export access (Export Excel operation). | P1 | [docs/42](42-analytics.md) |
| FR-ANL-016 | Waste tile. | P1 | [docs/42](42-analytics.md) |
| FR-ANL-017 | Waste rule, view only. | P1 | [docs/42](42-analytics.md) |
| FR-ANL-018 | Date range filter. | P1 | [docs/42](42-analytics.md) |
| FR-ANL-019 | Production report, period wise. | P1 | [docs/42](42-analytics.md) |
| FR-ANL-020 | Production report, date wise, all processes. | P1 | [docs/42](42-analytics.md) |
| FR-ANL-021 | Production report, one process date wise. | P1 | [docs/42](42-analytics.md) |
| FR-ANL-022 | Production report rules (server sums by day and process). | P1 | [docs/42](42-analytics.md) |
| FR-ANL-023 | Excel for a period. | P2 | [docs/42](42-analytics.md) |
| FR-ANL-024 | Production report access (Analytics view). | P1 | [docs/42](42-analytics.md) |
| FR-ANL-031 | Report day = the record's own date (received date, operation date, washed time, finished time, bundle day). | P1 | [docs/42](42-analytics.md) |
| FR-ANL-032 | The same day rule in every report and on Home. | P1 | [docs/42](42-analytics.md) |
| FR-ANL-025 | Stock report row 8, Future inventory (not in the total). | P1 | [docs/42](42-analytics.md) |
| FR-ANL-026 | Future inventory by pipe size and gauge. | P1 | [docs/42](42-analytics.md) |
| FR-ANL-027 | Future inventory sum: strip kg ÷ the gauge's standard weight per pipe, rounded down. | P1 | [docs/42](42-analytics.md) |
| FR-ANL-028 | One size × gauge: the strips and the sum. | P1 | [docs/42](42-analytics.md) |
| FR-ANL-029 | Strips that can't make a pipe yet, with the reason. | P1 | [docs/42](42-analytics.md) |
| FR-ANL-030 | Future inventory rules (now only, Analytics view, one server function). | P1 | [docs/42](42-analytics.md) |
| FR-ANL-033 | Sales Inventory icon (Sales Orders view). | P1 | [docs/42](42-analytics.md) |
| FR-ANL-034 | Sales Inventory › Live: pipes in stock and Free per size and gauge. | P1 | [docs/42](42-analytics.md) |
| FR-ANL-035 | Sales Inventory › Future. | P1 | [docs/42](42-analytics.md) |
| FR-ANL-036 | Pipe inventory filter chips, shared with Pipe making (PIP-040). | P2 | [docs/42](42-analytics.md) |
| FR-ANL-037 | Pipe inventory download icon (Export Excel only) opens Export on Pipe stock. | P1 | [docs/42](42-analytics.md) |
| FR-ANL-038 | Export › Pipe stock: stock now, sheets and file name; Export Excel shares the file. | P1 | [docs/42](42-analytics.md) |
| FR-ANL-039 | Pipe stock file: By size, Size × gauge, Bundles; same figures as Pipe inventory. | P1 | [docs/42](42-analytics.md) |
| FR-ANL-040 | Coil yield row on the Analytics dashboard, following the range. | P1 | [docs/42](42-analytics.md) |
| FR-ANL-041 | Coil list: every HR coil received in the range, worst % lost first, chips. | P1 | [docs/42](42-analytics.md) |
| FR-ANL-042 | One coil: kg in → out, waste and difference per step; pipes and still in process. | P1 | [docs/42](42-analytics.md) |
| FR-ANL-043 | Coil yield rules: traced on the server; received = pipes + in process + lost. | P1 | [docs/42](42-analytics.md) |
| FR-XLS-001 | Excel header block: logo, headline, data time, downloaded by; green column names with filter; rows 1–4 frozen. | P1 | [docs/42](42-analytics.md) |
| FR-XLS-002 | Excel data time (row 2) per file; "up to HH:mm" while the day runs. | P1 | [docs/42](42-analytics.md) |
| FR-XLS-003 | Excel row times: full date and time. | P1 | [docs/42](42-analytics.md) |
| FR-XLS-004 | Excel column names in full with units (XL-NAMES). | P1 | [docs/42](42-analytics.md) |
| FR-XLS-005 | Excel file names; price list gains HHmm. | P2 | [docs/42](42-analytics.md) |
| FR-XLS-006 | Excel sheet text stays English. | P2 | [docs/42](42-analytics.md) |
| FR-XLS-007 | Pipe stock file: first sheet Stock report (every active gauge of every size), replacing Size × gauge. | P1 | [docs/42](42-analytics.md) |

## Notifications (docs/43)

Full text: `docs/43-notifications.md`. DEC-062; tables PROP-033 (NTF-002), PROP-034 (NTF-003).

| ID | Summary | Pri | Full text |
|---|---|---|---|
| FR-NTF-001 | Events and recipients N1–N11 from the access ticks at the time; Admin holds every key and gets every kind (DR-21); the actor is never told unless they are an Admin (NTF-006). | P1 | [docs/43](43-notifications.md) |
| FR-NTF-002 | Saved messages: `notifications` table written in the action's transaction; own rows only; 30 days. | P1 | [docs/43](43-notifications.md) |
| FR-NTF-003 | No money in any message. | P0 | [docs/43](43-notifications.md) |
| FR-NTF-004 | Home bell with the unread count. | P1 | [docs/43](43-notifications.md) |
| FR-NTF-005 | Notifications list: Today / Yesterday / Earlier, unread dot, icon by kind, Mark all read. | P1 | [docs/43](43-notifications.md) |
| FR-NTF-006 | Tap opens the screen to act on; current state read only; no access → Home with a message. | P1 | [docs/43](43-notifications.md) |
| FR-NTF-007 | Allow prompt, once per phone (NTF-003). | P1 | [docs/43](43-notifications.md) |
| FR-NTF-008 | Push tokens (NTF-003). | P1 | [docs/43](43-notifications.md) |
| FR-NTF-009 | Sending through Expo push from an Edge Function (NTF-003). | P1 | [docs/43](43-notifications.md) |
| FR-NTF-010 | Settings › Notifications switches (NTF-003). | P2 | [docs/43](43-notifications.md) |
| FR-NTF-011 | Every message line in English and Chinese. | P1 | [docs/43](43-notifications.md) |
| FR-NTF-012 | Tick rename "Order Approve / Reject" (shipped in ANL-001). | P2 | [docs/43](43-notifications.md) |
| FR-NTF-013 | Approved, sent back, rejected and ready-to-dispatch messages name who decided (NTF-005). | P2 | [docs/43](43-notifications.md) |

## Delete from Inventory (docs/44)

Full text: `docs/44-delete-from-inventory.md`. DEC-064; migration PROP-038 (DEL-002). DEC-065; migration PROP-039 (DEL-003).

| ID | Summary | Pri | Full text |
|---|---|---|---|
| FR-DEL-001 | Delete operation key on all 13 cards, off until Admin ticks it. | P1 | [docs/44](44-delete-from-inventory.md) |
| FR-DEL-002 | Swipe on Inventory rows: red Delete or grey In use; none without the key. | P1 | [docs/44](44-delete-from-inventory.md) |
| FR-DEL-003 | Confirm with what goes, where it goes back and a required reason. | P1 | [docs/44](44-delete-from-inventory.md) |
| FR-DEL-004 | In use names what to delete first. | P1 | [docs/44](44-delete-from-inventory.md) |
| FR-DEL-005 | Factory deletes D1–D7, one guarded function per kind. | P1 | [docs/44](44-delete-from-inventory.md) |
| FR-DEL-006 | Opening stock delete on its own key. | P1 | [docs/44](44-delete-from-inventory.md) |
| FR-DEL-007 | Molds, Gauges, Machines delete on the Delete key (DEL-003). | P2 | [docs/44](44-delete-from-inventory.md) |
| FR-DEL-008 | Cancel an approved order (DEL-003). | P1 | [docs/44](44-delete-from-inventory.md) |
| FR-DEL-009 | Delete a customer with no orders (DEL-003). | P2 | [docs/44](44-delete-from-inventory.md) |
| FR-DEL-010 | Cancel dispatch on the Delete key (DEL-003). | P2 | [docs/44](44-delete-from-inventory.md) |
| FR-DEL-011 | delete_log written in the same transaction, never changed. | P1 | [docs/44](44-delete-from-inventory.md) |
| FR-DEL-012 | English and Chinese lines; pgTAP per kind. | P1 | [docs/44](44-delete-from-inventory.md) |
| FR-DEL-013 | Activity history per process. | P1 | [docs/44](44-delete-from-inventory.md) |

## Edit process records (docs/45)

Full text: `docs/45-process-edit.md`. DEC-075; migrations PROP-049–053 (EDT-001, one per process).

| ID | Summary | Pri | Full text |
|---|---|---|---|
| FR-EDT-001 | Keys. | P1 | [docs/45](45-process-edit.md) |
| FR-EDT-002 | Record screen. | P1 | [docs/45](45-process-edit.md) |
| FR-EDT-003 | Edit form. | P1 | [docs/45](45-process-edit.md) |
| FR-EDT-004 | Check. | P1 | [docs/45](45-process-edit.md) |
| FR-EDT-005 | One edit function per process. | P1 | [docs/45](45-process-edit.md) |
| FR-EDT-006 | Edit log. | P1 | [docs/45](45-process-edit.md) |
| FR-EDT-007 | History and Activity. | P1 | [docs/45](45-process-edit.md) |
| FR-EDT-008 | Pipe making correction. | P1 | [docs/45](45-process-edit.md) |
| FR-EDT-009 | Reports. | P1 | [docs/45](45-process-edit.md) |
| FR-EDT-010 | Language and tests. | P1 | [docs/45](45-process-edit.md) |

## 7. Batch genealogy

| ID | Requirement | Priority | Verification |
|---|---|---:|---|
| FR-GEN-001 | Each traceable coil/batch shall have a stable identity. | P0 | DB |
| FR-GEN-002 | The system shall support parent-to-child batch relationships for splitting. | P0 | DB |
| FR-GEN-003 | Multiple parent inputs may be linked to a child only under approved combine rules. | P0 | DB |
| FR-GEN-004 | Users shall trace finished batches backwards to source receipts/coils. | P1 | API/UI |
| FR-GEN-005 | Users shall trace source coils forward to all derived batches and dispatches. | P1 | API/UI |
| FR-GEN-006 | Genealogy shall remain auditable after reversals and rework. | P0 | DB |
| FR-GEN-007 | Every material output from a production transformation shall retain its direct parent reference and original root-coil reference. | P0 | DB/E2E |
| FR-GEN-008 | A split transformation shall support one parent with a variable number of uniquely identified child outputs. | P0 | DB/API/UI |

## 8. Quality control

| ID | Requirement | Priority | Verification |
|---|---|---:|---|
| FR-QC-001 | Authorized QC users shall record inspections linked to batches or process runs. | P1 | API/UI |
| FR-QC-002 | QC results shall record test, measurement, unit, inspector and timestamp as configured. | P1 | DB/UI |
| FR-QC-003 | Material requiring QC disposition shall not be used/dispatched contrary to its approved state. | P0 | DB |
| FR-QC-004 | QC hold, release, rejection and partial acceptance behavior shall follow approved policy. | P0 | DB/E2E |

## 9. Wastage and scrap

| ID | Requirement | Priority | Verification |
|---|---|---:|---|
| FR-WST-001 | Authorized users shall record wastage against its process and source batch. | P1 | DB/UI |
| FR-WST-002 | Wastage records shall capture KG, reason/category and responsible user. | P1 | DB/UI |
| FR-WST-003 | Recoverable scrap shall be handled as stock only if approved as such. | P0 | DB |
| FR-WST-004 | Process loss, scrap and unexplained variance shall remain distinguishable. | P0 | DB |
| FR-WST-005 | Small-slitting dimensional remainder shall be recorded separately from output strip width; its stock/scrap disposition shall follow an approved rule. | P0 | DB/UI |

## 10. Sales and dispatch

| ID | Requirement | Priority | Verification |
|---|---|---:|---|
| FR-SAL-001 | Authorized sales users shall create sales orders and lines. | P1 | API/UI |
| FR-SAL-002 | Sales approvals shall follow the approved authority matrix. | P0 | DB/API |
| FR-DSP-001 | Authorized users shall prepare dispatches linked to orders and finished batches. | P1 | API/UI |
| FR-DSP-002 | Dispatch shall capture verified dispatched weight and applicable variance. | P0 | DB/UI |
| FR-DSP-003 | Dispatch posting shall atomically consume eligible finished stock. | P0 | DB |
| FR-DSP-004 | Duplicate dispatch posting shall not duplicate stock consumption. | P0 | DB |
| FR-DSP-005 | Dispatch shall preserve traceability to finished batches and source genealogy. | P0 | DB |
| FR-SAL-003 | Customers list: see [docs/41](41-sales-and-dispatch.md). | P1 | UI |
| FR-SAL-004 | Add / edit customer: see [docs/41](41-sales-and-dispatch.md). | P1 | UI / DB |
| FR-SAL-005 | Prices list: see [docs/41](41-sales-and-dispatch.md). | P1 | UI |
| FR-SAL-006 | Add / change price: see [docs/41](41-sales-and-dispatch.md). | P1 | UI / DB |
| FR-SAL-007 | Tax rate: see [docs/41](41-sales-and-dispatch.md). | P2 | UI / DB |
| FR-SAL-008 | Access entries: see [docs/41](41-sales-and-dispatch.md). | P1 | UI / DB |
| FR-SAL-009 | Home cards: see [docs/41](41-sales-and-dispatch.md). | P1 | UI |
| FR-SAL-010 | Sales screen: see [docs/41](41-sales-and-dispatch.md). | P1 | UI |
| FR-SAL-011 | New order: see [docs/41](41-sales-and-dispatch.md). | P1 | UI / DB |
| FR-SAL-012 | Size picker: see [docs/41](41-sales-and-dispatch.md). | P1 | UI / DB |
| FR-SAL-013 | Submit pop-up: see [docs/41](41-sales-and-dispatch.md). | P1 | UI / DB |
| FR-SAL-014 | Order statuses: see [docs/41](41-sales-and-dispatch.md). | P1 | DB |
| FR-SAL-015 | CEO Approvals: see [docs/41](41-sales-and-dispatch.md). | P1 | UI |
| FR-SAL-016 | Approve screen: see [docs/41](41-sales-and-dispatch.md). | P1 | UI / DB |
| FR-SAL-017 | CEO edit: see [docs/41](41-sales-and-dispatch.md). | P1 | UI / DB |
| FR-SAL-018 | Sent back / Rejected: see [docs/41](41-sales-and-dispatch.md). | P1 | UI |
| FR-SAL-019 | Locking by quantity: see [docs/41](41-sales-and-dispatch.md). | P0 | DB |
| FR-SAL-020 | Order detail: see [docs/41](41-sales-and-dispatch.md). | P1 | UI / DB |
| FR-SAL-021 | Short orders: see [docs/41](41-sales-and-dispatch.md). | P1 | UI |
| FR-SAL-022 | Production fills short orders: see [docs/41](41-sales-and-dispatch.md). | P0 | DB |
| FR-SAL-023 | Pipe making inventory: see [docs/41](41-sales-and-dispatch.md). | P1 | UI / DB |
| FR-SAL-024 | Prices are visible only: see [docs/41](41-sales-and-dispatch.md). | P0 | DB |
| FR-SAL-025 | Audit: see [docs/41](41-sales-and-dispatch.md). | P1 | DB |
| FR-SAL-026 | Price grid: see [docs/41](41-sales-and-dispatch.md). | P1 | UI |
| FR-SAL-027 | Set a price from the grid: see [docs/41](41-sales-and-dispatch.md). | P1 | UI / DB |
| FR-SAL-028 | Price list Excel: see [docs/41](41-sales-and-dispatch.md). | P2 | UI |
| FR-SAL-032 | Price % per pipe size: see [docs/41](41-sales-and-dispatch.md). | P1 | UI / DB |
| FR-DSP-006 | Dispatch: see [docs/41](41-sales-and-dispatch.md). | P1 | UI |
| FR-DSP-007 | New dispatch: see [docs/41](41-sales-and-dispatch.md). | P1 | UI / DB |
| FR-DSP-008 | Pipes to send: see [docs/41](41-sales-and-dispatch.md). | P1 | UI / DB |
| FR-DSP-009 | Using another order's pipes: see [docs/41](41-sales-and-dispatch.md). | P1 | UI / DB |
| FR-DSP-010 | Truck photos: see [docs/41](41-sales-and-dispatch.md). | P1 | UI / DB |
| FR-DSP-011 | Post: see [docs/41](41-sales-and-dispatch.md). | P0 | DB |
| FR-DSP-012 | Posted detail: see [docs/41](41-sales-and-dispatch.md). | P1 | UI |
| FR-DSP-013 | Challan: see [docs/41](41-sales-and-dispatch.md). | P1 | UI |
| FR-DSP-014 | Cancel posted dispatch: see [docs/41](41-sales-and-dispatch.md). | P1 | UI / DB |
| FR-DSP-015 | Ready row counts: see [docs/41](41-sales-and-dispatch.md). | P1 | UI / DB |
| FR-DSP-016 | Pick left and max: see [docs/41](41-sales-and-dispatch.md). | P1 | UI |
| FR-DSP-017 | Review and detail line: see [docs/41](41-sales-and-dispatch.md). | P1 | UI |
| FR-DSP-018 | Challan balance: see [docs/41](41-sales-and-dispatch.md). | P1 | DB / UI |
| FR-DSP-019 | Language and tests: see [docs/41](41-sales-and-dispatch.md). | P1 | Tests |
| FR-DSP-020 | Dispatches key: see [docs/41](41-sales-and-dispatch.md). | P1 | DB / UI |
| FR-DSP-021 | More trucks tick: see [docs/41](41-sales-and-dispatch.md). | P1 | UI |
| FR-DSP-022 | Release on post: see [docs/41](41-sales-and-dispatch.md). | P1 | DB |
| FR-DSP-023 | Posted screens: see [docs/41](41-sales-and-dispatch.md). | P1 | UI |
| FR-DSP-024 | Dispatch notification: see [docs/41](41-sales-and-dispatch.md). | P1 | DB / UI |
| FR-DSP-025 | Order detail and cancel: see [docs/41](41-sales-and-dispatch.md). | P1 | UI |
| FR-DSP-026 | Sales Dispatches tab: see [docs/41](41-sales-and-dispatch.md). | P1 | UI / DB |
| FR-DSP-027 | Challan for Sales: see [docs/41](41-sales-and-dispatch.md). | P1 | UI |
| FR-DSP-028 | Driver phone: see [docs/41](41-sales-and-dispatch.md). | P2 | UI / DB |

## 11. Reporting and audit

| ID | Requirement | Priority | Verification |
|---|---|---:|---|
| FR-RPT-001 | Authorized users shall view stock balances and movement history. | P1 | API/UI |
| FR-RPT-002 | Authorized users shall view batch genealogy. | P1 | API/UI |
| FR-RPT-003 | Authorized users shall view production input/output and recorded wastage. | P1 | API/UI |
| FR-RPT-004 | Authorized users shall view QC, sales and dispatch records within their permissions. | P1 | API/UI |
| FR-AUD-001 | Sensitive actions shall record actor, action, timestamp and entity reference. | P0 | DB |
| FR-AUD-002 | Posted transaction history shall remain available after reversal. | P0 | DB/API |

## 12. Non-functional requirements

| ID | Requirement | Priority | Verification |
|---|---|---:|---|
| NFR-SEC-001 | Every API-exposed application table shall have RLS enabled and reviewed policies. | P0 | DB |
| NFR-SEC-002 | Database grants shall follow least privilege independently of RLS. | P0 | DB |
| NFR-SEC-003 | Service-role/secret keys shall never be embedded in the mobile application. | P0 | Static review |
| NFR-SEC-004 | Authorization shall not rely on user-editable user_metadata. | P0 | DB/API |
| NFR-REL-001 | Critical multi-record operations shall be atomic. | P0 | DB |
| NFR-REL-002 | Posting APIs shall be idempotent. | P0 | DB/API |
| NFR-REL-003 | Backup and restore procedures shall be tested before production use. | P0 | Operational test |
| NFR-PERF-001 | List/detail queries shall be paginated and indexed according to observed access patterns. | P1 | Query plan |
| NFR-UX-001 | Screens shall provide loading, empty, success and actionable error states. | P1 | UI |
| NFR-UX-002 | Critical actions shall provide clear confirmation and prevent accidental duplicate submission. | P0 | UI/E2E |

## 13. Traceability and change notes

The six-stage coil-to-pipe workflow and its specified field requirements are detailed in `docs/19-coil-to-pipe-production-workflow.md`. Examples in that document are illustrative, not fixed serial formats, default dimensions or tolerances. The exact mass-balance formulas, output weight allocation, QC dispositions, scrap treatment, rework and process-route exceptions remain open decisions and must not be hard-coded before approval.


### 14. Product-owner requirements added 2026-11-10

The receiving-specific requirements FR-REC-009 through FR-REC-012 were added from explicit product-owner instructions. They supersede conflicting assumptions in earlier implementation work. In particular, owner deletion is prohibited and direct coil edits are replaced by a support-request workflow. The support request submission record is not, by itself, a complete support desk, approval or resolution workflow.
