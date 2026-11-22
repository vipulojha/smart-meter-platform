---
description: Implement a scoped change using the project's engineering rules
argument-hint: <feature or approved plan>
---

Implement `$ARGUMENTS` in the Smart Meter Platform.

1. Confirm the goal and acceptance criteria. If the request is ambiguous in a way that changes architecture or data contracts, ask one focused question; otherwise state the assumption and proceed.
2. Read the files to be changed, their closest working examples, callers, and relevant tests before editing.
3. Use the rules in the root `CLAUDE.md`. Make the smallest complete change, preserve existing contracts, reuse current helpers/UI/services, and keep the diff focused.
4. For a bug fix, reproduce it and add a failing regression test before changing production code when the architecture permits.
5. For new behavior, add focused coverage for success, failure, loading/empty states, authorization, or ownership as applicable.
6. Change production code, then run the narrowest relevant test or check. Iterate on the root cause rather than masking symptoms.
7. Run broader lint/test/build checks according to the blast radius.
8. Do not stage or commit unless explicitly asked.

Return:

- Outcome and behavior change.
- Files changed and why.
- Exact checks run and results.
- Checks not run and why.
- Residual risk or follow-up, if any.
