// Comments like process.env.FAKE_COMMENT_VAR are completely ignored by the AST parser.
const docsNote = 'Strings like process.env.FAKE_STRING_VAR are also ignored.';

export function getDatabaseConfig() {
  // Typo: DATABSE_URL instead of DATABASE_URL
  const dbUrl = process.env.DATABSE_URL;

  // Hardcoded fallback on a sensitive secret
  const jwtSecret = process.env.JWT_SECRET || 'super-secret-local-dev-key';

  // Destructuring with alias & default
  const { DATABASE_URL: primaryDb, REDIS_URL = 'redis://localhost:6379' } = process.env;

  return { dbUrl, jwtSecret, primaryDb, REDIS_URL, docsNote };
}
