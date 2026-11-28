> **Archived 2026-11-28.** Plan from the retired inventory_coils model. Current: [23](../23-parent-child-coil-ledger.md) and [26](../26-big-slitting-redesign.md). Do not use as a requirement source.

# 20. Big Slitting — UI and Implementation Plan

**Status:** UI/UX approved; implementation not yet started  
**Approved by:** Product owner, 2026-11-11  
**Branch:** `feat/big-slitting-foundation`  
**Related:** `docs/05-inventory-and-stock-ledger.md`, `docs/06-production-workflows.md`, `docs/07-batch-genealogy.md`, `docs/08-quality-and-wastage.md`, `docs/14-open-business-decisions.md`, `docs/19-coil-to-pipe-production-workflow.md`

## 1. Approved UI reference

Follow the four-screen mobile design supplied by the product owner on 2026-11-11. Match the existing FactoryApp React Native Paper / Material Design styling: light background, white cards, teal primary actions, compact rounded surfaces, outlined inputs and restrained status chips. Do not introduce process-specific bottom navigation.

### Screen A — Home / Manufacturing Tracking
- Keep Home and Settings in app-level bottom navigation.
- Present manufacturing stages as sections/cards on Home: Receiving, Big Slitting, Washing / Pickling, Cold Rolling, Small Slitting and Pipe Making.
- Show process counts only when backed by real data; do not use illustrative mock counts in production.
- Big Slitting card opens the Big Slitting module.

### Screen B — Big Slitting
- In-module tabs: Operations and Available Coils.
- Summary tiles: Operations, Child Coils and Total Output (derive from persisted records; label units clearly).
- Recent operations list with operation reference/date, status and output count.
- Primary action: New Big Slitting.
- Do not display fabricated operation history or stock availability.

### Screen C — New Big Slitting / Input Coil
- Three-step progress indicator: Input Coil, Output Coils, Review.
- Parent coil selector is a searchable dropdown.
- Sort eligible parent coils by receiving date descending, then creation timestamp descending.
- Each option should show Coil ID and useful measurements/date; selected coil summary shows original thickness, width and weight.
- Capture operation date and optional reference/remarks.
- Parent measurements are historical input values and must never be overwritten by output measurements.

### Screen D — Output Coils / Review
- Support one parent producing a variable number of child coils in one operation.
- Editable output rows contain child Coil ID, actual width (mm) and independently measured weight (kg) for every child; thickness defaults from parent unless a later approved rule permits changing it.
- Provide Add Coil and row removal before posting.
- Show input weight, total measured child-coil weight, separately measured trim weight and the resulting variance in the review summary, following the approved UI.
- No manager-approval gate is required for weight variance. Remarks are optional; preserve the entered explanation when supplied.
- Record edge-trim width (mm) and measured edge-trim weight (kg) as separate fields. Do not silently classify unexplained variance as scrap or process loss.
- Review & Save is the final action; posting must be atomic and idempotent.
- Preserve direct-parent and original-root genealogy for every child.
- Posted operations are immutable; corrections require authorized reversal/adjustment, not editing/deleting posted rows.

## 2. Parent coil ordering and eligibility

The product owner requested a latest-first list/dropdown. Ordering is confirmed; eligibility is not yet implemented.

The dropdown must be backed by authoritative available stock, not by the receiving register alone. The current Receiving implementation stores immutable receiving entries described by the schema as unposted drafts and does not create inventory ledger movements. Therefore, receiving rows cannot yet be labelled Available or consumed by Big Slitting.

Until inventory receipt posting and stock balance rules exist:
- Do not claim that a receiving row is available stock.
- Do not allow a production posting to consume a receiving row directly.
- Do not show fabricated availability badges or stock counts.
- The eventual selector must exclude fully consumed material and apply the approved policy for partially consumed coils.

## 3. Confirmed workflow requirements

- One parent coil can create one or many uniquely identified child coils in one run.
- Every child records its direct parent, original root coil, production run, actual width and measured weight.
- Input and output measurements remain separately preserved.
- Record measured edge trim as width (mm) and weight (kg) separately; width reconciliation must account for trim width. Trim disposition remains unapproved.
- Store weight in KG at the project's established precision (NUMERIC(18,3)); display conversions must not change stored values.
- Create input consumption, child outputs, genealogy and approved waste movements atomically.
- Prevent double consumption and duplicate retry posting.
- Retain actor and timestamps.
- Keep operation history auditable and immutable after posting.

## 4. Existing implementation constraints discovered during review

- `app/(app)/dashboard.tsx` currently has a single Receiving card; manufacturing sections belong here rather than in bottom navigation.
- `app/(app)/_layout.tsx` currently provides Home, hidden Receiving route and Settings tabs. Preserve app-level navigation.
- Receiving uses React Native Paper and teal palette (`#155E75`) on a light background; reuse this visual language.
- `receiving_drafts` is an unposted receiving register. Its current grants allow authenticated SELECT/INSERT and deny direct UPDATE/DELETE.
- No authoritative inventory ledger / available-stock balance or Big Slitting production posting implementation was found in the inspected code paths.
- Existing workflow documents explicitly prohibit assuming mass-balance tolerances, loss percentages, trim disposition or serial-number conventions.

