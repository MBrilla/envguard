import fs from 'node:fs';
import {
  Node,
  Project,
  ScriptKind,
  SyntaxKind,
  type Expression,
  type SourceFile,
} from 'ts-morph';
import type {
  EnvReference,
  EnvSourceRuntime,
  SourceLocation,
} from './types.js';

const IGNORED_OBJECT_METHODS = new Set([
  'toString',
  'valueOf',
  'hasOwnProperty',
  'isPrototypeOf',
  'propertyIsEnumerable',
  'toLocaleString',
  'constructor',
  '__proto__',
]);

const DENO_ENV_METHODS = new Set(['get', 'set', 'delete', 'has', 'toObject']);

/**
 * Resolves a string literal or no-substitution template literal to its string value.
 */
function getStaticStringValue(node: Node | undefined): string | null {
  if (!node) return null;
  if (Node.isStringLiteral(node) || Node.isNoSubstitutionTemplateLiteral(node)) {
    return node.getLiteralValue();
  }
  return null;
}

/**
 * Unwraps parentheses and TypeScript type assertions (as, satisfies, non-null !).
 */
function unwrapExpression(node: Node): Node {
  let curr = node;
  while (
    Node.isParenthesizedExpression(curr) ||
    Node.isAsExpression(curr) ||
    Node.isSatisfiesExpression(curr) ||
    Node.isNonNullExpression(curr)
  ) {
    curr = curr.getExpression();
  }
  return curr;
}

/**
 * Checks whether a source file starts with a `"use client"` directive prologue.
 */
function hasUseClientDirective(sourceFile: SourceFile): boolean {
  for (const stmt of sourceFile.getStatements()) {
    if (!Node.isExpressionStatement(stmt)) {
      break;
    }
    const expr = stmt.getExpression();
    if (!Node.isStringLiteral(expr)) {
      break;
    }
    if (expr.getLiteralValue() === 'use client') {
      return true;
    }
  }
  return false;
}

/**
 * Checks if an expression directly refers to `process.env`, `import.meta.env`,
 * `Bun.env`, `Deno.env`, or a known local alias for one of them.
 */
function resolveEnvRuntime(
  expr: Expression,
  aliases: Map<string, EnvSourceRuntime>
): EnvSourceRuntime | null {
  const unwrapped = unwrapExpression(expr);

  if (Node.isIdentifier(unwrapped)) {
    return aliases.get(unwrapped.getText()) ?? null;
  }

  if (Node.isPropertyAccessExpression(unwrapped)) {
    const propName = unwrapped.getName();
    if (propName !== 'env') return null;

    const target = unwrapExpression(unwrapped.getExpression());
    const targetText = target.getText();

    if (
      targetText === 'process' ||
      targetText === 'globalThis.process' ||
      targetText === 'global.process'
    ) {
      return 'process.env';
    }
    if (targetText === 'import.meta') {
      return 'import.meta.env';
    }
    if (targetText === 'Bun') {
      return 'Bun.env';
    }
    if (targetText === 'Deno') {
      return 'Deno.env';
    }
  }

  return null;
}

/**
 * Inspects ancestor binary expressions (`??` or `||`) to determine if an env access
 * has a fallback value and whether that fallback is a static string literal.
 */
function detectFallback(node: Node): {
  hasFallback: boolean;
  fallbackLiteral?: string;
} {
  let curr: Node = node;
  while (
    curr.getParent() &&
    (Node.isParenthesizedExpression(curr.getParent()!) ||
      Node.isAsExpression(curr.getParent()!) ||
      Node.isNonNullExpression(curr.getParent()!))
  ) {
    curr = curr.getParent()!;
  }

  const parent = curr.getParent();
  if (Node.isBinaryExpression(parent) && parent.getLeft() === curr) {
    const op = parent.getOperatorToken().getKind();
    if (
      op === SyntaxKind.QuestionQuestionToken ||
      op === SyntaxKind.BarBarToken
    ) {
      const right = unwrapExpression(parent.getRight());
      const literal = getStaticStringValue(right);
      return {
        hasFallback: true,
        fallbackLiteral: literal ?? undefined,
      };
    }
  }

  return { hasFallback: false };
}

