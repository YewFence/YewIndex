# AGENTS.md

This repository is a VS Code extension written in TypeScript.

Key tools:
- Package manager: pnpm (see `pnpm-lock.yaml`)
- Build: `tsc` (outputs to `out/`)
- Lint: ESLint v9 flat config (`eslint.config.mjs`)
- Tests: `vscode-test` (@vscode/test-cli, Mocha)

Notes for agentic coding agents:
- Tests execute compiled JS under `out/`, not TS sources.
- Keep extension-host code resilient: prefer logging + graceful returns over throwing.

## Commands (build / lint / test)

Install deps:
```bash
pnpm install
```

Build (TypeScript -> `out/`):
```bash
pnpm run compile
```

Watch build:
```bash
pnpm run watch
```

Prepublish build (what `vsce` would call):
```bash
pnpm run vscode:prepublish
```

Lint:
```bash
pnpm run lint
```

Lint with autofix:
```bash
pnpm exec eslint src --fix
```

Test (runs VS Code + Mocha via @vscode/test-cli):
```bash
pnpm test
```

Pretest (runs compile + lint):
```bash
pnpm run pretest
```

### Run a single test / file

Run a single test by name (Mocha grep):
```bash
pnpm test -- --grep "Sample test"
```

Run a single compiled test file:
```bash
pnpm test -- --run out/test/extension.test.js
```

Run a single test within a single file:
```bash
pnpm test -- --run out/test/extension.test.js --grep "Sample test"
```

List test configuration (useful when tests are not discovered):
```bash
pnpm test -- --list-configuration
```

Watch tests (watch compiled output):
```bash
pnpm run watch
pnpm test -- --watch --watch-files "out/**/*.js" --grep "<pattern>"
```

Tip: the test file glob is configured in `.vscode-test.mjs` as `out/test/**/*.test.js`.

## Project layout

- Extension entry: `src/extension.ts`
- Repo explorer: `src/repoExplorer/*`
- Workspace explorer: `src/workspaceExplorer/*`
- Tests (source): `src/test/**/*.test.ts`
- Tests (compiled): `out/test/**/*.test.js`
- Test runner config: `.vscode-test.mjs`
- TypeScript config: `tsconfig.json` (strict enabled)

## Code style guidelines

Follow existing conventions in `src/**/*.ts`.

### Formatting

- Indentation: tabs (matches current sources).
- Quotes: single quotes in TS/JS.
- Semicolons: present (ESLint warns on missing `semi`).
- Multi-line objects/args: prefer trailing commas.

There is no Prettier config in this repo; avoid large reformat-only diffs.

### Imports

Use small, consistent import groups with blank lines:
1) Node built-ins (e.g. `path`, `fs/promises`)
2) `vscode`
3) Third-party (e.g. `jsonc-parser`)
4) Local modules

Rules of thumb:
- Prefer `import type { ... }` for types.
- Avoid importing unused modules just for side effects.
- Keep `vscode` imports as `import * as vscode from 'vscode'` (matches repo).

### Types

- `tsconfig.json` uses `strict: true`; keep changes type-safe.
- Prefer `unknown` for external inputs (commands, parsed JSON) and narrow with guards.
- Prefer `type` aliases (common pattern in this repo) unless you need declaration merging.
- Avoid `any` unless you are bridging an untyped API and immediately validating.

Examples already used in this codebase:
- `asObject(value: unknown): Record<string, unknown> | undefined`
- `asStringArray(value: unknown): string[]`

### Naming conventions

- Files: `camelCase.ts` (e.g. `repoScanner.ts`).
- Folders: lowerCamel (e.g. `repoExplorer/`, `workspaceExplorer/`).
- Types/classes: PascalCase (`RepoTreeDataProvider`, `WorkspacePreviewModel`).
- Functions/variables: camelCase (`scanRepositories`, `normalizeRoot`).
- Constants: UPPER_SNAKE_CASE (`DOUBLE_CLICK_MS`, `WORKSPACE_PREVIEW_SCHEME`).
- Boolean names: prefer `is*` / `has*` / `show*` / `can*`.

### Error handling

Extension-host code should be robust and user-friendly:
- Prefer returning early over throwing.
- If you must fail, show a user-facing message only when actionable.
- Log diagnostics to a `vscode.OutputChannel` with stable, prefixed tags.
- Never throw non-`Error` values (ESLint: `no-throw-literal`).
- When catching, log context + `String(e)`; do not swallow silently.

For filesystem checks:
- Prefer helpers that return booleans (`fileExists`, `pathExists`) instead of propagating exceptions.
- Use `fs/promises` (avoid sync IO).

### VS Code extension patterns

- Register disposables and push them to `context.subscriptions`.
- For long operations, use `vscode.window.withProgress` and support cancellation.
- In loops, check `token.isCancellationRequested` and exit promptly.
- If you intentionally ignore a Promise, use `void` to make that explicit.

### Paths and cross-platform behavior

- Use `path.resolve`, `path.join`, `path.relative`, `path.sep`.
- Treat Windows paths carefully:
  - Normalize only when needed (e.g. lowercasing for comparisons on win32).
  - Avoid manual string splitting on `\\` or `/`.

### JSON / workspace file parsing

- `.code-workspace` files are parsed as JSONC using `jsonc-parser`.
- Allow trailing commas and comments.
- Parse errors should be surfaced as non-fatal warnings (keep features usable).

### ESLint rules (repo-specific)

From `eslint.config.mjs`:
- `@typescript-eslint/naming-convention` enforces import identifier casing (camelCase/PascalCase).
- `curly`, `eqeqeq`, `semi`, `no-throw-literal` are configured as warnings.

Even though they are warnings, treat them as issues for maintainability.

## Cursor / Copilot rules

No Cursor rules found (`.cursor/rules/` or `.cursorrules`).
No Copilot instructions found (`.github/copilot-instructions.md`).