## 5. Blocking business decisions

Do not hard-code these assumptions:
1. **Resolved:** independently weigh every child coil and record each measured weight.
2. **Resolved:** show input/output weight variance in the review UI; no manager approval is required. Remarks are optional. The variance must remain visible and must not be silently classified as scrap or process loss.
3. **Partially resolved:** record edge-trim width (mm) and measured weight (kg) separately. Its inventory disposition remains open.
4. Whether a parent may be partially consumed across multiple runs and how remaining stock is represented.
5. Child Coil ID generation convention; allow user-entered IDs only under the approved uniqueness policy. Auto-generation pattern is not yet approved.
6. Whether child thickness is always inherited from parent or can be entered as an actual measured value.
7. The stock location / WIP location and authorization required to post or reverse a run.
8. Reconcile the workflow with the referenced ForestSteel PMS source before finalizing schema semantics.

## 6. Implementation gates and sequence

1. Resolve the blocking business decisions and reconcile the reference workflow.
2. Design the inventory receipt / stock ledger boundary so receiving entries become available material only through an approved posting.
3. Design Big Slitting tables/RPCs for atomic posting, idempotency, stock locking, output creation and genealogy.
4. Add migration and database acceptance tests only after schema and posting rules are approved. Applying Supabase migrations requires separate explicit product-owner approval.
5. Implement Home process card and Big Slitting screens using existing navigation and Paper components.
6. Implement repository/service/hooks and connect the latest-first eligible-coil dropdown to authoritative stock.
7. Add unit, integration and database concurrency/idempotency tests.
8. Review changes and CI before preparing an APK. Do not run builds without new approved changes.

## 7. Initial UI scaffold (2026-11-12)

Committed to `feat/big-slitting-foundation`:
- Home dashboard now lists the approved manufacturing process sections; Receiving remains available and Big Slitting opens its module.
- Big Slitting screen has Operations / Available Coils tabs, honest empty states and a New Big Slitting action. No fake counts or operation history are shown.
- New Big Slitting screen has the three-step Input / Outputs / Review flow, dynamic child rows, independently entered child weights, separate trim width/weight fields, variance display and optional remarks.
- Parent coil selection is intentionally disabled until an authoritative inventory availability source exists. The receiving register is not treated as stock.
- Final Save is intentionally disabled; the UI is a non-posting scaffold until atomic inventory consumption, outputs and genealogy are implemented.
- No Supabase migration was created or applied. No tests or APK builds have been run yet.

## 8. Inventory-backed implementation (2026-11-12)

The feature branch now includes the first database-backed implementation:
- Added an inventory coil register with available/consumed state, unique Coil IDs, receipt provenance and parent/root genealogy.
- Added an explicit **Post to Inventory** action for immutable receiving drafts. Posting is idempotent and creates the receipt movement and available coil in one database function.
- Added Big Slitting operation, output and inventory movement records. The parent is fully consumed; child coils inherit thickness and retain direct-parent and root-coil links.
- Added one atomic database function to lock the parent, reject already-consumed coils, validate unique child IDs and width reconciliation, create the operation and all children, consume the parent, and record movements.
- Added idempotency-key serialization to protect retry/double-submit behaviour.
- Added live available-coil and operation queries, latest-first parent selection, dynamic child entry, separate trim measurements, variance review and posting.
- Receiving rows now show whether a coil is in inventory, including after it has been consumed.
- Edge trim is recorded for reconciliation only; it is not yet a reusable stock item. Its disposition remains open.
- Authorization currently follows the existing authenticated-user model. Factory roles and per-process permissions are not implemented.
- Migration is committed to the feature branch but has **not** been applied to the connected Supabase project. CI validation is running; deploy only after review/merge.
- No APK build has been requested from main yet.

## 9. Current delivery status

| Area | Status |
|---|---|
| Four-screen UI reference | Approved |
| Home process sections (not bottom tabs) | Approved |
| Latest-first searchable parent selector | Approved |
| Parent coil availability source | Blocked on inventory ledger / receipt posting; selector intentionally disabled in scaffold |
| Big Slitting posting and genealogy schema | Not started; trim disposition and other stock rules remain open |
| UI implementation | Initial Home / Big Slitting / New Big Slitting screens committed as a non-posting scaffold; needs review and data integration |
| Database migrations | Not created or applied |
| Tests / APK | Not run; no implementation changes yet |

Update this document whenever a product decision is confirmed or implementation status changes. Keep `docs/14-open-business-decisions.md` synchronized with unresolved decisions.


## Post-save navigation and form lifecycle

- After a successful Big Slitting transaction, replace the creation route with the Operations screen; do not leave a success modal open over the review form.
- Show the success confirmation as a Snackbar on the Operations screen, alongside the newly refreshed operation history.
- Reset the creation form whenever its route receives focus, including when the operator returns from Operations and starts another operation. Failed submissions keep the entered values for correction/retry.
