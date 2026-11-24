# FactoryApp Product-Owner Requirements Register

**Purpose:** Chronological record of requirements and business rules stated directly by the product owner in the FactoryApp project conversation. This is not a backlog of developer suggestions. Canonical requirement details remain in the FRD; approved decisions are mirrored in the decision log and feature traceability register.

## Recording rules

1. Record every direct product-owner requirement, clarification, constraint and explicit change of direction.
2. Preserve the owner's wording where it affects interpretation; do not silently reinterpret ambiguous instructions.
3. Distinguish explicit requirements from developer recommendations and technical assumptions.
4. Assign stable requirement/decision IDs and update affected canonical documents.
5. Track implementation separately from approval. Code does not override the requirement.
6. If a requirement conflicts with existing code, document the conflict and correct the code before marking it verified.
7. Do not mark a requirement verified without relevant tests and observed evidence.

## Register

| Date | Source / owner wording | Requirement IDs | Recorded interpretation | Status |
|---|---|---|---|---|
| 2026-11-08 | Coil must have a user-defined text unique ID as well as an automatically generated ID. | FR-REC-006; DEC-015 | Receiving supports either a custom text identifier or generated identifier. Database is authoritative for uniqueness. | Confirmed; implementation verification pending |
| 2026-11-10 | Display coil entries as a table/grid with serial number, thickness, width, weight and date; order by latest first. | FR-REC-009; DEC-018 | Shared register shows specified columns, newest first. | Confirmed; device verification pending |
| 2026-11-10 | “Owner cannot delete”. | FR-REC-011; DEC-020 | Coil-entry owner cannot delete/archive; exceptional removal authority remains unspecified. | Confirmed; implementation verification pending |
| 2026-11-10 | “Only support ticket/request can be logged to request coil entry edit”. | FR-REC-010, FR-REC-012; DEC-019 | No direct self-service editing; correction request links to the coil. | Confirmed; implementation verification pending |
| 2026-11-10 | “The requirements you get directly from me must log them in documents”. | DEC-021 | Record every direct requirement/clarification in register and canonical docs. | Confirmed; governance rule |
| 2026-11-10 | “Every code change must have its documentation with the commit or pr”. | DEC-022 | Code changes and substantive documentation ship in the same commit/PR; include actual test evidence. | Confirmed; mandatory change control |
| 2026-11-10 | “Maintain a version field for release identification”. | FR-APP-001; DEC-023 | Settings shows installed semantic version and Android build number. | Confirmed; implementation in progress |
| 2026-11-10 | “For now hide or remove request form”. | FR-REC-012; DEC-024 | Hide request form and entry points; preserve backend for future workflow. | Confirmed; implementation in progress |
| 2026-11-10 | “It keeps rotating” (activity history spinner). | FR-REC-005; DEC-025 | Bound activity-history requests and show retryable error on timeout. | Confirmed; implementation in progress |
| 2026-11-10 | “Find all implicit state machines in my app; improve UX, developer experience and agent experience without breaking existing behaviour.” | DEC-026 | Document explicit states/transitions and safe guardrails without unnecessary dependencies. | Confirmed; implementation in progress |
| 2026-11-13 | “Original weight should be vissible and never changed. Its just calculation total parent weight minus all child total weight.” “No before after batch weight fields needed.” | DEC-027 | Original parent weight and width are immutable and visible. Do not ask for parent before/after batch readings. Remaining parent weight = original parent weight - sum of all child coil weights across all batches. Child widths are per-batch measurements, not a cumulative remaining-width balance. Trim weight is not deducted by this formula. Preserve legacy before/after readings as historical data. Recalculate historical operations too; reopen any with positive remaining weight and reserve their parent coils. | Confirmed; migration/tests pending |
| 2026-11-20 | Receiving redesign: “remove post as parent”, “remove and add empty coil id field text”, “optimize spacing so grid or narrow data row would be preferable keeping in 10 heuristics of nielsen”, “check supabase schema for available fields only”; final flow “love it”. | FR-REC-013–022; DEC-029; PROP-006 | One Save coil action with no Post step; blank coil ID means automatic ID; compact rows with a count-bar filter; review before an unchangeable save; existing schema only. Ship app-side first and follow with PROP-006 (single-transaction save). Canonical detail: docs/25. | Confirmed; implemented app-side, device verification and PROP-006 pending |
| 2026-11-20 | Big Slitting redesign: "no tolerance"; suggested child IDs CCC-1, CCC-2 (yes); waste IDs CCC-W1 (yes); remove the manual Complete button ("yes remove"); "waste will surely have some minor width that is left over from parent child coil slitting and will have weight as well". | FR-SLT-009–022; DEC-030 | Completion only at exactly 0.000 kg; parent-based suggested IDs; automatic completion; waste always has width and weight (no migration); compact list, live balance and review step like Receiving. Canonical detail: docs/26. | Confirmed; implemented in the app, device verification pending |
| 2026-11-21 | Acid pickling / washing design answers: coils keep IDs; one wash = one tank load; weight before = slitting weight (rewash: last after weight); start and per-coil out times; two steps; save coils one at a time; rewash allowed; difference shown only; signed-in user is the operator. Heavier after washing: "Allow with a warning". PROP-007: "Write it and apply it once CI passes". | FR-WSH-001–012; DEC-031; PROP-007 | Washing implemented with a new migration (two tables, two functions, washing movement type), app screens following the Big Slitting pattern, and automatic finish when the last coil is saved. Canonical detail: docs/27. | Confirmed; implemented, migration to be applied via the workflow, device verification pending |
| 2026-11-23 | Big Slitting V2: "validation and check only on weight; width mm can be greater as sum of all childs"; "keep the visibility bar just remove that validation only"; width migration "yes approved"; "show slitted coils with its weight thickness and parent id" (always open: "oka"); "All → Available Coils; merge in progress and complete as History"; "review it seems wrong". | FR-SLT-009, 010, 014, 017, 022 (withdrawn), 023, 024; DEC-032; PROP-008 | Weight-only validation with an informational width bar; Available coils / History tabs; grouped history; corrected review screen. Canonical detail: docs/26. | Confirmed; implemented in PR #38, migration to be applied via the workflow |
| 2026-11-23 | Big Slitting tolerance: "1% can be set as threshold for error/waste"; only a shortfall; auto-complete within 1%; automatic waste record; admin adjustable. Until roles exist: fixed in the database and read-only in the app; ship in a separate PR. | FR-SLT-015, 016, 025, 026; DEC-033; PROP-009 | Next PR. Completion stays at exactly 0 kg until then. | Confirmed; not yet implemented |
| 2026-11-23 | Receiving V2: "keep process very simple and ui ux minified and simplified; keep Available (the ones which are not used up or in progress) for Receive Raw Material"; date as one line "with time?"; "save & close / save & add next"; "copy over the optional fields only if any entered for previous coil and keep tag id empty, width, thickness, weight empty and required"; "operator can see available only". | FR-REC-016, 017, 020, 023, 024; DEC-035 | Available / History tabs; one-line received date with the save time; Save & add next and Save & close; operator view behind an access check that allows everyone until roles exist. Canonical detail: docs/25 section 12. | Confirmed; implemented app-side, device verification pending |
| 2026-11-23 | Roles and access: admins see everything (history, edit, export); operators see only their assigned process's work list and can add, but can't see history or edit. | (future) | Recorded in the design notes (`roles-and-access.md`). Not designed in detail or built; open questions pending. | Recorded; future |

## Open clarification / scope boundaries

- Support ticket/request does not imply assignment, comments, SLA, notification, approval or resolution UI.
- Exceptional deletion/archive authority is not specified.
- Roles and permissions remain a separate product-owner review.
- Big Slitting trim disposition and process-loss methodology remain separate open business decisions; do not infer them from the remaining-weight formula.

## Related canonical documents

- `03-functional-requirements-specification.md` — stable functional requirement IDs.
- `16-decision-log.md` — approved product and architecture decisions.
- `17-feature-status-and-traceability.md` — implementation evidence and outstanding work.
- `22-cumulative-big-slitting-operations.md` — canonical Big Slitting behavior and acceptance criteria.
- `00-documentation-governance.md` — change-control and source-of-truth rules.
\n| 2026-11-14 | “Remove inventory coils nothing on imui uses that” / “Move all to new db schema i shared”. | DEC-028 | Replace legacy inventory coil storage with parent_coils, big_slitting_operations and big_slitting_children; Receiving retains its current UI/draft lifecycle but posts to parent_coils. Coil and waste child rows share one ledger; no batch table. | Confirmed; migration and verification pending |\n