# Analytics › Dashboard and Stock report — Functional Requirements (approved)

**Status:** approved by the owner, 6 Dec 2026 ("approve analytics"). Tasks HOM-002, ANL-001, ANL-002, ANL-003; handoffs in `WorkLog/docs-handoff/`. Stage doc `app/docs/42-analytics.md` (created by ANL-001).

**Owner, 5 Dec:**
- "new process screen on home screen add stock report new design flow"
- "new tab between home and setting tab show as Analytics"
- On access: "Analytics View we will add new view/operation along the design"
- "Now only"
- Dashboard (5 Dec, from Danish, owner: "analytics screen"): "Total material at site, Total Hr, Total pipes, This month till now pipe production, This month till now CR production"
- "analytics is feature view access screen tab"
- Export: "JUST EXCEL FILE WITH ALL DETAILS? FORMAT PURPOSE", "EXCEL?", "DAILY PRDOCUTION REPORT FOR EACH PROCESS EXCELL"
- Waste (6 Dec): "we added weight in cold rolling and we have waste now need that in dashboard and report also we have waste in small slitting too"; on Home and Analytics, all processes that record waste; "must verify which process able to manage waste no fucntiality change only see"
- Charts: "Pipe stock by size, Machine use: hours running per machine, How long HR coils wait, Pipes made per day this month, Where the material sits now"; then "yes add yield and last month line"

## Requirements

