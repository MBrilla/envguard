export type Severity = 'error' | 'warning' | 'info';

export type RuleId =
  | 'MISSING_IN_ENV_EXAMPLE'
  | 'MISSING_IN_ENV'
  | 'MISSING_IN_SCHEMA'
  | 'UNUSED_IN_ENV_EXAMPLE'
  | 'UNUSED_IN_SCHEMA'
  | 'PUBLIC_SECRET_EXPOSURE'
  | 'CLIENT_BUNDLE_SECRET_LEAK'
  | 'HARDCODED_SECRET_FALLBACK'
  | 'DYNAMIC_ENV_ACCESS'
  | 'DUPLICATE_ENV_KEY';

export type EnvSourceRuntime = 'process.env' | 'import.meta.env' | 'Bun.env' | 'Deno.env';

export type AccessKind =
  | 'property'
  | 'element'
  | 'destructure'
  | 'call'
  | 'dynamic';

export interface SourceLocation {
  file: string;
  line: number;
  column: number;
  endColumn?: number;
  lineText?: string;
}

export interface EnvReference {
  /** Environment variable name, or null when access is dynamic (e.g., process.env[key]). */
  name: string | null;
  runtime: EnvSourceRuntime;
  accessKind: AccessKind;
  location: SourceLocation;
  /** True if the reference has a fallback/default value (e.g., ?? 'x', || 'x', destructuring default). */
  hasFallback: boolean;
  /** If the fallback is a static string literal, its value is captured for secret-fallback auditing. */
  fallbackLiteral?: string;
  /** True if the file contains a top-level "use client" directive. */
  inClientComponent: boolean;
  /** Raw expression text for dynamic access diagnostics. */
  rawExpression?: string;
}

export interface EnvFileEntry {
  key: string;
  value: string;
  hasValue: boolean;
  location: SourceLocation;
}

export interface ParsedEnvFile {
  filePath: string;
  entries: Map<string, EnvFileEntry>;
  duplicates: Array<{ key: string; location: SourceLocation; firstLocation: SourceLocation }>;
}

export interface ZodSchemaField {
  name: string;
  required: boolean;
  section?: 'server' | 'client' | 'shared' | 'root';
  location: SourceLocation;
}

export interface ParsedZodSchema {
  filePath: string;
  fields: Map<string, ZodSchemaField>;
}

export interface AuditIssue {
  ruleId: RuleId;
  severity: Severity;
  message: string;
  variable?: string;
  suggestion?: string;
  location: SourceLocation;
}

export interface AuditConfig {
  /** Root directory to scan. Defaults to process.cwd(). */
  rootDir: string;
  /** Glob patterns for source files to parse. */
  include?: string[];
  /** Glob patterns to ignore. */
  exclude?: string[];
  /** Path to .env.example (relative to rootDir or absolute). */
  envExamplePath?: string;
  /** Path to a concrete .env file to validate against (optional). */
  envPath?: string;
  /** Path to a TypeScript/JavaScript file containing a Zod env schema (optional). */
  schemaPath?: string;
  /** Env var names to ignore during checks (in addition to defaults). */
  ignore?: string[];
  /** Public client-exposed prefixes to audit for secret leaks. */
  publicPrefixes?: string[];
  /** Whether unused variables in .env.example / Zod schema fail as errors instead of warnings. */
  failOnUnused?: boolean;
  /** Treat warnings as errors. */
  strict?: boolean;
  /** Disable built-in default ignore list (NODE_ENV, CI, etc.). */
  noDefaultIgnore?: boolean;
}

export interface AuditSummary {
  filesScanned: number;
  referencesFound: number;
  uniqueVariablesUsed: number;
  envExampleCount: number;
  envCount: number;
  schemaFieldCount: number;
  errors: number;
  warnings: number;
  infos: number;
  durationMs: number;
}

export interface AuditReport {
  rootDir: string;
  issues: AuditIssue[];
  references: EnvReference[];
  envExampleKeys: string[];
  envKeys: string[];
  schemaKeys: string[];
  summary: AuditSummary;
  passed: boolean;
}
