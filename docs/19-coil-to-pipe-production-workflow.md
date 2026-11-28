# Coil-to-Pipe Production Workflow — Functional Baseline

**Status:** Approved workflow baseline; detailed operating rules remain open where noted  
**Source:** Product-owner workflow description, 2026-11-07  
**Related documents:** `docs/06-production-workflows.md`, `docs/07-batch-genealogy.md`, `docs/08-quality-and-wastage.md`

## 1. Confirmed route

1. Raw coil receiving
2. Big slitting
3. Acid pickling / washing
4. Cold rolling
5. Small slitting
6. Pipe making

This is the confirmed baseline route. It does not establish that every product must always traverse every stage; bypass, rework and alternate routes remain to be decided.

## 2. Material identity and genealogy

- Each received coil receives a unique identifier (example: `AAA`).
- Every transformation output receives a new unique identifier.
- Each output retains a direct parent reference and a root reference to the originally received coil.
- Every production run records input material, output material, measurements, process and timestamps.
- Preserve original input measurements; never overwrite a parent coil's dimensions or weight with downstream measurements.
- Splitting is one parent to one-or-many child records. Actual output count and dimensions are recorded from the cutting plan.
- Stock movements and genealogy must be posted atomically.

## 3. Process 1 — Raw coil receiving

| Field | Requirement |
|---|---|
| Unique coil identifier | Required; example `AAA` |
| Source | Optional |
| Bilty / delivery document number | Optional |
| Coil certification reference/document | Optional |
| Thickness | Required; mm |
| Width | Required; mm |
| Coil weight | Required; captured in kg; tonnes may be displayed |
| Entry date | Required |

The received coil is the root material record. The exact meaning of “source” (supplier, origin or another classification) is not yet specified.

## 4. Process 2 — Big slitting

One input coil may be slit into multiple sub-coils. Example: `AAA`, 1210 mm wide, becomes two 605 mm child coils, `AAA-A` and `AAA-B`. `AAA-C` and `AAA-D` were also supplied as illustrative child-ID examples; the number of outputs depends on the actual cut plan.

Each child records its unique ID, parent ID, root ID, actual thickness, width, measured weight, production-run reference and processing date/time. Operator, machine and remarks may be captured.

The 1210 mm → 2 × 605 mm example is not a fixed rule. Output widths must reconcile to input width; edge trim, if any, must be recorded. One operation consumes the entire selected parent coil; partial consumption is not supported in this version. Every child coil is independently weighed. The UI displays input weight, total child output weight and variance; no manager approval is required and remarks are optional. Edge trim is recorded separately by measured width (mm) and weight (kg). Do not silently classify variance as scrap or process loss. Trim disposition, variance tolerance/rounding and any formal loss calculation remain open.

## 5. Process 3 — Acid pickling / washing

Each eligible coil/sub-coil has a washing record with:
- Input material ID.
- Washing completion flag/status.
- Weight after washing.
- Washing time (start/end or duration).
- Process/run reference and remarks.

Repeated washing, mandatory pre-wash weight and classification of weight differences remain open.

## 6. Process 4 — Cold rolling

Washed material is cold rolled to a required target thickness. Example: input thickness 3.0 mm, target thickness 1.5 mm.

Record input dimensions/weight, target thickness, actual achieved thickness, output dimensions/weight, rolling time (start/end or duration), process/run reference and operator/machine where captured. The example is not a universal reduction rule or tolerance. Whether one input may produce multiple output coils or different target thicknesses remains open.

**Decided for Cold rolling V2 (DEC-040, 2026-11-21 to 2026-11-26, [28-cold-rolling.md](28-cold-rolling.md)):** one coil in, one coil out, keeping its ID; each coil is rolled once; no target thickness (only the actual thickness, which must be thinner than the thickness in); width after rolling measured; **no weighing at rolling**: the weight after washing carries forward. This overrides the target thickness and output weight above for this stage.

## 7. Process 5 — Small slitting

Rolled material is slit into narrower strips according to the required pipe specification.

Example:
- Input width: 605 mm.
- Target strip width: 100 mm.
- Six strips: 6 × 100 mm = 600 mm.
- Remaining width: 5 mm.

Record input material/dimensions/weight, target and actual strip width/thickness, output strip count and unique IDs, actual output weights, remaining width and disposition, processing time, operator/machine and remarks.

The 5 mm remainder is a dimensional value, not a weight. Do not automatically post it as scrap weight. Scrap, reusable remnant or other disposition must be decided by the factory.

## 8. Process 6 — Pipe making

Small-slit strips are fed into the pipe-making machine and formed into pipes. The run must identify its input strip material and link pipe output to that genealogy.

Exact pipe specification fields, quantity/yield calculations, pipe-level versus batch-level serialisation, rejection handling and QC release rules remain to be confirmed.

## 9. Cross-stage integrity requirements

- Store weights in kilograms using the project's established precision; tonnes are a display conversion.
- Record input and output weights separately at every process. Exception: Cold rolling records no weight; the weight after washing carries forward (DEC-040).
- Do not assume a universal loss percentage or classify unexplained variance as scrap.
- Distinguish measured scrap, process loss, dimensional trim and unexplained variance.
- Production posting consumes eligible inputs, creates outputs, records genealogy and posts approved waste movements atomically.
- Prevent double consumption.
- Posted history is immutable; corrections use authorized reversal/adjustment transactions.

## 10. Confirmed versus unresolved

### Confirmed
- Six-stage baseline route.
- Receiving fields and required/optional status as listed above.
- Big slitting is one-to-many with unique child IDs.
- Washing records completion flag, post-wash weight and washing time.
- Cold rolling records target thickness and rolling time.
- Small slitting records smaller strips and remaining width; example 605 → 6 × 100 + 5 mm.
- Pipe making forms pipes from slit strips.

### Unresolved — do not hard-code
- Big-slitting child count and actual widths are operator-entered; each child is independently weighed (confirmed).
- Edge trim is recorded by width and measured weight (confirmed); its disposition remains open.
- Variance is displayed without manager approval; optional remarks are supported. Variance tolerance/rounding and formal loss classification remain open.
- Repeated washing and pre/post weight conventions.
- Multiple rolling outputs and target-thickness variations.
- Small-slitting remnant disposition and weight measurement.
- Pipe product fields and serialisation granularity.
- QC parameters, partial acceptance, rejection disposition and release authority.
- Stage-specific mass-balance formulas, tolerances, rounding and approvals.
- Rework, bypass, split/merge constraints and product-specific routes.
- Exact serial-number generation rules.

## 11. Examples are illustrative

`AAA`, `AAA-A`, `AAA-B`, 1210/605/100 mm and 3.0/1.5 mm are examples, not fixed serial formats, master data, limits or tolerances.

## 12. Implementation gate

This is a requirements baseline, not an implementation or migration approval. Reconcile it with the ForestSteel PMS reference, resolve posting-critical open decisions, update schema and acceptance tests, and obtain separate explicit approval before applying Supabase migrations or project configuration changes.
