import { isAndroidApp } from '../native/platform';
import type { ShiftResult } from '../types';

// Sends crashes and shift results home, so problems on phones we don't own can be found and fixed.
// Nothing here identifies a player: no account, no save, no lasting ID. Players can turn it off.

const SITE = 'https://dizzys-diner.vercel.app';
const QUEUE_KEY = 'diner_reports_v1';
const OFF_KEY = 'diner_reports_off_v1';
/** Set while the game is on screen. Still there at the next launch means the last one died. */
const OPEN_KEY = 'diner_open_v1';
const MAX_WAITING = 40;
const MAX_ERRORS = 10;
const TRAIL = 15;

export type ErrorKind = 'error' | 'promise' | 'screen' | 'closed' | 'freeze' | 'handled';
export type StatName = 'open' | 'shift' | 'leave' | 'buy' | 'video';
export interface ErrorReport { type: 'error'; kind: ErrorKind; message: string; stack: string; where: string; trail: string[]; device: string; version: string; platform: string; at: string }
export interface StatReport { type: 'stat'; name: StatName; key: string; values: Record<string, number>; version: string; platform: string; day: string }
export type Report = ErrorReport | StatReport;

const platform = isAndroidApp ? 'android' : 'web';
/** The build's own file name, which changes whenever the code does. */
const version = /index-([\w-]+)\.js/.exec(import.meta.url)?.[1] ?? 'dev';

/** Takes out anything that could be private: web address details, emails and long codes. */
export function scrub(text: string, most: number): string {
  return text.slice(0, most * 4)
    .replace(/\b(https?:\/\/[^\s?#)]+)[?#][^\s):]*/g, '$1')
    .replace(/[^\s@<>"']+@[^\s@<>"']+\.[a-z]{2,}/gi, '[email]')
    .replace(/\beyJ[\w.-]+/g, '[code]')
    .replace(/\b(?=[\w-]*\d)(?=[\w-]*[a-z])[\w-]{25,}/gi, '[code]')
    .slice(0, most);
}

/** Phone model, Android version and browser version, and nothing else from the long string browsers send. */
export function describeDevice(ua: string, width: number, height: number, memory?: number): string {
  const android = /Android ([\d.]+)(?:; ([^;)]+?))?(?: Build\/[^;)]*)?[;)]/.exec(ua);
  const system = android ? 'Android ' + android[1] + (android[2] ? ', ' + android[2] : '')
    : /iPhone|iPad/.exec(ua)?.[0] ?? /Windows|Macintosh|CrOS|Linux/.exec(ua)?.[0] ?? 'Unknown';
  const browser = /(Firefox|Chrome|Version)\/(\d+)/.exec(ua);
  return [system, browser && (browser[1] === 'Version' ? 'Safari' : browser[1]) + ' ' + browser[2], width + 'x' + height, memory && memory + ' GB']
    .filter(Boolean).join(', ').slice(0, 160);
}

let live = false;
let where = 'title';
let errors = 0;
let sending = false;
const seen = new Set<string>();
const trail: string[] = [];

const read = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key: string, value: string | null) => {
  try { if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value); } catch { /* Full or blocked. The game matters more. */ }
};

export const reportsOn = () => read(OFF_KEY) !== '1';
export function setReports(on: boolean): void {
  write(OFF_KEY, on ? null : '1');
  if (!on) { write(QUEUE_KEY, null); write(OPEN_KEY, null); }
}

function waiting(): Report[] {
  try {
    const list = JSON.parse(read(QUEUE_KEY) ?? '[]');
    return Array.isArray(list) ? list : [];
  } catch { return []; }
}

function keep(list: Report[]): void {
  // Errors matter most, so when a phone has been offline for long the oldest numbers go first.
  while (list.length > MAX_WAITING) list.splice(Math.max(0, list.findIndex(r => r.type === 'stat')), 1);
  write(QUEUE_KEY, list.length ? JSON.stringify(list) : null);
}
const add = (report: Report) => keep([...waiting(), report]);

/** Sends what is waiting. An error stays on the phone until the server has it. Numbers leave first and
 * come back if that fails, so a game closed in the middle of sending can't count a shift twice. */
export async function sendReports(): Promise<void> {
  if (!live || sending || !reportsOn() || navigator.onLine === false) return;
  const list = waiting();
  if (!list.length) return;
  sending = true;
  const numbers = list.filter(r => r.type === 'stat');
  let sent = false;
  keep(list.filter(r => r.type === 'error'));
  try {
    // Plain text needs no extra permission request from inside the Android app.
    const response = await fetch((isAndroidApp ? SITE : '') + '/api/report', {
      method: 'POST', body: JSON.stringify({ reports: list }), keepalive: true, credentials: 'omit', headers: { 'Content-Type': 'text/plain' },
    });
    // A batch the server can't read will never be readable. Busy or broken servers get another try.
    sent = response.ok || response.status === 400 || response.status === 413;
  } catch { /* Offline. It goes next time. */ } finally {
    const left = waiting();
    if (reportsOn()) keep(sent ? left.slice(list.length - numbers.length) : [...numbers, ...left]);
    sending = false;
  }
}

