import fs from 'node:fs';
import path from 'node:path';
import { Command } from 'commander';
import pc from 'picocolors';
import { auditProject } from '../core/index.js';
import { formatReport, type OutputFormat } from '../reporters/index.js';

const STARTER_CONFIG = {
  include: ['src/**/*.{ts,tsx,js,jsx}'],
  exclude: ['**/node_modules/**', '**/dist/**', '**/.next/**'],
  envExamplePath: '.env.example',
  schemaPath: 'src/env.ts',
  ignore: [],
  failOnUnused: false,
  strict: false,
};

const program = new Command();

program
  .name('envguard')
  .description(
    'AST-based environment variable & secret auditor for TypeScript/JavaScript projects'
  )
  .version('1.0.0')
  .argument('[dir]', 'Project root directory to scan', '.')
  .option('-e, --env-example <path>', 'Path to .env.example template file')
  .option('--env <path>', 'Path to a concrete .env file to validate against')
  .option('-s, --schema <path>', 'Path to a TS/JS file defining a Zod env schema')
  .option(
    '-f, --format <format>',
    'Output format: pretty | json | sarif | github',
    'pretty'
  )
  .option('-o, --output <file>', 'Write formatted report to a file path')
  .option('--include <globs...>', 'Source file glob patterns to include')
  .option('--exclude <globs...>', 'Glob patterns to exclude')
  .option('--ignore <vars...>', 'Environment variable names to ignore')
  .option('--fail-on-unused', 'Treat unused .env.example / Zod keys as errors')
  .option('--strict', 'Treat all warnings as errors')
  .option('--no-default-ignore', 'Disable built-in default ignore list (NODE_ENV, CI, etc.)')
  .option('--init', 'Create a starter .envguardrc.json in the target directory')
  .action(async (dir: string, opts) => {
    const rootDir = path.resolve(dir);

    if (opts.init) {
      const configPath = path.join(rootDir, '.envguardrc.json');
      if (fs.existsSync(configPath)) {
        console.error(pc.yellow(`.envguardrc.json already exists at ${configPath}`));
        process.exit(1);
      }
      fs.writeFileSync(configPath, JSON.stringify(STARTER_CONFIG, null, 2) + '\n', 'utf8');
      console.log(pc.green(`✓ Created ${configPath}`));
      process.exit(0);
    }

    const format = opts.format as OutputFormat;
    if (!['pretty', 'json', 'sarif', 'github'].includes(format)) {
      console.error(pc.red(`Invalid format "${format}". Use: pretty | json | sarif | github`));
      process.exit(2);
    }

    try {
      const report = await auditProject({
        rootDir,
        envExamplePath: opts.envExample,
        envPath: opts.env,
        schemaPath: opts.schema,
        include: opts.include,
        exclude: opts.exclude,
        ignore: opts.ignore,
        failOnUnused: opts.failOnUnused,
        strict: opts.strict,
        noDefaultIgnore: opts.defaultIgnore === false,
      });

      const rendered = formatReport(report, format);

      if (opts.output) {
        const outPath = path.resolve(opts.output);
        fs.mkdirSync(path.dirname(outPath), { recursive: true });
        fs.writeFileSync(outPath, rendered + '\n', 'utf8');
        if (format === 'pretty') {
          console.log(rendered);
        } else {
          console.log(pc.dim(`Report written to ${outPath}`));
        }
      } else if (rendered.length > 0) {
        console.log(rendered);
      }

      process.exit(report.passed ? 0 : 1);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(pc.red(`envguard error: ${message}`));
      process.exit(2);
    }
  });

program.parse();
