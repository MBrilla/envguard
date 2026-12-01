import fs from 'node:fs';
import path from 'node:path';
import fg from 'fast-glob';
import { createAstProject, extractEnvReferencesFromFile } from './ast-extractor.js';
import {
  DEFAULT_EXCLUDE_PATTERNS,
  DEFAULT_INCLUDE_PATTERNS,
  resolveConfig,
} from './config.js';
import { parseEnvFile } from './env-parser.js';
import {
  DEFAULT_IGNORED_VARS,
  DEFAULT_PUBLIC_PREFIXES,
  detectPublicSecretLeak,
  hasPublicPrefix,
  isHardcodedSecretFallback,
} from './security.js';
import { findClosestMatch } from './similarity.js';
import type {
  AuditConfig,
  AuditIssue,
  AuditReport,
  EnvReference,
  ParsedEnvFile,
  ParsedZodSchema,
  Severity,
  SourceLocation,
} from './types.js';
import { parseZodSchemaFile } from './zod-parser.js';

function toRelativePosix(rootDir: string, filePath: string): string {
  const rel = path.relative(rootDir, filePath);
  return rel.split(path.sep).join('/');
}

function normalizeLocation(rootDir: string, loc: SourceLocation): SourceLocation {
  return {
    ...loc,
    file: path.isAbsolute(loc.file) ? toRelativePosix(rootDir, loc.file) : loc.file,
  };
}

/**
 * Runs a full AST-based environment & secret audit on a TypeScript/JavaScript project.
 * This is the shared core entrypoint used by both the local CLI and the GitHub Action.
 */
