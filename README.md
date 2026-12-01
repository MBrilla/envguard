<div align="center">

# `@mbrilla/envguard`

**AST-Based Environment Variable & Secret Auditor for TypeScript and JavaScript**

Catch missing `.env.example` entries, Zod schema drift, client-bundle secret leaks (`NEXT_PUBLIC_*`, `VITE_*`, `"use client"`), and hardcoded fallbacks before they break staging or production.

[![npm version](https://img.shields.io/npm/v/@mbrilla/envguard?color=cb3837&logo=npm)](https://www.npmjs.com/package/@mbrilla/envguard)
[![npm downloads](https://img.shields.io/npm/dm/@mbrilla/envguard?color=blue)](https://www.npmjs.com/package/@mbrilla/envguard)
[![Node.js >= 18.17](https://img.shields.io/badge/node-%3E%3D18.17-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178c6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)

```bash
npx @mbrilla/envguard
```

</div>

---

## Why AST Parsing Instead of Regex?

Naive `grep` / regex-based env checkers routinely fail on real-world TypeScript and JavaScript codebases. `envguard` parses your source files into a full **TypeScript Compiler AST** via [`ts-morph`](https://ts-morph.com/), giving it structural understanding of your code:

| Pattern | Regex Scanner | `@mbrilla/envguard` (AST) |
| :--- | :---: | :---: |
| `process.env.DATABASE_URL` & `process.env?.REDIS_URL` | ✅ | ✅ |
| `process.env['STRIPE_KEY']` & ``process.env[`API_KEY`]`` | ⚠️ Fragile | ✅ |
| `const { DATABASE_URL: db, PORT = '3000' } = process.env` | ❌ Missed | ✅ |
| `const env = process.env; env.ENABLE_NEW_BILLING` | ❌ Missed | ✅ |
| `import.meta.env`, `Bun.env`, `Deno.env.get(...)` | ⚠️ Partial | ✅ |
| Comments (`// process.env.FAKE`) & string literals | ❌ False Positive | ✅ Ignored |
| Type-only positions (`typeof process.env.FOO`) | ❌ False Positive | ✅ Ignored |
| `"use client"` boundary leak detection | ❌ Impossible | ✅ |
| Static Zod & T3 Env schema parsing (zero code execution) | ❌ None | ✅ |

---

## Example Output

```text
error[PUBLIC_SECRET_EXPOSURE]: Potential secret "NEXT_PUBLIC_STRIPE_SECRET_KEY" is exposed to client bundles via the "NEXT_PUBLIC_" prefix.
  --> src/components/CheckoutButton.tsx:9:24
    |
  9 |   const leakedSecret = process.env.NEXT_PUBLIC_STRIPE_SECRET_KEY;
    |                        ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
  help: Remove the "NEXT_PUBLIC_" prefix and access this secret only on the server.

error[CLIENT_BUNDLE_SECRET_LEAK]: Server-only environment variable "INTERNAL_ADMIN_TOKEN" is referenced inside a "use client" module.
  --> src/components/CheckoutButton.tsx:12:22
     |
  12 |   const adminToken = process.env.INTERNAL_ADMIN_TOKEN;
     |                      ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
  help: Move this logic to a Server Component / API route, or pass only non-sensitive data as props.

error[MISSING_IN_ENV_EXAMPLE]: "DATABSE_URL" is used in code but missing from .env.example.
  --> src/server/db.ts:6:17
    |
  6 |   const dbUrl = process.env.DATABSE_URL;
    |                 ^^^^^^^^^^^^^^^^^^^^^^^
  help: Did you mean "DATABASE_URL"?

error[HARDCODED_SECRET_FALLBACK]: Sensitive variable "JWT_SECRET" falls back to a hardcoded string literal in source code.
  --> src/server/db.ts:9:21
    |
  9 |   const jwtSecret = process.env.JWT_SECRET || 'super-secret-local-dev-key';
    |                     ^^^^^^^^^^^^^^^^^^^^^^
  help: Remove the hardcoded fallback and fail fast at startup if the secret is missing.

✗ envguard failed: 10 error(s), 2 warning(s) (4 files scanned, 9 unique env vars, 61ms)
```

---

## Quick Start

### Run via `npx` (No Installation Required)

```bash
# Auto-discovers .env.example in the current directory
npx @mbrilla/envguard

# Audit against .env.example and a Zod / T3 Env schema
npx @mbrilla/envguard --env-example .env.example --schema src/env.ts

# Validate against a concrete .env file and fail on warnings
npx @mbrilla/envguard --env .env --strict

# Export SARIF 2.1.0 for GitHub Code Scanning / IDE Problems pane
npx @mbrilla/envguard --format sarif --output envguard.sarif

# Generate a starter .envguardrc.json config
npx @mbrilla/envguard --init
```

### Install as a Dev Dependency

```bash
npm install -D @mbrilla/envguard
```

```json
{
  "scripts": {
    "env:audit": "envguard --env-example .env.example --schema src/env.ts"
  }
}
```

---

## CLI Reference

```text
Usage: envguard [options] [dir]

Arguments:
  dir                         Project root directory to scan (default: ".")

Options:
  -V, --version               Output the version number
  -e, --env-example <path>    Path to .env.example template file
  --env <path>                Path to a concrete .env file to validate against
  -s, --schema <path>         Path to a TS/JS file defining a Zod env schema
  -f, --format <format>       Output format: pretty | json | sarif | github (default: "pretty")
  -o, --output <file>         Write formatted report to a file path
  --include <globs...>        Source file glob patterns to include
  --exclude <globs...>        Glob patterns to exclude
  --ignore <vars...>          Environment variable names to ignore
  --fail-on-unused            Treat unused .env.example / Zod keys as errors
  --strict                    Treat all warnings as errors
  --no-default-ignore         Disable built-in default ignore list (NODE_ENV, CI, etc.)
  --init                      Create a starter .envguardrc.json in the target directory
```

### Configuration File (`.envguardrc.json`)

Place `.envguardrc.json` (or `envguard.config.json`) in your project root:

```json
{
  "include": ["src/**/*.{ts,tsx,js,jsx}"],
  "exclude": ["**/node_modules/**", "**/dist/**", "**/.next/**"],
  "envExamplePath": ".env.example",
  "schemaPath": "src/env.ts",
  "ignore": ["VERCEL_URL", "VERCEL_ENV"],
  "publicPrefixes": ["NEXT_PUBLIC_", "VITE_", "PUBLIC_"],
  "failOnUnused": false,
  "strict": false
}
```

---

## GitHub Action

The exact same core engine is packaged as a self-contained Node 20 GitHub Action (`action.yml`) that emits **inline PR annotations** (`::error` / `::warning`), writes a **Markdown Job Summary** (`$GITHUB_STEP_SUMMARY`), and optionally exports **SARIF 2.1.0** for GitHub Code Scanning.

```yaml
name: Environment & Secret Audit
on: [push, pull_request]

jobs:
  envguard:
    runs-on: ubuntu-latest
    permissions:
      contents: read
      security-events: write # Optional: only needed if uploading SARIF
    steps:
      - uses: actions/checkout@v4

      - name: Audit Environment Variables & Secrets
        uses: MBrilla/envguard@v1
        with:
          env-example: .env.example
          schema: src/env.ts
          strict: 'true'
          sarif-output: envguard.sarif

      - name: Upload SARIF to GitHub Code Scanning
        if: always()
        uses: github/codeql-action/upload-sarif@v3
        with:
          sarif_file: envguard.sarif
```

<details>
<summary>All GitHub Action Inputs & Outputs</summary>

| Input | Default | Description |
| :--- | :--- | :--- |
| `working-directory` | `.` | Directory to scan (relative to repository root) |
| `env-example` | *(auto)* | Path to `.env.example` template file |
| `env-file` | — | Optional concrete `.env` file to validate against |
| `schema` | — | Optional TS/JS file defining a Zod or T3 Env schema |
| `include` | `**/*.{ts,tsx,js,jsx,...}` | Comma- or newline-separated include globs |
| `exclude` | `node_modules, dist, .next, ...` | Comma- or newline-separated exclude globs |
| `ignore` | — | Comma- or newline-separated env variable names to ignore |
| `fail-on-unused` | `false` | Fail CI if `.env.example` or schema keys are unused |
| `strict` | `false` | Promote all warnings to errors |
| `fail-on-error` | `true` | Fail the workflow step when errors are found |
| `sarif-output` | — | Optional path to write a SARIF 2.1.0 report |

**Outputs:** `passed`, `error-count`, `warning-count`, `files-scanned`, `unique-vars`, `sarif-path`.

</details>

---

## Audit Rules

| Rule ID | Default Severity | What It Catches |
| :--- | :---: | :--- |
| `PUBLIC_SECRET_EXPOSURE` | `error` | Secret-like variable (`*_SECRET*`, `*_PRIVATE*`, `*_TOKEN`, `*_API_KEY`, `DATABASE_URL`, `*_PASSWORD`, `*_JWT*`, etc.) prefixed with `NEXT_PUBLIC_`, `VITE_`, `REACT_APP_`, `NUXT_PUBLIC_`, `EXPO_PUBLIC_`, `PUBLIC_`, or `GATSBY_`. Explicitly allowlists safe public keys (`*_PUBLISHABLE_KEY`, `*_PUBLIC_KEY`, `*_ANON_KEY`, `*_SITE_KEY`). |
| `CLIENT_BUNDLE_SECRET_LEAK` | `error` | Server-only `process.env.*` accessed inside a module with a `"use client"` directive. |
| `HARDCODED_SECRET_FALLBACK` | `error` | Sensitive variable falling back to a hardcoded string literal (`process.env.JWT_SECRET \|\| "dev-secret"`). |
| `MISSING_IN_ENV_EXAMPLE` | `error` | Variable referenced in source code is missing from `.env.example` (includes Levenshtein *"Did you mean?"* typo suggestions). |
| `MISSING_IN_ENV` | `error` / `warning` | Variable referenced in source code is missing from the target `.env` file (`warning` when a fallback exists). |
| `MISSING_IN_SCHEMA` | `error` | Variable referenced in source code is missing from your `z.object({ ... })` or `createEnv({ ... })` schema. |
| `UNUSED_IN_ENV_EXAMPLE` | `warning` | Key declared in `.env.example` is never referenced in code. |
| `UNUSED_IN_SCHEMA` | `warning` | Key declared in Zod schema is never referenced in code. |
| `DYNAMIC_ENV_ACCESS` | `warning` | Dynamic lookup (`process.env[key]`) cannot be statically verified. |
| `DUPLICATE_ENV_KEY` | `warning` | Duplicate key defined in `.env` or `.env.example`. |

---

## Programmatic API

Use `@mbrilla/envguard` directly in custom build scripts, Vitest suites, or internal tooling:

```ts
import { auditProject } from '@mbrilla/envguard';

const report = await auditProject({
  rootDir: process.cwd(),
  envExamplePath: '.env.example',
  schemaPath: 'src/env.ts',
  strict: true,
});

if (!report.passed) {
  console.error(`Audit failed with ${report.summary.errors} errors`);
  for (const issue of report.issues) {
    console.error(`${issue.location.file}:${issue.location.line} [${issue.ruleId}] ${issue.message}`);
  }
  process.exit(1);
}
```

---

## Architecture

```mermaid
flowchart LR
  A[TS/JS Source Files] -->|ts-morph AST| B[AST Extractor]
  C[.env.example / .env] -->|Line-aware Parser| D[Env Parser]
  E[src/env.ts Zod / T3] -->|Static AST| F[Zod Parser]
  B --> G[Audit Engine]
  D --> G
  F --> G
  G --> H[Security & Typo Rules]
  H --> I[CLI / Pretty / JSON / SARIF]
  H --> J[GitHub Action / Annotations / Summary]
```

```text
src/
├── core/                  # Pure, zero-CLI / zero-CI audit engine (npm library export)
│   ├── ast-extractor.ts   # ts-morph AST traversal (property, bracket, destructure, alias, "use client")
│   ├── env-parser.ts      # Line-aware .env parser with duplicate & multiline support
│   ├── zod-parser.ts      # Static AST parser for z.object() and T3 createEnv()
│   ├── security.ts        # Client-prefix secret leak & hardcoded fallback rules
│   ├── similarity.ts      # Levenshtein distance typo suggestions
│   ├── config.ts          # .envguardrc.json loader + auto-discovery
│   └── auditor.ts         # Main auditProject() orchestrator
├── reporters/             # Pretty terminal, JSON, SARIF 2.1.0, GitHub annotations & Markdown
├── cli/                   # Thin Commander CLI adapter (dist/cli.js)
└── action/                # Thin GitHub Action adapter (dist/action/index.cjs + action.yml)
```

---

## Local Development

```bash
git clone https://github.com/MBrilla/envguard.git
cd envguard
npm install
npm run typecheck
npm test
npm run build
npm run audit:example
```

---

## License

[MIT](./LICENSE) © [MBrilla](https://github.com/MBrilla)
