# Acid Pickling / Washing — Functional Requirements

**Status:**
- Design and data model approved by the product owner on 2026-11-21 (DEC-031, PROP-007).
- Implemented in the app and the database migration.
- Applying the migration to the remote project goes through the migrations workflow (preview, then apply).

**Visual reference:** [design/acid-pickling-flow.html](design/acid-pickling-flow.html).

**Builds on:** [23-parent-child-coil-ledger.md](23-parent-child-coil-ledger.md) (child coils) and [26-big-slitting-redesign.md](26-big-slitting-redesign.md) (layout and review pattern).

## 1. Product-owner decisions (2026-11-21)

| Question | Answer | Recorded as |
|---|---|---|
| Do coils get new IDs after washing? | No, coils keep their IDs (CCC-1 stays CCC-1). | FR-WSH-001 |
| What is one wash? | One tank load of one or more coils, with one start time and one reference. | FR-WSH-002 |
| Weight before washing? | The slitting weight. A rewash starts from the weight after the previous wash. | FR-WSH-004 |
| Times? | A start time per wash. Each coil has its own out time, so its own duration. | FR-WSH-003, FR-WSH-009 |
| Steps? | Two: Start (choose coils), then weigh each coil after washing. | FR-WSH-002, FR-WSH-008 |
| Save coils one at a time? | Yes. The wash finishes by itself when the last coil is saved. | FR-WSH-011 |
| Wash a coil again? | Yes. Each wash is its own record. | FR-WSH-004 |
| Weight difference? | Shown only. No skipping washing. The signed-in user is the operator. Nothing else is recorded. | FR-WSH-010 |
| A coil weighs **more** after washing? | Allowed, with a warning: "Heavier than before washing. Check the scale reading." | FR-WSH-010 |
| Database migration (PROP-007) | Approved. Write it and apply it once CI passes. | DEC-031 |

## 2. Requirements

| ID | Requirement | Priority | Verify by |
|---|---|---|---|
| FR-WSH-001 | Washing shall list one compact row per wash: coil IDs, status and time, number of coils, and kg. kg is the weight before washing while in the tank and the weight after once finished. A count bar (All, In washing, Finished) filters the list, and search matches coil ID or reference. Washes still in the tank are listed first. Coils keep their IDs through washing. | P1 | UI |
| FR-WSH-002 | **Start washing** shall list child coils from Big Slitting that are coils (not waste), have status `available` and are not in an unfinished wash, plus washed coils that need another wash. Several coils can be ticked for one tank load. | P0 | UI / DB |
| FR-WSH-003 | Before starting, a check screen shows the chosen coils with their weight before washing. Start time defaults to now and can be set earlier, never in the future. Reference and remarks are optional. No weights are asked at start. | P1 | UI / DB |
| FR-WSH-004 | Weight before washing is the slitting weight for a first wash, or the weight after the coil's last wash for a rewash. It is captured when the wash starts and never changes. The slitting weight itself is never changed. | P0 | DB |
| FR-WSH-005 | A coil can be in only one unfinished wash. Starting a wash locks the chosen coils, so two operators cannot start the same coil at the same time. | P0 | DB |
| FR-WSH-006 | Starting a wash is idempotent: a retried request with the same key returns the same wash. | P0 | DB |
| FR-WSH-007 | The wash screen shows start time, time in the tank (live) or last-coil-out time, and each coil's status, weight before, weight after and difference. **Weigh coils** is offered while in washing; a finished wash is read-only. | P1 | UI |
| FR-WSH-008 | **Weigh coils** lists the coils still in the tank. A coil left empty is still in the tank and is not saved. Only coils with a weight are saved. | P0 | UI / DB |
| FR-WSH-009 | Each coil's out time fills in with now when its weight is typed, and can be changed. It must be after the wash start and not in the future. | P1 | UI / DB |
| FR-WSH-010 | The difference (after − before, and % for the wash) is shown only. A heavier coil is allowed, with the warning "Heavier than before washing. Check the scale reading." on the line and highlighted on review. | P1 | UI |
| FR-WSH-011 | Saving shows a review, then saves the selected coils' weights and out times in one transaction, with an idempotency key, and adds one `washing` movement per coil. The wash finishes automatically when no coil is left unweighed. There is no Finish button. | P0 | DB / E2E |
| FR-WSH-012 | Saved weights and times, and wash details, can't be edited or deleted. Clients can only read washing tables; all writes go through the two database functions. | P0 | DB |

