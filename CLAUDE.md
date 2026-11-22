# Smart Meter Platform — Claude Code Operating Guide

## Purpose

This file is the project onboarding and operating contract for Claude Code. Treat it as context, not as a substitute for reading the code that a task actually touches.

The project is an operational analytics platform for smart-meter data: users upload CSV/XLSX datasets, inspect schema and quality, run analytics, drill into meters, and generate PDF/CSV/XLSX reports. Every user-facing data path is ownership-scoped.

## Required operating method

Use this loop for implementation work:

1. **Explore** — read the relevant code, tests, callers, fixtures, and configuration. Identify the existing pattern to reuse.
2. **Plan** — state the smallest complete change, affected files, assumptions, edge cases, and a checkable success criterion before editing.
3. **Implement** — make the surgical change. Preserve surrounding behavior and project style.
4. **Verify** — run the narrowest relevant check first, then broader checks appropriate to the blast radius.
5. **Report** — summarize what changed, why, what was verified, and any remaining risk.

Use the project commands from `.claude/commands/` when their trigger fits (`/project:explore`, `/project:plan`, `/project:implement`, `/project:fix`, and `/project:verify`; Claude Code may also expose the short names). For a bug, reproduce the failure before changing code. For a behavior change, add or update a meaningful test. For a trivial presentation-only change, use the existing build/lint checks rather than inventing a brittle test.

Do not commit unless the user explicitly asks. Never stage unrelated work because the working tree may already contain user changes.

## Karpathy rules for changing or creating code

The rules in this section are the governing implementation discipline. They follow the `karpathy-skills` guidance; that skill is optional and not part of this repository.

### Read before writing

- Read every file to be modified, not only its header or a search snippet.
- Read the closest working examples: similar route, controller, service, model, component, page, and test.
- Inspect imports and package manifests before choosing an API or dependency.
- Search callers before changing a shared function, schema, response shape, or route contract.

### Think before code

- Convert a vague request into an explicit success criterion.
- State assumptions and important tradeoffs before implementation. Ask one focused question when ambiguity changes the architecture or acceptance criteria.
- Choose the simplest approach that fully satisfies the request. Do not add speculative options, configuration, abstractions, or dependencies.

### Surgical changes

- Touch only what the request requires. Leave unrelated cleanup, formatting, and refactors alone.
- Match the local file's naming, import style, formatting, and error-handling conventions.
- Reuse existing helpers, UI primitives, services, and dependency-injection patterns before creating new ones.
- Keep public response shapes stable unless the task explicitly changes them.
- If a change makes an import or helper unused because of your edit, remove that dead usage.

### Verification

- Run the focused test or check first. Then run the broader suite when shared behavior, contracts, or build output could be affected.
- Distinguish pre-existing failures from regressions introduced by the change.
- Do not claim a check passed without running it.
- For nontrivial logic, leave one focused test that proves the behavior rather than testing implementation details.

### Dependencies and scope

- Prefer the standard library, an existing project dependency, or an existing local helper before adding a package.
- Add a dependency only after explicit user approval and when the project already uses the ecosystem, the package is maintained, and the benefit clearly exceeds the maintenance and supply-chain cost.
- Prefer deletion and reuse over new abstraction.
- Stop after the requested slice is complete and verified. Do not turn a focused fix into a cleanup campaign.

## Architecture and conventions

### Repository layout

```text
client/                         React 19 + Vite frontend
  src/components/               Shared, feature, auth, and UI components
  src/pages/                    Route-level screens
  src/services/                 API/client boundary
  src/layouts/                  Auth and authenticated application shells
  src/routes/                   Central route definitions
  src/test/                     Vitest + Testing Library tests
server/                         Express 5 API
  src/routes/                   Route definitions and middleware composition
  src/controllers/              HTTP request/response orchestration
  src/services/                 Business logic and domain workflows
  src/repositories/             Data access where present
  src/models/                   Mongoose schemas
  src/middleware/               Authentication, authorization, limits, diagnostics
  src/config/                   Environment and database configuration
  src/test/                     Shared server test helpers and fixtures
docs/                           Documentation and screenshots
portable/                       Windows portable launcher, BAT files, staging tool, licence notices
smart-meter-platform-specs/     Product and operational specifications
graphify-out/                   Optional local code graph (generated, ignored by Git)
```

### Runtime and packages

- Package manager: npm workspaces. Use npm scripts from the repository root.
- Frontend: React 19, Vite 7, React Router 7, Tailwind CSS 3, DaisyUI 4, Axios, Recharts.
- Backend: Node.js, Express 5, Mongoose 8/MongoDB.
- Security and access: JWT, bcrypt, Helmet, explicit CORS origins, `express-rate-limit`.
- Data/reporting: Multer, Papa Parse, ExcelJS/read-excel-file/write-excel-file, PDFKit.
- Tests: Vitest, React Testing Library, Supertest, MongoDB Memory Server.

The README may describe packages that are not currently present in `package.json`. The manifests are the source of truth for installed dependencies.

### Commands

```bash
npm install                    # install both workspaces
npm run dev                    # start the Vite client
npm start                      # start the Express API
npm test                       # run the Vitest suite
npm run test:coverage          # run tests with V8 coverage
npm run lint                   # lint client, server and portable/
START-WINDOWS.bat              # Windows 11: provision pinned runtimes, build and start (see docs/WINDOWS-CLONE-AND-RUN.md)
npm run build                  # build the production client
npm run format                 # run the configured Prettier checks
npm run check:secrets          # scan for accidental secrets
```

