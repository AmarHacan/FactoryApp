# 12. Testing and Acceptance Criteria

## Test layers
- Unit tests for pure calculations and validation.
- Database tests for constraints, functions and RLS.
- Integration tests for Supabase workflows.
- Multi-user concurrency tests for stock and production posting.
- End-to-end tests for complete factory journeys.
- Device tests on representative Android hardware.

## Acceptance tests drawn from the supplied guide
- Multiple operators can work concurrently.
- Duplicate retries do not create duplicate transactions.
- Negative stock is impossible.
- Production input/output and mass-balance reporting behave according to approved rules.
- RLS prevents unauthorized reads and writes.
- Backup can be restored and verified.
- End-to-end receiving-to-production-to-finished-goods-to-dispatch traceability works.

## Additional release checks
- Auth/session expiry and sign-out.
- Network interruption during a posting request.
- Atomic rollback after a failed line.
- Reversal and audit trail.
- Permission changes take effect.
- App handles empty, loading and error states.
- APK installation and upgrade behavior.

## Definition of done
A milestone is complete only when relevant checks have actually run and results are documented. Do not mark a feature complete solely because its UI renders.
