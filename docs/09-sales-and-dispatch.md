# 9. Sales and Dispatch

## Functional areas
The supplied guide identifies sales, dispatch approvals, finished-goods allocation and dispatch weight verification as relevant workflows.

## Candidate workflow
1. Create sales order and lines.
2. Review/approve according to configured authority.
3. Allocate eligible finished-goods batches.
4. Prepare dispatch.
5. Verify dispatched quantity/weight.
6. Post dispatch stock movement atomically.
7. Retain links to sales order, dispatch, batch genealogy and responsible users.

This sequence is a proposed implementation outline; exact statuses, approval thresholds and segregation rules require business confirmation.

## Controls
- Do not dispatch unapproved or unavailable stock.
- Prevent duplicate dispatch posting.
- Preserve immutable posted records and use reversals for corrections.
- Capture actual verified dispatch weight and variance where required.
- Maintain traceability from dispatch lines to finished-goods batches.

## Open questions
Confirm partial dispatch, over/under-weight tolerances, returns, cancellation after allocation, approval limits and whether the person creating an order may approve it.
