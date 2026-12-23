import { useCallback, useEffect, useState } from 'react';
import { useCloudSync } from '../../cloud/CloudSyncContext';
import { getLevelById, VENUES } from '../../data';

interface Fault { id: string; kind: string; message: string; stack: string; place: string; trail: string[]; device: string; version: string; platform: string; times: number; first_seen: string; last_seen: string }
interface Stat { name: string; key: string; platform: string; times: number; totals: Record<string, number> }
interface Reports { days: number; errors: Fault[]; stats: Stat[] }

const KIND: Record<string, string> = {
  error: 'Error', promise: 'Error in the background', screen: 'Screen failed to draw', closed: 'Game closed by itself', freeze: 'Froze', handled: 'Store or video problem',
};
const percent = (part = 0, all = 0) => (all ? Math.round(100 * part / all) + '%' : '–');
const when = (iso: string) => new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

/** Adds up the same thing across phones and the web. */
export function addUp(stats: readonly Stat[], name: string): (Omit<Stat, 'platform' | 'name'>)[] {
  const rows = new Map<string, Omit<Stat, 'platform' | 'name'>>();
  for (const s of stats) {
    if (s.name !== name) continue;
    const row = rows.get(s.key) ?? { key: s.key, times: 0, totals: {} };
    row.times += s.times;
    for (const [field, n] of Object.entries(s.totals)) row.totals[field] = (row.totals[field] ?? 0) + Number(n);
    rows.set(s.key, row);
  }
  return [...rows.values()].sort((a, b) => b.times - a.times);
}

function shiftName(id: string): string {
  const level = getLevelById(id);
  if (!level) return id.replace(/_/g, ' ');
  const mode = id.startsWith('extreme_') ? 'Hard, ' : id.startsWith('mastery_') ? 'Mastery, ' : '';
  return mode + VENUES[level.venueId].name + ' ' + level.shiftNumber;
}

export default function HomeBase({ onClose }: { onClose: () => void }) {
  const { isSignedIn, authLoaded, signInWithGoogle } = useCloudSync();
  const [days, setDays] = useState(7);
  const [reports, setReports] = useState<Reports | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    setProblem(null);
    try {
      const clerk = (window as { Clerk?: { session?: { getToken(): Promise<string | null> } } }).Clerk;
      const response = await fetch('/api/report?days=' + days, { headers: { Authorization: 'Bearer ' + (await clerk?.session?.getToken() ?? '') } });
      const body = await response.json();
      if (response.ok) setReports(body);
      else setProblem(body.you ? 'This account can’t see reports. To make it the owner, set OWNER_USER_ID in Vercel to ' + body.you : body.error);
    } catch { setProblem('Could not reach the server.'); }
  }, [days]);
  useEffect(() => { if (isSignedIn) void load(); }, [isSignedIn, load]);

  const shifts = addUp(reports?.stats ?? [], 'shift'), left = new Map(addUp(reports?.stats ?? [], 'leave').map(row => [row.key, row.times]));
  const all = shifts.reduce((sum, { times, totals }) => ({
    played: sum.played + times, won: sum.won + (totals.won ?? 0), fps: sum.fps + (totals.fps ?? 0), timed: sum.timed + (totals.timed ?? 0),
  }), { played: 0, won: 0, fps: 0, timed: 0 });
  const opens = addUp(reports?.stats ?? [], 'open');
  const money = [...addUp(reports?.stats ?? [], 'buy'), ...addUp(reports?.stats ?? [], 'video')];

  return (
    <main className="home-base" data-testid="home-base">
      <header>
        <h1>Home base</h1>
        <label>Last <select value={days} onChange={event => setDays(Number(event.target.value))}>
          {[1, 7, 30, 90].map(n => <option key={n} value={n}>{n === 1 ? '1 day' : n + ' days'}</option>)}
        </select></label>
        <button type="button" onClick={() => void load()} disabled={!isSignedIn}>Refresh</button>
        <button type="button" onClick={onClose}>Close</button>
      </header>
      {authLoaded && !isSignedIn && <p>Only the owner can see this. <button type="button" onClick={signInWithGoogle}>Sign in with Google</button></p>}
      {problem && <p role="alert">{problem}</p>}
      {reports && (
        <>
          <dl>
            <div><dt>Times opened</dt><dd>{opens.reduce((sum, row) => sum + row.times, 0).toLocaleString()}</dd><small>{opens.map(row => row.times.toLocaleString() + ' ' + row.key).join(', ')}</small></div>
            <div><dt>Shifts finished</dt><dd>{all.played.toLocaleString()}</dd></div>
            <div><dt>Shifts won</dt><dd>{percent(all.won, all.played)}</dd></div>
            <div><dt>Frames a second</dt><dd>{all.timed ? Math.round(all.fps / all.timed) : '–'}</dd><small>60 is perfect</small></div>
          </dl>

          <h2>Problems on players’ devices</h2>
          {reports.errors.length > 0 && <button type="button" onClick={() => {
            void navigator.clipboard.writeText(JSON.stringify(reports.errors, null, 1)).then(() => setCopied(true), () => {});
          }}>{copied ? 'Copied' : 'Copy all for a developer'}</button>}
          {!reports.errors.length && <p>None. Nice.</p>}
          {reports.errors.map(e => (
            <details key={e.id}>
              <summary><strong>{e.times}×</strong> {KIND[e.kind] ?? e.kind}: {e.message}<small>{e.place} · last {when(e.last_seen)}</small></summary>
              <p>{e.device}<br />{e.platform} version {e.version}, first seen {when(e.first_seen)}</p>
              <p>Just before: {e.trail.join(' → ') || 'nothing noted'}</p>
              {e.stack && <pre>{e.stack}</pre>}
            </details>
          ))}

          <h2>Shifts</h2>
          <div className="home-base-table"><table>
            <thead><tr><th>Shift</th><th>Finished</th><th>Won</th><th>Average stars</th><th>Left early</th><th>Walkouts each</th><th>Frames a second</th></tr></thead>
            <tbody>{shifts.map(({ key, times, totals: t }) => (
              <tr key={key}><th scope="row">{shiftName(key)}</th><td>{times}</td><td>{percent(t.won, times)}</td><td>{((t.stars ?? 0) / times).toFixed(1)}</td>
                <td>{left.get(key) ?? 0}</td><td>{((t.walkouts ?? 0) / times).toFixed(1)}</td><td>{t.timed ? Math.round(t.fps / t.timed) : '–'}</td></tr>
            ))}</tbody>
          </table></div>

          <h2>Store and videos</h2>
          {money.length ? <ul>{money.map(row => <li key={row.key}>{row.key.replace(':', ': ').replace(/_/g, ' ')} <strong>{row.times}</strong></li>)}</ul> : <p>Nothing yet. These come from the Android app.</p>}
        </>
      )}
    </main>
  );
}
