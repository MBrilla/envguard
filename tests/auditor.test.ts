import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { auditProject } from '../src/core/auditor.js';

const EXAMPLE_APP = path.resolve(process.cwd(), 'examples/sample-nextjs-app');

describe('auditProject()', () => {
  it('detects missing vars, typos, secret leaks, client leaks, hardcoded fallbacks, dynamic access, and unused keys on sample-nextjs-app', async () => {
    const report = await auditProject({
      rootDir: EXAMPLE_APP,
      envExamplePath: '.env.example',
      schemaPath: 'src/env.ts',
    });

    expect(report.passed).toBe(false);
    expect(report.summary.filesScanned).toBe(4);

    const byRule = (ruleId: string) =>
      report.issues.filter((i) => i.ruleId === ruleId);

    // 1. Public secret leak: NEXT_PUBLIC_STRIPE_SECRET_KEY (and NOT NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY)
    const publicLeaks = byRule('PUBLIC_SECRET_EXPOSURE');
    expect(publicLeaks.map((i) => i.variable)).toEqual(['NEXT_PUBLIC_STRIPE_SECRET_KEY']);

    // 2. Client bundle leak: INTERNAL_ADMIN_TOKEN in "use client" file
    const clientLeaks = byRule('CLIENT_BUNDLE_SECRET_LEAK');
    expect(clientLeaks.map((i) => i.variable)).toEqual(['INTERNAL_ADMIN_TOKEN']);

    // 3. Hardcoded secret fallback: JWT_SECRET || 'super-secret-local-dev-key'
    const fallbacks = byRule('HARDCODED_SECRET_FALLBACK');
    expect(fallbacks.map((i) => i.variable)).toEqual(['JWT_SECRET']);

    // 4. Typo suggestion: DATABSE_URL -> Did you mean "DATABASE_URL"?
    const typoIssue = byRule('MISSING_IN_ENV_EXAMPLE').find(
      (i) => i.variable === 'DATABSE_URL'
    );
    expect(typoIssue).toBeDefined();
    expect(typoIssue?.suggestion).toContain('DATABASE_URL');

    // 5. Aliased process.env caught: ENABLE_NEW_BILLING
    const aliasMissing = byRule('MISSING_IN_ENV_EXAMPLE').find(
      (i) => i.variable === 'ENABLE_NEW_BILLING'
    );
    expect(aliasMissing).toBeDefined();

    // 6. Dynamic access warning
    expect(byRule('DYNAMIC_ENV_ACCESS')).toHaveLength(1);

    // 7. Unused key in .env.example: LEGACY_SENTRY_DSN
    expect(byRule('UNUSED_IN_ENV_EXAMPLE').map((i) => i.variable)).toEqual([
      'LEGACY_SENTRY_DSN',
    ]);

    // 8. Comments and strings did NOT produce false positives
    const allVars = report.issues.map((i) => i.variable);
    expect(allVars).not.toContain('FAKE_COMMENT_VAR');
    expect(allVars).not.toContain('FAKE_STRING_VAR');
  });

  it('passes cleanly on a well-configured project', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'envguard-clean-'));
    try {
      fs.writeFileSync(
        path.join(tmpDir, '.env.example'),
        'DATABASE_URL=postgres://localhost/app\nNEXT_PUBLIC_APP_URL=http://localhost:3000\n'
      );
      fs.mkdirSync(path.join(tmpDir, 'src'));
      fs.writeFileSync(
        path.join(tmpDir, 'src/env.ts'),
        `import { z } from 'zod';
         export const schema = z.object({
           DATABASE_URL: z.string().url(),
           NEXT_PUBLIC_APP_URL: z.string().url(),
         });`
      );
      fs.writeFileSync(
        path.join(tmpDir, 'src/index.ts'),
        `export const db = process.env.DATABASE_URL;
         export const url = process.env.NEXT_PUBLIC_APP_URL;
         export const mode = process.env.NODE_ENV;`
      );

      const report = await auditProject({
        rootDir: tmpDir,
        envExamplePath: '.env.example',
        schemaPath: 'src/env.ts',
        strict: true,
      });

      expect(report.passed).toBe(true);
      expect(report.issues).toHaveLength(0);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