## 3. Flow

Washes → Choose coils → Check and start → In washing → Weigh coils that are out → Check and save → (part washed → Weigh coils again) → Finished.

## 4. Data (migration `20261121170000_acid_pickling_washing.sql`)

| On screen | Supabase | Rule |
|---|---|---|
| Wash (load) | `washing_runs`: `reference`, `remarks`, `status` (`in_washing` / `finished`), `started_at`, `finished_at` (last coil out), `started_by`, `idempotency_key` | Operator = signed-in user. `finished_at` is set exactly when finished. |
| Coil in a wash | `washing_run_coils`: `run_id`, `child_id`, `weight_before_kg`, `weight_after_kg`, `out_at`, `weighed_by`, `weighed_at`, `save_idempotency_key` | Weight, out time and the weighed-by/at fields are set together. NUMERIC(18,3), above 0. One unfinished wash per coil (partial unique index). |
| Start washing | `start_washing(p_child_ids uuid[], p_started_at, p_reference, p_remarks, p_idempotency_key)` | `security definer`, locks the coils, one transaction |
| Save weights | `save_washing_weights(p_run_id, p_coils jsonb [{child_id, out_at, weight_after_kg}], p_idempotency_key)` | Locks the wash; out time after start; finishes the wash when no coil is left |
| Ledger | `coil_movements.movement_type = 'washing'`, new column `washing_run_id` | One movement per coil when it is weighed out (quantity = weight after) |
| In washing (status) | Derived: an open `washing_run_coils` row (`out_at` is null) | `big_slitting_children.status` is unchanged. Later stages must check for an open wash. |

RLS is on for both tables, with select for `authenticated` only. Immutability triggers reject updates to saved values and all deletes. Tests: `supabase/tests/washing.test.sql` (20 assertions).

## 5. Acceptance criteria

1. Only available child coils that are not in the tank, and not waste, can be chosen. A coil in the tank can't be chosen again.
2. A first wash uses the slitting weight as weight before. A rewash uses the last weight after.
3. Start time can't be in the future. An out time can't be before the start or in the future.
4. One coil can be saved while another stays in the tank, and the wash stays In washing.
5. Saving the last coil finishes the wash, with `finished_at` equal to the last out time.
6. A heavier coil saves, with a warning shown before saving.
7. A double tap or retry creates no duplicate wash or weight.
8. Saved weights can't be changed, and clients can't write the tables directly.

## 6. Open items

- **Cold rolling** (the next stage) must treat coils with an open wash as not available.
- **Out time on another day:** the out-time picker sets the time of day on the current date. Entering an out time on a different day than today isn't supported yet.
- **Large lists:** paging once washes pass a few hundred.

## 7. Implementation (2026-11-21)

| Screen | Requirements | File |
|---|---|---|
| Washes list | FR-WSH-001 | `app/(app)/washing.tsx` |
| Choose coils, then Check and start | FR-WSH-002–006 | `app/(app)/washing-start.tsx` |
| Wash screen | FR-WSH-007, FR-WSH-011 | `app/(app)/washing-run.tsx` |
| Weigh coils, then Check and save | FR-WSH-008–011 | `app/(app)/washing-weigh.tsx` |
| Rules (durations, difference, line checks) | FR-WSH-009, FR-WSH-010 | `src/features/washing/washing-math.ts` (unit tests: `washing.test.mjs`) |

`tsconfig.json` now sets `allowImportingTsExtensions`. That lets pure modules import each other with a `.ts` extension, which the Node test runner needs. Type checking is unaffected, because Expo's base config already sets `noEmit`.
