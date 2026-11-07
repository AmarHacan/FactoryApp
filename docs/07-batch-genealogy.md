# 7. Batch Genealogy and Traceability

## Objective
Maintain end-to-end traceability from received coils/material through every production transformation to finished goods and dispatch.

## Relationship model
Represent parent-to-child batch relationships. Each transformation records its process run and the quantities/weights attributed to each input and output.

## Required capabilities
- Trace a finished batch backwards to all source coils/receipts.
- Trace a source coil forwards to all derived batches and dispatches.
- Support splitting of a parent batch into multiple children.
- Support combining multiple parents into one child only if factory rules permit it.
- Preserve genealogy after transfers, QC holds, rework and corrections.
- Record user and timestamps for every relationship-producing transaction.

## Integrity
Genealogy links should be created in the same transaction as the production posting that creates the output. Prevent cycles and orphaned production outputs. Do not infer parentage from matching descriptions or timestamps.

## Acceptance tests
A finished-goods batch can be traced to its inputs; a source coil can be traced to all descendants; split and approved combine cases reconcile weights; reversals do not erase historical genealogy.
