# Definition of Ready

A ticket is ready when a developer can implement and verify it without guessing about product decisions. **Ready is not done.** Do not demand a finished implementation, green tests or a pull request here. Those are evidence of completion later.

## How to use this file

- Before marking a ticket `ready-for-agent`, read it as if you had not attended the planning meeting. Can you tell what problem to solve, where to stop and what a passing test would demonstrate?
- Each checked line below is an active project rule. Its name must appear in the ticket as `Name: answer` on one line. Unchecked lines are suggestions only. Check them when relevant to the project. A checked rule applies to **all** tickets in this instance.
- To extend the policy add, for example, `- [x] Tenant isolation: Explain how records remain separated between customers.` Then add `Tenant isolation: ...` to tickets. Use unique English field names (letters, digits, spaces, hyphens). Write answers in the project's language. Commit policy changes before running the worker.
- A blank, `TODO`, `TBD`, `N/A` or a template placeholder is not an answer. If a concern is genuinely inapplicable, explain why: `Migration: Not needed because this change stores no data.`
- The worker checks the format and asks a separate read-only planner to assess the actual answers against **active** rules. This is a second check, not a substitute for human judgment. Incomplete tickets return to `needs-info`. Read the reason in the run report, correct the ticket and explicitly approve it again.

## Mandatory traceability (always enforced)

1. `Requirement: REQ-42` identifies the approved need. Use the same ID in the specification and related tickets. Use a short stable identifier, not a URL or private description. Put links under `Source` if useful.
2. `AC-1: Given ..., when ..., then ...` states an observable outcome. Add one line per criterion, e.g. `AC-2: ...`. Keep numbers distinct and stable. Include boundary or failure cases where relevant. Each criterion needs a passing named test before publication.
3. Human authorization is required. The ticket must still be open, unchanged and `ready-for-agent` at pickup. Never let a model grant its own approval.
4. `Depends-on: none` or a comma-separated list such as `Depends-on: 12, 14` identifies prerequisites in this tracker. Open dependencies must be completed first. A ticket must not depend on itself.

## Default questions for a small project

- [x] Goal: Who benefits, what problem do they have and what outcome do they need?
- [x] Scope: State the smallest deliverable and at least one thing deliberately excluded. Can one developer finish it in one reviewable change?
- [x] Verification: Describe how to exercise the feature and compare the actual result to an expected result. The plan must cover every acceptance criterion.

## Optional project rules

### Product and ownership

- [ ] Source: Link the approved specification, customer request or decision. Explain which part this ticket implements.
- [ ] Owner: Name the person who can clarify requirements and accept the result.
- [ ] Priority: Explain urgency, impact and what happens if the change is delayed.
- [ ] Success metric: Give a measurable baseline, target and observation window.
- [ ] Decisions: Identify resolved product questions and record why no open decision blocks this work.
- [ ] Estimate: Explain why the change fits one review cycle or split the work.

### User behavior and design

- [ ] User journey: Specify the entry point, main steps and final state from the user's perspective.
- [ ] Edge cases: Describe empty, invalid, duplicate, interrupted and repeated actions as applicable.
- [ ] Error handling: State the expected message, recovery options and behavior on partial failure.
- [ ] Design: Link approved mockups or specify interaction states and content.
- [ ] Accessibility: Define keyboard, focus, contrast and screen-reader expectations.
- [ ] Localization: Identify languages, time zones, formats, units and rounding rules.
- [ ] Compatibility: List supported devices, clients and versions that must keep working.

### Technical context and dependencies

- [ ] Components: Identify affected modules and interfaces without prescribing unnecessary implementation details.
- [ ] Contracts: Specify request and response examples, validation, versioning and backward compatibility.
- [ ] Data: Describe sources, ownership, schema changes, constraints and retention.
- [ ] Migration: Explain migration order, existing data handling and recovery from failure.
- [ ] External services: Confirm integration availability, quotas, timeouts, retries and fallback behavior.
- [ ] Environment: Identify needed tools, dependencies and test environment access. Never put credentials in the ticket.
- [ ] Architecture: Link relevant decisions and constraints. Resolve conflicts before implementation.

### Risk, quality and compliance

- [ ] Risk: Identify likely failure modes, blast radius and mitigations.
- [ ] Authorization: State who may perform the action and what happens when permission is denied.
- [ ] Privacy: Identify sensitive data and how it is minimized, protected and excluded from logs.
- [ ] Security: Identify trust boundaries, input validation requirements and required security reviews.
- [ ] Compliance: Link applicable policy or regulatory requirements and who approves compliance.
- [ ] Performance: Give measurable latency, throughput or resource limits with a realistic workload.
- [ ] Reliability: Define availability, concurrency, idempotency and recovery expectations.

### Test preparation and release

- [ ] Test data: Describe available synthetic fixtures, setup and cleanup. Avoid real customer records.
- [ ] Regression: Name existing behaviors and tests that must remain unaffected.
- [ ] Test levels: Map criteria to unit, integration or end-to-end checks and explain additional manual checks.
- [ ] Observability: Specify expected logs, metrics, tracing and alerts without leaking sensitive information.
- [ ] Rollout: Define release order, feature flags, dependencies and success signals.
- [ ] Rollback: Explain when and how to undo the change, including data recovery.
- [ ] Documentation: Name affected user instructions, API references, release notes and runbooks.
- [ ] Approval: Identify any additional human sign-offs needed before implementation or deployment.
