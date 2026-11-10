# FactoryApp Product-Owner Requirements Register

**Purpose:** Chronological record of requirements and business rules stated directly by the product owner in the FactoryApp project conversation. This is not a backlog of developer suggestions. Canonical requirement details remain in the FRD; approved decisions are mirrored in the decision log and feature traceability register.

## Recording rules

1. Record every direct product-owner requirement, clarification, constraint and explicit change of direction.
2. Preserve the owner's wording where it affects interpretation; do not silently reinterpret ambiguous instructions.
3. Distinguish explicit requirements from developer recommendations and technical assumptions.
4. Assign stable requirement/decision IDs and update affected canonical documents.
5. Track implementation separately from approval. Code does not override the requirement.
6. If a requirement conflicts with existing code, document the conflict and correct the code before marking it verified.
7. Do not mark a requirement verified without relevant tests and observed evidence.

## Register

| Date | Source / owner wording | Requirement IDs | Recorded interpretation | Status |
|---|---|---|---|---|
| 2026-11-08 | Coil must have a user-defined text unique ID as well as an automatically generated ID. | FR-REC-006; DEC-015 | Receiving supports either a custom text identifier or generated identifier. Authoritative uniqueness/collision handling must be enforced by the database. | Confirmed; implementation verification pending |
| 2026-11-10 | Display coil entries as a table/grid with serial number, thickness, width, weight and date; order by latest first. | FR-REC-009; DEC-018 | Shared register must show the specified columns and sort by entry date descending; use a deterministic secondary sort. | Confirmed; PR #14 implementation pending device verification |
| 2026-11-10 | “Owner cannot delete”. | FR-REC-011; DEC-020 | The coil-entry owner must not be able to delete/archive the entry. Do not interpret this as owner-only deletion. Any exceptional removal authority is not yet specified. | Confirmed; current PR #14 conflicts |
| 2026-11-10 | “Only support ticket/request can be logged to request coil entry edit”. | FR-REC-010, FR-REC-012; DEC-019 | No direct self-service coil editing. A correction must be requested through a support request linked to the coil. The support-side approval and correction authority must be designed separately. | Confirmed; current PR #14 has leftover direct-update paths |
| 2026-11-10 | “The requirements you get directly from me must log them in documents”. | DEC-021 | Every direct requirement/clarification must be captured in this register and mirrored into affected canonical documents and traceability. | Confirmed; governance rule |
| 2026-11-10 | “Every code change must have its documentation with the commit or pr”. | DEC-022 | Every code change must include substantive corresponding documentation in the same commit or PR; code-only commits/PRs are not ready for review or merge. Update traceability and record actual test evidence in that same PR. | Confirmed; mandatory change-control rule |
| 2026-11-10 | “Maintain a version field for release identification”. | FR-APP-001; DEC-023 | Settings must show the installed app semantic version and Android build number. Release version and build number must be maintained in Expo app configuration and incremented for subsequent releases. | Confirmed; implementation in progress |
| 2026-11-10 | “For now hide or remove request form”. | FR-REC-012; DEC-024 | Temporarily hide the correction request form and its entry-point buttons from the Receiving UI. Keep backend request storage intact for a future support workflow; do not permit submission from the current preview UI. | Confirmed; implementation in progress |
| 2026-11-10 | “It keeps rotating” (activity history spinner). | FR-REC-005; DEC-025 | Bound activity-history requests to 12 seconds and transition stalled requests into a visible error state with retry. | Confirmed; implementation in progress |

## Open clarification / scope boundaries

- “Support ticket/request” currently means a persisted correction request linked to a receiving coil. It does not yet imply a complete support desk, assignment, comments, SLA, notification, approval or resolution UI.
- No one is granted exceptional deletion/archive authority by implication.
- Roles and permissions remain a separate product-owner review; do not invent a support role or grant permissions based on role labels alone.

## Related canonical documents

- `03-functional-requirements-specification.md` — stable functional requirement IDs.
- `16-decision-log.md` — approved product and architecture decisions.
- `17-feature-status-and-traceability.md` — implementation evidence and outstanding work.
- `00-documentation-governance.md` — change-control and source-of-truth rules.

| 2026-11-10 | “Find all implicit state machines in my app; improve UX, developer experience and agent experience without breaking existing behaviour.” | DEC-026 | Audit implicit workflows across authentication, navigation, receiving, activity, sign-out and release; document explicit states/transitions, define safe guardrails and prioritize identity/cache correctness without adding unnecessary dependencies. | Confirmed; audit documented and incremental implementation in progress |
