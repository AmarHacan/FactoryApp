# FactoryApp Decision Log

This log records decisions that constrain product behavior or architecture. It is also the one home for the product owner's own wording: quote it in the Source column (the former register, `archive/21-product-owner-requirements-register.md`, is frozen since 2026-11-28). Do not rewrite history; append a new decision or superseding entry when a decision changes.

## Decision status
- **Confirmed:** explicitly agreed by product owner.
- **Proposed:** recommendation awaiting approval.
- **Superseded:** replaced by a later decision.
- **Rejected:** explicitly declined.

## Confirmed decisions

| ID | Decision | Status | Basis / impact |
|---|---|---|---|
| DEC-001 | Product is a mobile application; no web/Windows app in initial scope. | Confirmed | Product owner direction; constrains UI/platform scope. |
| DEC-002 | Android APK is first target; iOS later from same codebase. | Confirmed | Product owner direction; preserve cross-platform Expo architecture. |
| DEC-003 | Expo + React Native + TypeScript + Expo Router. | Confirmed | Approved stack. |
| DEC-004 | Supabase PostgreSQL/Auth/RLS is backend. | Confirmed | Approved stack. |
| DEC-005 | One central cloud database shared by multiple users. | Confirmed | Requires database-side concurrency and authorization. |
| DEC-006 | Online-first; offline-first sync is not in initial scope. | Confirmed | Outage behavior still needs operational policy. |
| DEC-007 | Modular monolith; no microservices initially. | Confirmed | Architecture boundary. |
| DEC-008 | GitHub repository is source of truth; user may pull latest committed changes. | Confirmed | Documentation and code must be committed and reviewable. |
| DEC-009 | Existing Supabase project is approved as FactoryApp development database. | Confirmed | Project ref ttawlhviacvivdwhcuzb. |
| DEC-010 | Database design and security review may proceed, but migrations must not be applied yet. | Confirmed | No schema/security changes until explicit further approval. |
| DEC-011 | ChatGPT is the sole development agent using connected GitHub/Supabase; Codex is not a required dependency. | Confirmed | All changes must be committed and reported; local review/testing may still be needed. |
| DEC-012 | Maintain complete product documentation so implementation remains directed and verifiable. | Confirmed | Documentation governance and traceability are mandatory. |
| DEC-013 | Store Supabase authentication session credentials using Expo SecureStore on supported native platforms. | Confirmed | Product owner approved implementation; OS-backed local credential storage does not replace RLS or server-side authorization. |
| DEC-014 | The baseline coil-to-pipe route is receiving → big slitting → acid pickling/washing → cold rolling → small slitting → pipe making, with the field requirements recorded in docs/19. | Confirmed | Product-owner workflow description, 2026-11-07. Specific mass-balance, QC, remnant, serialisation and exception rules remain open; this decision does not authorize database migrations. |
| DEC-015 | A received coil may use either a user-entered text identifier or an automatically generated identifier. The permanent identifier format, collision policy and authoritative uniqueness mechanism remain to be defined before database-backed creation. | Confirmed | Product-owner instructions, 2026-11-08. Preview UI supports editable text IDs and temporary auto-generated draft IDs; uniqueness is not authoritative. |
| DEC-016 | TanStack Query v5 is the standard server-state/query and mutation layer; React Native Paper remains the shared Material Design component system. Redux Toolkit is not introduced solely for server state. | Confirmed | Product-owner instruction, 2026-11-08. |
| DEC-017 | Until the factory role/site permission matrix is reviewed, receiving drafts are visible and editable only by their creator. | Interim technical safeguard | Conservative owner-scoped RLS applied with the receiving-draft migration, 2026-11-08. This is not the final factory permission model; revise through a forward migration after role/access decisions. |
| DEC-018 | The shared receiving register must present coil entries in a table/grid with serial number, thickness, width, weight and date, ordered newest entry date first. | Confirmed | Direct product-owner instruction. Tracked as FR-REC-009. |
| DEC-019 | Coil entries must not be directly edited by their owner or ordinary users; correction must be requested through a support ticket/request linked to the coil. | Confirmed | Direct product-owner instruction. Tracked as FR-REC-010 and FR-REC-012. |
| DEC-020 | A coil entry owner must not be able to delete the entry. | Confirmed | Direct product-owner instruction: “Owner cannot delete”. Exceptional removal authority remains undefined. |
| DEC-021 | Every requirement stated directly by the product owner must be recorded in repository documentation and traceability. | Confirmed | Direct instruction, 2026-11-10. |
| DEC-022 | Every code change must include corresponding documentation in the same commit or PR. | Confirmed | Direct instruction, 2026-11-10. |
| DEC-023 | Settings must display installed release version and Android build number; maintain both in Expo app configuration. | Confirmed | Direct instruction, 2026-11-10. |
| DEC-024 | Temporarily hide the correction request form and its entry points; retain backend storage for future workflow. | Confirmed | Direct instruction, 2026-11-10. |
| DEC-025 | Bound activity-history requests and show a visible error with retry if stalled. | Confirmed | Direct instruction, 2026-11-10. |
| DEC-026 | Model cross-cutting application workflows with documented explicit states and guarded transitions; use existing primitives unless complexity justifies a state-machine library. | Confirmed | Product-owner workflow-design directive, 2026-11-10. |
| DEC-027 | Big Slitting parent original weight and width are immutable. Do not capture parent before/after batch weights. Calculate remaining parent weight as original parent weight minus the sum of all child coil weights across all batches. Child widths are batch measurements, not a cumulative remaining-width balance. Recalculate historical operations too; reopen operations with a positive derived balance. | Superseded in structure; weight rule retained | Direct product-owner clarifications, 2026-11-13. Trim weight is not deducted; legacy readings remain in migrated historical records only where retained. |