function getLocation(
  sourceFile: SourceFile,
  lines: string[],
  node: Node,
  filePath: string
): SourceLocation {
  const start = node.getStart();
  const end = node.getEnd();
  const { line, column } = sourceFile.getLineAndColumnAtPos(start);
  const endPos = sourceFile.getLineAndColumnAtPos(end);
  return {
    file: filePath,
    line,
    column,
    endColumn: endPos.line === line ? endPos.column : undefined,
    lineText: lines[line - 1],
  };
}

function inferScriptKind(filePath: string): ScriptKind {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.tsx')) return ScriptKind.TSX;
  if (lower.endsWith('.jsx')) return ScriptKind.JSX;
  if (lower.endsWith('.js') || lower.endsWith('.mjs') || lower.endsWith('.cjs')) {
    return ScriptKind.JS;
  }
  return ScriptKind.TS;
}

/**
 * Creates a lightweight in-memory ts-morph Project configured for fast AST-only parsing.
 */
export function createAstProject(): Project {
  return new Project({
    useInMemoryFileSystem: true,
    skipAddingFilesFromTsConfig: true,
    compilerOptions: {
      allowJs: true,
      jsx: 4, // ReactJSX
      target: 99, // ESNext
    },
  });
}

/**
 * Extracts all environment variable references from a single TypeScript/JavaScript source string.
 */
