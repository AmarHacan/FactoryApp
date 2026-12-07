# Molds — canonical requirements (docs/36)
Stage doc: the one home for the Molds requirement text (docs/00 §2a). Copied from the design FRD (User Flow Design/admin-settings/molds/molds-frd.md) as approved for build on 2026-11-30. Design page: User Flow Design/admin-settings/molds/molds-flow.html.

Design: `molds-flow.html` (same folder; one row per sub-flow, each scrolling sideways). Status: **design approved by the owner, 30 Nov 2026** ("all apporved and finalized"). Owner 30 Nov: "lets work on creating each design folder mold guages machine flows" … "in admin setting folder".

Settings → Molds: a mold is a pipe size and takes exactly one strip width.

## Requirements

Rules moved here from Pipe making (owner 30 Nov: "remvoe duplication"; IDs kept): FR-PIP-030 (list and missing-width warning), FR-PIP-031 (mold form), FR-PIP-032 (processes copy the mold at start; never deleted). Data: `../../pipe-making/pipe-making-frd.md` §Data (`pipe_machines`, `pipe_molds`, `pipe_gauges`). Requirements (moved ones first, then new FR-SET rules):

| ID | Requirement | Pri |
|---|---|---|
| FR-PIP-030 | **Settings → Molds:** each row shows the code, width × length (if given), "For {w} mm strips", and Active or Inactive. Sorted by strip width, then code. **Add mold** and editing need Add / edit molds. When some ready strip widths have no active mold, a line under the list says so: "No active mold takes 150 mm strips…". | P1 |
| FR-PIP-031 | **Mold form (Add / edit molds):** **Code** (required, 1–20 characters, unique ignoring case, e.g. RT-4060); **Width** and **Length** (mm, optional, > 0, at most 2 decimals; Length needs Width); **Strip width** (mm, required, > 0, at most 2 decimals), the only strip width this mold takes; Active. The preview shows "RT-4060 · 40 × 60 mm · for 200 mm strips". | P1 |
| FR-PIP-032 | Every process copies the mold's code, width, length and strip width at start, so later edits change only future bundles. Molds are never deleted. | P1 |
| FR-SET-001 | **A mold attached to a machine can't be made inactive** (owner approved 30 Nov: "approve both defaults"): "{code} is on {machines}. Change their mold first." The database refuses it too. | P1 |
| FR-SET-004 | After Add mold the list highlights it with the toast "{code} added. Add its gauges in Settings → Gauges." | P2 |

## Access (roles catalog, ../../roles/roles-frd.md §2)

- `molds.list`: see the list.
- `molds.edit`: Add mold, edit, Active.
- `molds.delete`: Delete an unused mold (swipe, Edit › Delete) with a reason (docs/44 FR-DEL-007, DEL-003); the Edit key no longer deletes.

Buttons follow the person's keys: with the list view only, the screens are read-only (screen SET-MOLD-VIEW). The database checks the same keys.

## Screen IDs

Every screen in `molds-flow.html` has an ID `SET-MOLD-…` shown above its title and usable as a link; the full list is at the bottom of the flow page.
