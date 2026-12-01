import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { auditProject } from '../src/core/auditor.js';
import {
  formatGithubAnnotations,
  formatGithubSummaryMarkdown,
  formatPretty,
  formatSarif,
} from '../src/reporters/index.js';

const EXAMPLE_APP = path.resolve(process.cwd(), 'examples/sample-nextjs-app');

describe('Reporters', () => {
  it('renders pretty, SARIF 2.1.0, GitHub annotations, and Markdown summary', async () => {
    const report = await auditProject({
      rootDir: EXAMPLE_APP,
      envExamplePath: '.env.example',
      schemaPath: 'src/env.ts',
    });

    const pretty = formatPretty(report);
    expect(pretty).toContain('PUBLIC_SECRET_EXPOSURE');
    expect(pretty).toContain('Did you mean "DATABASE_URL"?');

    const annotations = formatGithubAnnotations(report);
    expect(annotations).toContain('::error file=');
    expect(annotations).toContain('::warning file=');

    const markdown = formatGithubSummaryMarkdown(report);
    expect(markdown).toContain('## ❌ envguard');
    expect(markdown).toContain('| Severity | Rule | Location | Message |');

    const sarif = JSON.parse(formatSarif(report));
    expect(sarif.version).toBe('2.1.0');
    expect(sarif.runs[0].tool.driver.name).toBe('envguard');
    expect(sarif.runs[0].results.length).toBe(report.issues.length);
  });
});
