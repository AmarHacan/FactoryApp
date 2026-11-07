# Coil-to-Pipe Production Workflow — Functional Baseline

**Status:** Approved workflow baseline; detailed operating rules remain open where explicitly noted  
**Source:** Product-owner workflow description in the FactoryApp project conversation, 2026-11-07  
**Related references:** ForestSteel PMS functional extraction; `docs/06-production-workflows.md`; `docs/07-batch-genealogy.md`; `docs/08-quality-and-wastage.md`

## 1. Purpose and scope

This document records the product owner's six-stage coil-to-pipe manufacturing route:

1. Raw coil receiving
2. Big slitting
3. Acid pickling / washing
4. Cold rolling
5. Small slitting
6. Pipe making

It supplements the general production requirements. It does not authorize schema migrations or implementation of unresolved business rules. The route is a confirmed workflow baseline; route bypasses, rework, repeated operations and other product-specific variants remain to be defined.

## 2. Core material identity and traceability

- Each received coil receives a unique material identifier (example: `AAA`).
- Each transformation output receives a new unique identifier.
- Every output retains a direct parent reference and a root reference to the originally received coil.
- A production run records its input material, outputs, process, measurements, responsible operator and timestamps.
- Preserve historical input measurements. Never overwrite the source coil's dimensions or weight with downstream measurements.
- A split is represented as one parent with one or more child material records. The actual number and dimensions of outputs are recorded, not inferred from an example.
- Material genealogy and stock movements must be posted atomically under the existing inventory principles.

## 3. Process 1 — Raw coil receiving

### Fields
| Field | Requirement |
|---|---|
| Unique coil identifier | Required; example `AAA` |
| Source | Optional |
| Bilty / delivery document number | Optional |
| Coil certification reference/document | Optional |
| Thickness | Required; millimetres |
| Width | Required; millimetres |
| Coil weight | Required; captured in kg; tonnes may be displayed |
| Entry date | Required |

The received coil is the root material record. Supplier, receipt reference and any attached certification should remain associated with this record. Whether source means supplier, origin or another source classification is not yet specified.

## 4. Process 2 — Big slitting

One input coil may be slit into multiple sub-coils. Example: parent `AAA`, 1210 mm wide, slit into two 605 mm child coils `AAA-1` and `AAA-2`. The user also gave `AAA-3` and `AAA-4` as examples of possible child identifiers; the number of children is variable and must match the actual cutting plan.

Each output child records:
- Unique child identifier.
- Parent coil identifier and root coil identifier.
- Actual thickness and width.
- Actual measured weight.
- Slitting date/time and production-run reference.
- Operator/machine and remarks, where captured.

The 1210 mm → 2 × 605 mm example is a width allocation example, not a rule that all coils must be split in half. Output widths must reconcile to the input width, with any trim/edge loss explicitly recorded when applicable. The weight allocation and loss calculation method remain open.

## 5. Process 3 — Acid pickling / washing

Each eligible coil/sub-coil must have a washing record that can show whether acid washing has been completed.

Capture:
- Input material identifier.
- Washing completion flag/status.
- Weight before washing and weight after washing.
- Washing start/end time or recorded duration.
- Process/run reference and remarks.

The user explicitly requested a washing-completed flag, post-wash weight and washing time. Whether repeated washing is allowed, whether pre-wash weight is mandatory in this screen, and how weight differences are classified remain open.

## 6. Process 4 — Cold rolling

Washed material is cold rolled to a required target thickness.

Example: input thickness 3.0 mm; target thickness 1.5 mm. Record target and actual achieved dimensions separately.

Capture:
- Input material identifier and input dimensions/weight.
- Target thickness.
- Actual output thickness and output dimensions/weight.
- Rolling start/end time or duration.
- Process/run reference, operator/machine and remarks.
- QC result where the approved QC workflow requires it.

The example does not establish a universal thickness reduction or tolerance. Output width, number of output coils and whether one input can produce multiple outputs require operating-rule confirmation.

## 7. Process 5 — Small slitting

Rolled material is slit into narrower strips based on the required pipe specification.

Example:
- Input width: 605 mm.
- Target strip width: 100 mm.
- Six full-width strips: 6 × 100 mm = 600 mm.
- Remaining width: 5 mm.

Record:
- Input material identifier and dimensions/weight.
- Target and actual strip width and thickness.
- Number of strips and each output strip's unique identifier.
- Actual output weights.
- Remaining width and its disposition.
- Slitting run, time, operator/machine and remarks.

In the example, 5 mm is a dimensional remainder. It must not be converted automatically to a scrap weight without measurement or an approved calculation method. The factory must decide whether it is recorded as trim scrap, reusable remnant or another disposition.

## 8. Process 6 — Pipe making

Small-slit strips are formed into pipes.

The workflow must link each pipe-making run to its input strip material. The pipe product specification, produced quantity, accepted/rejected output, dimensions and inspection data must be captured according to the approved product/QC specification.

The exact pipe fields, pipe-level versus batch-level serialisation, production yield calculation, rejection handling and QC release rules remain to be confirmed. Finished pipe genealogy must trace back through strip → small-slitting run → rolled material → washing/big-slitting run → received root coil.

## 9. Cross-stage inventory and mass-balance requirements

- Store all weights in kilograms using the project's established precision; display tonnes as a conversion where useful.
- Record input and output weights independently for each process run.
- Do not assume a universal loss percentage or classify unexplained differences as scrap.
- Distinguish measured scrap, process loss, dimensional trim and unexplained variance.
- A process posting must consume eligible input stock, create output stock, record genealogy and post any approved waste movements atomically.
- Prevent the same input quantity/weight from being consumed twice.
- Retain immutable posted history; corrections require authorized reversal/adjustment transactions.
- A material's current stage/status is not a substitute for its stock ledger.

## 10. Confirmed versus unresolved

### Confirmed by product owner
- The six process stages and their order as the baseline coil-to-pipe route.
- Receiving fields: unique coil ID, optional source, optional bilty number, optional certification, required thickness/width, required coil weight and required entry date.
- Big slitting is one-to-many and generates unique child identifiers.
- Washing records a completion flag, post-wash weight and washing time.
- Cold rolling records the required target thickness (with 3.0 mm → 1.5 mm as an example) and rolling time.
- Small slitting records strip dimensions and the remaining width; the example is 605 mm → six 100 mm strips + 5 mm remainder.
- Pipe making consumes the small-slit strips to form pipes.

### Not yet confirmed — do not hard-code
- Whether a big-slitting plan can produce arbitrary widths/counts, and how edge trim is measured.
- Whether every child weight is independently weighed and how weight variance is allocated.
- Whether washing can be repeated and exact time/weight measurement conventions.
- Whether cold rolling can generate multiple outputs or different target thicknesses from one input.
- Whether small-slitting remnants are scrap, reusable remnants or another stock category.
- Pipe product specification fields and serialisation granularity.
- QC checks, partial acceptance, rejection disposition and release authority.
- Stage-specific mass-balance formulas, tolerances, rounding and approvals.
- Rework, bypass, split/merge constraints, and whether all products follow all six stages.

## 11. Reference examples are illustrative

Identifiers `AAA`, `AAA-1`, `AAA-2`, dimensions 1210/605/100 mm and thicknesses 3.0/1.5 mm are examples supplied to explain the workflow. They are not default master data, fixed serial formats, tolerances or production limits.

## 12. Implementation gate

This document is a requirements baseline only. Before implementation, reconcile the requirements with the ForestSteel PMS reference, resolve the open decisions that affect posting and stock, update the schema specification and acceptance tests, and obtain explicit approval before applying any Supabase migration or project configuration change.
