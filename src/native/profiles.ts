import { isAndroidApp } from './platform';

const OWNER = 'diner_android_first_owner';
const PROFILE = 'diner_android_profile';

function readProfile() {
  if (!isAndroidApp) return '';
  try { return localStorage.getItem(PROFILE) ?? ''; } catch { return ''; }
}

// A running game must never change its storage keys under an open shift.
export const profileSuffix = readProfile();

/** After an account is deleted, nothing on the phone still names it. */
export function forgetProfile() {
  localStorage.removeItem(OWNER);
  localStorage.removeItem(PROFILE);
}

// The first signed-in player inherits this installation's pre-login career.
// After that, guests and other accounts each have their own career and shift.
export function selectProfile(id: string | null): boolean {
  const first = localStorage.getItem(OWNER);
  if (!first && !id) return false;
  if (!first && id) localStorage.setItem(OWNER, id);
  const next = id === (first ?? id) ? '' : ':' + (id ?? 'guest');
  localStorage.setItem(PROFILE, next);
  return next !== profileSuffix;
}