/** A step worth knowing about if something breaks soon after. */
export function note(step: string): void {
  trail.push(step.slice(0, 60));
  if (trail.length > TRAIL) trail.shift();
}

export function setWhere(place: string): void {
  if (place === where) return;
  where = place;
  note('at ' + place);
  if (live && read(OPEN_KEY)) write(OPEN_KEY, where);
}

export function reportError(kind: ErrorKind, error: unknown, place = where): void {
  if (!live || !reportsOn() || errors >= MAX_ERRORS) return;
  const e = error instanceof Error ? error : null;
  const message = scrub(e ? e.name + ': ' + e.message : String(error), 300);
  // The same fault can fire sixty times a second. Once per launch says enough.
  if (seen.has(kind + message)) return;
  seen.add(kind + message);
  errors++;
  add({
    type: 'error', kind, message, stack: scrub(e?.stack ?? '', 1500), where: place.slice(0, 60), trail: [...trail],
    device: describeDevice(navigator.userAgent, window.innerWidth, window.innerHeight, (navigator as { deviceMemory?: number }).deviceMemory),
    version, platform, at: new Date().toISOString(),
  });
  void sendReports();
}

export function count(name: StatName, key: string, values: Record<string, number> = {}): void {
  if (!live || !reportsOn()) return;
  add({ type: 'stat', name, key, values, version, platform, day: new Date().toISOString().slice(0, 10) });
}

let frames = 0, frameMs = 0, lastFrame = 0, watching = 0;
function eachFrame(now: number): void {
  // A long gap is a phone put away, not a slow phone.
  if (now - lastFrame < 1000) { frames++; frameMs += now - lastFrame; }
  lastFrame = now;
  watching = requestAnimationFrame(eachFrame);
}

export function shiftStarted(levelId: string): void {
  note('start ' + levelId);
  cancelAnimationFrame(watching);
  frames = frameMs = 0;
  lastFrame = performance.now();
  if (live && reportsOn()) watching = requestAnimationFrame(eachFrame);
}

const fps = (): Record<string, number> => {
  cancelAnimationFrame(watching);
  return frameMs > 1000 ? { fps: Math.round(1000 * frames / frameMs), timed: 1 } : {};
};

export function shiftEnded(result: ShiftResult): void {
  note((result.won ? 'won ' : 'lost ') + result.levelId);
  count('shift', result.levelId, {
    won: +result.won, stars: result.starsEarned, score: Math.round(result.score), seconds: Math.round(result.elapsedSec), walkouts: result.walkouts,
    ...(result.failReason && { ['lost_' + result.failReason]: 1 }), ...fps(),
  });
  void sendReports();
}

export function shiftLeft(levelId: string): void {
  note('left ' + levelId);
  count('leave', levelId, fps());
}

/** Never on a developer's computer or in a test, unless the address asks for it. */
function allowed(): boolean {
  if (new URLSearchParams(location.search).has('reports')) return true;
  return import.meta.env.PROD && !navigator.webdriver && (isAndroidApp || location.origin === SITE);
}

export function startReports(): void {
  if (live || !allowed()) return;
  live = true;
  window.addEventListener('error', event => {
    // Pictures that fail to load arrive here with no error, and scripts from other sites say only this.
    if (event.message && event.message !== 'Script error.') reportError('error', event.error ?? event.message);
  });
  window.addEventListener('unhandledrejection', event => reportError('promise', event.reason));
  window.addEventListener('online', () => void sendReports());

  const died = read(OPEN_KEY);
  if (died) reportError('closed', 'The game closed by itself', died);
  const showing = () => {
    write(OPEN_KEY, document.hidden || !reportsOn() ? null : where);
    if (document.hidden) void sendReports();
  };
  showing();
  document.addEventListener('visibilitychange', showing);
  window.addEventListener('pagehide', () => { write(OPEN_KEY, null); void sendReports(); });
  window.addEventListener('pageshow', showing);

  try {
    new PerformanceObserver(list => {
      const worst = Math.max(...list.getEntries().map(entry => entry.duration));
      if (worst >= 3000) reportError('freeze', 'The game froze for over 3 seconds');
    }).observe({ type: 'longtask' });
  } catch { /* Not every browser can tell. */ }

  count('open', platform);
  void sendReports();
}
