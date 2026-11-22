---
description: Explore the codebase for a topic without changing files
argument-hint: <question, feature, bug, or symbol>
---

Explore `$ARGUMENTS` in the Smart Meter Platform.

Follow the rules in the root `CLAUDE.md`:

1. Read the root `CLAUDE.md` and inspect `git status --short` first.
2. If `graphify-out/graph.json` exists and the question is architectural, use `graphify query "$ARGUMENTS"` for navigation, then confirm important facts in current source files.
3. Locate the smallest relevant set of implementation files, tests, callers, fixtures, and configuration.
4. Trace the current behavior end to end: UI/route -> client service -> API route -> controller -> service/repository -> model.
5. Identify reusable helpers, established patterns, contracts that must remain stable, and likely blast radius.
6. Do not edit files or run destructive commands.

Return:

- Current behavior in one short paragraph.
- Relevant paths with one-line roles.
- Important data/auth/error contracts.
- Existing tests and the missing verification.
- Two or three implementation options only if they are materially different, with a recommendation.
- Focused follow-up questions only where the answer changes the implementation.
