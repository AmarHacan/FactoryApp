# Gauges — canonical requirements (docs/37)
Stage doc: the one home for the Gauges requirement text (docs/00 §2a). Copied from the design FRD (User Flow Design/admin-settings/gauges/gauges-frd.md) as approved for build on 2026-11-30. Design page: User Flow Design/admin-settings/gauges/gauges-flow.html.

Design: `gauges-flow.html` (same folder; one row per sub-flow, each scrolling sideways). Status: **design approved by the owner, 30 Nov 2026** ("all apporved and finalized"). Owner 30 Nov: "lets work on creating each design folder mold guages machine flows" … "in admin setting folder".

Settings → Gauges: a gauge belongs to one mold and gives the strip thickness range it takes, plus an optional standard weight per pipe with its tolerance (used in Add bundle).

## Requirements

Rules moved here from Pipe making (owner 30 Nov: "remvoe duplication"; IDs kept): FR-PIP-033 (list), FR-PIP-034 (gauge form: mold first, limits, no overlap within a mold, standard weight and tolerance). Data: `../../pipe-making/pipe-making-frd.md` §Data (`pipe_machines`, `pipe_molds`, `pipe_gauges`). Requirements (moved ones first, then new FR-SET rules):

| ID | Requirement | Pri |
|---|---|---|
| FR-PIP-033 | **Settings → Gauges (Gauges list; Add / edit gauges to change):** rows "{mold code} · {name} · {lower}–{upper} mm", the machines using it, and Active or Inactive; sorted by mold, then thickness; **Add gauge**. |
| FR-PIP-034 | **Gauge form (Add / edit gauges)** (28 Nov, owner: "add option to select mold here as the limit are against the pipe size so we can select mold and then enter its lower upper limit"): **Mold** first (required, from active molds), then **Name** (required, 1–10 characters, unique ignoring case, e.g. 16 G), **Lower limit** and **Upper limit** (mm, required, > 0, at most 2 decimals, lower ≤ upper; owner 28 Nov: "admin can create gauges and their upper and lower limit in mm so our filter can work for operator to see available small slits based on his machine and machines gauge"), Active. The name is unique within the mold. Ranges of active gauges of the **same mold** may not overlap: "Overlaps SQ-50 · 16 G (1.45–1.65 mm)." **Standard weight per pipe** (kg, optional, > 0, at most 3 decimals; 28 Nov, owner: "add optional standard weight per pipe here"). **Tolerance lower** and **upper** (kg per pipe, optional, only with a standard weight; lower ≤ standard ≤ upper; owner: "standard weight tolerance upper lower limit"). The preview reads "SQ-50 · 16 G · 1.45–1.65 mm · 13.75 kg/pipe (13.40–14.10)". |
| FR-SET-002 | **A gauge set on a machine can't be made inactive** (owner approved 30 Nov: "approve both defaults"): "{name} is set on {machines}. Change the machine's gauge first." The database refuses it too. The mold of a saved gauge can't change. | P1 |
| FR-SET-004 | After Add gauge the list highlights it with the toast "{mold} · {name} added. Pick it on a machine in Settings → Manage machines." | P2 |

## Access (roles catalog, ../../roles/roles-frd.md §2)

- `gauges.list`: see the list.
- `gauges.edit`: Add gauge, edit, Active.
- `gauges.delete`: Delete an unused gauge (swipe, Edit › Delete) with a reason (docs/44 FR-DEL-007, DEL-003); the Edit key no longer deletes.

Buttons follow the person's keys: with the list view only, the screens are read-only (screen SET-GAUGE-VIEW). The database checks the same keys.

## Screen IDs

Every screen in `gauges-flow.html` has an ID `SET-GAUGE-…` shown above its title and usable as a link; the full list is at the bottom of the flow page.
