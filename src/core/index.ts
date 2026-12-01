export { auditProject } from './auditor.js';
export {
  createAstProject,
  extractEnvReferencesFromCode,
  extractEnvReferencesFromFile,
} from './ast-extractor.js';
export { parseEnvContent, parseEnvFile } from './env-parser.js';
export { parseZodSchemaContent, parseZodSchemaFile } from './zod-parser.js';
export {
  DEFAULT_EXCLUDE_PATTERNS,
  DEFAULT_INCLUDE_PATTERNS,
  loadConfigFile,
  resolveConfig,
} from './config.js';
export {
  DEFAULT_IGNORED_VARS,
  DEFAULT_PUBLIC_PREFIXES,
  detectPublicSecretLeak,
  hasPublicPrefix,
  isHardcodedSecretFallback,
  isSensitiveVarName,
} from './security.js';
export { findClosestMatch, levenshtein } from './similarity.js';
export type {
  AccessKind,
  AuditConfig,
  AuditIssue,
  AuditReport,
  AuditSummary,
  EnvFileEntry,
  EnvReference,
  EnvSourceRuntime,
  ParsedEnvFile,
  ParsedZodSchema,
  RuleId,
  Severity,
  SourceLocation,
  ZodSchemaField,
} from './types.js';
