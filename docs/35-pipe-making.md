# Pipe Making — canonical requirements (docs/35)
Stage doc: the one home for FR-PIP requirement text (docs/00 §2a). Copied from the design FRD (User Flow Design/23-11-2026-V2/pipe-making-frd.md) as approved for build on 2026-11-28. Design page: User Flow Design/23-11-2026-V2/pipe-making-flow.html. Factory time zone: Asia/Karachi.

**Status:** V2, **revised 28 Nov 2026**. Covers machines, molds, bundles and three roles:
- **Admin:** adds and edits machines and molds.
- **DGM:** views machines, **attaches the mold** to each machine and assigns operators.
- **Machine Operator:** sees only his machine, its mold and the strips that mold can take. He loads coils into a day-long process, adds bundles as they come off, and finishes the process at the end of the day.

This replaces the 24 Nov version (one save per strip, product list, no machine). No design decision is open. Not built.
**To apply:** migration **PROP-014**, after PROP-013 (Small slitting). Needs product-owner approval.
**Visual reference:** `pipe-making-flow.html` (24 steps: Machine Operator 1–11, DGM 12–19, Admin 20–24). The page is split into sections with headings and dividers (owner 28 Nov: "add proper heading and breaker for different screens and feature"): Machine Operator (sign-in: My machines 1–2, start of day 3, during the day 4–7, end of day 8–10, no machine 11), DGM (12–19; inventory and corrections 13–15, machine setup 17–19), Admin (20–24; molds 21–22, gauges 23–24), with a Sections bar at the top. **For the developer:** `pipe-making-v2-changes.md`. **Background:** §10 Answers and data (answers 1–49, merged from `pipe-making-data.md` on 28 Nov).
**Builds on:** FR-PROD-014 (`app/docs/03`), `app/docs/19` §8, Small slitting V2 (FR-SSL-017, FR-SSL-018). New IDs use FR-PIP-###.

## 1. Decisions

