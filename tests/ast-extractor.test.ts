import { describe, expect, it } from 'vitest';
import { extractEnvReferencesFromCode } from '../src/core/ast-extractor.js';

describe('AST Env Reference Extractor', () => {
  it('extracts direct property, bracket, and template literal accesses with exact line numbers', () => {
    const code = [
      'const a = process.env.DATABASE_URL;',
      "const b = process.env['STRIPE_SECRET'];",
      'const c = process.env[`REDIS_URL`];',
      'const d = process.env?.OPTIONAL_KEY;',
    ].join('\n');

    const refs = extractEnvReferencesFromCode(code, 'test.ts');
    expect(refs.map((r) => ({ name: r.name, kind: r.accessKind, line: r.location.line }))).toEqual([
      { name: 'DATABASE_URL', kind: 'property', line: 1 },
      { name: 'STRIPE_SECRET', kind: 'element', line: 2 },
      { name: 'REDIS_URL', kind: 'element', line: 3 },
      { name: 'OPTIONAL_KEY', kind: 'property', line: 4 },
    ]);
  });

  it('ignores comments, string literals, and type-only positions (unlike regex)', () => {
    const code = `
      // process.env.COMMENT_ONLY
      /* process.env.BLOCK_COMMENT */
      const msg = "process.env.IN_STRING";
      const tmpl = \`process.env.IN_TEMPLATE\`;
      type EnvType = typeof process.env.IN_TYPE_ONLY;
      const real = process.env.REAL_KEY;
    `;

    const refs = extractEnvReferencesFromCode(code, 'noise.ts');
    expect(refs).toHaveLength(1);
    expect(refs[0]?.name).toBe('REAL_KEY');
  });

  it('handles destructuring with aliases, defaults, and string property names', () => {
    const code = `
      const {
        API_KEY,
        PORT: serverPort = "3000",
        "CUSTOM_KEY": customVal,
        ...rest
      } = process.env;
    `;

    const refs = extractEnvReferencesFromCode(code, 'destructure.ts');
    expect(refs.map((r) => ({ name: r.name, hasFallback: r.hasFallback, fallbackLiteral: r.fallbackLiteral }))).toEqual([
      { name: 'API_KEY', hasFallback: false, fallbackLiteral: undefined },
      { name: 'PORT', hasFallback: true, fallbackLiteral: '3000' },
      { name: 'CUSTOM_KEY', hasFallback: false, fallbackLiteral: undefined },
    ]);
  });

  it('tracks local variable aliases to process.env and destructured process.env', () => {
    const code = `
      const env = process.env;
      const a = env.FIRST_KEY;
      const { env: e2 } = process;
      const b = e2.SECOND_KEY;
    `;

    const refs = extractEnvReferencesFromCode(code, 'alias.ts');
    expect(refs.map((r) => r.name)).toEqual(['FIRST_KEY', 'SECOND_KEY']);
  });

  it('supports import.meta.env, Bun.env, and Deno.env.get', () => {
    const code = `
      const v = import.meta.env.VITE_API_URL;
      const b = Bun.env.BUN_SECRET;
      const d = Deno.env.get("DENO_TOKEN");
    `;

    const refs = extractEnvReferencesFromCode(code, 'runtimes.ts');
    expect(refs.map((r) => ({ name: r.name, runtime: r.runtime, kind: r.accessKind }))).toEqual([
      { name: 'VITE_API_URL', runtime: 'import.meta.env', kind: 'property' },
      { name: 'BUN_SECRET', runtime: 'Bun.env', kind: 'property' },
      { name: 'DENO_TOKEN', runtime: 'Deno.env', kind: 'call' },
    ]);
  });

  it('detects dynamic accesses, fallback literals, and "use client" directive', () => {
    const code = `
      'use client';
      const secret = process.env.JWT_SECRET || 'hardcoded-secret';
      const dynamic = process.env[someVar];
    `;

    const refs = extractEnvReferencesFromCode(code, 'Client.tsx');
    expect(refs).toHaveLength(2);
    expect(refs[0]).toMatchObject({
      name: 'JWT_SECRET',
      hasFallback: true,
      fallbackLiteral: 'hardcoded-secret',
      inClientComponent: true,
    });
    expect(refs[1]).toMatchObject({
      name: null,
      accessKind: 'dynamic',
      inClientComponent: true,
    });
  });
});
