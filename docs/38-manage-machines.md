# Manage machines — canonical requirements (docs/38)
Stage doc: the one home for the Manage machines requirement text (docs/00 §2a). Copied from the design FRD (User Flow Design/admin-settings/manage-machines/manage-machines-frd.md) as approved for build on 2026-11-30. Design page: User Flow Design/admin-settings/manage-machines/manage-machines-flow.html.

Design: `manage-machines-flow.html` (same folder; one row per sub-flow, each scrolling sideways; screen IDs `SET-MM-…`, 23 screens). Status: **design approved by the owner, 30 Nov 2026** ("done finalized"), 23 screens incl. FR-SET-010, 011, 013 (SET-MM-LEAVE).

**One Settings option for machines** (owner 30 Nov: "assign operator will merged as manage machines", "manage machine will be new option in setting", "in manage machine we need to merge that machine setup process along with operator to the machine", then "merge" with Machines). It replaces the separate Machines and Assign operator (Manage operators) options:

- the list of machines, with **Add machine**;
- tapping a machine opens **machine setup**: mold, gauge and operators on one screen, saved with **Save {machine}**, and **Edit machine** (name, note, Active).

Earlier approvals carried over unchanged: the add / edit / deactivate screens (approved as Machines, 30 Nov) and the operator screens (approved as Assign operator, 30 Nov). Removed from the Pipe making process (owner 30 Nov: "but mergged and remove from pipe making process").

## Requirements

Rules moved here from Pipe making (IDs kept: FR-PIP-021, 022, 023, 025, 026, 040) and the FR-SET rules for this option. Who can be assigned: **FR-USR-012** (`../../users/users-frd.md`): active users with Pipe making › Load strip. Data: `../../pipe-making/pipe-making-frd.md` §Data (`pipe_machines`, `pipe_machine_operators`, logs).

