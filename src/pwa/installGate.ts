// Pure, unit-testable PWA install-gate helpers (no DOM side effects).

/** sessionStorage flag set when the player picks "Play in browser for now". */
export const INSTALL_GATE_DISMISS_KEY = 'hustle_hash_install_gate_dismissed';

// Local saves belong to the origin. Keep original installs on their own
// site, and never share a preview address, login callback or query string.
export function installLink(origin: string): string {
  return origin === 'https://hustle-and-hash.vercel.app'
    ? 'https://hustle-and-hash.vercel.app/'
    : 'https://dizzys-diner.vercel.app/';
}

export type InstallPlatform = 'ios' | 'chromium' | 'other';

export interface InstallGateInputs {
  /** Running as an installed app (display-mode: standalone / navigator.standalone). */
  standalone: boolean;
  /** `navigator.webdriver` (automated browsers / E2E). */
  webdriver: boolean;
  /** `location.search` (e.g. "?nopwa", "?forcepwa"). */
  search: string;
  /** Dismissed earlier this browser session. */
  dismissed: boolean;
}

/**
 * `?forcepwa` always wins (used by tests to exercise the gate under automation),
 * then `?nopwa` or `navigator.webdriver` skip the install nag. Standalone
 * (already installed) never shows it, and a session dismissal hides it.
 */
export function shouldShowInstallGate(inputs: InstallGateInputs): boolean {
  const params = new URLSearchParams(inputs.search);
  const force = params.has('forcepwa');
  if (!force) {
    if (params.has('nopwa') || inputs.webdriver) return false;
  }
  if (inputs.standalone) return false;
  if (inputs.dismissed) return false;
  return true;
}

/** True when the page may register the service worker (production, not bypassed automation). */
export function shouldRegisterServiceWorker(search: string, webdriver: boolean): boolean {
  const params = new URLSearchParams(search);
  if (params.has('forcepwa')) return true;
  if (params.has('nopwa')) return false;
  return !webdriver;
}

export function detectInstallPlatform(
  userAgent: string,
  maxTouchPoints = 0,
  hasPrompt = false,
): InstallPlatform {
  if (hasPrompt) return 'chromium';
  const ua = userAgent || '';
  if (/iPad|iPhone|iPod/.test(ua)) return 'ios';
  // iPadOS 13+ reports as Macintosh with touch support.
  if (/Macintosh/.test(ua) && maxTouchPoints > 1) return 'ios';
  if (/Chrome|Chromium|CriOS|Edg\//.test(ua)) return 'chromium';
  return 'other';
}

export function isStandaloneDisplay(win: Window): boolean {
  try {
    if (win.matchMedia?.('(display-mode: standalone)').matches) return true;
    if (win.matchMedia?.('(display-mode: fullscreen)').matches) return true;
  } catch {
    // matchMedia unavailable
  }
  return (win.navigator as Navigator & { standalone?: boolean }).standalone === true;
}

export function readInstallGateDismissed(storage: Pick<Storage, 'getItem'> | null): boolean {
  try {
    return storage?.getItem(INSTALL_GATE_DISMISS_KEY) === '1';
  } catch {
    return false;
  }
}

export function writeInstallGateDismissed(storage: Pick<Storage, 'setItem'> | null): void {
  try {
    storage?.setItem(INSTALL_GATE_DISMISS_KEY, '1');
  } catch {
    // storage blocked: dismissal lasts for this page view only
  }
}
