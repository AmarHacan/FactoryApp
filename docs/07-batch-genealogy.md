# 7. Batch Genealogy and Traceability

## Objective

Maintain end-to-end traceability from each received coil through big slitting, washing, cold rolling, small slitting and pipe making to finished goods and dispatch.

## Relationship model

- Each received coil has a stable unique identity and is the root material record.
- Each transformation output has a new unique identity.
- Each child material records its direct parent and original root coil.
- Big slitting supports one parent to one-or-many child coils.
- Small slitting supports one input to multiple uniquely identified strips.
- Pipe-making output links to its input strip(s); exact pipe-level or batch-level serialisation remains open.
- Every relationship is tied to the production run that created it, with input/output quantities and weights.
- Combining multiple parents into one child is permitted only if factory rules explicitly allow it.

## Required capabilities

- Trace a finished pipe or pipe batch backwards to the received source coil and receipt.
- Trace a source coil forwards to every derived sub-coil, strip, pipe output and dispatch.
- Show process stages and the production runs that transformed the material.
- Preserve input and output dimensions/weights as historical measurements; do not overwrite parent measurements.
- Preserve genealogy after transfers, QC holds, rework and corrections.
- Record responsible user and timestamps for every relationship-producing transaction.

## Integrity

Genealogy links must be created in the same transaction as the production posting that creates the output. Prevent cycles, orphaned outputs and double consumption. Do not infer parentage from matching descriptions, serial text or timestamps. Reversals must preserve original genealogy history and record compensating movements rather than deleting lineage.

## Acceptance tests

- A child coil traces to its parent and root received coil.
- One parent can produce multiple uniquely identified children in one approved split run.
- Each slit strip traces through its parent material and process run.
- A finished pipe traces back to the source strip and root coil.
- A source coil forward-traces to all descendants.
- Split outputs and input consumption reconcile under the approved mass-balance rules.
- Reversal does not erase historical genealogy.

## Current implementation status (2026-11-12)

Implemented on the Big Slitting feature branch:
- Posted receiving inventory coils are root coils with a stable Coil ID and receipt-draft reference.
- Big Slitting outputs store their direct parent coil, original root coil and creating operation.
- Each child has its own Coil ID, measured width and independently measured weight.
- The operation consumes the complete parent and creates all children in one database transaction.
- Operation and inventory movement records retain actor and timestamps.

Not yet implemented: forward/backward genealogy query screens, washing, cold rolling, small slitting, pipe-level genealogy, dispatch traceability, and reversal/compensation workflows.