| ID | Requirement | Pri |
|---|---|---|
| FR-PIP-021 | **Settings → Manage machines:** each machine shows its name, "{mold code} · {operators}" (or "No mold" / "no operator") and status (Busy, Free or Inactive). **Add machine** needs Add / edit machines. Tapping a row opens **machine setup**: mold, gauge and operators on one screen, with **Edit machine** (name, note, Active) on it (owner 30 Nov: "merge"). | P1 |
| FR-PIP-022 | **Machine form (Add / edit machines):** name (required, 1–10 characters, unique ignoring case), note (optional, ≤ 60), Active. A machine with a running process can't be made inactive: "M1 has a process running. Finish or cancel it first." Nor can a machine with strips loaded on it (waiting, or still loaded from an earlier day): "{machine} has strips loaded. Unload them first." (1 Dec, PIP-021.) Machines are never deleted. | P1 |
| FR-PIP-025 | **Mold attached (Set mold & gauge):** on the machine's screen, **Mold attached** shows "{code} · {width × length mm if entered}" and "For {w} mm strips". It opens a list of active molds (code, size, strip width; the current one marked "attached now"); the choice is saved with **Save {machine}**. One mold per machine. Changing it is refused while a process runs on the machine: "Finish the process on {machine} before changing the mold." The same mold may be on several machines. A machine's operators see only strips of its mold's strip width. **Shown as a dropdown** (owner 30 Nov: "show as dropdown?"): the field shows the current value; tapping it opens the list directly under the field, **floating over** the content below (nothing moves; owner 30 Nov: "overflow not pushing content below as this can be long list"); the list scrolls inside (about 5 rows visible) and the Mold list has a search box at the top; the Gauge dropdown lists only the selected mold's gauges. | P0 |
| FR-PIP-026 | **Gauge on the machine (Set mold & gauge)** (28 Nov, owner: "add gauge size too selectable from list created in Settings → Gauges"). Under Mold attached, **Gauge** shows "{name} · {from}–{to} mm" and opens the active gauges **of the attached mold**, sorted by thickness. Changing the mold clears the gauge. It is saved with **Save {machine}**, at most one gauge per machine, and can't be changed while a process runs. The machine card shows "Gauge {name} · {from}–{to} mm", and Load strip shows it locked. |
| FR-PIP-023 | **Operators on machine setup** (decisions 63, 65, 66, 67): below mold and gauge, the assigned operators ("since {date}"), each with ×, and **Assign operator**, which opens a list of Machine Operators: unassigned first, then the rest with their current machines ("also on M2 · stays there"). **Save {machine}** applies them with any mold and gauge change. An operator can be assigned to **several machines** (owner 28 Nov: "dgm can assign one operator to two machines"); adding a machine never removes his others. A running process is not affected. | P0 |
| FR-PIP-040 | Changes to machines, molds and assignments record who made them and when. | P2 |
| FR-SET-003 | The machine list shows the mold **with its size** ("RT-4060 40 × 60 mm · 16 G"; owner 30 Nov: "show size with mold"), "No mold" when none, its operators (or "no operator"), and Free / Busy / Inactive; inactive last. The header counts machines without an operator. | P1 |
| FR-SET-004 | After Add machine the list highlights the new machine with the toast "{name} added. Set its mold, gauge and operators next." | P2 |
| FR-SET-006 | Changes are made on the phone first (new rows highlighted, removed rows struck through with **Undo**) and saved together with mold and gauge by **Save {machine}**, which counts them ("Save M3 (1 operator added)"); toast "{machine} saved: …". | P1 |
| FR-SET-007 | Removing the last operator of a machine asks first: "Leave {machine} with no operator? Nobody will see {machine} in My machines until you assign someone." It is a warning only. | P2 |
| FR-SET-008 | On a busy machine a line says "Process running since {HH:mm} (started by {name}). It keeps running after this change." | P2 |
| FR-SET-009 | When nobody has Pipe making › Load strip, the picker says: "Nobody can load strips yet. In Settings → Users or Roles, tick Pipe making › Load strip for the operators." | P2 |
| FR-SET-010 | **Inactive machine** (PM review 30 Nov): opening it shows "{machine} is inactive. Turn it on in Edit machine to set it up or use it."; mold, gauge and operators are locked and only **Edit machine** is offered. Its operators stay assigned but don't see it in My machines. The database refuses setup changes and Load strip on an inactive machine. | P1 |
| FR-SET-011 | **After Save {machine}** the screen stays on that machine with the toast "{machine} saved: …" and the button returns to **No changes**; Back shows the list with the new values. Same for mold, gauge and operator changes (PM review 30 Nov). | P2 |
| FR-SET-012 | **Empty pickers** (dev note on PR #69, PM confirmed 30 Nov): Gauge when the attached mold has no active gauges: "No active gauges for {mold}. Add one in Settings → Gauges."; Assign operator when every allowed person is already on this machine: "Everyone who may load strips is already on {machine}." | P2 |
| FR-SET-013 | **Leave without saving** (SET-MM-LEAVE; owner 30 Nov: "yes"): Back, or leaving the screen another way, while machine setup has unsaved changes asks "Leave {machine} without saving?" with what would be lost: operators only "1 operator added won’t be saved." / "2 operators added · 1 removed won’t be saved."; mold or gauge only "The mold and gauge change won’t be saved."; both "The mold and gauge change and 1 operator added won’t be saved." **Stay** / **Leave**: Stay keeps the changes on screen; Leave drops them and goes on to where the user was going. Applies to header Back, Android back, a tab-bar press and Edit machine (PM, 30 Nov, dev question on PR #69). With no changes, Back leaves at once. | P2 |

## Access (roles catalog, ../../roles/roles-frd.md §2: process **Manage machines**)

- `machines.list` (view **Machines list**): see machines and their setup.
- `machines.edit` (**Add / edit machines**): Add machine, Edit machine.
- `machines.delete` (**Delete**): Delete an unused machine (swipe, Edit › Delete) with a reason (docs/44 FR-DEL-007, DEL-003); the Edit key no longer deletes.
- `machines.set_mold_gauge` (**Set mold & gauge**): change mold and gauge.
- `operators.assign` (**Assign operators**): assign and remove operators.

Each section unlocks with its own operation; with the view only, everything is read-only (SET-MM-VIEW). The database checks the same keys. The old view key `operators.list` is no longer needed (USR-008).

## Screen IDs

Every screen has an ID `SET-MM-…` shown above its title and usable as a link; the full list is at the bottom of the flow page.
