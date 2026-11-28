> **Archived 2026-11-28.** Replaced by the FRD with stable IDs: [03-functional-requirements-specification.md](../03-functional-requirements-specification.md). Do not use as a requirement source.

# 2. Functional Requirements

## Manufacturing flow
The supplied guide describes a steel/pipe manufacturing flow involving:
1. Receiving and incoming material.
2. Coil/batch identification and storage.
3. Big slitting.
4. Acid pickling.
5. Rolling.
6. Small slitting.
7. Pipe making.
8. Finished-goods warehouse.
9. Quality control.
10. Wastage/scrap recording.
11. Sales and dispatch approvals.

The exact sequence and applicability of stages to each product must be confirmed with factory stakeholders before workflow enforcement.

## Functional capabilities
### Identity and access
- Authenticate users.
- Associate user profiles with roles.
- Support roles described in the guide: Super Admin, Boss, Production Manager, Operator, Store Keeper, QC, Sales, Dispatcher and Accountant.
- Restrict data and actions according to role and responsibility.

### Receiving and material records
- Record suppliers and incoming receipts.
- Capture received material, grade, weight and identifiers.
- Create/maintain coil and material-batch records.
- Preserve source and receipt references.

### Inventory
- Track stock by material/batch and relevant storage or process location.
- Record every stock movement in a ledger.
- Provide current balance views and transaction history.
- Prevent negative stock and duplicate posting.

### Production
- Record production orders and process runs.
- Record input batches and output batches with weights.
- Track process handovers.
- Link outputs to all contributing inputs.
- Record process loss/wastage according to approved factory rules.

### Quality
- Record quality checks and results at applicable stages.
- Record accepted, rejected or held material where the approved QC process requires it.
- Preserve QC history and user attribution.

### Wastage
- Record process wastage and scrap with process, batch, weight and disposition details.
- Keep scrap accounting distinct from unexplained process loss until business rules are confirmed.

### Sales and dispatch
- Record sales orders.
- Apply approval steps.
- Allocate finished goods.
- Record dispatch and verified dispatch weight.
- Preserve links from dispatch to finished-goods batches and source genealogy.

### Reporting and audit
- Stock ledger and balances.
- Batch traceability/genealogy.
- Production input/output and wastage.
- QC results.
- Sales and dispatch records.
- User/action audit history.

## Important constraint
This document captures functional areas in the supplied guide. It does not invent detailed screen layouts, calculations, mandatory fields, tolerances, approval thresholds or accounting treatment where the guide leaves them open.
