'use client';

export function CheckoutButton() {
  // Safe: publishable key is explicitly allowlisted
  const publishableKey = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;
  const appUrl = process.env.NEXT_PUBLIC_APP_URL;

  // BAD 1: Secret exposed via NEXT_PUBLIC_ prefix
  const leakedSecret = process.env.NEXT_PUBLIC_STRIPE_SECRET_KEY;

  // BAD 2: Server-only env var accessed inside a "use client" module
  const adminToken = process.env.INTERNAL_ADMIN_TOKEN;

  return { publishableKey, appUrl, leakedSecret, adminToken };
}
