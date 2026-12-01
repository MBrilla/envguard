import pc from 'picocolors';
import type { AuditIssue, AuditReport, RuleId } from '../core/types.js';

export type OutputFormat = 'pretty' | 'json' | 'sarif' | 'github';

const RULE_DESCRIPTIONS: Record<RuleId, string> = {
  MISSING_IN_ENV_EXAMPLE: 'Environment variable used in source code is missing from .env.example.',
  MISSING_IN_ENV: 'Environment variable used in source code is missing from the target .env file.',
  MISSING_IN_SCHEMA: 'Environment variable used in source code is missing from the Zod schema.',
  UNUSED_IN_ENV_EXAMPLE: 'Environment variable declared in .env.example is never referenced in source code.',
  UNUSED_IN_SCHEMA: 'Environment variable declared in the Zod schema is never referenced in source code.',
  PUBLIC_SECRET_EXPOSURE: 'Potential secret uses a client-exposed prefix (e.g. NEXT_PUBLIC_, VITE_).',
  CLIENT_BUNDLE_SECRET_LEAK: 'Server-only environment variable referenced inside a "use client" module.',
  HARDCODED_SECRET_FALLBACK: 'Sensitive environment variable falls back to a hardcoded string literal.',
  DYNAMIC_ENV_ACCESS: 'Dynamic environment variable access cannot be statically verified.',
  DUPLICATE_ENV_KEY: 'Duplicate key found in an environment file.',
};

/**
 * Compiler-style pretty terminal formatter with file:line:col, source snippet, and caret underline.
 */
export function formatPretty(report: AuditReport): string {
  const out: string[] = [];
  const { summary } = report;

  if (report.issues.length === 0) {
    out.push(
      pc.green(pc.bold('✓ envguard passed')) +
        pc.dim(
          ` — scanned ${summary.filesScanned} files, ${summary.uniqueVariablesUsed} unique env vars (${summary.durationMs}ms)`
        )
    );
    return out.join('\n');
  }

  for (const issue of report.issues) {
    const badge =
      issue.severity === 'error'
        ? pc.red(pc.bold('error'))
        : issue.severity === 'warning'
          ? pc.yellow(pc.bold('warning'))
          : pc.cyan(pc.bold('info'));

    const loc = pc.underline(
      `${issue.location.file}:${issue.location.line}:${issue.location.column}`
    );

    out.push(`${badge}${pc.dim(`[${issue.ruleId}]`)}: ${pc.bold(issue.message)}`);
    out.push(`  ${pc.blue('-->')} ${loc}`);

    if (issue.location.lineText !== undefined) {
      const lineNumStr = String(issue.location.line);
      const gutter = ' '.repeat(lineNumStr.length);
      const colIdx = Math.max(0, issue.location.column - 1);
      const spanLen =
        issue.location.endColumn && issue.location.endColumn > issue.location.column
          ? issue.location.endColumn - issue.location.column
          : 1;
      const caretColor = issue.severity === 'error' ? pc.red : pc.yellow;
      const caret = ' '.repeat(colIdx) + caretColor('^'.repeat(Math.max(1, spanLen)));

      out.push(`  ${pc.dim(`${gutter} |`)}`);
      out.push(`  ${pc.dim(`${lineNumStr} |`)} ${issue.location.lineText}`);
      out.push(`  ${pc.dim(`${gutter} |`)} ${caret}`);
    }

    if (issue.suggestion) {
      out.push(`  ${pc.cyan('help')}: ${issue.suggestion}`);
    }
    out.push('');
  }

  const statusLine = report.passed
    ? pc.yellow(pc.bold('⚠ envguard passed with warnings'))
    : pc.red(pc.bold('✗ envguard failed'));

  out.push(
    `${statusLine}: ${pc.red(`${summary.errors} error(s)`)}, ${pc.yellow(`${summary.warnings} warning(s)`)} ` +
      pc.dim(
        `(${summary.filesScanned} files scanned, ${summary.uniqueVariablesUsed} unique env vars, ${summary.durationMs}ms)`
      )
  );

  return out.join('\n');
}

/**
 * Escapes message payloads for GitHub Actions workflow commands.
 */
function escapeGithubCommandData(value: string): string {
  return value.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
}

function escapeGithubProperty(value: string): string {
  return escapeGithubCommandData(value).replace(/:/g, '%3A').replace(/,/g, '%2C');
}

/**
 * Formats issues as GitHub Actions inline PR annotations (`::error` / `::warning`).
 */
