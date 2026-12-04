# Slitting planner — canonical requirements (docs/40)
Stage doc: the one home for the Slitting planner requirement text (docs/00 §2a). Copied from the design FRD (User Flow Design/slitting-planner/slitting-planner-frd.md).

Status: **approved by the owner, 1 Dec 2026** ("finalized"). Design page: `slitting-planner-flow.html` (8 screens, `SP-…`). Size chart: `FactoryApp/DOC-20261010-WA0092.pdf` (63 rows).

Owner, 30 Nov: "I want to make a slitting planner where I have to put all sizes like 25x25 with corresponding gauge, their minimum thickness and maximum thickness and minimum weight per length and maximum weight per length. Then I will tell the coil width and my required pipe. Then the planner should plan the coil width into the pipe size strip size, and remaining width will be adjusted with other pipe size strip with same weight and thickness, and show minimum scrap."

## 1. Decisions

| Date | Question | Answer | FR |
|---|---|---|---|
| 30 Nov | Where do sizes come from? | Settings › Molds (size, strip width typed by hand: "I enter it manually per size") and Gauges (one per chart row). No separate list. | FR-SPL-003, 013 |
| 30 Nov | How is the needed pipe given? | Pipe size and gauge ("i will tell u pipe size nd guage"). | FR-SPL-004 |
| 30 Nov → 1 Dec | Scrap? | Was fixed 5 to 15 mm ("scrab must b 5mm minimm till 15mm"). 1 Dec: **adjustable** ("scrap is adjustable fields by user"): Scrap min and Scrap max on the form, starting at 5 and 15. | FR-SPL-004, 006, 008 |
| 30 Nov | Weight basis? | Per **20 ft pipe** ("20ft length weit min max"). The chart's limits are worked out for 6.1 m, density 7.85, so the planner uses 6.1 m. | FR-SPL-005 |
| 30 Nov | Other strips? | A size is used only if its weight at the **same thickness** is inside its own range (owner: "calculate the weight of that pipe when made using same thickness whether the weight … fall or not fall in the allowed weight range"). | FR-SPL-005, 006 |
| 30 Nov | Order of plans | Most strips of the needed pipe, then least scrap; the least-scrap plan is tagged. PM proposal. | FR-SPL-007 |
| 30 Nov | Where, who | Settings › Admin › **Slitting planner**, admin only. Not linked to any production process (owner: "this screen is in admin setting there is no link of it to the production process"). No access key, as Opening stock. | FR-SPL-002, 012 |
| 30 Nov → 1 Dec | Gauge weight tolerance | Owner: "add gauge tolerance percentage here which will then consider the tolerance in upper lower limits for a better best secondary options"; an enhancement, the current design stays. Other sizes only, not the needed pipe; on the 20 ft weight range only (owner 1 Dec); 0–10% (PM choice). | FR-SPL-014 |
| 30 Nov | Pipe size names | 77 mm = **20x20**, 97 mm = **25x25**; the rest are named after the width ("Strip 113 mm"…) and the owner renames them in Settings › Molds. 173, 177 and 189 mm are three different sizes; their identical weight ranges are corrected by the owner in Molds and Gauges after the load ("will correct in mold and gauges myself"). | FR-SPL-013 |

## 2. Requirements

FR-SPL-001 (Plan the cut card on a rolled coil) was dropped in v3; the planner is not linked to Small slitting.

