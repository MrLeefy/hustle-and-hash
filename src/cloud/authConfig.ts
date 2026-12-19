// Runtime gates for optional Clerk cloud auth so offline PWA boots & E2E tests stay 100% resilient.

export function getClerkPublishableKey(): string {
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};
  const raw = env.VITE_CLERK_PUBLISHABLE_KEY ?? env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY ?? '';
  return typeof raw === 'string' ? raw.trim() : '';
}

export interface CloudAuthGateInput {
  publishableKey?: string;
  webdriver?: boolean;
  search?: string;
  online?: boolean;
}

/**
 * Determines whether to mount ClerkProvider in the current browser session.
 * - Requires a configured publishable key.
 * - Skipped when offline so installed PWAs boot cleanly with zero third-party script errors.
 * - Skipped under automated webdriver (unless `?forceauth` is explicitly passed) so offline/E2E
 *   gameplay specs remain completely deterministic with zero third-party network noise.
 */
export function shouldEnableCloudAuth(input?: CloudAuthGateInput): boolean {
  const pk = (input?.publishableKey ?? getClerkPublishableKey()).trim();
  if (!pk) return false;

  const search =
    input?.search ?? (typeof window !== 'undefined' ? window.location.search : '');
  const params = new URLSearchParams(search);
  if (params.has('noauth')) return false;
  if (params.has('forceauth')) return true;

  const webdriver =
    input?.webdriver ??
    (typeof navigator !== 'undefined' && navigator.webdriver === true);
  if (webdriver) return false;

  const online =
    input?.online ?? (typeof navigator !== 'undefined' ? navigator.onLine !== false : true);
  return online;
}
