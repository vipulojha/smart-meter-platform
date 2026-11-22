---
description: Verify existing work against acceptance criteria without expanding scope
argument-hint: <scope or acceptance criteria>
---

Verify `$ARGUMENTS` in the Smart Meter Platform.

1. Read the root `CLAUDE.md`, inspect the relevant diff, and identify the requested acceptance criteria.
2. Inspect tests and implementation together; do not review only the diff.
3. Check security invariants where relevant: authentication, `ADMIN` authorization, dataset ownership, validation, secret/path redaction, rate limits, and safe failure handling.
4. Run the narrowest relevant checks first, then broader checks appropriate to the blast radius:
   - focused Vitest files,
   - `npm test`,
   - `npm run lint`,
   - `npm run build`,
   - `npm run check:secrets` when configuration, credentials, or environment handling changed.
5. Distinguish pre-existing failures from regressions.
6. Do not expand scope or fix unrelated findings. Report blockers and recommended next actions.

Return a verdict for each acceptance criterion, commands/checks with actual outcomes, findings ranked by severity, and residual risk.
