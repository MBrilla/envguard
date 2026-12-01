export function getFeatureFlag(flagKey: string) {
  // Local variable alias to process.env (regex misses this; AST catches it!)
  const env = process.env;
  const newBillingEnabled = env.ENABLE_NEW_BILLING;

  // Dynamic access warning
  const dynamicFlag = process.env[flagKey];

  return { newBillingEnabled, dynamicFlag };
}