| ID | Requirement | Priority |
|---|---|---|
| FR-ANL-001 | **Analytics tab** (AN-ROLE-ACCESS, AN-HOME-TAB). Analytics is a feature with one view, **Analytics** (`analytics.view`), ticked in Settings › Roles › Access like any process view. It has no operations. A third bottom tab, **Analytics**, between Home and Settings, is shown only with that view; admin always has it. *Revised 5 Dec: access screen shown.* | P0 |
| FR-ANL-002 | **Dashboard** (AN-DASH). The tab opens on a dashboard with five tiles, then a **Reports** list whose first row is **Stock report** ("In stock now · {kg} kg"). *Revised 5 Dec: was a reports list only.* | P0 |
| FR-ANL-008 | **Dashboard tiles.** (1) **Total material at site**: total kg now across all stock stages of FR-ANL-003, with coils, strips and bundles counts; opens Stock report. (2) **Total HR**: HR coils now (received, not big slit), kg and coils; opens AN-STOCK-COILS. (3) **Total pipes**: pipes in Pipe inventory now, with bundles and kg; opens AN-STOCK-PIPES. (4) **Pipe production, this month**: pipes and kg in bundles made from the 1st of this month to now (corrected values). (5) **CR production, this month**: cold-rolled coils completed from the 1st to now, kg and count. The month tiles show the range ("1–5 Dec") and do not open anything. The reports list holds Stock report, Yield and Machine use. Stock tiles match the Stock report exactly. Pull down to refresh. | P0 |
| FR-ANL-003 | **Stock report** (AN-STOCK). Shows stock **now** only. A total card shows "In stock now · {date time}", total kg, and the counts of coils, strips and bundles. Below it is one row per stage, in this order: **HR coils** (received, not big slit) · **Big slit coils** (waiting for washing) · **Washed coils** (waiting for cold rolling) · **Rolled coils** (waiting for small slitting) · **Ready strips** (waiting for pipe making) · **On machines** (kg left in waiting or running processes) · **Pipe inventory** (bundles). Each row shows its count with unit, its kg, and a bar for its share of the total kg. Pull down to refresh. The report is read only and saves nothing. | P0 |
| FR-ANL-004 | **Coil stage** (AN-STOCK-COILS). Coils are grouped by width × thickness, with count, kg and the oldest receipt date. Tapping a size lists its coil IDs. | P1 |
| FR-ANL-005 | **Ready strips** (AN-STOCK-STRIPS). Strips are grouped by width × thickness, with count and kg, plus the machine whose mold and gauge take them. If no machine can take a strip, the row shows "No machine for {w} mm" in red. | P1 |
| FR-ANL-006 | **Pipe inventory** (AN-STOCK-PIPES). *Revised 5 Dec, owner: "group by pipe size and totals".* Bundles are grouped by **pipe size** (largest kg first). Each size has a total row (pipes, kg, bundles); its gauges are listed under it with bundles, pipes and kg. The grand total (bundles, pipes, kg) is a summary bar at the top. Rows are single-line to fit more on screen (revised again 5 Dec: "optimize a bit"). Out-of-tolerance bundles are counted on the gauge row as "{n} below" in yellow and "{n} above" in red. Tapping a gauge row opens its bundles. Figures match Pipe making › Inventory. | P1 |
| FR-ANL-009 | **Pipes made per day** (AN-DASH). Under the tiles: a column per day this month (pipes in bundles made that day, factory time), with last month's daily figures as a dashed line on the same day numbers. Today's column is lighter. Header: month total and last month's total for the same days. Tapping a column shows the day and the same day last month. | P1 |
| FR-ANL-010 | **How long HR coils wait** (AN-STOCK-COILS). Above the HR coil sizes: kg bars for coils waiting 0–7 days, 8–30 days and over 30 days since receipt, each with its coil count. The over-30 bar is amber. | P1 |
| FR-ANL-011 | **Pipe stock by size** (AN-STOCK-PIPES). Each size total line has a bar for its kg, scaled to the largest size. | P2 |
| FR-ANL-012 | **Yield and waste** (AN-YIELD). *Revised 6 Dec: waste added.* Each row's right side shows kg lost, % lost and the waste recorded (FR-ANL-017), e.g. "496 kg · 0.8% · 470 waste"; lost − waste is weight difference. Washing shows "no waste record". For each process finished this month: yield = kg out ÷ kg in, and kg lost = in − out. Bars show kg lost per process; the yield % and % lost are shown on each row. At the top, overall yield HR coil to pipe (the five yields multiplied), with last month's overall beside it. | P1 |
| FR-ANL-013 | **Machine use** (AN-MACHINES). For each pipe making machine: hours running this month (process start to end, or to now if running), as a bar against the hours since the 1st, with the %. Summary: total hours, machines, average use. Busiest first; the row shows the mold and gauge on it now. | P1 |
| FR-ANL-014 | **Daily production report, Excel** (AN-EXPORT). A download icon on the Analytics dashboard opens "Daily production report": pick a day (today by default) and the processes (all ticked, each showing what was made that day), then **Export Excel**. The app builds one `.xlsx` named `Production_YYYY-MM-DD.xlsx` and opens the phone's share menu. Sheets: **Summary** (per process: entries, in, out, kg in, kg out, kg lost, waste kg (FR-ANL-017; blank for Receiving and Washing), yield %; total row), then one sheet per process with every entry of that day in time order: HR coil receiving (one row per coil), Big slitting (one row per child coil, with parent and waste kg), Acid washing (one row per coil, kg in/out/lost), Cold rolling (one row per coil, thickness in/out, kg in/out, waste kg), Small slitting (one row per strip width, strips, kg, waste), Pipe making (*revised 6 Dec to match the paper Daily Pipe Production Report*): one block per machine that made pipes that day, headed by machine, operator (from `pipe_machine_operator_log`) and date; one row per size × gauge: Sr, pipe size, gauge, number of lengths, average kg per length (total kg ÷ lengths, 2 decimals), standard range (the size × gauge's `std_weight_min_kg`–`std_weight_max_kg`), total kg, range (OK / above / below in red, the average against the range); a Total row with lengths, kg and the machine's scrap (`pipe_run_strips.waste_kg` that day). Market weight range, breakdown hours and reason, and shift are on the paper but not recorded, so left out (owner 6 Dec). Each sheet: frozen header row, numbers stored as numbers, bold Total row, a "By" column (app user who saved it, from `app_users`); every cell, headers and values, centred (owner 7 Dec, via the lead). Opening stock and corrections are left out. Format in the "Excel file format" panel of the design. | P1 |
| FR-ANL-015 | **Export access.** Analytics gets one operation, **Export Excel** (`analytics.export`), ticked in Roles under Analytics. Without it the download icon is hidden. The file only holds what the Analytics view already shows. | P1 |
| FR-ANL-016 | **Waste tile** (AN-DASH). A sixth, wide tile **Waste, {range}**: total waste kg recorded from the 1st of this month to now (FR-ANL-017), with the kg per process on one line ("Big slitting 470 · Cold rolling 191 · Small slitting 405 · Pipe making 580"). Opens Yield and waste. The Yield report row reads "Yield and waste" with "{n} kg waste". Built in ANL-002. | P1 |
| FR-ANL-017 | **Waste rule (view only, owner 6 Dec).** Only processes that already record waste show it; no new field, screen or entry. **Big slitting:** `big_slitting_children` with `child_type = 'waste'` (includes tolerance waste). **Cold rolling:** `rolling_runs.waste_kg` (weight in − weight out; coils finished before 20261207200000 have 0). **Small slitting:** `small_slitting_outputs` with `output_type = 'waste'` (includes `is_tolerance_waste`). **Pipe making:** `pipe_run_strips.waste_kg` (the developer confirms it equals `pipe_runs.waste_weight_kg` at finish and counts it once). Receiving and Washing record no waste and show none. kg is counted on the day the waste was saved, factory time; deleted rows are left out. | P1 |
| FR-ANL-007 | **Counting rules.** Each stage counts exactly what that process screen calls ready, so the figures always match the process screens. Ready strips use `remaining_kg`. Pipe bundles use corrected values. Waste and scrap are not stock and are not shown. Opening stock counts like any other stock. Pipe counts use pipes still in stock: once Sales part 3 (SAL-003) adds `pipe_bundles.pipes_left`, Total pipes, Pipe inventory and Total material count `pipes_left` (and its share of the bundle's kg), so dispatched pipes leave stock. Figures are kg and counts only, no money. | P0 |

## Decisions (approved by the owner, 6 Dec 2026)

1. **Opening stock counts:** yes, it is stock like any other.
2. **Kg and counts only:** no money value (prices live in Sales, not here).
3. **Tapping a stage** opens its size list (AN-STOCK-COILS / STRIPS / PIPES), not the process screen.
4. **"Total HR"** = HR coils received and not yet big slit, now.
5. **"This month"** = calendar month, the 1st to now, factory time.
6. **Machine use %** = of all hours (24 a day) since the 1st, until shifts exist.
7. **Yield data:** every process records kg in and out (big slitting input/child output, washing before/after, cold rolling `weight_in_kg`/`weight_out_kg` from 20261207200000, small slitting in/strips, pipe making strip kg/bundles). Cold rolling coils finished before that migration were filled with weight out = weight in, so they count with 0 waste.
8. **Export:** one day per file; its own **Export Excel** tick (`analytics.export`) because the file leaves the app.
9. **Waste (owner 6 Dec, view only):** shown only where a process already records it: Big slitting, Cold rolling, Small slitting, Pipe making (FR-ANL-017). On Home today (HOM-002), the dashboard tile and Yield and waste (ANL-002), and the Excel sheets (ANL-003).
10. **Locked pipes** (Sales) are still stock and count in Total pipes; a "locked to orders" line on the tile can come later with Sales, not in ANL.

## Build plan (one PR each, in order)

| Part | Scope | Requirements | Ships |
|---|---|---|---|
| ANL-001 | Access keys, Analytics tab, dashboard tiles, Stock report and its three size lists | FR-ANL-001–008, 011 | Migration + OTA |
| ANL-002 | Charts: pipes made per day, HR coil wait, Yield and waste, Machine use; waste tile | FR-ANL-009, 010, 012, 013, 016, 017 | OTA |
| ANL-003 | Daily production report, Excel | FR-ANL-014, 015 | OTA (file modules come with SAL-003's APK) |

**HOM-002, Home waste line (separate, no dependency):** changes FR-APP-004 in `app/docs/03`. Under each Home process row's today figure, a muted line **"{kg} waste"** when that process recorded waste today (FR-ANL-017 rule): Big slitting, Cold rolling, Small slitting, Pipe making. Nothing shown when 0. Washing and Receiving unchanged. Output figures stay as they are (waste still not counted in them). Reads only; OTA. If Home figures come from a database function, its change is a migration with a PROP from the lead.

The access-key migration adds `analytics.view` and `analytics.export` to the catalog list kept by SAL-001 (#100), whose catalog migration switches off keys missing from it.

## Data

- **Reads only:** existing tables. Month tiles read bundles (`pipe_bundles`) and cold rolling outputs by their completion time, from the 1st of the month in factory time.
- **New:** two access keys, `analytics.view` and `analytics.export`.
- **Export (ANL-003):** ships OTA on 0.1.5: the file and share modules came with SAL-003's APK, and the .xlsx is written with fflate (DEC-061). The day's entries come from the read function `public.analytics_daily_report` (PROP-036), which needs Export Excel and names who saved each entry and the machine operators.