export async function auditProject(
  inputConfig: Partial<AuditConfig> & { rootDir: string }
): Promise<AuditReport> {
  const startTime = performance.now();
  const config = resolveConfig(inputConfig);
  const { rootDir } = config;

  const publicPrefixes = config.publicPrefixes ?? [...DEFAULT_PUBLIC_PREFIXES];
  const ignoredVars = new Set<string>(
    config.noDefaultIgnore ? [] : DEFAULT_IGNORED_VARS
  );
  for (const v of config.ignore ?? []) {
    ignoredVars.add(v);
  }

  // 1. Discover source files
  const files = await fg(config.include ?? DEFAULT_INCLUDE_PATTERNS, {
    cwd: rootDir,
    ignore: config.exclude ?? DEFAULT_EXCLUDE_PATTERNS,
    absolute: true,
    onlyFiles: true,
    dot: false,
  });
  files.sort();

  // 2. Parse AST of all source files using a shared in-memory ts-morph Project
  const project = createAstProject();
  const references: EnvReference[] = [];

  for (const file of files) {
    const fileRefs = extractEnvReferencesFromFile(file, project);
    for (const ref of fileRefs) {
      references.push({
        ...ref,
        location: normalizeLocation(rootDir, ref.location),
      });
    }
  }

  // 3. Parse .env.example, .env, and Zod schema if configured/discovered
  let envExample: ParsedEnvFile | null = null;
  if (config.envExamplePath && fs.existsSync(config.envExamplePath)) {
    envExample = parseEnvFile(config.envExamplePath);
  }

  let envFile: ParsedEnvFile | null = null;
  if (config.envPath && fs.existsSync(config.envPath)) {
    envFile = parseEnvFile(config.envPath);
  }

  let zodSchema: ParsedZodSchema | null = null;
  if (config.schemaPath && fs.existsSync(config.schemaPath)) {
    zodSchema = parseZodSchemaFile(config.schemaPath);
  }

  const issues: AuditIssue[] = [];
  const usedVarNames = new Set<string>();

  // Known candidate keys for typo suggestions
  const knownKeys = new Set<string>();
  if (envExample) {
    for (const k of envExample.entries.keys()) knownKeys.add(k);
  }
  if (envFile) {
    for (const k of envFile.entries.keys()) knownKeys.add(k);
  }
  if (zodSchema) {
    for (const k of zodSchema.fields.keys()) knownKeys.add(k);
  }

  // 4. Audit duplicate keys in .env files
  for (const parsed of [envExample, envFile]) {
    if (!parsed) continue;
    for (const dup of parsed.duplicates) {
      issues.push({
        ruleId: 'DUPLICATE_ENV_KEY',
        severity: 'warning',
        variable: dup.key,
        message: `Duplicate environment variable "${dup.key}" (first defined on line ${dup.firstLocation.line}).`,
        location: normalizeLocation(rootDir, dup.location),
      });
    }
  }

  // 5. Audit every AST reference in code
  for (const ref of references) {
    // Dynamic access cannot be statically verified
    if (ref.accessKind === 'dynamic' || ref.name === null) {
      issues.push({
        ruleId: 'DYNAMIC_ENV_ACCESS',
        severity: 'warning',
        message: `Dynamic environment access \`${ref.rawExpression ?? ref.runtime}\` cannot be statically verified.`,
        suggestion: 'Use a static property access (e.g. `process.env.MY_KEY`) or a validated env config module.',
        location: ref.location,
      });
      continue;
    }

    const varName = ref.name;
    usedVarNames.add(varName);

    if (ignoredVars.has(varName)) {
      continue;
    }

    // Rule: Public prefix secret exposure (e.g. NEXT_PUBLIC_STRIPE_SECRET_KEY)
    const publicLeak = detectPublicSecretLeak(varName, publicPrefixes);
    if (publicLeak.leaked) {
      issues.push({
        ruleId: 'PUBLIC_SECRET_EXPOSURE',
        severity: 'error',
        variable: varName,
        message: `Potential secret "${varName}" is exposed to client bundles via the "${publicLeak.prefix}" prefix.`,
        suggestion: `Remove the "${publicLeak.prefix}" prefix and access this secret only on the server.`,
        location: ref.location,
      });
    }

    // Rule: Non-public process.env accessed inside a `"use client"` component
    if (
      ref.inClientComponent &&
      ref.runtime === 'process.env' &&
      !hasPublicPrefix(varName, publicPrefixes)
    ) {
      issues.push({
        ruleId: 'CLIENT_BUNDLE_SECRET_LEAK',
        severity: 'error',
        variable: varName,
        message: `Server-only environment variable "${varName}" is referenced inside a "use client" module.`,
        suggestion:
          'Move this logic to a Server Component / API route, or pass only non-sensitive data as props.',
        location: ref.location,
      });
    }

    // Rule: Hardcoded secret fallback (e.g. process.env.JWT_SECRET || "dev-secret")
    if (isHardcodedSecretFallback(varName, ref.fallbackLiteral)) {
      issues.push({
        ruleId: 'HARDCODED_SECRET_FALLBACK',
        severity: 'error',
        variable: varName,
        message: `Sensitive variable "${varName}" falls back to a hardcoded string literal in source code.`,
        suggestion: 'Remove the hardcoded fallback and fail fast at startup if the secret is missing.',
        location: ref.location,
      });
    }

    // Rule: Missing in .env.example
    if (envExample && !envExample.entries.has(varName)) {
      const suggestionKey = findClosestMatch(varName, envExample.entries.keys());
      issues.push({
        ruleId: 'MISSING_IN_ENV_EXAMPLE',
        severity: 'error',
        variable: varName,
        message: `"${varName}" is used in code but missing from ${toRelativePosix(rootDir, envExample.filePath)}.`,
        suggestion: suggestionKey
          ? `Did you mean "${suggestionKey}"?`
          : `Add "${varName}=" to ${toRelativePosix(rootDir, envExample.filePath)}.`,
        location: ref.location,
      });
    }

    // Rule: Missing in .env (if explicitly provided)
    if (envFile && !envFile.entries.has(varName)) {
      const suggestionKey = findClosestMatch(varName, envFile.entries.keys());
      issues.push({
        ruleId: 'MISSING_IN_ENV',
        severity: ref.hasFallback ? 'warning' : 'error',
        variable: varName,
        message: `"${varName}" is used in code but not defined in ${toRelativePosix(rootDir, envFile.filePath)}.`,
        suggestion: suggestionKey
          ? `Did you mean "${suggestionKey}"?`
          : `Define "${varName}" in ${toRelativePosix(rootDir, envFile.filePath)}.`,
        location: ref.location,
      });
    }

    // Rule: Missing in Zod schema (if configured)
    if (zodSchema && !zodSchema.fields.has(varName)) {
      const suggestionKey = findClosestMatch(varName, zodSchema.fields.keys());
      issues.push({
        ruleId: 'MISSING_IN_SCHEMA',
        severity: 'error',
        variable: varName,
        message: `"${varName}" is used in code but missing from Zod schema in ${toRelativePosix(rootDir, zodSchema.filePath)}.`,
        suggestion: suggestionKey
          ? `Did you mean "${suggestionKey}"?`
          : `Add "${varName}" to the Zod schema in ${toRelativePosix(rootDir, zodSchema.filePath)}.`,
        location: ref.location,
      });
    }
  }

  // 6. Audit .env.example entries for unused vars & public secret leaks
  const unusedSeverity: Severity = config.failOnUnused ? 'error' : 'warning';

  if (envExample) {
    for (const [key, entry] of envExample.entries) {
      if (ignoredVars.has(key)) continue;

      const publicLeak = detectPublicSecretLeak(key, publicPrefixes);
      if (publicLeak.leaked) {
        issues.push({
          ruleId: 'PUBLIC_SECRET_EXPOSURE',
          severity: 'error',
          variable: key,
          message: `Potential secret "${key}" in ${toRelativePosix(rootDir, envExample.filePath)} uses client-exposed prefix "${publicLeak.prefix}".`,
          suggestion: `Rename "${key}" without the "${publicLeak.prefix}" prefix so it is never bundled into client JavaScript.`,
          location: normalizeLocation(rootDir, entry.location),
        });
      }

      if (!usedVarNames.has(key)) {
        issues.push({
          ruleId: 'UNUSED_IN_ENV_EXAMPLE',
          severity: unusedSeverity,
          variable: key,
          message: `"${key}" is declared in ${toRelativePosix(rootDir, envExample.filePath)} but never referenced in source code.`,
          suggestion: `Remove "${key}" if obsolete, or add it to "ignore" in .envguardrc.json.`,
          location: normalizeLocation(rootDir, entry.location),
        });
      }
    }
  }

  // 7. Audit Zod schema fields for unused vars & public secret leaks
  if (zodSchema) {
    for (const [key, field] of zodSchema.fields) {
      if (ignoredVars.has(key)) continue;

      const publicLeak = detectPublicSecretLeak(key, publicPrefixes);
      if (publicLeak.leaked) {
        issues.push({
          ruleId: 'PUBLIC_SECRET_EXPOSURE',
          severity: 'error',
          variable: key,
          message: `Potential secret "${key}" in Zod schema uses client-exposed prefix "${publicLeak.prefix}".`,
          suggestion: `Remove the "${publicLeak.prefix}" prefix and keep this secret server-only.`,
          location: normalizeLocation(rootDir, field.location),
        });
      }

      if (!usedVarNames.has(key)) {
        issues.push({
          ruleId: 'UNUSED_IN_SCHEMA',
          severity: unusedSeverity,
          variable: key,
          message: `"${key}" is declared in Zod schema (${toRelativePosix(rootDir, zodSchema.filePath)}) but never referenced in source code.`,
          suggestion: `Remove "${key}" from the schema if no longer needed.`,
          location: normalizeLocation(rootDir, field.location),
        });
      }
    }
  }

  // 8. Apply strict mode (promote warnings to errors)
  const finalIssues: AuditIssue[] = config.strict
    ? issues.map((issue) =>
        issue.severity === 'warning' ? { ...issue, severity: 'error' } : issue
      )
    : issues;

  // 9. Deterministic sorting by file, line, column, ruleId
  finalIssues.sort((a, b) => {
    const fileCmp = a.location.file.localeCompare(b.location.file);
    if (fileCmp !== 0) return fileCmp;
    if (a.location.line !== b.location.line) return a.location.line - b.location.line;
    if (a.location.column !== b.location.column) return a.location.column - b.location.column;
    return a.ruleId.localeCompare(b.ruleId);
  });

  const errors = finalIssues.filter((i) => i.severity === 'error').length;
  const warnings = finalIssues.filter((i) => i.severity === 'warning').length;
  const infos = finalIssues.filter((i) => i.severity === 'info').length;
  const durationMs = Math.round(performance.now() - startTime);

  return {
    rootDir,
    issues: finalIssues,
    references,
    envExampleKeys: envExample ? [...envExample.entries.keys()] : [],
    envKeys: envFile ? [...envFile.entries.keys()] : [],
    schemaKeys: zodSchema ? [...zodSchema.fields.keys()] : [],
    summary: {
      filesScanned: files.length,
      referencesFound: references.length,
      uniqueVariablesUsed: usedVarNames.size,
      envExampleCount: envExample?.entries.size ?? 0,
      envCount: envFile?.entries.size ?? 0,
      schemaFieldCount: zodSchema?.fields.size ?? 0,
      errors,
      warnings,
      infos,
      durationMs,
    },
    passed: errors === 0,
  };
}
