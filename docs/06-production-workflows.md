# 6. Production Workflows

## Process stages in the supplied guide
Big slitting, acid pickling, rolling, small slitting and pipe making are identified production stages. Receiving and finished-goods warehousing are upstream/downstream operations.

## Production records
The data model should support:
- Production orders.
- Process runs.
- Input batch references and consumed weights.
- Output batch references and produced weights.
- Process location and responsible operator.
- Start/completion timestamps.
- QC and wastage references.
- Handovers between process stages.

## Posting
Production posting must atomically record input consumption, output creation, related stock movements, genealogy links and required wastage records. The exact posting contract depends on approved business rules.

## Mass balance
Capture input and output weights with sufficient precision to report process variance. Do not assume a universal loss percentage or automatically classify every difference as scrap. The factory must define tolerances, measurement timing and treatment of scale/measurement variance.

## Handover
A process handover should identify the source batch, destination stage/location, quantity/weight, sender, receiver, time and acknowledgement state as agreed by operations.

## Open workflow questions
Confirm whether every product follows all stages, whether batches can be split/combined at each stage, when output becomes available stock, and who can post or reverse a completed run.