| Date | # | Question | Answer | Recorded as |
|---|---|---|---|---|
| 24 Nov | 1 | Product list? | → **replaced by the mold list (11, 19)** | FR-PIP-030 |
| 24 Nov | 2 | One strip per run? | yes (one strip per batch, 14) | FR-PIP-002 |
| 24 Nov | 3 | Counts, no per-pipe ID? | yes | FR-PIP-010 |
| 24 Nov | 4 | Total weight; difference shown only? | yes | FR-PIP-010, FR-PIP-013 |
| 24 Nov | 5 | No QC checklist? | yes | FR-PIP-010 |
| 24 Nov | 6 | Reason for rejected pipes? | yes | FR-PIP-011 |
| 24 Nov | 7 | Strip ends as waste? | yes | FR-PIP-012 |
| 24 Nov | 8 | One save? | → **start, then finish** | FR-PIP-004, FR-PIP-009 |
| 24 Nov | 9 | Machine number? | → **machine on every batch** (12, 18) | FR-PIP-003 |
| 24 Nov | 10 | Stock / dispatch out of scope? | yes | §6 |
| 28 Nov | 11 | What is a mold? | A pipe size | FR-PIP-030 |
| 28 Nov | 12 | Machine and mold per batch? | Both recorded on every batch; **both preset** for the operator (18, 22) | FR-PIP-003 |
| 28 Nov | 13 | DGM role? | "Setup + admin" → **narrowed by 20** | FR-PIP-020 |
| 28 Nov | 14 | Strips per batch? | One, chosen at start | FR-PIP-002 |
| 28 Nov | 15 | Batch ID? | `DDMMYY-n` (281126-1) | FR-PIP-014 |
| 28 Nov | 16 | Rejects and waste at finish? | yes | FR-PIP-011, FR-PIP-012 |
| 28 Nov | 17 | Two batches on one machine? | No | FR-PIP-005 |
| 28 Nov | 18 | Operator assignment | "dgm will assign operator to a machine so when operator opens app he can see only his machine and potential available small slits to start process on" | FR-PIP-019, FR-PIP-023 |
| 28 Nov | 19 | Mold fields | "admin screen to add the molds and optional width by length mm and its required Code and their small slit size which can only be mold through that" | FR-PIP-030–032 |
| 28 Nov | 20 | Who edits machines | "admin can add edit machines; dgm can only view and assign people to it" | FR-PIP-020–023 |
| 28 Nov | 21 | Which strips the operator sees | "for operator it will show only those small slit available sizes which can be process through his machine assigned to him by dgm" · "operator can start a process on filtered available small slit and finish as i told earlier" | FR-PIP-002, FR-PIP-019 |
| 28 Nov | 22 | Mold on the machine | "mold will already be attached to machine by dgm"; "mention entered size too if any" (the mold's width × length is shown wherever the mold appears) | FR-PIP-003, FR-PIP-025 |
| 28 Nov | 23 | Rejected pipes | "optional rejected pipes" | FR-PIP-011 |
| 28 Nov | 24 | Batches per process | "a process can have multiple batch out of it having its own weight and number of pipes" → one or more batch rows at finish, each with its own ID | FR-PIP-010, FR-PIP-013–016 |
| 28 Nov | — | Start button | "rename to load coil" | FR-PIP-004 |
| 28 Nov | 25 | Day-long process | "can add batches on runtime but process continues till day end producing many batches throughout the day using multiple small slits on that single machine" → one process per machine per day; Load strip adds strips; Add batch saves each batch at once; Finish process at day end. Replaces 24 (batches entered at finish) | FR-PIP-004–015 |
| 28 Nov | 26 | Two buttons | "we can add two options one add batch which takes input and save that to product inventory and other button says end complete which take waste weight" → **Add batch** (to pipe inventory) and **End & complete** (waste weight) | FR-PIP-007, FR-PIP-009, FR-PIP-012, FR-PIP-016 |
| 28 Nov | 27 | Gauge | "add gauge size too selectable from list created by admin" → admin gauge list (name, thickness range); DGM sets one per machine; operator's strips filtered by it | FR-PIP-026, FR-PIP-033, FR-PIP-034 |
| 28 Nov | 28 | Bundle | "add bundle" → what comes off the machine is a **bundle** (Add bundle, bundle IDs); replaces the word "batch" from 28 Nov | FR-PIP-007, FR-PIP-014, FR-PIP-016 |
| 28 Nov | 29 | Start button and screen | "load strip" → **Load strip** (was Load coil): what goes into the machine is a small-slit strip | FR-PIP-003, FR-PIP-004 |
| 28 Nov | 30 | Load button | "operator can load more strip from available strip thinking of adding load button current running process" → a Load button on every ready strip; one tap while a process runs, with Undo | FR-PIP-004a |
| 28 Nov | 31 | Weight left | "it should show remaining weight of the strip in process like deducting the batch weight from strip weight in the process" | FR-PIP-027 |
| 28 Nov | 32 | When a strip is consumed | "and when all strip weight consumed then small slit consumed" | FR-PIP-028 |
| 28 Nov | 33 | Carry-over | "if small slit have pending weight and process is completed then it can be picked next day for remaining weight process" | FR-PIP-029 |
| 28 Nov | 34 | Same calculation everywhere | "keep calculation consistent" → one formula form (loaded − in bundles = left) on card, dialog and End & complete | FR-PIP-027 |
| 28 Nov | 35 | Filter on thickness | "need to filter on gauge and small slit thickness too" → ready strips filtered on mold width **and** gauge thickness, shown as two chips with "{n} not shown" | FR-PIP-002 |
| 28 Nov | 36 | Gauge per mold | "add option to select mold here as the limit are against the pipe size so we can select mold and then enter its lower upper limit" → each gauge belongs to one mold; Add gauge starts with Mold; DGM sees only the attached mold's gauges | FR-PIP-026, FR-PIP-033, FR-PIP-034 |
| 28 Nov | 37 | Standard weight | "add optional standard weight per pipe here" → optional field on Add gauge; shown as a guide in Add bundle | FR-PIP-007, FR-PIP-034 |
| 28 Nov | 38 | Weight tolerance | "standard weight tolerance upper lower limit" → optional lower and upper kg per pipe on the gauge; Add bundle shows weight per pipe green within, amber outside (warning only) | FR-PIP-007, FR-PIP-034 |
| 28 Nov | 39 | Inventory for corrections | "it should show inventory output for any correction" → DGM / admin Inventory tab, Correct bundle with reason, history kept | FR-PIP-016, FR-PIP-016a, FR-PIP-016b |
| 28 Nov | 40 | Operator landing | "operator will see this screen when login" → his machine screen is the first screen; no back arrow | FR-PIP-016c |
| 28 Nov | 41 | Tolerance colours | "if less than limit turn yellow and if higher than limit red" | FR-PIP-007, FR-PIP-016 |
| 28 Nov | 42 | One weight formula | "use consistent weight calculations" → every weight line reads loaded − in bundles = left (per strip, process total, Add bundle) and left − waste = back (End & complete) | FR-PIP-027 |
| 28 Nov | 43 | Operator on several machines | "dgm can assign one operator to two machines so we should display machine cards to operator when he logins" → My machines cards after sign-in; assignment adds instead of moving | FR-PIP-016c, FR-PIP-023 |
| 28 Nov | 44 | Ready strips on My machines | "show ready strips for both machines on my machines" → under each machine card, its ready strips with Load | FR-PIP-016c |
| 28 Nov | 45 | Leftover stays on the machine | "that left over is already loaded onto machine and next day that is going to be processed first" (replaces back to Ready strips) | FR-PIP-029 |
| 28 Nov | 46 | Cards only on My machines | "display machine cards with details only and on click to that machine card open it then show small slits or suggest a flow as currently if there are alot in smal slit lot" → details-only cards; strips on the machine screen, oldest first, with search and the filter line | FR-PIP-016c, FR-PIP-019 |
| 28 Nov | 47 | Compact machine screen | "optimize the screen a bit so screen have more coils shown" | FR-PIP-019 |
| 28 Nov | 48 | Process start from leftover | Developer Q1 (via Team Lead): bundle needs a process id → `add_pipe_bundle` takes the machine; it starts the day's process from leftover strips | §5 Data |
| 28 Nov | 49 | Cancel with leftover | Developer Q2 → leftover strips stay on the machine; strips loaded this process go back to Ready | §5 Data |
| 28 Nov | 50 | Waste over last strip | Developer Q3 → waste taken last-loaded first; more than left refused | §5 Data |
| 28 Nov | 51 | Correction, running | Developer Q4 → heavier from strips in load order, lighter back to the bundle's strips; new table `pipe_bundle_allocations` | §5 Data |
| 28 Nov | 52 | Correction, completed | Developer Q5 → heavier lowers waste (not below 0), lighter raises it | §5 Data |
| 28 Nov | 53 | Movement direction | Developer Q6 → two correction movement types, quantity stays > 0, no new column | §5 Data |
| 28 Nov | 54 | Unassign signature | Developer Q7 → `unassign_pipe_operator(p_user_id, p_machine_id)` | §5 Data |
| 28 Nov | 55 | Users with no role | Developer Q8 → role `viewer`: admin / DGM view read-only (as already in §5) | §5 Data |
| 28 Nov | 56 | Gauge copy | Developer Q9 → the process copies the gauge like the mold; tolerance state empty with no standard weight | §5 Data |
| 28 Nov | 57 | Movement direction (revised) | Developer Q6 revised (reuse types + direction column) → kept: direction in the type, no direction column; adds pipe run, bundle and correction id columns like washing and rolling | §5 Data |
| 28 Nov | 58 | Undo on leftover strip | Developer (a) → a strip still loaded from an earlier day can't be undone | §5 Data |
| 28 Nov | 59 | Gauge keeps its mold | Developer (b) → yes; add a new gauge for another mold | §5 Data |
| 28 Nov | 60 | Clear machine setup | Developer (c) → null mold clears mold and gauge | §5 Data |
| 28 Nov | 61 | Undo window | Developer (d) → "until the next bundle" is checked by bundle count | §5 Data |
| 28 Nov | 62 | Operator candidates | Developer (e) → every app user except admins and DGMs, until roles exist (owner to confirm) | §5 Data |
| 28 Nov | — | Layout | "align screen side by side", "keep screen align": phones in a row line up on every flow page | design pages |
| 28 Nov | — | Search position | "move search bar down to machine name": search sits under the machine card | FR-PIP-019 |

**Closed by the designer ("no decision pending"):**
- **Process start from a leftover strip (28 Nov, dev Q1):** when a machine has strips still loaded from an earlier day, the first Load strip **or** Add bundle of the day starts the process with those strips first.
- **Cancel with a leftover strip (dev Q2):** Cancel process returns strips loaded in this process to Ready strips; strips that were still loaded from an earlier day stay loaded on the machine.
- **Waste larger than the last strip (dev Q3):** waste is taken from the loaded strips, last loaded first; more than the total left is refused ("Only {left} kg left in the process").
- **Correcting a bundle while the process runs (dev Q4):** a heavier bundle takes the extra from the loaded strips in load order (refused above what is left); a lighter bundle gives the weight back to the strips that bundle used, last first, and a used-up strip becomes loaded again.
- **Undo on a leftover strip (dev a):** a strip still loaded from an earlier day can't be removed with Undo; it stays on the machine until used up or the process completes.
- **Gauge and mold (dev b):** a gauge keeps its mold; for another mold the admin adds a new gauge.
- **Clearing a machine (dev c):** removing the mold also removes the gauge (same rule: no process running, nothing still loaded).
- **Who can be an operator (dev e):** until roles exist, the DGM can assign any app user who is not an admin or DGM.
- **Correcting a bundle after completion (dev Q5):** heavier means less waste (refused if waste would go below 0); lighter means more waste.
- **Bundle ID:** `DDMMYY-n`, given when each bundle is saved; the date is the factory date (Asia/Karachi), and n counts bundles saved that day across all machines.
- **Times:** logged by the server, not typed.
- **Nothing is deleted:** machines, molds and gauges are only made inactive; bundle corrections keep a history.
- **Operators and machines:** an operator can work on several machines; a machine can have several operators (shifts). Assigning adds a machine and never moves the operator off his others.
- **Shift handover:** any operator of a machine can load strips, add bundles and complete its process.
- **Matching:** strip width = the machine's mold strip width (exact, mm); strip thickness within the machine's gauge (inclusive). Gauges belong to a mold, and gauges of the same mold may not overlap.
- **Mold and gauge changes:** only while no process runs on the machine and no strip is still loaded on it.
- **Unusable strips:** a strip no machine can take is not offered to operators; the admin and DGM see it marked "No machine for {w} mm".
- **Until roles exist:** the admin and DGM lists are kept by migration.
- **Layout (design pages):** each phone is shown first and its caption below, so phones in a row line up.

## 2. Requirements — Machine Operator

| ID | Requirement | Priority | Verify by |
|---|---|---|---|
| FR-PIP-019 | **Operator machine screen.** Opened from My machines (FR-PIP-016c), or directly when the operator has one machine. There are no tabs, no other machines and no history. The **machine card** shows the name with status Free or "Running since {HH:mm}"; one line "{mold code} {width × length mm, if entered} · {gauge} {lower}–{upper} mm"; and "Today: {n} bundles · {pipes} pipes · {kg} kg" or "Today: no process yet". While a process runs, the card adds one line per loaded strip ("{strip} {loaded} − {in bundles} = {left}" with the left kg), a line "Left in process: {loaded} − {in bundles}" with the total left, and two buttons, **Add bundle** and **End & complete**. A strip still loaded from an earlier day shows "Still loaded: {strip} · used first next process" (FR-PIP-029). Search (strip ID) sits under the card (owner: "move search bar down to machine name"). The list header is one line: "Ready · {n} · {width} mm · {lower}–{upper} mm · {n} hidden · oldest first". Ready strips are listed **oldest slit first**, each with a **Load** button (FR-PIP-004a); rows are 42 dp. **Bundles today** follow (ID, time, pipes, kg, newest first). If the machine has no mold: "No mold on {machine}. Ask the DGM." (owners: "display machine cards with details only…", "optimize the screen a bit so screen have more coils shown") | P0 | UI |
| FR-PIP-001 | **Admin / DGM view:** three tabs with counts: **Ready strips** (opens by default), **On machine** (running processes) and **Inventory** (pipe bundles). Search covers strip ID, bundle ID or machine. | P1 | UI |
| FR-PIP-002 | **Ready strips** are Small slitting strips with status `available` that are not loaded in any process, newest first. The operator sees only strips his machine can process: width equal to the strip width of his machine's mold **and** thickness within his machine's gauge range (FR-PIP-026). With no gauge set, only the width rule applies. Under the list header, two chips show the active filter, **Width {w} mm** (mold) and **Thickness {from}–{to} mm** (gauge), followed by "{n} not shown" (28 Nov, owner: "need to filter on gauge and small slit thickness too"). The admin and DGM see all of them; a strip no machine's mold can take shows "No machine for {w} mm". Empty (operator): "No more strips ready for {machine} today." | P0 | UI / API |
| FR-PIP-003 | The **Load strip** screen (title renamed from "Start batch", 28 Nov) shows the strip card, the machine and the mold (both locked) and a time line. The line reads "Starts today's process on {machine} when you tap Load coil: {date, time}" for the first coil, or "Adds to the process running on {machine} since {HH:mm} (coil {n})" for later coils. The admin and DGM choose a machine whose mold takes the strip's width. | P0 | UI / DB |
| FR-PIP-004 | **Load strip** (28 Nov, owner: "rename to load coil"). With no process running on the machine, it **starts the process** (start time from the server) and loads the strip. With a process running, it **adds the strip** to that process. Either way the strip leaves Ready strips at once (status `in_process`). It becomes `consumed` only when bundles have used all its weight (FR-PIP-028), and goes back to `available` with its weight left if the process completes first (FR-PIP-029). Toasts: "{strip} loaded on {machine}. Process started at {HH:mm}." / "{strip} loaded on {machine} (coil {n})." | P0 | UI / DB |
| FR-PIP-004a | **Load button on each ready strip** (28 Nov, owner: "operator can load more strip from available strip … adding load button"). Every row in Ready for {mold} · {gauge} ends with a **Load** button (rows are not tappable). With no process running, Load opens the **Load strip** screen, because it starts the day's process. With a process running, Load adds the strip **at once**, with no extra screen. Toast: "{strip} loaded on {machine} (strip {n})." with **Undo**; Undo works until the next bundle is saved, the same rule as FR-PIP-008. | P0 | UI / DB |
| FR-PIP-005 | **One running process per machine** (28 Nov, owner: "process continues till day end producing many batches throughout the day using multiple small slits on that single machine"). It runs until **End & complete**, normally at the end of the day. A strip can be loaded only once. If the strip was just loaded elsewhere: "{strip} was just used by someone else." | P0 | DB / UI |
| FR-PIP-006 | **On machine** (admin / DGM) lists running processes: "{machine} · {coils loaded} coils", "{operator who started} · {mold code} · since {HH:mm}", running time, kg loaded. Tapping one opens its detail: coils, bundles, and Add bundle / End & complete. | P1 | UI |
| FR-PIP-007 | **Add bundle** (28 Nov, owner: "can add batches on runtime"): any time while the process runs, a dialog asks for **pipes** (whole number > 0) and **weight** (kg, > 0, at most 3 decimals). When the machine's gauge has a standard weight, a line under the fields shows **weight per pipe** = weight ÷ pipes ("Per pipe: 660 ÷ 48 = 13.75 kg", with "Standard 13.75 kg · tolerance 13.40–14.10 kg"). Within the tolerance it is **green** with a tick; **below** the lower limit it turns **yellow** ("Below tolerance: {x} kg per pipe, limit {lower}"), **above** the upper limit **red** ("Above tolerance: {x} kg per pipe, limit {upper}") (owner 28 Nov: "if less than limit turn yellow and if higher than limit red"). Inventory tags such bundles "Below" (yellow) or "Above" (red). This is a warning only: the bundle can still be saved, and the value is stored with the bundle. It shows "This bundle gets {ID}" and "Saved at once with the time. It can't be edited afterwards." **Save bundle** saves it immediately to **pipe inventory** with the server time. Toast: "Bundle {ID} saved to inventory: {pipes} pipes · {kg} kg." Bundles belong to the process, not to one coil. | P0 | UI / DB |
| FR-PIP-008 | **Mistakes before bundles.** **Cancel process** (on End & complete) is offered only while no bundle has been saved; it returns every loaded strip to Ready strips and frees the machine. A strip loaded by mistake can be taken off ("Remove coil", which returns it) only until the next bundle is saved. | P1 | UI / DB |
| FR-PIP-009 | **End & complete** (end of day; owner 28 Nov: "other button says end complete which take waste weight") shows machine · mold, running time, strips loaded (IDs and kg) and bundles (count, pipes, kg; already in inventory), then the **waste weight** (FR-PIP-012), **rejected pipes** (FR-PIP-011) and folded reference and remarks. The button is **Review and complete**. The finish time is logged by the server. At least one bundle is needed to finish; otherwise only Cancel process is offered. | P0 | UI / DB |
| FR-PIP-010 | A process that is still running after midnight stays running. The card then shows "Since yesterday {HH:mm}" in amber, so it gets finished. Bundles saved after midnight get the new day's IDs. | P1 | UI |
| FR-PIP-011 | **Rejected pipes (optional)**, once per process: a whole number ≥ 0; empty means 0 (28 Nov: "optional rejected pipes"). When > 0, one reason is required: Dent, Weld, Size or Other (Other needs a note, ≤ 200 characters). | P0 | UI / DB |
| FR-PIP-012 | **Waste weight** (strip ends), once per process, entered on End & complete: required, kg ≥ 0 (0 if none), at most 3 decimals. | P1 | UI / DB |
| FR-PIP-013 | **Check before completing** shows coils (count, kg), bundles (first … last ID), pipes and kg, rejected and reason, waste, the strip that **stays loaded on the machine** with its weight (FR-PIP-029) and the time. Warning: "Waste and rejects can't be edited after completing. Batches are already in inventory." Buttons: **Complete process** / **Back to edit**. | P0 | UI |
| FR-PIP-014 | **Bundle ID** `DDMMYY-n`, given when the bundle is saved. DDMMYY is the save date in factory time; n counts bundles saved that day across all machines and restarts daily. IDs are unique and never reused or changed. | P0 | DB |
| FR-PIP-015 | **Completing**, in one transaction: locks the process; checks it is `in_process` and has at least one bundle; stores rejects, waste and the finish time; writes the waste movement. Afterwards the machine is free and its mold can be changed. Toast: "Process on {machine} completed: {n} batches · {pipes} pipes in inventory." | P0 | DB / E2E |
| FR-PIP-016 | **Inventory** (admin / DGM tab, was "Made") lists pipe bundles newest first; bundles outside the weight tolerance are marked amber, and tapping one opens it (FR-PIP-016a): bundle ID and time; "{machine} · {mold code}"; pipes; kg. Read-only except Correct bundle (FR-PIP-016a). | P1 | UI |
| FR-PIP-016a | **Bundle corrections (DGM, admin)** (28 Nov, owner: "it should show inventory output for any correction"). Tapping a bundle in Inventory opens it. **Correct bundle** changes **pipes** and/or **weight**, shows the old values ("Pipes (was 30)"), re-checks the weight per pipe against the gauge tolerance, and requires a **reason** (≤ 200 characters). The effect is shown: while the process runs, a weight change moves Left in process (refused if it would go below 0); after End & complete, it is booked against that process's waste (refused if waste would go below 0). The bundle ID never changes. Toast: "{ID} corrected: {pipes} pipes · {kg} kg." | P0 | UI / DB |
| FR-PIP-016b | **Bundle history:** the bundle detail lists every change, newest first: "Corrected pipes 30 → 31 · {date time} · {who} · \"{reason}\"" and the original "Saved {pipes} · {kg} · {who}". Corrected bundles show a **Corrected** tag in Inventory. Nothing is deleted. Totals and Home use the corrected values. | P1 | UI / DB |
| FR-PIP-016c | **Operator landing** (28 Nov, owners: "operator will see this screen when login"; "dgm can assign one operator to two machines so we should display machine cards to operator when he logins"). After sign-in a Machine Operator sees **My machines**: one card per assigned machine, showing name, status (Free or Process running), "Mold {code} · {size} · Gauge {name}", "{n} strips ready ({w} mm)" or, while running, "Since {HH:mm} · {n} strips · {kg} kg left in process", and today's output, with **Open {machine}**. Cards show **details only** (owner 28 Nov: "display machine cards with details only and on click to that machine card open it then show small slits"): status (Free or "Running since {HH:mm}"), mold, size and gauge, ready strips (count, kg, width) or the weight left in the process, and today's output. Tapping a card opens that machine with its ready strips. This replaces the strip lists under each card (answer 45). Tapping the card header opens that machine's screen (FR-PIP-019), with a back arrow to My machines. With exactly one machine he lands directly on it, with no back arrow. The Home tab is My machines; he never sees the six-process Home. | P0 | UI |
| FR-PIP-017 | × on Load strip, Add bundle or End & complete with anything entered asks "Discard this entry?"; the process keeps running. | P2 | UI |
| FR-PIP-018 | `started_by`, `loaded_by` (per coil), `created_by` (per bundle) and `finished_by` are the signed-in users. Any operator of the machine can load strips, add bundles and finish (shift handover). | P1 | DB |

## 3. Requirements — DGM and admin

| ID | Requirement | Priority | Verify by |
|---|---|---|---|
| FR-PIP-020 | **Permissions (28 Nov):** the **admin** adds and edits machines and molds, and can do everything the DGM does. The **DGM** views machines and molds, **attaches a mold to each machine** and **assigns operators**. Machine Operators see neither settings page. The database refuses changes from anyone else. | P0 | UI / DB |
| FR-PIP-021 | **Settings → Machines:** each machine shows its name, "{mold code} · {operators}" (or "No mold" / "no operator") and status (Busy, Free or Inactive). Only the admin sees **Add machine**. Tapping a row opens the machine's mold-and-operators screen (DGM and admin); the admin can also open the machine form. | P1 | UI |
| FR-PIP-022 | **Machine form (admin):** name (required, 1–10 characters, unique ignoring case), note (optional, ≤ 60), Active. A machine with a running process can't be made inactive: "M1 has a process running. Finish or cancel it first." Machines are never deleted. | P1 | UI / DB |
| FR-PIP-023 | **Operators of a machine (DGM, admin):** the machine's name, note and status are shown read-only. Below them, the assigned operators ("since {date}"), each with ×, and **Assign operator**, which opens a list of Machine Operators: unassigned first, then the rest with their current machines ("also on M2 · stays there"). **Save operators** applies the changes. An operator can be assigned to **several machines** (owner 28 Nov: "dgm can assign one operator to two machines"); adding a machine never removes his others. A running process is not affected. | P0 | UI / DB |
| FR-PIP-025 | **Mold attached (DGM, admin):** on the machine's screen, **Mold attached** shows "{code} · {width × length mm if entered}" and "For {w} mm strips". It opens a list of active molds (code, size, strip width; the current one marked "attached now"); the choice is saved with **Save {machine}**. One mold per machine. Changing it is refused while a process runs on the machine: "Finish the process on {machine} before changing the mold." The same mold may be on several machines. A machine's operators see only strips of its mold's strip width. | P0 | UI / DB |
| FR-PIP-026 | **Gauge on the machine (DGM, admin)** (28 Nov, owner: "add gauge size too selectable from list created by admin"). Under Mold attached, **Gauge** shows "{name} · {from}–{to} mm" and opens the active gauges **of the attached mold**, sorted by thickness. Changing the mold clears the gauge. It is saved with **Save {machine}**, at most one gauge per machine, and can't be changed while a process runs. The machine card shows "Gauge {name} · {from}–{to} mm", and Load strip shows it locked. |
| FR-PIP-033 | **Settings → Gauges (admin; DGM read-only):** rows "{mold code} · {name} · {lower}–{upper} mm", the machines using it, and Active or Inactive; sorted by mold, then thickness; **Add gauge**. |
| FR-PIP-034 | **Gauge form (admin)** (28 Nov, owner: "add option to select mold here as the limit are against the pipe size so we can select mold and then enter its lower upper limit"): **Mold** first (required, from active molds), then **Name** (required, 1–10 characters, unique ignoring case, e.g. 16 G), **Lower limit** and **Upper limit** (mm, required, > 0, at most 2 decimals, lower ≤ upper; owner 28 Nov: "admin can create gauges and their upper and lower limit in mm so our filter can work for operator to see available small slits based on his machine and machines gauge"), Active. The name is unique within the mold. Ranges of active gauges of the **same mold** may not overlap: "Overlaps SQ-50 · 16 G (1.45–1.65 mm)." **Standard weight per pipe** (kg, optional, > 0, at most 3 decimals; 28 Nov, owner: "add optional standard weight per pipe here"). **Tolerance lower** and **upper** (kg per pipe, optional, only with a standard weight; lower ≤ standard ≤ upper; owner: "standard weight tolerance upper lower limit"). The preview reads "SQ-50 · 16 G · 1.45–1.65 mm · 13.75 kg/pipe (13.40–14.10)". |
| FR-PIP-027 | **Weight left in the process** (28 Nov, owner: "it should show remaining weight of the strip in process like deducting the batch weight from strip weight"). The running card lists each loaded strip as "{loaded} − {in bundles} = {left} kg" with the left kg on the right. It then shows **Left in process** = strips loaded − bundles saved, with the formula underneath ("2,594 loaded − 1,211 in bundles"). The Add bundle dialog shows the value after the bundle ("1,268 loaded − 660 in bundles" = 608 kg). End & complete shows the same value. The formula has the same form everywhere (owner: "keep calculation consistent"). | P0 | UI |
| FR-PIP-028 | **Bundles use up strips in load order** (owner: "when all strip weight consumed then small slit consumed"). Each bundle's weight is taken from the earliest-loaded strip that still has weight, and then from the next one. A strip whose weight reaches 0 becomes **consumed** at once and shows "used up · consumed". A bundle may not weigh more than the weight left in the process: "Only {left} kg left in the process. Load another strip first." | P0 | DB / UI |
| FR-PIP-029 | **Weight left at completion stays on the machine** (owners 28 Nov: "if small slit have pending weight and process is completed then it can be picked next day for remaining weight process"; "that left over is already loaded onto machine and next day that is going to be processed first"). On End & complete the waste weight is taken from the open strip. A strip that still has weight is **not consumed** and **stays loaded on that machine** with what is left ("Stays loaded on M3: DDD-B1 · 113 − 40 = 73 kg"). It is not in Ready strips. The machine card shows "Still loaded on M3: DDD-B1 · 73 of 1,326 kg · used first in the next process". The next process on that machine starts with it as strip 1 (the first Load strip or Add bundle starts the process), and bundles use it first. While a strip is still loaded, the machine's mold and gauge can't be changed. Strips loaded − bundles − waste − left on machine = 0. | P0 | DB / UI |
| FR-PIP-024 | A Machine Operator with no machine sees "No machine assigned — Ask the DGM to assign you to a machine." His machine appears on the next refresh after he is assigned. | P1 | UI |
| FR-PIP-030 | **Settings → Molds:** each row shows the code, width × length (if given), "For {w} mm strips", and Active or Inactive. Sorted by strip width, then code. Only the admin sees **Add mold** and can edit. When some ready strip widths have no active mold, a line under the list says so: "No active mold takes 150 mm strips…". | P1 | UI |
| FR-PIP-031 | **Mold form (admin):** **Code** (required, 1–20 characters, unique ignoring case, e.g. RT-4060); **Width** and **Length** (mm, optional, > 0, at most 2 decimals; Length needs Width); **Strip width** (mm, required, > 0, at most 2 decimals), the only strip width this mold takes; Active. The preview shows "RT-4060 · 40 × 60 mm · for 200 mm strips". | P1 | UI / DB |
| FR-PIP-032 | Every process copies the mold's code, width, length and strip width at start, so later edits change only future bundles. Molds are never deleted. | P1 | DB |
| FR-PIP-040 | Changes to machines, molds and assignments record who made them and when. | P2 | DB |

## 4. Messages

| Situation | Message |
|---|---|
| Operator without machine | "No machine assigned — Ask the DGM to assign you to a machine." |
| Nothing ready for the operator | "No strips are ready for your machine." |
| Process still running after midnight | Card: "Since yesterday {HH:mm}" (amber) |
| Machine taken meanwhile | "{machine} was just started by someone else." |
| Strip taken meanwhile | "{strip} was just used by someone else." |
| Wrong strip width | "Mold {code} takes {w} mm strips." (database guard; the app never offers it) |
| Not your machine | "You aren't assigned to {machine}." (database guard) |
| Make inactive while busy | "{machine} has a process running. Finish or cancel it first." |
| Duplicate code / name | "This code already exists." / "This name already exists." |
| Bundle saved | "Bundle 281126-1 saved to inventory: 48 pipes · 660 kg." (button: **Save bundle**) |
| Process finished | "Process on M3 completed: 4 bundles · 180 pipes in inventory." |
| Finish with no bundle | Only Cancel process is offered |

## 5. Data (PROP-014, revised 28 Nov)

| Item | Specification |
|---|---|
| `public.pipe_machines` | `id`, `name` (unique on `lower(name)`, 1–10 characters), `note` (≤ 60), **`mold_id → pipe_molds null`** and **`gauge_id → pipe_gauges null`** (set by the DGM), `setup_at`, `setup_by`, `is_active`, `created_at/by`, `updated_at/by`. Seed M1–M5. Mold changes are logged in `pipe_machine_mold_log`. |
| `public.pipe_machine_operators` | primary key (`user_id`, `machine_id`) (an operator may have several machines), `user_id → auth.users`, `machine_id → pipe_machines`, `assigned_at`, `assigned_by`. History of changes is kept in `pipe_machine_operator_log` (user, from machine, to machine, at, by). |
| `public.pipe_molds` | `id`, `code text` (unique on `lower(code)`, 1–20 characters), `width_mm numeric(10,2) > 0 null`, `length_mm numeric(10,2) > 0 null` (check: length needs width), `strip_width_mm numeric(10,2) > 0 not null`, `is_active`, `created_at/by`, `updated_at/by`. |
| `public.pipe_gauges` (28 Nov) | `id`, **`mold_id → pipe_molds not null`**, `name text` (unique on (`mold_id`, `lower(name)`), 1–10 characters), `thickness_from_mm`, `thickness_to_mm` (numeric(6,2) > 0, from ≤ to), `std_weight_per_pipe_kg numeric(18,3) > 0 null`, `std_weight_min_kg`, `std_weight_max_kg` (numeric(18,3) null; set only with the standard; min ≤ standard ≤ max), `is_active`, `created_at/by`, `updated_at/by`. Exclusion constraint: no overlapping ranges among active gauges of the same mold. `set_machine_setup` requires `gauge.mold_id = p_mold_id`. A gauge keeps its mold once created; `save_pipe_gauge` refuses a mold change ("Add a new gauge for the other mold", dev b). |
| `public.pipe_runs` (the process; one running per machine) | `machine_id`, `mold_id` and copies `mold_code`, `mold_width_mm`, `mold_length_mm`, `mold_strip_width_mm`; `gauge_id` and copies `gauge_name`, `gauge_from_mm`, `gauge_to_mm`, `gauge_std_weight_kg`, `gauge_std_min_kg`, `gauge_std_max_kg` (taken at start, like the mold, FR-PIP-032; dev Q9); `status` (`in_process` / `finished` / `cancelled`); `started_at/by`, `finished_at/by`, `cancelled_at/by`; `rejected_qty int ≥ 0 default 0`, `rejection_reason` (required iff > 0), `rejection_note`, `waste_weight_kg`, `reference`, `remarks`, start and finish idempotency keys. Partial unique index: `machine_id` where `in_process`. Finished and cancelled runs are immutable. |
| `public.pipe_run_strips` (28 Nov) | `id`, `run_id`, `strip_id` (unique among non-removed rows), `seq`, copies `strip_thickness_mm`, `strip_width_mm`, `strip_weight_kg`, `loaded_at/by`, `removed_at/by` (only before the next bundle). Loading sets the strip `in_process`; removing sets it back to `available`. |
| `public.pipe_bundles` (28 Nov) | `id`, `run_id`, `bundle_code text unique`, `pipes_qty int > 0`, `weight_kg numeric(18,3) > 0`, `per_pipe_kg` (generated: weight ÷ pipes), `tolerance_state text check in ('within','below','above') null` (set at save and on correction from the run's copied tolerance; null when the gauge has no standard weight), `created_at/by`, `idempotency_key unique`. Immutable. |
| Strip weight (28 Nov) | `small_slitting_outputs` gains `remaining_kg numeric(18,3)` (= `weight_kg` at creation; PROP-014 adds and back-fills it) and the status `in_process`. Ready strips show `remaining_kg`. `pipe_run_strips` gains `start_kg` (remaining at load) and `used_kg`. `add_pipe_bundle` allocates the bundle weight across the run's open strips in `seq` order, refuses if it is more than their total remaining, and sets a strip `consumed` when its remaining reaches 0. `finish_pipe_run` takes the waste from the open strips, last loaded first, and refuses more than their total remaining ("Only % kg left in the process"); each strip with remaining > 0 keeps status `in_process` and is recorded in `pipe_machine_carryover(machine_id, strip_id, remaining_kg)`. The next run on that machine starts with those strips as seq 1…, and `set_machine_setup` refuses while carry-over exists. |
| `public.pipe_bundle_allocations` (28 Nov, dev Q4) | `bundle_id`, `run_strip_id`, `kg numeric(18,3) > 0`; primary key (`bundle_id`, `run_strip_id`). Written by `add_pipe_bundle` (one row per strip the bundle used) and changed by `correct_pipe_bundle`. Gives bundle → strip genealogy. |
| `public.pipe_bundle_corrections` (28 Nov) | `id`, `bundle_id`, `old_pipes_qty`, `new_pipes_qty`, `old_weight_kg`, `new_weight_kg`, `reason text not null` (≤ 200), `corrected_at`, `corrected_by`. Written by `correct_pipe_bundle(p_bundle_id, p_pipes_qty, p_weight_kg, p_reason, p_idempotency_key)` (DGM or admin; locks the bundle and its run; while the run is open: heavier takes the extra from open strips in `seq` order (refused above their total remaining), lighter returns weight to that bundle's allocations, latest `seq` first, setting a `consumed` strip back to `in_process`; after completion: heavier lowers the run's waste (refused below 0), lighter raises it; updates the bundle, its allocations and `tolerance_state`; writes `pipe_making_correction_in` / `_out` movements). `pipe_bundles` gains `corrected boolean default false`. |
| `public.pipe_bundle_day_counters` | `day date primary key`, `last_no`. Inside `add_pipe_bundle`: `insert … on conflict (day) do update set last_no = last_no + 1 returning last_no`. |
| `load_pipe_strip(p_strip_id, p_machine_id, p_idempotency_key)` (Load strip) | Locks the machine and the strip. The strip must be `available`, match the machine's mold strip width (else "Mold % takes % mm strips") and, when the machine has a gauge, have its thickness within the gauge range (else "Gauge % takes % to % mm strips"). The run copies the gauge (name, range, standard weight and tolerance). **Caller:** an operator assigned to the machine, or an admin or DGM, else "You aren't assigned to %". Creates the run if none is `in_process` (copying the mold and gauge), then adds the strip and sets the strip `in_process`. Returns run id and strip number. |
| `remove_pipe_strip(p_run_strip_id)` | Allowed only if the run's bundle count is the same as when the strip was loaded (dev d: by count, not time), and never for a strip that came from carry-over (dev a); sets `removed_at/by` and the strip back to `available`. |
| `add_pipe_bundle(p_machine_id, p_pipes_qty, p_weight_kg, p_idempotency_key)` (dev Q1) | Caller rule as for Load strip. Uses the machine's `in_process` run, or starts one from its carry-over strips (refused if it has neither: "Load a strip first"). Takes the next number from the day counter (factory-time date of `now()`), inserts the bundle and its allocations, and writes one `pipe_making` movement per strip used (strip id and bundle id). Returns the code. |
| `finish_pipe_run(p_run_id, p_rejected_qty, p_rejection_reason, p_rejection_note, p_waste_weight_kg, p_reference, p_remarks, p_idempotency_key)` / `cancel_pipe_run(p_run_id)` | Finish needs at least one bundle. Cancel is allowed only with no bundles; strips loaded in this run go back to `available`, strips that came from carry-over go back to `pipe_machine_carryover` (dev Q2). |
| `save_pipe_machine(...)`, `save_pipe_mold(...)`, `save_pipe_gauge(...)` | Admin only. |
| `set_machine_setup(p_machine_id, p_mold_id, p_gauge_id)` | Admin or DGM; sets mold and gauge together. A null mold clears both mold and gauge (dev c). Locks the machine and refuses while it has an `in_process` run. The mold must be active. Writes the log. |
| `assign_pipe_operator(p_user_id, p_machine_id)`, `unassign_pipe_operator(p_user_id, p_machine_id)` (dev Q7) | Admin or DGM. Assigning adds the machine to the user's machines (other assignments stay); unassigning removes only that machine. Both write the log. |
| `list_pipe_operator_candidates()` | Admin or DGM. Lists every signed-in app user except those in the admin and DGM lists, until roles exist (dev e; access is invite-only). Returns id, display name (`raw_user_meta_data->>'full_name'`, else email) and current machine, for the picker. Display only, never used for authorization. |
| `my_pipe_access()` | Returns the caller's role (`admin` / `dgm` / `operator` / `viewer`) and **machines** (array). `viewer` = in neither list and no assignment: the admin / DGM view, read-only (dev Q8). The app uses it to choose the view. |
| Role lists until the roles migration | `private.pipe_admins(user_id)` and `private.pipe_dgms(user_id)`, seeded by migration. A user who is in neither list and has an assignment is an operator. A user in neither list with no assignment sees the admin / DGM view read-only until roles exist. |
| Movements (dev Q6, revised) | `coil_movements.quantity_kg` stays > 0, and the direction is carried by the type, as in the existing ledger (no direction column). Types: `pipe_making` (one per strip a bundle used), `pipe_making_waste` (at completion), `pipe_making_correction_in` / `pipe_making_correction_out` (weight given back to / taken from strips or waste on a correction). New nullable columns, following the washing/rolling pattern: `pipe_run_id`, `pipe_bundle_id`, `pipe_bundle_correction_id`, each with its index and a branch in `coil_movements_target_check`. |
| RLS | Select for `authenticated` on the tables; no direct writes. |
| Factory time zone | Asia/Karachi (owner, 2026-11-28), one constant in the migration. |

## 6. Out of scope

Pipe dispatch and sales (bundles are kept in pipe inventory, FR-PIP-016); per-pipe serials; QC checklist; pipe length and grade on the bundle; editing anything other than a bundle's pipes and weight; machine downtime; operator shifts and rosters (assignment only).

## 7. Nielsen's 10 heuristics

| # | Heuristic | Where it's met |
|---|---|---|
| 1 | Visibility of system status | Machine card (Free or Running, today's output); running time; bundle ID in review and toast |
| 2 | Match with the real world | His own machine, mold codes as on the floor, ID by date and number |
| 3 | User control and freedom | ×, Cancel bundle, Back to edit |
| 4 | Consistency and standards | Start-then-finish like Washing and Cold rolling; admin / DGM tabs as elsewhere |
| 5 | Error prevention | Only his machine and its mold; only strips the mold takes; times not typed; mold can't change during a bundle; database guards |
| 6 | Recognition rather than recall | Finish repeats machine, mold, strip, start |
| 7 | Flexibility and efficiency | Machine preset; one choice (mold) to start |
| 8 | Minimalist design | Operator: one card and one list, no tabs |
| 9 | Recover from errors | Clear messages for taken machines and strips |
| 10 | Help and documentation | "No machine assigned" says whom to ask; mold preview and strip-width help |

## 8. Acceptance criteria

1. Worker C, assigned to M3 (mold SQ-50 · 50 × 50 mm, for 200 mm strips), sees only M3 with its mold, search under the card, and only the 200 mm ready strips (CCC-A1, DDD-B1). CCC-A2 (250 mm) and CCC-A3 (150 mm) are not listed.
2. The first Load strip on M3 starts the process (server time) and loads CCC-A1; the strip leaves Ready strips. The card shows Process running with Add bundle and End & complete.
3. Add bundle with 48 pipes and 660 kg saves 281126-1 at once (the first of the day); the next bundle anywhere in the factory gets 281126-2. Concurrent saves never share a number.
4. Loading DDD-B1 while the process runs adds it as coil 2; a coil can be removed only until the next bundle is saved.
4a. End & complete at the end of the day shows 2 coils (2,594 kg), 4 bundles (180 pipes, 2,481 kg), 3 rejected (Weld) and 40 kg waste: a difference of −73 kg (2.81%). After finishing, M3 is free and its mold can be changed.
4b. Finish is impossible with no bundle; Cancel process (no bundles) returns every loaded strip.
5. Worker D (also on M3) can add bundles and finish Worker C's process; an operator of M2 can't act on M3 (the database refuses).
6. Starting a strip whose width differs from the machine's mold is refused by the database.
7. The DGM sees Machines without Add machine, opens M3, attaches RT-4060 while M3 is free (refused while running) and assigns Worker B, who moves from M2 to M3. The DGM can't change a machine's name, note or Active, or edit any mold.
7a. Finishing with rejected pipes left empty saves 0 rejected and asks for no reason.
8. The admin adds a mold with code RT-4060, 40 × 60 mm, strip 200 mm. A duplicate code is refused. A mold without a strip width can't be saved.
9. An operator with no machine sees "No machine assigned".
10. A process left running past midnight shows "Since yesterday" in amber; its later bundles get the new day's IDs.
11. Lint, typecheck, `npm test` and `supabase test db` pass (pgTAP: width rule, caller-machine rule, roles, counter, unique indexes, immutability, RLS).

## 9. Gates (not design decisions)

- Product-owner approval to apply PROP-014 (after PROP-009, PROP-012, PROP-013).
- ~~Factory time zone.~~ Asia/Karachi (owner, 2026-11-28).
- Seed data: the mold list (codes, sizes, strip widths), machine names, and who is admin, DGM and Machine Operator.

**Update 2026-11-27 (brand):** `pipe-making-flow.html` uses the brand green; see `branding-frd.md`.

8a. With M3 on gauge 16 G (1.45–1.65 mm), Worker C sees CCC-A1 (1.52 mm) and DDD-B1 (1.49 mm); a 200 mm strip of 1.80 mm is not listed, and loading it is refused by the database.

9a. After bundles of 660 and 551 kg, CCC-A1 shows 57 of 1,268 kg left; bundle 3 (690 kg) uses the 57 kg and 633 kg of DDD-B1, and CCC-A1 becomes consumed.
9b. Completing with DDD-B1 at 113 kg left and 40 kg waste keeps DDD-B1 loaded on M3 with 73 kg; it is not in Ready strips, and the next day's first bundle uses it first.

9c. The DGM opens Inventory, taps 281126-5 (30 pipes, 438 kg, amber), corrects pipes to 31 with a reason, and sees 14.13 kg per pipe within tolerance. The bundle shows Corrected, and its history keeps 30 → 31 with who, when and why.
9d. A Machine Operator signing in lands on his machine screen, with no back arrow.

9e. Worker C, assigned to M3 and M4, sees My machines with two cards after sign-in; Open M3 shows M3's screen with a back arrow. An operator with one machine lands on it directly.

**Update 2026-11-28 (IDs):** examples use the new coil IDs: Big slitting children are letters (CCC-A, AAA-B) and Small slitting strips add a number (CCC-A1). No rule change in Pipe making.

## 10. Answers and data

Merged from `pipe-making-data.md` on 28 Nov 2026 (one home per fact). Answer numbers are kept, so references such as "answers 1–48" still match.

### 10.1 Documented sources

| Source | What it says |
|---|---|
| `app/docs/19` §8 | Small-slit strips are fed into the pipe machine and formed into pipes. The run must identify its input strips and link pipe output to that genealogy. Pipe specification, quantity/yield, serialisation, rejection and QC release remain to be confirmed. |
| `app/docs/03` FR-PROD-014 (P0) | Pipe-making runs identify their input strip material and link produced pipe output to the strip genealogy. |
| `app/docs/06` | Link runs to input strip identities and keep genealogy to the received coil. |
| `app/docs/14` §2 items 6–7 | Open: mandatory pipe attributes; per-pipe serial or batch/quantity; strip-to-pipe allocation; checks, rejection reasons, release approvals. |
| PMS `PipeProductionDB` | JobID, ProductCode, PipeSize, WallThickness, PipeLength, Grade, VisualInspection, DiameterCheck, ThicknessCheck, LengthCheck, AcceptedQty, RejectedQty, RejectionReason, QCStatus |
| PMS `ProductsDB` | ProductCode, Description, PipeSize, WallThickness, PipeLength, Grade, StdWeightPerPipe, IsActive |

**Input:** a strip from Small slitting (status `available`), with its code, thickness, width and weight.

### 10.2 Product-owner answers (2026-11-24)

| # | Question | Answer | Means |
|---|---|---|---|
| 1 | Product list (size, wall thickness, length, grade) picked, not typed? | yes | Admin-kept product list, like PMS ProductsDB |
| 2 | Strips per run | yes | One strip per run, tap to start, like the other processes |
| 3 | Pipe ID or batch? | yes | Batch: one record per run with accepted and rejected counts; no per-pipe serial |
| 4 | Pipe weight? | yes | Total weight of accepted pipes is weighed; difference from the strip weight shown only |
| 5 | Separate QC checks? | yes | None recorded separately; only accepted and rejected counts |
| 6 | Rejected pipes: reason needed? | yes | One reason per run: Dent, Weld, Size, Other (Other needs a note) |
| 7 | Leftover strip ends recorded? | yes | Pipe making waste, optional weight |
| 8 | Two steps or one save? | yes (one save) | One save with start and end time |
| 9 | Machine number? | no | Not recorded |
| 10 | Stock / dispatch after pipe making? | yes (out of scope) | Not designed now |

### 10.3 Closed by the designer ("no decision pending")

- Until roles exist, the product list is loaded by a reviewed migration and shown read-only in Settings → Products (same as the slitting tolerance, DEC-033).
- Products matching the strip width are listed first; no product is blocked for a strip.
- Rejected pipes aren't weighed; the review difference includes them.
- Migration: **PROP-014**, after PROP-013.

### 10.4 Update 2026-11-28: machines, molds and the DGM

Owner: "Role DGM Deputy General Manager (Operation Manager). Factory have 5 machines which can have different molds set like 25mm by 25mm so a dgm can create these molds list and can add/edit machines". More steps to come (the operator's run).

| # | Question | Answer | Means |
|---|---|---|---|
| 11 | What is a mold? | Mold = pipe size | Pipe shape and size: round (outer diameter) or square/rectangle (e.g. 25×25, 40×20 mm). Wall thickness comes from the strip's thickness. **The mold list replaces the product list** of answer 1 / FR-PIP-003, FR-PIP-011. |
| 12 | How do machines and molds go together? | Operator picks both | On each run the operator picks the machine and the mold; no "current mold" is kept on the machine. **Reverses answer 9** (machine number: no). |
| 13 | DGM role? | Setup + admin | DGM manages machines (add / edit; 5 today) and the mold list, and sees everything an admin sees. Operators can't change setup. |

Owner, 28 Nov (second message): "next role MAchine Operator — he choose the machine and mold size list provided by dgm that is process start which log startdatetime as well; on finish process operator will enter the pipe quantity and wight of the batch and auto generate batch id like date=btach-1".

| # | Question | Answer | Means |
|---|---|---|---|
| 14 | Strips per batch? | One strip at start | The batch is linked to one strip, so pipes trace back to the received coil. |
| 15 | Batch ID format? | Compact `281126-1` | `DDMMYY-n`, n = batches finished that day across all machines; restarts daily. |
| 16 | Anything else at finish? | Also rejects and waste | Rejected pipes with one reason (Dent, Weld, Size, Other) and optional strip-end waste kg, as on 24 Nov. |
| 17 | Two batches on one machine? | No, one at a time | A busy machine can't be chosen. |

**Replaced from 24 Nov:** answer 1 (product list → mold list), answer 8 (one save → start, then finish), answer 9 (no machine → machine on every batch). Section 3 (product list, PROP-014 products) is superseded by `pipe-making-frd.md` §4.

Status: design revised 28 Nov; `pipe-making-flow.html` (12 steps), `pipe-making-frd.md` (FR-PIP-001–040) and `pipe-making-v2-changes.md` rewritten.

### 10.5 Update 2026-11-28: operators, molds and roles

| # | Owner (wording) | Means |
|---|---|---|
| 18 | "dgm will assign operator to a machine so when operator opens app he can see only his machine and potential available small slits to start process on" | DGM assigns operators to machines; operator view = his machine + ready strips only |
| 19 | "admin screen to add the molds and optional width by lentght mm and its required Code and their small slit size which can only be mold through that" | Admin adds molds: code (required), width × length (optional), strip width (required); a strip fits only a mold of its width |
| 20 | "admin can add edit machines dgm can only view and assign people to it" | Admin edits machines and molds; DGM views and assigns (narrows answer 13) |
| 21 | "for operator it will show only those small slit available sizes which can be process through his machine assinged to him by dgm" · "operator caan start a process on filtered available small slit and finish as i told earlier" | Operator's list = strips of his machine's mold width; start and finish unchanged |
| 22 | "mold will already be attached to machine by dgm" · "metion entered size too if any" | One mold per machine, set by the DGM; the operator doesn't pick a mold; the mold's size is shown wherever it appears |
| 23 | "optional rejected pipes" | Rejected pipes optional; reason only when > 0 |
| – | "move search bar down to machine name" | Search under the machine card |
| – | "rename to load coil" | The start button reads **Load coil** (FR-PIP-004) |
| – | "suggest title name change" → "load coil" | The start screen title is **Load coil** too (FR-PIP-003) |
| 24 | "a process can have multiple batch out of it having its own wieght and number of pipes" | One loaded coil = one process; at finish, one or more batches, each with pipes, weight and its own ID; rejects and strip ends once per process (FR-PIP-010, FR-PIP-014) |
| 25 | "can add batches on runtime but process cotinues till day end producing many batches throughout the day using multiple small slits on that single machine" | One process per machine per day: Load coil starts it and adds coils; Add batch saves each batch at once with its ID; Finish process at day end (replaces the batch rows at finish from 24) |
| 26 | "we can add two options one add batch which takes input and save that to product inventory and other button says end complete which take waste weight" | Card buttons **Add batch** (saves to pipe inventory) and **End & complete** (waste weight; rejects optional) |
| 27 | "add gauge size too selectable from list created by admin" | Admin gauge list (name, thickness range); DGM sets a gauge per machine; strips filtered by thickness |
| 28 | "add bundle" | The unit that comes off the machine is a bundle: Add bundle, bundle IDs |
| 29 | "load strip" | Start button and screen renamed **Load strip** (was Load coil) |
| 30 | "operator can load more strip from available strip thinking of adding load button current running proxess" | A **Load** button on each ready strip; while a process runs it loads at once, with Undo until the next bundle |
| 31 | "it should show remaining weight of the strip in process like deducting the batch weight from strip wight in the process" | Card shows weight left per strip and in the process |
| 32 | "and when alll strip wieght consumed then small slit consumed" | A strip is consumed only when bundles have used all its weight (load order) |
| 33 | "if small slit have pednig wieght and process is completed then it can be picked next day for remaining weight process" | Weight left goes back to Ready strips (after waste) as Partly used |
| 34 | "keep calculation consistent" | One formula form everywhere: loaded − in bundles = left |
| 35 | "need to filter on gauge and smal slit thinkess too" | Ready strips filtered on width (mold) and thickness (gauge); both shown as chips with a "not shown" count |
| 36 | "admin can create gauges and their upper and lower limit in mm so our filter can work for operator to see available small slits based on his macine and machines gauge" | Gauge form fields are Lower limit and Upper limit (mm); the filter uses them (already designed, steps 19–20) |
| 37 | "add option to select mold here as the limit are against the pipe size so we can select mold and then enter its lower upper limit" | Gauge belongs to a mold: Add gauge starts with Mold; limits per mold |
| 38 | "add optional standard weight per pipe here" | Optional standard weight per pipe on each gauge; guide in Add bundle |
| 39 | "standard weight tolerance upper lower limit" | Optional lower and upper kg per pipe on the gauge; bundle weight per pipe checked (warning only) |
| 40 | "it should show inventory output for any correction" | DGM / admin Inventory tab; correct a bundle's pipes or weight with a reason; history kept |
| 41 | "operator will see this screen when login" | Operator lands on his machine screen after sign-in |
| 42 | "if less than limit turn yellow and if higher than limit red" | Per-pipe check: green within, yellow below, red above |
| 43 | "use consitent weight calculations" | One formula form: loaded − in bundles = left; left − waste = back |
| 44 | "dgm can assign one operator to two machines so we should display machine cards to operator when he logins" | Operator may have several machines; My machines cards after sign-in |
| 45 | "show ready strips for both machines on my machines" | Each machine card lists its ready strips with Load |
| 46 | "that left over is already loaded onto machine and next day that is going to be processed first" | Leftover strip stays loaded on the machine; next process uses it first (replaces answer 33's back-to-Ready) |
| 47 | "display machine cards with details only and on click to that machine card open its then show small slits or suggest a flow as currently if there are alot in smal slit lot" | Details-only cards; tap opens the machine with its strips (oldest first, search, filter line); replaces 45 |
| 48 | "optimize the screen a bit so screen have move coils shown" | Compact machine card and list header; shorter rows |
| 49 | Time zone: "Asia/Karachi (PKT)"; build: "just hand off the task to developer" | Bundle-ID date and "today" use Asia/Karachi; design approved for build (PIP-003). Molds and gauges are entered by the admin in the app; machines seeded M1–M5; admin and DGM users before PIP-014 |
| – | "always update the design first so i can see it live" | Working rule: change `pipe-making-flow.html` first, then the FRD and md files |

Design: `pipe-making-flow.html` (15 steps); requirements: `pipe-making-frd.md` (decisions 18–23, FR-PIP-019, 025).
