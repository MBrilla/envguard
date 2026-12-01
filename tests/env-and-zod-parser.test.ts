import { describe, expect, it } from 'vitest';
import { parseEnvContent } from '../src/core/env-parser.js';
import { parseZodSchemaContent } from '../src/core/zod-parser.js';

describe('.env Parser', () => {
  it('parses keys, quotes, exports, inline comments, multiline values, and duplicates', () => {
    const content = [
      '# Leading comment',
      'DATABASE_URL=postgres://localhost/db # inline comment',
      'export API_KEY="secret\\nvalue"',
      "SINGLE_QUOTED='hello # not a comment'",
      'MULTILINE="line1',
      'line2"',
      'EMPTY_KEY=',
      'DATABASE_URL=postgres://override/db',
    ].join('\n');

    const parsed = parseEnvContent(content, '.env.example');
    expect([...parsed.entries.keys()]).toEqual([
      'DATABASE_URL',
      'API_KEY',
      'SINGLE_QUOTED',
      'MULTILINE',
      'EMPTY_KEY',
    ]);
    expect(parsed.entries.get('API_KEY')?.value).toBe('secret\nvalue');
    expect(parsed.entries.get('API_KEY')?.location.line).toBe(3);
    expect(parsed.entries.get('SINGLE_QUOTED')?.value).toBe('hello # not a comment');
    expect(parsed.entries.get('MULTILINE')?.value).toBe('line1\nline2');
    expect(parsed.entries.get('EMPTY_KEY')?.hasValue).toBe(false);
    expect(parsed.duplicates).toHaveLength(1);
    expect(parsed.duplicates[0]?.key).toBe('DATABASE_URL');
    expect(parsed.duplicates[0]?.location.line).toBe(8);
  });
});

describe('Zod Schema AST Parser', () => {
  it('extracts fields and required/optional flags from z.object()', () => {
    const code = `
      import { z } from 'zod';
      export const envSchema = z.object({
        DATABASE_URL: z.string().url(),
        PORT: z.coerce.number().default(3000),
        SENTRY_DSN: z.string().optional(),
        DEBUG_FLAG: z.string().nullish(),
      });
    `;

    const parsed = parseZodSchemaContent(code, 'src/env.ts');
    expect(parsed.fields.get('DATABASE_URL')).toMatchObject({
      name: 'DATABASE_URL',
      required: true,
      location: { line: 4 },
    });
    expect(parsed.fields.get('PORT')?.required).toBe(false);
    expect(parsed.fields.get('SENTRY_DSN')?.required).toBe(false);
    expect(parsed.fields.get('DEBUG_FLAG')?.required).toBe(false);
  });

  it('supports T3 Env createEnv({ server, client, shared }) schemas', () => {
    const code = `
      import { createEnv } from '@t3-oss/env-nextjs';
      import { z } from 'zod';
      export const env = createEnv({
        server: {
          DATABASE_URL: z.string().url(),
        },
        client: {
          NEXT_PUBLIC_APP_URL: z.string().url(),
        },
      });
    `;

    const parsed = parseZodSchemaContent(code, 'src/env.mjs');
    expect(parsed.fields.get('DATABASE_URL')?.section).toBe('server');
    expect(parsed.fields.get('NEXT_PUBLIC_APP_URL')?.section).toBe('client');
  });
});