## Proposed decisions — awaiting approval

| ID | Proposal | Status | Reason |
|---|---|---|---|
| PROP-001 | Model multiple sites from the start, while initially operating one active site. | Proposed | Avoids future schema redesign; actual number of sites is not confirmed. |
| PROP-002 | Prohibit mixed-grade/coil batches unless an authorized workflow is approved. | Proposed | Protects genealogy and grade integrity. |
| PROP-003 | Track recoverable scrap as separate inventory; disposal as non-stock loss. | Proposed | Separates recoverable material from process loss. |
| PROP-004 | Support QC hold/release/reject; partial acceptance only through controlled batch splitting. | Proposed | Preserves quantity traceability. |
| PROP-005 | Operators record production; authorized managers approve/post critical transactions. | Proposed | Supports separation of duties, subject to factory approval. |
| PROP-008 | Replace `add_big_slitting_children` without the total-width ceiling (FR-SLT-023). | Approved 2026-11-23 (DEC-032) | Migration `20261123170000_big_slitting_width_not_validated.sql` with pgTAP tests. Applied through the migrations workflow. |
| PROP-009 | Big Slitting tolerance: a settings row (no client writes), waste without width plus an `is_tolerance_waste` flag, unique waste IDs, the tolerance % kept on each completed operation, `add_big_slitting_children` completing within the tolerance and inserting the tolerance waste row, and `complete_big_slitting_operation` completing a coil already within the tolerance. | Approved 2026-11-24 | DEC-033, DEC-034. Migration `20261124170000_big_slitting_tolerance.sql`, applied 2026-11-24 through the migrations workflow. |
| PROP-010 | Replace `add_big_slitting_children` so a save that leaves more than the tolerance is refused (FR-SLT-030). | Approved; applied 2026-11-25 | DEC-036. Migration `20261125170000_big_slitting_every_save_completes.sql`, applied to the remote project 2026-11-25 23:29 PKT after the product owner's "merge and apply". |
| PROP-007 | Washing schema: `washing_runs`, `washing_run_coils`, `start_washing()`, `save_washing_weights()`, and a `washing` movement type in `coil_movements`. | Approved 2026-11-21 (DEC-031) | Migration `20261121170000_acid_pickling_washing.sql` with pgTAP tests. Applied through the migrations workflow (preview, then apply). |
| PROP-006 | Add one `security definer` function that inserts a receiving entry and posts it as a parent coil in one transaction with an idempotency key; Save coil calls only that function. | Proposed | Removes the interim two-call save (DEC-029) and fully meets FR-REC-013/FR-REC-022. Applying the migration needs product-owner approval. See docs/25 section 7. |

