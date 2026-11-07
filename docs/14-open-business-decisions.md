# 14. Open Business Decisions

The supplied guide leaves the following matters for factory confirmation. They must remain explicit decisions rather than assumptions embedded in code.

1. **Process loss methodology:** How is loss calculated, measured, rounded and tolerated at each process?
2. **Combining grades/coils:** Can inputs of different grades or source coils be combined? Under what restrictions and genealogy rules?
3. **Scrap treatment:** Is scrap recoverable stock, saleable inventory, a by-product, or a loss? Who verifies and values it?
4. **QC partial acceptance:** Can a batch be partially accepted/rejected/held? How are quantities split and tracked?
5. **Dispatch weight verification:** Which measurement is authoritative, what variance is allowed, and who approves discrepancies?
6. **Outage policy:** What should operators do when internet or Supabase is unavailable? Current agreed direction is online-first; offline posting/sync is not in initial scope.
7. **Legal/accounting requirements:** Which tax, invoicing, financial, statutory and audit requirements apply?

## Additional implementation questions to resolve
- Product-specific process routes and bypass/rework rules.
- Batch/coil numbering conventions.
- Units and precision for dimensions, lengths and counts.
- Stock locations and work-in-progress ownership.
- Approval limits and separation of duties.
- Returns, cancellations and reversal authorization.
- QC parameters, sampling plans and tolerances.
- User provisioning, employee lifecycle and access review.
- Backup frequency, retention, recovery point and recovery time objectives.
- Data retention and export requirements.

Record each decision with owner, date, approved answer and affected requirements/schema/workflows.

## Foundation implementation questions

- **Authentication provisioning:** Decide whether user accounts are provisioned only by administrators, by invitation, or through another controlled process. The initial client exposes sign-in only and does not enable self-registration.
- **Supabase Auth policy:** Confirm approved sign-in methods, password policy, MFA requirements, session duration and account-recovery process before release.
