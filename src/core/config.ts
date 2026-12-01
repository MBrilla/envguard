import fs from 'node:fs';
import path from 'node:path';
import type { AuditConfig } from './types.js';

export const DEFAULT_INCLUDE_PATTERNS = [
  '**/*.{ts,tsx,js,jsx,mts,cts,mjs,cjs}',
];

export const DEFAULT_EXCLUDE_PATTERNS = [
  '**/node_modules/**',
  '**/dist/**',
  '**/build/**',
  '**/.next/**',
  '**/.nuxt/**',
  '**/.svelte-kit/**',
  '**/.vercel/**',
  '**/.turbo/**',
  '**/coverage/**',
  '**/*.d.ts',
  '**/*.min.js',
];

const CONFIG_FILENAMES = ['.envguardrc.json', 'envguard.config.json'];

export interface FileConfig {
  include?: string[];
  exclude?: string[];
  envExamplePath?: string;
  envPath?: string;
  schemaPath?: string;
  ignore?: string[];
  publicPrefixes?: string[];
  failOnUnused?: boolean;
  strict?: boolean;
  noDefaultIgnore?: boolean;
}

/**
 * Loads `.envguardrc.json` or `envguard.config.json` from `rootDir` if present.
 */
export function loadConfigFile(rootDir: string): FileConfig | null {
  for (const filename of CONFIG_FILENAMES) {
    const fullPath = path.join(rootDir, filename);
    if (fs.existsSync(fullPath)) {
      const raw = fs.readFileSync(fullPath, 'utf8');
      return JSON.parse(raw) as FileConfig;
    }
  }
  return null;
}

/**
 * Resolves and merges file config + explicit overrides + sensible auto-discovery.
 */
export function resolveConfig(overrides: Partial<AuditConfig> & { rootDir: string }): AuditConfig {
  const rootDir = path.resolve(overrides.rootDir);
  const fileConfig = loadConfigFile(rootDir) ?? {};

  const merged: AuditConfig = {
    rootDir,
    include: overrides.include ?? fileConfig.include ?? DEFAULT_INCLUDE_PATTERNS,
    exclude: overrides.exclude ?? fileConfig.exclude ?? DEFAULT_EXCLUDE_PATTERNS,
    envExamplePath: overrides.envExamplePath ?? fileConfig.envExamplePath,
    envPath: overrides.envPath ?? fileConfig.envPath,
    schemaPath: overrides.schemaPath ?? fileConfig.schemaPath,
    ignore: [
      ...(fileConfig.ignore ?? []),
      ...(overrides.ignore ?? []),
    ],
    publicPrefixes: overrides.publicPrefixes ?? fileConfig.publicPrefixes,
    failOnUnused: overrides.failOnUnused ?? fileConfig.failOnUnused ?? false,
    strict: overrides.strict ?? fileConfig.strict ?? false,
    noDefaultIgnore: overrides.noDefaultIgnore ?? fileConfig.noDefaultIgnore ?? false,
  };

  // Auto-discover `.env.example` in rootDir if not explicitly specified
  if (!merged.envExamplePath) {
    const candidate = path.join(rootDir, '.env.example');
    if (fs.existsSync(candidate)) {
      merged.envExamplePath = candidate;
    }
  } else if (!path.isAbsolute(merged.envExamplePath)) {
    merged.envExamplePath = path.resolve(rootDir, merged.envExamplePath);
  }

  if (merged.envPath && !path.isAbsolute(merged.envPath)) {
    merged.envPath = path.resolve(rootDir, merged.envPath);
  }

  if (merged.schemaPath && !path.isAbsolute(merged.schemaPath)) {
    merged.schemaPath = path.resolve(rootDir, merged.schemaPath);
  }

  return merged;
}
