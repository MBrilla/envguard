export const DEFAULT_PUBLIC_PREFIXES = [
  'NEXT_PUBLIC_',
  'VITE_',
  'PUBLIC_',
  'REACT_APP_',
  'NUXT_PUBLIC_',
  'EXPO_PUBLIC_',
  'GATSBY_',
] as const;

export const DEFAULT_IGNORED_VARS = new Set<string>([
  'NODE_ENV',
  'TZ',
  'CI',
  'DEBUG',
  'PATH',
  'HOME',
  'PWD',
  'SHELL',
  'USER',
  'LANG',
  'LC_ALL',
  'TERM',
  'COLORTERM',
  'FORCE_COLOR',
  'NO_COLOR',
  // Common Vite built-ins on import.meta.env
  'MODE',
  'BASE_URL',
  'PROD',
  'DEV',
  'SSR',
]);

/**
 * Patterns indicating a variable likely holds a secret, credential, or private key.
 * Checked case-insensitively on the variable name.
 */
const SENSITIVE_NAME_PATTERNS: RegExp[] = [
  /(?:^|_)SECRET(?:$|_)/i,
  /(?:^|_)PRIVATE(?:_KEY)?(?:$|_)/i,
  /(?:^|_)(?:PASSWORD|PASSWD|PWD)(?:$|_)/i,
  /(?:^|_)TOKEN(?:$|_)/i,
  /(?:^|_)API_KEY(?:$|_)/i,
  /(?:^|_)AUTH_KEY(?:$|_)/i,
  /(?:^|_)ACCESS_KEY(?:$|_)/i,
  /(?:^|_)SIGNING_KEY(?:$|_)/i,
  /(?:^|_)ENCRYPTION_KEY(?:$|_)/i,
  /(?:^|_)MASTER_KEY(?:$|_)/i,
  /(?:^|_)SERVICE_ROLE(?:_KEY)?(?:$|_)/i,
  /(?:^|_)DATABASE_URL(?:$|_)/i,
  /(?:^|_)DB_(?:URL|URI|PASS|PASSWORD|USER|HOST)(?:$|_)/i,
  /(?:^|_)CONNECTION_STRING(?:$|_)/i,
  /(?:^|_)JWT(?:_SECRET|_KEY)?(?:$|_)/i,
  /(?:^|_)CREDENTIALS?(?:$|_)/i,
  /(?:^|_)CLIENT_SECRET(?:$|_)/i,
  /(?:^|_)WEBHOOK_SECRET(?:$|_)/i,
  /(?:^|_)CERT(?:IFICATE)?(?:$|_)/i,
];

/**
 * Explicit allowlist of safe public/publishable suffixes that should NOT trigger
 * secret-exposure false positives (e.g. NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY).
 */
const SAFE_PUBLIC_ALLOWLIST: RegExp[] = [
  /PUBLISHABLE_KEY$/i,
  /PUBLIC_KEY$/i,
  /ANON_KEY$/i,
  /SITE_KEY$/i,
  /RECAPTCHA_KEY$/i,
  /MEASUREMENT_ID$/i,
  /ANALYTICS_ID$/i,
];

export function hasPublicPrefix(
  varName: string,
  publicPrefixes: readonly string[] = DEFAULT_PUBLIC_PREFIXES
): string | null {
  for (const prefix of publicPrefixes) {
    if (varName.startsWith(prefix)) {
      return prefix;
    }
  }
  return null;
}

export function isSensitiveVarName(varName: string): boolean {
  for (const safe of SAFE_PUBLIC_ALLOWLIST) {
    if (safe.test(varName)) return false;
  }
  return SENSITIVE_NAME_PATTERNS.some((pattern) => pattern.test(varName));
}

/**
 * Checks whether a client-exposed variable name appears to leak a private secret.
 */
export function detectPublicSecretLeak(
  varName: string,
  publicPrefixes: readonly string[] = DEFAULT_PUBLIC_PREFIXES
): { leaked: boolean; prefix?: string } {
  const prefix = hasPublicPrefix(varName, publicPrefixes);
  if (!prefix) return { leaked: false };

  const stripped = varName.slice(prefix.length);
  if (isSensitiveVarName(stripped) || isSensitiveVarName(varName)) {
    return { leaked: true, prefix };
  }
  return { leaked: false };
}

/**
 * Returns true if a fallback string literal looks like a non-empty hardcoded secret
 * (ignoring empty strings and obvious placeholder values like "" or "changeme" only when empty).
 */
export function isHardcodedSecretFallback(
  varName: string,
  fallbackLiteral: string | undefined
): boolean {
  if (!fallbackLiteral || fallbackLiteral.trim().length === 0) {
    return false;
  }
  return isSensitiveVarName(varName);
}
