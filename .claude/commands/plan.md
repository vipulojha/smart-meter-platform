---
description: Create a verified implementation plan before coding
argument-hint: <feature or change>
---

Create an implementation plan for `$ARGUMENTS` in the Smart Meter Platform.

Do not modify source files during this command.

1. Explore the relevant implementation, tests, callers, and configuration. When `graphify-out/` exists locally, `graphify query "$ARGUMENTS"` can speed up architectural discovery.
2. Apply the root `CLAUDE.md`: smallest complete change, reuse before creation, explicit assumptions, no speculative scope.
3. Identify the request's success criteria and the exact user-visible or API behavior that proves them.
4. Identify every affected layer and file, including callers, tests, fixtures, exports, docs, and migration needs.
5. Preserve security invariants: authentication, `ADMIN` authorization, dataset ownership, input validation, secret/path redaction, rate limits, and safe upload handling.
6. State the test strategy. For a bug, identify the failing regression test to add before the fix.

Return a concise plan containing:

- Goal and acceptance criteria.
- Assumptions and relevant tradeoffs.
- Ordered steps with exact paths.
- Test/check matrix.
- Risks and rollback/recovery approach.
- Explicitly excluded work.

Wait for approval before implementation unless the user explicitly requested plan-and-implement in one turn.