export function formatGithubAnnotations(report: AuditReport): string {
  return report.issues
    .map((issue) => {
      const cmd = issue.severity === 'error' ? 'error' : issue.severity === 'warning' ? 'warning' : 'notice';
      const props = [
        `file=${escapeGithubProperty(issue.location.file)}`,
        `line=${issue.location.line}`,
        `col=${issue.location.column}`,
      ];
      if (issue.location.endColumn) {
        props.push(`endColumn=${issue.location.endColumn}`);
      }
      props.push(`title=${escapeGithubProperty(`envguard (${issue.ruleId})`)}`);

      const msg = issue.suggestion
        ? `${issue.message} ${issue.suggestion}`
        : issue.message;

      return `::${cmd} ${props.join(',')}::${escapeGithubCommandData(msg)}`;
    })
    .join('\n');
}

/**
 * Generates a rich Markdown report suitable for `$GITHUB_STEP_SUMMARY` or PR comments.
 */
export function formatGithubSummaryMarkdown(report: AuditReport): string {
  const { summary } = report;
  const statusIcon = report.passed ? '✅' : '❌';
  const lines: string[] = [
    `## ${statusIcon} envguard — AST Environment & Secret Audit`,
    '',
    `| Metric | Value |`,
    `| :--- | ---: |`,
    `| Files scanned | ${summary.filesScanned} |`,
    `| Env references found | ${summary.referencesFound} |`,
    `| Unique variables used | ${summary.uniqueVariablesUsed} |`,
    `| Errors | **${summary.errors}** |`,
    `| Warnings | **${summary.warnings}** |`,
    `| Duration | ${summary.durationMs} ms |`,
    '',
  ];

  if (report.issues.length === 0) {
    lines.push('> All environment variable references and secrets passed static AST verification.');
    return lines.join('\n');
  }

  lines.push('### Findings', '');
  lines.push('| Severity | Rule | Location | Message |');
  lines.push('| :--- | :--- | :--- | :--- |');

  for (const issue of report.issues) {
    const icon = issue.severity === 'error' ? '🔴 error' : issue.severity === 'warning' ? '🟡 warning' : '🔵 info';
    const loc = `\`${issue.location.file}:${issue.location.line}:${issue.location.column}\``;
    const msg = (issue.suggestion ? `${issue.message} *${issue.suggestion}*` : issue.message)
      .replace(/\|/g, '\\|');
    lines.push(`| ${icon} | \`${issue.ruleId}\` | ${loc} | ${msg} |`);
  }

  return lines.join('\n');
}

/**
 * Formats the report as SARIF 2.1.0 for GitHub Code Scanning / IDE integration.
 */
export function formatSarif(report: AuditReport, version = '1.0.0'): string {
  const usedRules = new Set<RuleId>(report.issues.map((i) => i.ruleId));

  const sarif = {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [
      {
        tool: {
          driver: {
            name: 'envguard',
            version,
            informationUri: 'https://www.npmjs.com/package/@mbrilla/envguard',
            rules: [...usedRules].map((ruleId) => ({
              id: ruleId,
              shortDescription: { text: RULE_DESCRIPTIONS[ruleId] },
              defaultConfiguration: {
                level:
                  ruleId === 'DYNAMIC_ENV_ACCESS' ||
                  ruleId === 'DUPLICATE_ENV_KEY' ||
                  ruleId.startsWith('UNUSED_')
                    ? 'warning'
                    : 'error',
              },
            })),
          },
        },
        results: report.issues.map((issue: AuditIssue) => ({
          ruleId: issue.ruleId,
          level: issue.severity === 'error' ? 'error' : issue.severity === 'warning' ? 'warning' : 'note',
          message: {
            text: issue.suggestion ? `${issue.message} ${issue.suggestion}` : issue.message,
          },
          locations: [
            {
              physicalLocation: {
                artifactLocation: {
                  uri: issue.location.file,
                },
                region: {
                  startLine: issue.location.line,
                  startColumn: issue.location.column,
                  ...(issue.location.endColumn ? { endColumn: issue.location.endColumn } : {}),
                },
              },
            },
          ],
        })),
      },
    ],
  };

  return JSON.stringify(sarif, null, 2);
}

export function formatReport(report: AuditReport, format: OutputFormat): string {
  switch (format) {
    case 'json':
      return JSON.stringify(report, null, 2);
    case 'sarif':
      return formatSarif(report);
    case 'github':
      return formatGithubAnnotations(report);
    case 'pretty':
    default:
      return formatPretty(report);
  }
}
