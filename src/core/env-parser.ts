import fs from 'node:fs';
import type { EnvFileEntry, ParsedEnvFile } from './types.js';

/**
 * Parses a `.env` or `.env.example` file while preserving exact 1-based line numbers
 * and detecting duplicate keys. Handles:
 * - Comments (`# ...`) and blank lines
 * - Optional `export ` prefix
 * - Single-quoted, double-quoted, and backtick-quoted values (including multiline)
 * - Unquoted values with trailing inline `# comments`
 */
export function parseEnvContent(content: string, filePath: string): ParsedEnvFile {
  const entries = new Map<string, EnvFileEntry>();
  const duplicates: ParsedEnvFile['duplicates'] = [];

  const rawLines = content.replace(/\r\n/g, '\n').split('\n');
  let i = 0;

  while (i < rawLines.length) {
    const lineNum = i + 1;
    const rawLine = rawLines[i] ?? '';
    const trimmed = rawLine.trim();

    if (!trimmed || trimmed.startsWith('#')) {
      i++;
      continue;
    }

    // Match optional `export ` followed by KEY=VALUE
    const match = rawLine.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/);
    if (!match) {
      i++;
      continue;
    }

    const key = match[1]!;
    const keyColumn = rawLine.indexOf(key) + 1;
    let rawValue = (match[2] ?? '').trim();

    let value = '';
    if (
      rawValue.startsWith('"') ||
      rawValue.startsWith("'") ||
      rawValue.startsWith('`')
    ) {
      const quote = rawValue[0]!;
      let buf = rawValue.slice(1);
      let closed = false;

      // Scan for unescaped closing quote, potentially across multiple lines
      while (true) {
        let endIdx = -1;
        for (let c = 0; c < buf.length; c++) {
          if (buf[c] === '\\' && quote !== "'") {
            c++; // skip escaped character
            continue;
          }
          if (buf[c] === quote) {
            endIdx = c;
            break;
          }
        }
        if (endIdx !== -1) {
          value = buf.slice(0, endIdx);
          closed = true;
          break;
        }
        // Multiline quoted value
        if (i + 1 < rawLines.length) {
          i++;
          buf += '\n' + (rawLines[i] ?? '');
        } else {
          value = buf;
          break;
        }
      }

      if (closed && quote === '"') {
        value = value
          .replace(/\\n/g, '\n')
          .replace(/\\r/g, '\r')
          .replace(/\\t/g, '\t')
          .replace(/\\"/g, '"')
          .replace(/\\\\/g, '\\');
      }
    } else {
      // Unquoted value: strip inline comments preceded by whitespace
      const commentIdx = rawValue.search(/\s+#/);
      value = (commentIdx !== -1 ? rawValue.slice(0, commentIdx) : rawValue).trim();
    }

    const location = {
      file: filePath,
      line: lineNum,
      column: keyColumn,
      endColumn: keyColumn + key.length,
      lineText: rawLine,
    };

    const existing = entries.get(key);
    if (existing) {
      duplicates.push({
        key,
        location,
        firstLocation: existing.location,
      });
    }

    entries.set(key, {
      key,
      value,
      hasValue: value.length > 0,
      location,
    });

    i++;
  }

  return { filePath, entries, duplicates };
}

export function parseEnvFile(filePath: string): ParsedEnvFile {
  const content = fs.readFileSync(filePath, 'utf8');
  return parseEnvContent(content, filePath);
}
