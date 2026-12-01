import fs from 'node:fs';
import { Node, type ObjectLiteralExpression, type SourceFile } from 'ts-morph';
import { createAstProject } from './ast-extractor.js';
import type { ParsedZodSchema, ZodSchemaField } from './types.js';

const OPTIONAL_MODIFIERS = new Set(['optional', 'default', 'nullish', 'catch']);

/**
 * Checks whether a Zod field expression has an optional/default modifier anywhere
 * in its call chain (e.g. `z.string().optional()`, `z.coerce.number().default(3000)`,
 * or `z.optional(z.string())`).
 */
function isZodFieldOptional(expr: Node): boolean {
  let optional = false;

  const inspect = (n: Node) => {
    if (Node.isCallExpression(n)) {
      const callee = n.getExpression();
      if (Node.isPropertyAccessExpression(callee)) {
        const methodName = callee.getName();
        if (OPTIONAL_MODIFIERS.has(methodName)) {
          optional = true;
          return;
        }
        inspect(callee.getExpression());
      }
    }
  };

  inspect(expr);
  return optional;
}

function getPropertyKeyName(prop: Node): string | null {
  if (!Node.isPropertyAssignment(prop)) return null;
  const nameNode = prop.getNameNode();
  if (Node.isIdentifier(nameNode)) return nameNode.getText();
  if (Node.isStringLiteral(nameNode)) return nameNode.getLiteralValue();
  return null;
}

function extractFieldsFromObjectLiteral(
  obj: ObjectLiteralExpression,
  section: ZodSchemaField['section'],
  sourceFile: SourceFile,
  lines: string[],
  filePath: string,
  fields: Map<string, ZodSchemaField>
): void {
  for (const prop of obj.getProperties()) {
    if (!Node.isPropertyAssignment(prop)) continue;
    const key = getPropertyKeyName(prop);
    if (!key) continue;

    const init = prop.getInitializer();
    const required = init ? !isZodFieldOptional(init) : true;
    const start = prop.getNameNode().getStart();
    const end = prop.getNameNode().getEnd();
    const { line, column } = sourceFile.getLineAndColumnAtPos(start);
    const endPos = sourceFile.getLineAndColumnAtPos(end);

    fields.set(key, {
      name: key,
      required,
      section,
      location: {
        file: filePath,
        line,
        column,
        endColumn: endPos.line === line ? endPos.column : undefined,
        lineText: lines[line - 1],
      },
    });
  }
}

/**
 * Statically parses a TypeScript/JavaScript file to extract environment variable keys
 * declared in Zod schemas (`z.object({ ... })`) or T3 Env (`createEnv({ server: { ... }, client: { ... } })`).
 *
 * Because this uses pure AST analysis rather than executing the module, it is safe to run
 * in CI without needing runtime secrets or compiled dependencies.
 */
export function parseZodSchemaContent(
  code: string,
  filePath: string
): ParsedZodSchema {
  const project = createAstProject();
  const sourceFile = project.createSourceFile(filePath, code, { overwrite: true });
  const lines = code.replace(/\r\n/g, '\n').split('\n');
  const fields = new Map<string, ZodSchemaField>();

  sourceFile.forEachDescendant((node) => {
    if (!Node.isCallExpression(node)) return;

    const callee = node.getExpression();
    const args = node.getArguments();
    const firstArg = args[0];

    // Pattern 1: z.object({ DATABASE_URL: z.string(), ... })
    if (
      Node.isPropertyAccessExpression(callee) &&
      callee.getName() === 'object' &&
      firstArg &&
      Node.isObjectLiteralExpression(firstArg)
    ) {
      const receiverText = callee.getExpression().getText();
      if (receiverText === 'z' || receiverText === 'zod') {
        extractFieldsFromObjectLiteral(
          firstArg,
          'root',
          sourceFile,
          lines,
          filePath,
          fields
        );
      }
      return;
    }

    // Pattern 2: createEnv({ server: { ... }, client: { ... }, shared: { ... } })
    if (
      Node.isIdentifier(callee) &&
      callee.getText() === 'createEnv' &&
      firstArg &&
      Node.isObjectLiteralExpression(firstArg)
    ) {
      for (const sectionName of ['server', 'client', 'shared'] as const) {
        const sectionProp = firstArg.getProperty(sectionName);
        if (sectionProp && Node.isPropertyAssignment(sectionProp)) {
          const sectionInit = sectionProp.getInitializer();
          if (sectionInit && Node.isObjectLiteralExpression(sectionInit)) {
            extractFieldsFromObjectLiteral(
              sectionInit,
              sectionName,
              sourceFile,
              lines,
              filePath,
              fields
            );
          }
        }
      }
    }
  });

  return { filePath, fields };
}

export function parseZodSchemaFile(filePath: string): ParsedZodSchema {
  const code = fs.readFileSync(filePath, 'utf8');
  return parseZodSchemaContent(code, filePath);
}