export function extractEnvReferencesFromCode(
  code: string,
  filePath: string,
  sharedProject?: Project
): EnvReference[] {
  const project = sharedProject ?? createAstProject();
  const sourceFile = project.createSourceFile(filePath, code, {
    overwrite: true,
    scriptKind: inferScriptKind(filePath),
  });

  try {
    const lines = code.replace(/\r\n/g, '\n').split('\n');
    const inClientComponent = hasUseClientDirective(sourceFile);
    const aliases = new Map<string, EnvSourceRuntime>();
    const references: EnvReference[] = [];

    // Pass 1: Collect local aliases like `const env = process.env` or `const { env } = process`
    sourceFile.forEachDescendant((node) => {
      if (!Node.isVariableDeclaration(node)) return;
      const initializer = node.getInitializer();
      if (!initializer) return;

      const nameNode = node.getNameNode();

      // Case A: const env = process.env; / const myEnv = import.meta.env;
      if (Node.isIdentifier(nameNode)) {
        const runtime = resolveEnvRuntime(initializer, aliases);
        if (runtime) {
          aliases.set(nameNode.getText(), runtime);
        }
        return;
      }

      // Case B: const { env } = process; / const { env: myEnv } = process;
      if (Node.isObjectBindingPattern(nameNode)) {
        const initText = unwrapExpression(initializer).getText();
        let runtime: EnvSourceRuntime | null = null;
        if (
          initText === 'process' ||
          initText === 'globalThis.process' ||
          initText === 'global.process'
        ) {
          runtime = 'process.env';
        } else if (initText === 'import.meta') {
          runtime = 'import.meta.env';
        } else if (initText === 'Bun') {
          runtime = 'Bun.env';
        } else if (initText === 'Deno') {
          runtime = 'Deno.env';
        }

        if (runtime) {
          for (const elem of nameNode.getElements()) {
            const propName = elem.getPropertyNameNode()?.getText() ?? elem.getName();
            if (propName === 'env') {
              const localName = elem.getNameNode();
              if (Node.isIdentifier(localName)) {
                aliases.set(localName.getText(), runtime);
              }
            }
          }
        }
      }
    });

    // Pass 2: Extract all env references
    sourceFile.forEachDescendant((node) => {
      // Skip type-only positions (e.g. `type Foo = typeof process.env.BAR`)
      if (node.getFirstAncestor((a) => Node.isTypeNode(a))) {
        return;
      }

      // 1. Property access: process.env.FOO, import.meta.env.VITE_FOO, env.FOO
      if (Node.isPropertyAccessExpression(node)) {
        const runtime = resolveEnvRuntime(node.getExpression(), aliases);
        if (!runtime) return;

        const name = node.getName();
        if (IGNORED_OBJECT_METHODS.has(name)) return;
        if (runtime === 'Deno.env' && DENO_ENV_METHODS.has(name)) return;

        const fallback = detectFallback(node);
        references.push({
          name,
          runtime,
          accessKind: 'property',
          location: getLocation(sourceFile, lines, node, filePath),
          hasFallback: fallback.hasFallback,
          fallbackLiteral: fallback.fallbackLiteral,
          inClientComponent,
        });
        return;
      }

      // 2. Element access: process.env['FOO'] or process.env[dynamicKey]
      if (Node.isElementAccessExpression(node)) {
        const runtime = resolveEnvRuntime(node.getExpression(), aliases);
        if (!runtime) return;

        const arg = node.getArgumentExpression();
        if (!arg) return;

        const staticName = getStaticStringValue(unwrapExpression(arg));
        const fallback = detectFallback(node);

        if (staticName !== null) {
          references.push({
            name: staticName,
            runtime,
            accessKind: 'element',
            location: getLocation(sourceFile, lines, node, filePath),
            hasFallback: fallback.hasFallback,
            fallbackLiteral: fallback.fallbackLiteral,
            inClientComponent,
          });
        } else {
          references.push({
            name: null,
            runtime,
            accessKind: 'dynamic',
            location: getLocation(sourceFile, lines, node, filePath),
            hasFallback: fallback.hasFallback,
            fallbackLiteral: fallback.fallbackLiteral,
            inClientComponent,
            rawExpression: node.getText(),
          });
        }
        return;
      }

      // 3. Object destructuring: const { FOO, BAR: bar = "x" } = process.env
      if (Node.isVariableDeclaration(node)) {
        const initializer = node.getInitializer();
        const nameNode = node.getNameNode();
        if (!initializer || !Node.isObjectBindingPattern(nameNode)) return;

        const runtime = resolveEnvRuntime(initializer, aliases);
        if (!runtime) return;

        for (const elem of nameNode.getElements()) {
          // Skip rest element `...rest`
          if (elem.getDotDotDotToken()) continue;

          const propNode = elem.getPropertyNameNode();
          let envName: string | null = null;

          if (!propNode) {
            envName = elem.getName();
          } else if (Node.isIdentifier(propNode)) {
            envName = propNode.getText();
          } else if (Node.isStringLiteral(propNode)) {
            envName = propNode.getLiteralValue();
          } else if (Node.isComputedPropertyName(propNode)) {
            envName = getStaticStringValue(unwrapExpression(propNode.getExpression()));
          }

          const init = elem.getInitializer();
          const hasFallback = init !== undefined;
          const fallbackLiteral = init
            ? (getStaticStringValue(unwrapExpression(init)) ?? undefined)
            : undefined;

          if (envName) {
            references.push({
              name: envName,
              runtime,
              accessKind: 'destructure',
              location: getLocation(sourceFile, lines, elem, filePath),
              hasFallback,
              fallbackLiteral,
              inClientComponent,
            });
          } else {
            references.push({
              name: null,
              runtime,
              accessKind: 'dynamic',
              location: getLocation(sourceFile, lines, elem, filePath),
              hasFallback,
              fallbackLiteral,
              inClientComponent,
              rawExpression: elem.getText(),
            });
          }
        }
        return;
      }

      // 4. Deno.env.get("FOO") / Deno.env.has("FOO")
      if (Node.isCallExpression(node)) {
        const callee = unwrapExpression(node.getExpression());
        if (!Node.isPropertyAccessExpression(callee)) return;

        const method = callee.getName();
        if (method !== 'get' && method !== 'has') return;

        const runtime = resolveEnvRuntime(callee.getExpression(), aliases);
        if (runtime !== 'Deno.env') return;

        const firstArg = node.getArguments()[0];
        if (!firstArg) return;

        const staticName = getStaticStringValue(unwrapExpression(firstArg));
        const fallback = detectFallback(node);

        if (staticName !== null) {
          references.push({
            name: staticName,
            runtime: 'Deno.env',
            accessKind: 'call',
            location: getLocation(sourceFile, lines, node, filePath),
            hasFallback: fallback.hasFallback,
            fallbackLiteral: fallback.fallbackLiteral,
            inClientComponent,
          });
        } else {
          references.push({
            name: null,
            runtime: 'Deno.env',
            accessKind: 'dynamic',
            location: getLocation(sourceFile, lines, node, filePath),
            hasFallback: fallback.hasFallback,
            fallbackLiteral: fallback.fallbackLiteral,
            inClientComponent,
            rawExpression: node.getText(),
          });
        }
      }
    });

    return references;
  } finally {
    // Keep memory bounded across large codebases
    if (sharedProject) {
      sharedProject.removeSourceFile(sourceFile);
    }
  }
}

export function extractEnvReferencesFromFile(
  filePath: string,
  sharedProject?: Project
): EnvReference[] {
  const code = fs.readFileSync(filePath, 'utf8');
  return extractEnvReferencesFromCode(code, filePath, sharedProject);
}
