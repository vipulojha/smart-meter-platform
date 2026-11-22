---
description: Diagnose and fix a bug with regression proof
argument-hint: <bug description, error, or failing test>
---

Fix `$ARGUMENTS` in the Smart Meter Platform.

Follow the debugging discipline in the root `CLAUDE.md`:

1. Reproduce the issue and capture the exact error, failing assertion, request/response, or browser behavior.
2. Trace the evidence to the responsible layer. Check all callers of a suspected shared function.
3. State a root-cause hypothesis and the evidence for it. Do not patch the visible symptom before understanding the cause.
4. Add or identify a regression test that fails for the reported reason. A bug fix without regression proof is incomplete unless the architecture makes automated proof impossible; explain that limitation if it occurs.
5. Implement the smallest root-cause fix while preserving surrounding behavior and public contracts.
6. Run the regression test, then relevant broader tests/lint/build checks.
7. Do not refactor unrelated code, stage changes, or commit.

Return the reproduction, root cause, fix, regression proof, checks run, and any remaining uncertainty.
