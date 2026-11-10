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
- Receiving audit history transitions out of loading within 12 seconds when the request stalls, shows a useful error, and offers a retry action.
- APK installation and upgrade behavior.

## Receiving release acceptance
- Authenticated users can read the shared receiving register and create a coil entry.
- Receiving rows sort by entry date descending, then creation timestamp descending for stable ties.
- Authenticated clients cannot update coil values or set archive/deletion fields, even when acting as the original creator.
- Authenticated clients cannot physically delete a coil.
- A signed-in user can submit a correction request linked to a coil with a nonblank reason; requester identity must match `auth.uid()`.
- An unauthenticated request cannot create a correction request.
- The register, correction request and audit history remain available after sign-out/sign-in and app restart.

## Definition of done
A milestone is complete only when relevant checks have actually run and results are documented. Do not mark a feature complete solely because its UI renders.


## Workflow state-machine acceptance
- Auth bootstrap resolves to authenticated or unauthenticated only after session restoration/auth event; failures are observable and cannot leave an indefinite spinner.
- Switching or signing out accounts clears cached identity-scoped data before another account can see it; validate sign-out and user-A-to-user-B transitions.
- Receiving create is single-flight; a failed write preserves inputs and a confirmed write resets them.
- Audit history transitions through collapsed/loading/loaded/empty/error and offers bounded retry.
- Sign-out is single-flight and reports errors; protected navigation follows confirmed session state.
- Release readiness requires successful main-branch build and a verified downloadable APK artifact, not merely successful PR checks.
