# 8. Quality Control and Wastage

## Quality control

The coil-to-pipe baseline includes washing and cold rolling stages and a pipe-making stage. The workflow must retain the material identity and process run associated with each inspection.

The washing record includes a completion flag/status, post-wash weight and washing time. Cold rolling records target and actual achieved thickness. Pipe-making inspection requirements and exact QC parameters remain to be confirmed.

Potential states such as accepted, rejected, on-hold or partially accepted require confirmation. Do not hard-code them as final policy until QC stakeholders approve them. Material requiring QC disposition must not be used or dispatched contrary to the approved disposition policy.

## Wastage, trim and scrap

Record wastage with:
- Source process/run.
- Related input/output material identity.
- Weight in KG when measured.
- Timestamp and responsible user.
- Reason/category and disposition, once defined.
- Approval or verification where required.

Small slitting has a dimensional remainder in the supplied example: 605 mm input width minus six 100 mm strips leaves 5 mm. This is a width measurement, not a weight. Do not calculate or post a scrap weight from this remainder unless a measurement or approved calculation method is defined.

## Important distinction

Keep separate:
- Measured scrap or trim.
- Reusable remnant, if the factory approves it as stock.
- Process loss.
- Unexplained input/output variance.

The accounting and stock treatment of recoverable scrap/remnants is an open business decision.

## Validation

Do not apply a default loss percentage. Define stage-specific mass-balance formulas, allowable tolerances, measurement points, rounding, remnant disposition and authorization before implementation.

## Big Slitting implementation status (2026-11-12)

Big Slitting records measured edge-trim width (mm) and weight (kg) separately on the production operation. Both values must be supplied together or both left at zero. Trim contributes to the displayed mass-balance variance but is not currently posted as reusable inventory or classified as scrap. No default loss percentage or approval gate is applied. Trim disposition and allowable variance/tolerance remain open decisions.