Use the narrowest useful check during implementation. Before declaring a cross-cutting change complete, run `npm test`, `npm run lint`, and `npm run build` unless a documented environment limitation prevents one.

### Frontend rules

- Keep API calls in `client/src/services/`; page components orchestrate state and presentation rather than duplicating HTTP details.
- Use existing UI primitives in `client/src/components/ui/` and existing layout components before adding new primitives.
- Provide intentional loading, empty, error, success, and disabled states for asynchronous flows.
- Keep accessibility visible: semantic elements, labels, keyboard access, focus behavior, status announcements, and sufficient contrast.
- Preserve responsive behavior. Check narrow and wide layouts for changed UI.
- Use accessible names that match the visible action so tests and assistive technology agree.
- Add or update React Testing Library coverage for changed critical flows. Query by role or accessible label rather than implementation details.
- Use route-level lazy loading consistently for large pages; keep small entry/auth pages directly imported where that is the current pattern.
- Never put secrets in client code or expose sensitive server error details.

### Backend rules

- Follow the route → controller → service → repository/model flow already in use. Controllers own HTTP orchestration; services own domain logic.
- Preserve the Express app factory pattern (`createApp(env)`) so tests can instantiate isolated apps.
- Apply authentication and role authorization at the route/middleware boundary. Administrative operations require `ADMIN`.
- Enforce dataset ownership (owner or active owner-issued grant, via `assertCanAccessDataset`/`getDatasetAccessFilter`) on every read, mutation, comparison, lineage, analytics, and report path. Role never grants dataset access.
- Validate inputs at trust boundaries: request bodies, query parameters, route params, uploaded files, headers, and configuration.
- Use the shared error middleware and `sendErrorResponse` contract for expected failures. Use `next(error)` for unexpected failures.
- Never expose stack traces, filesystem paths, database URIs, credentials, or raw secret-bearing error messages in responses or diagnostics.
- Keep Mongoose schemas explicit about required fields, enums, defaults, indexes, and safe model reuse in tests.
- New upload or parsing paths need file-type, size, malformed-input, and ownership coverage.
- New report paths need format/content regressions, including edge-case data.

### Testing conventions

- Co-locate focused tests near the feature when that is the current local pattern; use `client/src/test/` and `server/src/**/*.test.js` for broader flows.
- Use Vitest APIs (`describe`, `test`, `expect`, `vi`) and Testing Library queries that reflect user-visible behavior.
- For server integration tests, use the in-memory database and Supertest through `createApp(env)`.
- Cover the regression path, not only the happy path. Include authorization/isolation failures for data-bearing endpoints.
- Keep fixtures small and deterministic. Build sensitive test values at runtime rather than committing literal credentials.
- Do not weaken or delete an existing assertion to make a change pass.

## Security invariants

Treat these as non-negotiable acceptance conditions for any change that touches them:

- Authenticated users, including `ADMIN`, can access only datasets they own (and their derived artifacts) or datasets the owner has explicitly granted them through an active, unrevoked, unexpired read-only grant. `ADMIN` has no implicit access to private datasets.
- Only `ADMIN` can access user-management and audit-log operations.
- Passwords and reset tokens are never returned to clients or stored in plaintext.
- JWT secrets, database URIs, mail credentials, uploaded file paths, and authorization headers are redacted from logs.
- CORS and CSP origins are explicit; wildcard origins are not acceptable.
- Rate limits remain on auth, upload, report generation, report history, grant creation, recommendation, and analytics routes.
- Uploads are validated before parsing, and malformed files fail safely.
- Production configuration rejects placeholder secrets and insecure database settings.

If a requested change conflicts with an invariant, explain the conflict and propose the smallest safe alternative.

## Git and workspace safety

- The working tree can contain extensive pre-existing changes. Inspect `git status --short` before editing.
- Use path-specific diffs when reviewing work; do not assume every modified file belongs to the current task.
- Keep changes on the current branch unless the user asks for a worktree or branch strategy.
- Do not use destructive Git operations (`reset --hard`, `clean`, forced checkout, deleting branches) without explicit confirmation.
- Do not amend, rebase, force-push, or commit unrelated changes.
- Commit only after explicit user request, with a conventional, specific message that explains why.

## Graphify usage

An optional code graph can be generated locally into `graphify-out/` (ignored by Git; it does not exist in a fresh clone).

- When the graph exists, use `graphify query "<question>"` for broad architecture, ownership, call-flow, or dependency questions before reading many files manually.
- Treat graph output as navigation evidence. Confirm critical facts in the current source files and tests.
- Do not edit `graphify-out/graph.json`, `graphify-out/graph.html`, or reports by hand.
- Refresh the graph after significant structural changes using the project's graphify workflow when requested.
- `graphify-out/` is generated output and should not be mixed into source changes or commits unless explicitly requested.

## Done means

A task is complete only when:

1. The requested behavior is implemented with the smallest complete change.
2. Relevant tests/checks were run and their actual results are known.
3. Security, ownership, authorization, and error paths remain intact.
4. Documentation was updated only where project behavior or commands changed.
5. The final response states what changed, what was verified, and any skipped check or residual risk.

## Communication style

- Be concise and specific. Lead with the outcome, then verification and caveats.
- State assumptions, tradeoffs, and uncertainty plainly.
- Distinguish facts from recommendations.
- Keep the user in control: interrupt early when the direction is wrong rather than completing a large wrong implementation.
