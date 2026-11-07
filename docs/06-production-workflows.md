# 6. Production Workflows

## 1. Confirmed baseline route

The product owner has confirmed the following coil-to-pipe route as the baseline workflow:

1. Raw coil receiving.
2. Big slitting.
3. Acid pickling / washing.
4. Cold rolling.
5. Small slitting.
6. Pipe making.

The field-level workflow, examples and unresolved operating rules are maintained in `docs/19-coil-to-pipe-production-workflow.md`. The route is the baseline, not a claim that every future product must always traverse every stage. Bypass, rework and alternate routes require explicit rules.

## 2. Production records

The data model should support:
- Production orders and process runs.
- One or more input material identities and consumed weights.
- One or more output material identities and produced weights.
- Parent and root material genealogy.
- Input and output dimensions recorded independently.
- Process date, start/end time or duration.
- Process location, responsible operator and machine where captured.
- QC, wastage and remarks references.
- Handover between process stages.

## 3. Stage-specific information

### Raw coil receiving
Required: unique coil ID, thickness, width, weight and entry date. Optional: source, bilty/delivery number and coil certification reference. Weights are stored in KG; tonnes are a display conversion.

### Big slitting
One parent coil may produce a variable number of uniquely identified child coils. Every child links to its direct parent and original root coil. The example 1210 mm → 2 × 605 mm is illustrative. Actual output dimensions and measured weights must be recorded.

### Acid pickling / washing
Record the washing completion flag/status, post-wash weight and washing time. Repeated washing, pre/post measurement conventions and disposition of weight differences remain open.

### Cold rolling
Record input thickness, required target thickness, actual achieved thickness and rolling time. The example 3.0 mm → 1.5 mm is illustrative, not a fixed reduction rule.

### Small slitting
Record input width, target/actual strip width, each output strip identity and remaining width. Example: 605 mm → six 100 mm strips plus 5 mm remaining width. The remainder's disposition is not yet decided.

### Pipe making
Link pipe-making runs to their input strip identities and retain genealogy to the received coil. Exact pipe specification, serialisation and QC details remain open.

## 4. Posting and inventory integrity

Production posting must atomically record input consumption, output creation, related stock movements, genealogy links and approved wastage records. A posted input cannot be consumed twice. Posted history is immutable; corrections require authorized reversal/adjustment transactions.

## 5. Mass balance

Capture input and output weights independently with sufficient precision to report process variance. Do not assume a universal loss percentage or automatically classify every difference as scrap. Distinguish measured scrap, process loss, dimensional trim and unexplained variance. The factory must define formulas, tolerances, measurement timing, rounding and treatment of scale/measurement variance before these are enforced.

## 6. Handover

A process handover should identify source material, destination stage/location, quantity/weight, sender, receiver, time and acknowledgement state as agreed by operations.

## 7. Open workflow questions

See `docs/14-open-business-decisions.md` and `docs/19-coil-to-pipe-production-workflow.md`. In particular: child weight allocation, repeated washing, multiple outputs from rolling, remnant disposition, pipe serialisation/QC, product-specific route exceptions, and who may post or reverse completed runs.
