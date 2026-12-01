import fs from 'node:fs';
import path from 'node:path';
import { auditProject } from '../core/index.js';
import {
  formatGithubAnnotations,
  formatGithubSummaryMarkdown,
  formatPretty,
  formatSarif,
} from '../reporters/index.js';

function getInput(name: string): string {
  const key = `INPUT_${name.replace(/ /g, '_').toUpperCase()}`;
  return (process.env[key] ?? '').trim();
}

function getBooleanInput(name: string, defaultValue = false): boolean {
  const val = getInput(name).toLowerCase();
  if (!val) return defaultValue;
  return val === 'true' || val === '1' || val === 'yes';
}

function getListInput(name: string): string[] | undefined {
  const val = getInput(name);
  if (!val) return undefined;
  return val
    .split(/[\n,]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function setOutput(name: string, value: string | number | boolean): void {
  const outputPath = process.env.GITHUB_OUTPUT;
  if (outputPath) {
    fs.appendFileSync(outputPath, `${name}=${String(value)}\n`, 'utf8');
  }
}

async function run(): Promise<void> {
  const workspace = process.env.GITHUB_WORKSPACE || process.cwd();
  const workingDirInput = getInput('working-directory') || '.';
  const rootDir = path.resolve(workspace, workingDirInput);

  const envExamplePath = getInput('env-example') || undefined;
  const envPath = getInput('env-file') || undefined;
  const schemaPath = getInput('schema') || undefined;
  const include = getListInput('include');
  const exclude = getListInput('exclude');
  const ignore = getListInput('ignore');
  const failOnUnused = getBooleanInput('fail-on-unused', false);
  const strict = getBooleanInput('strict', false);
  const failOnError = getBooleanInput('fail-on-error', true);
  const sarifOutput = getInput('sarif-output') || undefined;

  const report = await auditProject({
    rootDir,
    envExamplePath,
    envPath,
    schemaPath,
    include,
    exclude,
    ignore,
    failOnUnused,
    strict,
  });

  // 1. Emit inline PR annotations
  const annotations = formatGithubAnnotations(report);
  if (annotations) {
    console.log(annotations);
  }

  // 2. Emit human-readable summary to logs
  console.log('\n' + formatPretty(report));

  // 3. Write rich Markdown Job Summary if running in GitHub Actions
  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (summaryPath) {
    fs.appendFileSync(
      summaryPath,
      formatGithubSummaryMarkdown(report) + '\n',
      'utf8'
    );
  }

  // 4. Optional SARIF export for GitHub Code Scanning
  if (sarifOutput) {
    const sarifFullPath = path.resolve(workspace, sarifOutput);
    fs.mkdirSync(path.dirname(sarifFullPath), { recursive: true });
    fs.writeFileSync(sarifFullPath, formatSarif(report) + '\n', 'utf8');
    setOutput('sarif-path', sarifFullPath);
  }

  // 5. Set action outputs
  setOutput('passed', report.passed);
  setOutput('error-count', report.summary.errors);
  setOutput('warning-count', report.summary.warnings);
  setOutput('files-scanned', report.summary.filesScanned);
  setOutput('unique-vars', report.summary.uniqueVariablesUsed);

  if (!report.passed && failOnError) {
    process.exitCode = 1;
  }
}

run().catch((err) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`::error title=envguard::${message}`);
  process.exitCode = 1;
});