## Confirmed decisions — 2026-11-20

| ID | Decision | Status | Source |
|---|---|---|---|
| DEC-032 | Big Slitting V2 (docs/26):
<br>• Only weight is validated. Child widths may total more than the parent width; the width bar is information only (FR-SLT-023, FR-SLT-022 withdrawn). PROP-008 migration approved.
<br>• Tabs: **Available coils** (the work list; replaces New slitting and Choose parent) and **History** (every operation with its slit coils, always open).
<br>• The review shows the parent's size and weight, kg left with %, and the reason for the status; no mm totals. | Confirmed | Product owner, 2026-11-23: "validation and check only on weight; width mm can be greater as sum of all childs"; "keep the visibility bar just remove that validation only"; "yes approved" (migration); "All → Available Coils; merge in progress and complete as History"; "review it seems wrong". |
| DEC-046 | Small slitting History and Operation screens show a strip loaded in Pipe making as "In pipe making · {kg} kg left" (status `in_process`, `remaining_kg`). The kg column keeps the slit weight. Inventory is unchanged, because ready strips always have their full weight. The app must work before and after PROP-014 is applied: no `in_process` or `remaining_kg` yet means the old labels. | Confirmed | PM, 2026-11-28, from a gap the developer found during PIP-010 (relayed by the Team Lead). Design: small-slitting-flow.html step 2. WorkLog SSL-003. App only, no migration. |
| DEC-045 | Home V2 (docs/03 §2a, FR-APP-002–012): one row per process in route order (all six), now line = the count on the process's first tab, today column = output saved today, "–" (never 0) for anything that can't load or isn't built yet (Pipe making until PROP-014). Welcome text, account card and the "waiting for the next process" line are removed (FR-APP-006 withdrawn). "Today" = the phone's calendar date until a shift rule exists. | Confirmed | Product owner, 2026-11-21: "home screen will have all processes as of today on home screen"; 2026-11-27: "home screen?" (Home V2 design); amber note moved off the screen ("yes", 2026-11-27). WorkLog HOM-001. App only, no migration. |
| DEC-044 | Pipe making V2 (docs/35, FR-PIP-001–040). Each machine runs one day-long process. The operator's first **Load strip** starts it, and more strips are loaded during the day. Each **bundle** (pipes, weight) is saved to pipe inventory at once with ID `DDMMYY-n` (Asia/Karachi date, counted across all machines). **End & complete** records the waste and optional rejects; weight left on a strip stays loaded on the machine for the next day. The DGM sets one mold and one gauge per machine and assigns operators (an operator may have several machines). The admin keeps the machines, molds (code, optional width × length, strip width) and gauges (per mold: lower/upper limit, optional standard weight and tolerance). Operators see only strips their machine can take (width = mold strip width, thickness within the gauge). The DGM and admin can correct a bundle's pipes or weight, with a reason and a kept history. | Confirmed | Product owner, 2026-11-24 and 2026-11-28: "Factory have 5 machines which can have different molds"; "dgm will assign operator to a machine"; "a process can have multiple batch out of it"; "process cotinues till day end"; "add bundle"; "load strip"; "that left over is already loaded onto machine and next day that is going to be processed first"; "it should show inventory output for any correction"; time zone "Asia/Karachi (PKT)". Build approved 2026-11-28: "just hand off the task to developer". Developer questions Q1–Q9 and addendum (a)–(e) answered by the PM (design FRD §1 rows 48–62). All answers: pipe-making-frd.md §1 and §10. WorkLog PIP-010–014. |
| DEC-043 | Coil ID scheme: Big Slitting children use letters after the parent, `{parent}-{letter}` (CCC-A, CCC-B … CCC-Z, then CCC-AA); Small slitting strips use a number after the coil, `{coil}{n}` (CCC-A1, CCC-A2 …). Waste and Tolerance waste keep `{parent}-W{n}` / `{coil}-W{n}`. Replaces DEC-042. Suggestion only: the operator can type over it and the database still refuses any ID already used (FR-SLT-012, FR-SSL-005). Saved IDs are not renamed. Update 2026-11-28 (owner, review follow-ups): child letters skip W in every position (A–V, X, Y, Z, AA …); IDs containing W are outside the sequence (SLT-002, "Yes, skip W"). A coil ID ending in a digit gets strips `{coil}-{n}` (CCC-1-1; SSL-002, "CCC-1-1, CCC-1-2"). | Confirmed | Product owner, 2026-11-28: "here it should add alphabet instead of number" (Big Slitting children) and chose "CCC-A1, CCC-A2" for strips (relayed by the design session; WorkLog SLT-001, SSL-001). App only, no migration: `suggestChildCode` in `src/features/slitting/slitting-math.ts`, `suggestOutputCode` in `src/features/small-slitting/small-slitting-math.ts`. |
| DEC-042 | Small slitting strip IDs use letters after the coil ID: `{coil}{letter}` (CCC-1A, CCC-1B … CCC-1Z, then CCC-1AA), continuing after the highest letter used. Waste and Tolerance waste keep `{coil}-W{n}`. Big Slitting keeps numbers (`{parent}-{n}`). Suggestion only: the operator can type over it, and the database still refuses any ID already used (FR-SSL-005). | Replaced by DEC-043 (2026-11-28) | Product owner, 2026-11-27: "use alphabets instead" (asked whether Big Slitting uses a numeric suffix). App only, no migration; `suggestOutputCode` in `src/features/small-slitting/small-slitting-math.ts`. |
| DEC-041 | Small slitting V2 (docs/29, FR-SSL-001–023):
<br>• Exactly like Big Slitting V2, with a rolled coil as the parent and strips as the outputs: tabs Available coils / Inventory / History; bookkeeping only (one save records the whole coil); the shared Big Slitting tolerance and automatic Tolerance waste; unique codes across every table.
<br>• Strip thickness is copied from the rolled coil; its weight in is the weight after washing.
<br>• Strip weights are prefilled from widths: the waste is weighed first, the rest is shared by width ratio (shown), and any strip weight can be typed over.
<br>• Waste has no width. The remaining width is recorded as Small slitting waste (`docs/14` item 5).
<br>• Inventory: strips waiting for Pipe making, grouped by width, with a Width dropdown and a Sort dropdown (width then thickness, or newest first). | Confirmed | Product owner, 2026-11-21: strip IDs "yes", widths "yes can be", "yes strip weight", "just record as small slit waste"; 2026-11-24: "small slit will be exactly like big slitting"; 2026-11-25: Big Slitting bookkeeping, no width bar and Inventory apply; 2026-11-26: "calculate ratio of weight from width … before waste weight is required …", "WASTE DOES NOT REQUIRE WIDTH", "CALCULATE THE RATIOS AS WELL USING PURPOSED FORMULA", width filter "AS A DROPDOWN", "SOM SAME WIDTH RECORD CAN BE SEEN AND TOTAL NUMBER OF INVENTORY", "OPTION TO SORT BY WIDTH AND THEN BY THICKNESS"; 2026-11-27: "yes proceed". |
| PROP-013 | Small slitting migration: `small_slitting_operations`, `small_slitting_outputs`, `add_small_slitting_outputs`, one code space across tables, movement types (FR-SSL-002–020). | Approved; applied 2026-11-27 16:09 PKT | DEC-041. Migration `20261127150000_small_slitting.sql`, applied after the product owner's "yes" to "merge and apply PROP-013". |
| PROP-014 | Pipe making migration: `pipe_machines` (mold_id, gauge_id), `pipe_molds`, `pipe_gauges`, `pipe_machine_operators`, `pipe_runs` (copies mold and gauge), `pipe_run_strips`, `pipe_bundles`, `pipe_bundle_allocations`, `pipe_bundle_day_counters`, `pipe_bundle_corrections`, `pipe_machine_carryover`, logs, `private.pipe_admins` / `private.pipe_dgms`; `small_slitting_outputs.remaining_kg` and status `in_process`; functions `load_pipe_strip`, `remove_pipe_strip`, `add_pipe_bundle(p_machine_id, …)`, `finish_pipe_run`, `cancel_pipe_run`, `correct_pipe_bundle`, `save_pipe_machine`, `save_pipe_mold`, `save_pipe_gauge`, `set_machine_setup`, `assign_pipe_operator`, `unassign_pipe_operator(p_user_id, p_machine_id)`, `list_pipe_operator_candidates`, `my_pipe_access` (roles admin / dgm / operator / viewer); movement types `pipe_making`, `pipe_making_waste`, `pipe_making_correction_in`, `pipe_making_correction_out`; `coil_movements` gains `pipe_run_id`, `pipe_bundle_id`, `pipe_bundle_correction_id`. Seeds M1–M5. Time zone Asia/Karachi (docs/35 §5). | Build approved 2026-11-28; **apply waits for owner approval** (WorkLog PIP-014) | DEC-044 |
| DEC-040 | Cold rolling V2 (docs/28, FR-ROL-001–017):
<br>• One coil per rolling; the coil keeps its ID; one coil in, one coil out.
<br>• Each coil is rolled once (reverses the 2026-11-21 "can be rolled again").
<br>• No target thickness: only the actual thickness (thinner than the thickness in) and the width after rolling (prefilled) are recorded.
<br>• No weighing at rolling: the weight after washing carries forward (overrides FR-PROD-015 and `docs/19` §6/§9 for this stage).
<br>• No machine, passes, length, QC status or scrap weight.
<br>• Tabs Ready to roll (first) / In rolling / Inventory (rolled coils waiting for Small slitting), counted in coils; tap to start, tap to finish. | Confirmed | Product owner, 2026-11-21: "keep", "always one", "one at a time", "two steps", "once", width "keep it prefilled with its original", "no weight record for this", machine/passes "no", "just record rolling for the coil and rolled values"; 2026-11-24: Washing V2 pattern "yes", "roll onced to target thickness no need of roll again"; 2026-11-26: "move ready to roll at first and rename rolled to Inventory", Inventory "ONLY THE ONES WHICH ARE NOT SMALL SLITTED YET AND AVAILABLE FOR SMALL SLITTING", "REMOVE TARGET THICKNESS FIELD"; 2026-11-27: "start building". |
| PROP-012 | Cold rolling migration: `rolling_runs`, `start_rolling`, `finish_rolling`, `rolling` movement type (FR-ROL-002–016). | Approved; applied 2026-11-27 14:54 PKT | DEC-040. Migration `20261127120000_cold_rolling.sql`, applied after the product owner's "yes" to "merge and apply PROP-012". (PROP-011 is unused: it was set aside for the wash-once migration, recorded under DEC-038.) |
| DEC-039 | One-time reset of all factory data on the remote database (docs/23):
<br>• Deletes every receiving entry (with its audit history and correction requests), parent coil, Big Slitting operation and child record, washing record and movement-ledger entry.
<br>• Keeps user accounts, the Big Slitting tolerance setting, the schema, functions, policies and grants.
<br>• No backup is taken. The reset is a migration (`20261127090000_reset_factory_data.sql`) so it is reviewed and applied through the migrations workflow; it is an explicit exception to the rule that posted records are never deleted. | Confirmed | Product owner, 2026-11-27: "NEED TO DELETE ALL DATA", "ON DATABASE"; chose "All factory records" and "No backup"; users and the tolerance setting: "YES THAT STAYS". |
| DEC-038 | Acid pickling / washing V2 (docs/27, FR-WSH-001–020):
<br>• A coil is washed only once; `start_washing` refuses a coil with any washing record (replaces DEC-031's rewash answer).
<br>• One coil per wash, app-side only for now; several coils can be in washing at once.
<br>• Tabs Ready to wash (first) / In washing / Inventory (washed coils waiting for Cold rolling); counts in coils.
<br>• Heavier after washing stays allowed, with the extra kg in the warning.<br>• Migration `20261126170000_washing_once.sql` (approved 2026-11-23; applied to the remote project 2026-11-27 00:16 PKT). | Confirmed | Product owner, 2026-11-23: "already washed should not appear again in list for washing again", migration "approved", design "perfect"; 2026-11-24: "one coil single select washing only", "keep in app for now", more than one "can be in washing"; 2026-11-25: "move ready to wash at start", "washed to inventory"; 2026-11-26: "YES" to building it. |
| DEC-037 | Big Slitting Inventory tab and 25 Nov design fixes (docs/26, FR-SLT-009, 019, 024, 029, 031):
<br>• A third tab, **Inventory**, lists slit coils not yet acid washed (no washing record), read-only, with the coil count and total kg.
<br>• History child rows show the status only; the parent is the header row.
<br>• "Tolerance used" shows "–" for operations completed before PROP-009.
<br>• The Not finished operation's button is **Record the rest**. App only, no migration. | Confirmed | Product owner, 2026-11-25: "add Inventory section where it shows coil which arent yet acid washed"; "remove From AAA"; "remove from there too"; 2026-11-26: "YES" to building the design's remaining changes. |
| DEC-036 | Big Slitting is bookkeeping only (docs/26, FR-SLT-030):
<br>• Every save records the whole parent coil and finishes it: the weight left after the save must be 0 kg or within the tolerance. A save that leaves more is refused.
<br>• There is no In progress state. Operations left unfinished before this rule show as Not finished and can still be finished.
<br>• The width bar is removed from Record outputs (replaces DEC-032's "keep the visibility bar"). Widths are still entered per record. | Confirmed | Product owner, 2026-11-25: "dont allow save if wwight left if greater than tolerance"; "Yes, every save finishes"; "there is no state of inprogress"; "like a book keeping only"; "remove this bar too". |
| DEC-035 | Receiving V2 (docs/25 section 12):
<br>• Two tabs: **Available** (default, only coils not in slitting and not used up) and **History** (all coils with status), replacing the four-way count bar.
<br>• The received date is one line with the save time shown; only the date is stored.
<br>• The review offers **Save & add next** (copies only the optional references entered for the last coil) and **Save & close**.
<br>• Operators will see Available only; until roles exist everyone sees both tabs, behind one access check. | Confirmed | Product owner, 2026-11-23: "keep process very simple and ui ux minified and simplified; keep Available (the ones which are not used up or in progress)"; "operator can see available only"; "save & close / save & add next"; "copy over the optional fields only if any entered for previous coil and keep tag id empty, width, thickness, weight empty and required". |
| DEC-033 | Big Slitting tolerance:
<br>• An operation auto-completes when the weight left is at most 1% of the parent (shortfall only), adding an automatic Tolerance waste record.
<br>• The tolerance is admin-adjustable. Until roles exist, it is fixed in a database settings table that no app user can write, shown read-only, and changed only by a reviewed migration.
<br>• Shipped separately from V2 (PROP-009). | Confirmed | Product owner, 2026-11-23: "1% can be set as threshold for error/waste"; only less; auto-complete; automatic waste record; admin adjustable. Interim storage and shipping order chosen 2026-11-23. |
| DEC-034 | Big Slitting tolerance details (docs/26, FR-SLT-015, 025–029):
<br>• Within tolerance means weight left × 100 ≤ parent weight × tolerance %, compared exactly; a save at or under the tolerance always completes.
<br>• No manual waste record: the database adds the Tolerance waste record (next free `{parent}-W{n}`).
<br>• An in-progress coil already within the tolerance shows **Complete {parent}** when opened, with a "can't be undone" confirmation. This narrows DEC-030's "no Complete button" to this one case.
<br>• Waste IDs are unique like coil IDs.
<br>• Completion can never be undone; a tolerance change never touches completed operations, and each keeps the % it completed under.
<br>• Until roles exist, the % is fixed in the database and read-only in the app (confirms DEC-033). | Confirmed | Product owner, 2026-11-24: "consider under 1 % as auto complete"; exact comparison "yes"; "no manual waste record required for within tolerance completion logic and can give option to complete for within tolerance % on reopen"; "once completed cannot be reverted"; keep % per operation "yes"; unique waste IDs "recommended"; interim setting "yes". |
| DEC-031 | Acid pickling / washing (docs/27):
<br>• Coils keep their IDs.
<br>• One wash = one tank load of one or more coils, with one start time and one reference.
<br>• Weight before = slitting weight, or the weight after the previous wash for a rewash.
<br>• Each coil has its own out time.
<br>• Two steps: Start, then weigh each coil out; coils can be saved one at a time, and the wash finishes automatically when the last coil is saved.
<br>• A coil can be washed again.
<br>• The difference is shown only; a heavier coil is **allowed with a warning**.
<br>• The signed-in user is the operator.
<br>• PROP-007 migration approved: write it and apply it once CI passes. | Confirmed | Product-owner answers in the approved design, 2026-11-21; heavier coil "Allow with a warning"; PROP-007 "Write it and apply it once CI passes". |
| DEC-030 | Big Slitting redesign (docs/26):
<br>• Completion only at exactly 0.000 kg, with no tolerance; any leftover is recorded as a child coil or waste.
<br>• Suggested child IDs `{parent}-{n}` and waste IDs `{parent}-W{n}`.
<br>• No manual Complete button; the database completes the operation on the save that reaches 0 kg.
<br>• Waste always has width > 0 and weight > 0, so no schema change.
<br>• Same compact-row layout and review step as Receiving, using existing schema only. | Confirmed | Product-owner answers, 2026-11-20: "no tolerance"; yes to suggested IDs; yes to waste IDs; "yes remove" (Complete button); "waste will surely have some minor width … and will have weight as well". |
| DEC-029 | Ship the approved Receiving redesign (docs/25) app-side first. Save coil saves the entry, then posts it with `post_receiving_draft()` (idempotent, retried once). An entry whose posting failed shows as Not finished and can be finished from its history sheet. PROP-006 follows in a separate PR. Use `react-native-paper-dates` (JavaScript only, OTA-compatible) for the calendar picker. | Confirmed | Product-owner choice, 2026-11-20. |

## Open decisions

See 14-open-business-decisions.md. When an item is resolved, add a confirmed decision here and update affected docs.
\n\n| DEC-028 | Replace the legacy inventory-coil and batch/output schema with `parent_coils`, `big_slitting_operations`, and `big_slitting_children`. Keep Receiving screens/draft lifecycle, but post directly into `parent_coils`. Child rows distinguish usable coils from waste; both weights reduce calculated parent remaining weight. No batch entity or `inventory_coils` table remains in the target schema. | Confirmed | Direct product-owner instruction, 2026-11-14: “Move all to new db schema i shared.” Canonical details: docs/23-parent-child-coil-ledger.md. Migration and runtime verification pending. |\n