| ID | Requirement | Priority |
|---|---|---|
| FR-SPL-002 | **Entry** (SP-SET-ENTRY): Settings tab › Admin group › **Slitting planner** ("Plan a coil into strips · admin only"), below Opening stock. Opens the planner with empty fields. No link from Small slitting or any other process. | P0 |
| FR-SPL-003 | **Pipes** = an active mold (size, strip width) with one of its active gauges (name, thickness lower–upper, weight range = tolerance lower–upper per 20 ft pipe). | P0 |
| FR-SPL-004 | **Form** (SP-PLAN-FORM): Coil width (mm, > 0), Coil thickness measured (mm, > 0, up to 3 decimals), **Pipe size you need** (active molds, by strip width), **Gauge** (that size's active gauges). The gauge whose limits take the thickness is selected for you ("fits 1.12"). **Scrap min (mm)** and **Scrap max (mm)**: whole mm, start at 5 and 15, min ≥ 0, max > min ("Scrap max must be more than scrap min."); kept on the phone with FR-SPL-010. Shown read-only: "Weight checked per 20 ft pipe (6.1 m)". **Show plans** is disabled and names the first missing field. | P0 |
| FR-SPL-005 | **Fits** (SP-PLAN-PIPE): a gauge fits the coil when the thickness is within its lower–upper limits (inclusive) **and** the weight per 20 ft at that thickness = strip width × thickness × 7.85 × 6.1 ÷ 1000 (kg, 2 decimals) is within its weight range. A gauge with no weight range is not used ("no weight range set"). In the Gauge list, gauges that don't fit are greyed "too thin" / "too thick" and can't be picked. If none fits: "No gauge of {size} takes {t} mm." | P0 |
| FR-SPL-006 | **Plan**: usable width = coil width − scrap min. For each count of the needed strip (most first), the rest is filled with strips of other sizes that fit the same thickness (FR-SPL-005), any gauge, to leave the least scrap; on equal scrap, fewer different sizes. Scrap = coil width − sum of strip widths. Only plans with scrap from scrap min to scrap max are offered. | P0 |
| FR-SPL-007 | **Results** (SP-PLAN-BEST, SP-PLAN-MORE): up to 3 plans, ordered by most strips of the needed pipe, then least scrap. Each plan: "Scrap {mm} mm · {pct}%", a cut bar to scale (one block per strip with its width, scrap hatched), one line per size "{n} × {w} mm strip · {size} · {gauge}" (size left out when it is only the width, e.g. "1 × 149 mm strip · 1.20") with "{kg} kg / 20 ft ✓ {min}–{max}" and under it three short lines of working: "Actual {w}×{t}×6.1×7.85÷1000 = {kg}", "Min {w}×{gauge lower}×6.1×7.85÷1000 = {min}", "Max {w}×{gauge upper}×6.1×7.85÷1000 = {max}" ({min}–{max} = the gauge's tolerance from Settings › Gauges), **needed** chip on the needed pipe, footer "Used {sum} of {coil} mm · {n} strips". The plan with the least scrap is tagged **least scrap**. | P0 |
| FR-SPL-008 | **Left out**: one line for counts whose scrap is over scrap max ("12 × 97 leaves 55 mm …"); then **Not used for {t} mm**: sizes with no fitting gauge, grouped "Too thin" / "Too thick" with the nearest gauge's limits. If no plan is in range: "No plan leaves {min}–{max} mm scrap for this coil." | P1 |
| FR-SPL-009 | **Results footer**: one button **Change coil or pipe** returns to the form with the values kept. There is no "use plan"; the planner saves nothing and touches no coil or process. | P1 |
| FR-SPL-010 | The last coil width and thickness typed are kept on the phone. | P2 |
| FR-SPL-011 | No active molds or gauges: "No sizes yet. Add them in Settings › Molds and Gauges." | P1 |
| FR-SPL-012 | **Access**: Admin role only, the same guard as Opening stock. No new access key, no migration. Other users don't see the row. | P0 |
| FR-SPL-013 | **Load the chart**: the 63 rows of DOC-20261010-WA0092.pdf go into the app by a data migration (own PROP at handoff): one mold per size (code = 20x20 for 77 mm, 25x25 for 97 mm, "Strip {w} mm" for the others; strip width = chart width), one gauge per row (name = "Real Thickness" e.g. 1.20; lower / upper = min / max thickness; tolerance lower / upper = weight range; standard weight = the middle). Checked 30 Nov: no overlapping ranges within a width; every weight range matches its thickness range at 6.1 m within 0.02 kg. Thickness limits have 3 decimals (1.098), so `pipe_gauges.thickness_from_mm` / `thickness_to_mm` go from numeric(6,2) to numeric(6,3) in the same migration, and the Gauges form and lists accept and show up to 3 decimals. A size whose strip width already has an active mold is not loaded twice (the existing mold gets the missing gauges; a clash is reported, not overwritten). Apply needs the owner's "apply". | P0 |
| FR-SPL-014 | *(Enhancement.)* **Gauge weight tolerance (%)** (SP-TOL-FORM, SP-TOL-PLANS): a field on the form, 0–10, one decimal, starts at 0 (kept on the phone with FR-SPL-010). Applies **only to the other sizes** (owner: "it should not be on primary pipe") and **only to weight** (owner 1 Dec: "the tolerance is on weight named as gauge weight tolerance"): each other size's gauge weight range becomes lower × (1 − %) to upper × (1 + %), and with a tolerance above 0 the other sizes are checked on that widened weight range only, at the measured thickness; their gauge thickness limits are not used (owner 1 Dec: "we have actual thickness known and we need applicable weight candidates"). At 0 both checks stay (FR-SPL-005). FR-SPL-006 to 008 use this. The needed pipe always uses its own limits (Gauge list and FR-SPL-005 unchanged); its plan line shows "· no tolerance". Hint: "Widens the 20 ft weight range of the other sizes by ±{p}%, e.g. {size} · {gauge}: {lo}–{hi} → {wlo}–{whi} kg. {needed size} keeps its own range. 0 = range as set." Plan lines of the other sizes: "{kg} kg / 20 ft ✓ standard {lo}–{hi} · with ±{p}% {wlo}–{whi}", then "Weight {w}×{t}×6.1×7.85÷1000 = {kg} kg", "Min {lo} −{p}% = {wlo} kg", "Max {hi} +{p}% = {whi} kg". A strip that fits only because of the tolerance gets an **in tolerance** chip. Results header: "Needed: … · others ±{p}% · scrap {min}–{max} mm". | P1 |

## 3. Messages

| When | Text |
|---|---|
| Gauge picked for you | "{gauge} · {lo}–{hi} mm · fits {t}" |
| Gauge doesn't fit | "too thin" / "too thick" (greyed) |
| No gauge fits | "No gauge of {size} takes {t} mm." |
| No plan in range | "No plan leaves {min}–{max} mm scrap for this coil." |
| Scrap max not above min | "Scrap max must be more than scrap min." |
| No sizes | "No sizes yet. Add them in Settings › Molds and Gauges." |

## 4. Data

- Reads `molds` and `gauges` (active). Plans are worked out on the phone and never stored.
- Data migration for the chart (FR-SPL-013) only; needs the owner's "apply". No access-key migration (admin only).

## 5. Acceptance criteria (chart data)

1. Coil 1,219 × 1.12, needed Strip 97 mm · 1.20: fitting sizes are 77 (4.13 kg in 4.00–4.20), 97 (5.20 in 5.10–5.30) and 149 (7.99 in 7.90–8.15), all gauge 1.20.
2. Best = 7 × 97 + 5 × 77 + 1 × 149, scrap 6 mm (least scrap); Option 2 = 4 × 97 + 1 × 77 + 5 × 149, scrap 9; Option 3 = 3 × 97 + 10 × 77 + 1 × 149, scrap 9.
3. 12 × 97 (55 mm) and 10 × 97 + 3 × 77 (18 mm) are listed as left out.
4. Not used: 113, 123, 173, 177, 225 too thin; 189 too thick.
5. For 97 mm at 1.12 the Gauge list selects 1.20; 1.60 is "too thin", 1.00 and below "too thick".
6. Coil 610 × 1.12, needed 97 · 1.20: the only plan is 3 × 97 + 4 × 77, scrap 11 mm.
7. A user without the Admin role does not see Slitting planner in Settings.
8. Tolerance 2%, coil 1,219 × 1.12, needed 25x25 · 1.20: 177 mm fits in tolerance (9.49 kg in 9.41–10.05). Best = 9 × 97 + 2 × 77 + 1 × 177, scrap 15; Option 2 = 8 × 97 + 1 × 77 + 2 × 177, scrap 12; Option 3 = 7 × 97 + 5 × 77 + 1 × 149, scrap 6 (least scrap).

## 6. Screen IDs

SP-SET-ENTRY · SP-PLAN-FORM · SP-PLAN-PIPE · SP-PLAN-BEST · SP-PLAN-MORE · SP-TOL-FORM · SP-TOL-PLANS · SP-MASTER-GAUGE
