import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import {
  balance,
  blocked,
  conflict,
  covers,
  dimensions,
  door,
  freshHome,
  HOME_KEY,
  loadHome,
  PIECES,
  replacePiece,
  ROOMS,
  ROWS,
  RUG,
  THEMES,
  turnItem,
  walk,
  type Cell,
  type Home,
  type Item,
} from './room';
import {
  center,
  drawRoom,
  HEIGHT,
  icon,
  loadArt,
  makePip,
  paintShell,
  pick,
  STEP,
  TILE,
  url,
  WALL,
  stepPip,
  type Motion,
} from './painting';
import './home.css';

const TABS = ['Furniture', 'Walls', 'Floors', 'Expand'] as const;
type Tab = (typeof TABS)[number];
type Finish = 'wall' | 'floor';
const LOOKS = [0, 1, 2, 3, 6];
const same = (a: Cell, b: Cell) => a.x === b.x && a.y === b.y;
const cell = (p: Cell) => ({ x: Math.floor(p.x / TILE), y: Math.floor((p.y - WALL) / STEP) });
const at = (item: Item, p: Cell) => {
  const { w, d } = dimensions(item);
  return { ...item, x: Math.round(p.x / TILE - w / 2), y: Math.round((p.y - WALL) / STEP - d / 2) };
};
function facing(thing: Item, p: Cell) {
  const { w, d } = dimensions(thing);
  return p.x < thing.x ? 'right' : p.x >= thing.x + w ? 'left' : p.y >= thing.y + d ? 'up' : 'down';
}
const money = (n: number) => n.toLocaleString('en-US');
function selection(home: Home, kind: number): Item | undefined {
  const placed = home.items.find((i) => i.kind === kind);
  if (placed) return placed;
  const w = ROOMS[home.size].cols;
  const choices: Item[] = [];
  for (let y = 0; y < ROWS; y++)
    for (let x = 0; x < w; x++) {
      const spot = { kind, x, y, turn: 0 };
      if (!conflict(home, spot)) choices.push(spot);
    }
  // Suggest a living area and a sleeping area instead of piling new pieces in the center.
  const [x, y] = [
    [w - 6, 3],
    [w - 5, 7],
    [3, 0],
    [w - 2, 2],
    [5, 1],
    [2, 5],
    [w - 4, 2],
    [w - 6, 6],
    [w - 10, 1],
  ][kind];
  function dist(i: Item) {
    const { w: iw, d } = dimensions(i);
    let score = Math.abs(i.x - x) + Math.abs(i.y - y);
    if (kind !== RUG)
      for (const other of home.items) {
        if (other.kind === RUG) continue;
        const f = dimensions(other);
        const gapX = Math.max(i.x - other.x - f.w, other.x - i.x - iw);
        const gapY = Math.max(i.y - other.y - f.d, other.y - i.y - d);
        if (gapX < 1 && gapY < 1) score += 10;
        if (gapX < 0 && gapY < 2) score += 5;
      }
    return score;
  }
  return choices.sort((a, b) => dist(a) - dist(b))[0];
}
let resources: Promise<string[]> | undefined;
export default function Apartment({ onClose }: { onClose: () => void }) {
  const [thumbnails, setThumbnails] = useState<string[]>([]);
  const [error, setError] = useState(false);
  const [home, setHome] = useState(loadHome);
  const [undo, setUndo] = useState<Home | null>(null);
  const [tab, setTab] = useState<Tab>('Furniture');
  const [held, hold] = useState<Item | null>(null);
  const [trial, setTrial] = useState<{ field: Finish; id: number } | null>(null);
  const [reset, setReset] = useState(false);
  const [furnished, setFurnished] = useState(true);
  const [message, say] = useState('Tap a piece to grab it, or tap the floor to walk.');
  const [zoom, setZoom] = useState(false);
  const [busy, setBusy] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const motion = useRef<Motion>({ actor: makePip(), at: center({ x: 1, y: 1 }), route: [], reach: 0 });
  const afterWalk = useRef<(() => void) | null>(null);
  const press = useRef<{ id: number; start: Cell; item?: Item; moving: boolean; offset: Cell } | null>(
    null,
  );
  const ready = thumbnails.length > 0;
  const room = ROOMS[home.size],
    width = room.cols * TILE;
  const next = ROOMS[home.size + 1];
  const original = held ? home.items.find((i) => i.kind === held.kind) : undefined;
  const cost = held && !home.owned.includes(held.kind) ? PIECES[held.kind].price : 0;
  const preview = trial ? { ...home, [trial.field]: trial.id } : home;
  const shell = useMemo(
    () => (ready ? paintShell(preview) : null),
    [ready, preview.size, preview.wall, preview.floor],
  );
  const problem = held ? conflict(home, held) : '';

  useEffect(() => {
    resources ??= loadArt().then(() => PIECES.map((_, i) => icon(i)));
    void resources.then(setThumbnails).catch(() => setError(true));
    const previousTitle = document.title;
    document.title = 'Pip’s Place • Hustle & Hash';
    return () => {
      document.title = previousTitle;
    };
  }, []);
  useEffect(() => {
    const c = canvas.current?.getContext('2d');
    if (!c || !shell) return;
    let frame = 0,
      then = performance.now();
    function render(now: number) {
      const m = motion.current;
      stepPip(m, Math.min(0.05, (now - then) / 1000));
      then = now;
      if (m.route.length === 0 && afterWalk.current) {
        const arrived = afterWalk.current;
        afterWalk.current = null;
        arrived();
      }
      drawRoom(c!, shell!, home, m, held, !!problem, now / 1000);
      frame = requestAnimationFrame(render);
    }
    frame = requestAnimationFrame(render);
    return () => cancelAnimationFrame(frame);
  }, [home, held, shell, problem]);

  function go(target: Cell | Item, plan = home, finish?: (p: Cell) => void) {
    const m = motion.current,
      from = cell(m.at);
    let route = walk(plan, from, target);
    if ('kind' in target && route) {
      const d = dimensions(target);
      const front = { x: target.x + Math.floor(d.w / 2), y: target.y + d.d };
      const left = { x: target.x - 1, y: front.y - 1 },
        right = { x: target.x + d.w, y: front.y - 1 };
      const sides = [left, right].map((p) => walk(plan, from, p)).filter((r): r is Cell[] => r !== null);
      const side = sides.sort((a, b) => a.length - b.length)[0];
      // A side keeps Pip's face and the object visible. Avoid a long detour to get there.
      if (side && side.length <= route.length + 5) route = side;
      else route = walk(plan, from, front) ?? route;
    }
    if (!route) {
      say('There’s no open path. Try another side.');
      return false;
    }
    const end = route.at(-1) ?? from;
    // Recenter on this free tile before changing direction mid-stride.
    m.route = same(m.at, center(from)) ? route : [from, ...route];
    afterWalk.current = () => {
      if ('kind' in target) {
        m.actor.facing = facing(target, end);
        m.reach = 0.35;
      }
      finish?.(end);
    };
    return true;
  }
  function cancel() {
    hold(null);
    setTrial(null);
    setReset(false);
    say('Tap a piece to grab it, or tap the floor to walk.');
  }
  function commit(changed: Home, text: string, remember = true) {
    setHome(changed);
    setUndo(remember ? home : null);
    cancel();
    setBusy(false);
    say(text);
    try {
      localStorage.setItem(HOME_KEY, JSON.stringify(changed));
    } catch {
      say('This tab can’t save. The layout will last until you close it.');
    }
  }
  function restore(h: Home) {
    const m = motion.current;
    m.route = [];
    afterWalk.current = null;
    if (blocked(h, cell(m.at)) || !walk(h, cell(m.at), door)) m.at = center(door);
    setZoom(false);
    commit(h, reset ? 'Starter room restored.' : 'Last edit undone.', false);
  }
  function choose(kind: number) {
    const found = selection(home, kind);
    if (!found) {
      say('Make space by storing a piece first.');
      return;
    }
    setTrial(null);
    setTab('Furniture');
    setReset(false);
    if (home.items.some((i) => i.kind === kind) && !go(found)) return;
    hold(found);
    say('Drag or tap a spot, turn, then place.');
  }
  function place() {
    if (!held || problem || busy) return;
    const h = replacePiece(home, held);
    if (balance(h) < 0) {
      say('You need more preview coins.');
      return;
    }
    if (h.items.some((i) => !walk(h, door, i))) {
      say('Leave Pip a path to every item.');
      return;
    }
    const from = cell(motion.current.at);
    const lifted = { ...home, items: home.items.filter((i) => i.kind !== held.kind) };
    const finish = () => commit(h, PIECES[held.kind].name + ' placed. Tap it to move again.');
    if (held.kind === RUG) {
      finish();
      return;
    }
    // Route around the future footprint unless Pip must step out of it first.
    const plan = covers(held, from) ? lifted : h;
    if (
      go(held, plan, (p) => {
        if (walk(h, p, door)) finish();
        else {
          setBusy(false);
          say('Keep a clear path back to the door.');
        }
      })
    ) {
      setBusy(true);
      say('Pip is placing it…');
    }
  }
  function changeTab(t: Tab) {
    cancel();
    setTab(t);
    say(
      t === 'Expand'
        ? 'An expansion adds floor space on the right.'
        : t === 'Furniture'
          ? 'Tap a piece to grab it, or tap the floor to walk.'
          : 'Choose a finish to preview it.',
    );
  }
  function finishRoom() {
    if (!trial) return;
    const key = trial.field === 'wall' ? 'walls' : 'floors';
    const h = { ...home, [trial.field]: trial.id, [key]: [...new Set([...home[key], trial.id])] };
    if (balance(h) >= 0) commit(h, 'New finish applied. You can reuse it for free.');
  }
  function expand() {
    if (!next || balance(home) < next.price) return;
    const id = LOOKS[home.size + 1];
    commit(
      {
        ...home,
        size: home.size + 1,
        wall: furnished ? id : home.wall,
        floor: furnished ? id : home.floor,
        walls: [...new Set([...home.walls, id])],
        floors: [...new Set([...home.floors, id])],
      },
      'Welcome to your ' + next.name.toLowerCase() + '! Your furniture stayed in place.',
    );
    setZoom(false);
  }
  function point(e: PointerEvent<HTMLCanvasElement>) {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: ((e.clientX - r.left) * width) / r.width, y: ((e.clientY - r.top) * HEIGHT) / r.height };
  }
  function start(e: PointerEvent<HTMLCanvasElement>) {
    if (busy || !e.isPrimary || e.button !== 0) return;
    const p = point(e),
      hit = pick(home.items, p);
    const target = held ?? hit;
    if (zoom && !target) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    press.current = { id: e.pointerId, start: p, item: target, moving: false, offset: { x: 0, y: 0 } };
    if (target && (!held || pick([held], p))) {
      const { w, d } = dimensions(target);
      press.current.offset = {
        x: (target.x + w / 2) * TILE - p.x,
        y: WALL + (target.y + d / 2) * STEP - p.y,
      };
    }
  }
  function move(e: PointerEvent<HTMLCanvasElement>) {
    const a = press.current;
    if (!a || a.id !== e.pointerId || !a.item) return;
    const p = point(e);
    if (!a.moving && Math.hypot(p.x - a.start.x, p.y - a.start.y) < 12) return;
    if (!a.moving && !held) choose(a.item.kind);
    a.moving = true;
    hold(at(a.item, { x: p.x + a.offset.x, y: p.y + a.offset.y }));
  }
  function end(e: PointerEvent<HTMLCanvasElement>) {
    const a = press.current;
    if (!a || a.id !== e.pointerId) return;
    press.current = null;
    if (a.moving) return;
    const p = point(e);
    if (held) {
      if (!pick([held], p)) hold(at(held, p));
    } else if (a.item) choose(a.item.kind);
    else if (!blocked(home, cell(p))) go(cell(p));
  }
  useEffect(() => {
    const v = viewport.current;
    if (!v || !zoom || !held) return;
    const { w, d } = dimensions(held);
    v.scrollLeft = ((held.x + w / 2) / room.cols) * v.scrollWidth - v.clientWidth / 2;
    v.scrollTop = ((WALL + (held.y + d / 2) * STEP) / HEIGHT) * v.scrollHeight - v.clientHeight / 2;
    // Only recenter when picking up an item. Dragging must not move the viewport.
  }, [zoom, held?.kind]);
  function toggleZoom() {
    const v = viewport.current;
    setZoom(!zoom);
    if (v && !zoom && !held)
      requestAnimationFrame(() => {
        v.scrollLeft = (v.scrollWidth - v.clientWidth) / 2;
        v.scrollTop = (v.scrollHeight - v.clientHeight) / 2;
      });
  }
  const price =
    trial && !home[trial.field === 'wall' ? 'walls' : 'floors'].includes(trial.id)
      ? THEMES[trial.id].price
      : 0;

  return (
    <main className="flat" data-testid="home-preview">
      <header className="flat-header">
        <div className="flat-brand">
          <img src="/icons/icon-192.png" alt="" />
          <div>
            <h1>Pip’s Place</h1>
            <span>{room.name}</span>
          </div>
        </div>
        <div className="flat-bank" title="Only for this preview">
          <span>Test coins</span>
          <b>{money(balance(home))}</b>
        </div>
        <button type="button" data-testid="btn-close-home" onClick={onClose}>
          Back
        </button>
      </header>
      <section className="flat-stage">
        <div className={'flat-viewport' + (zoom ? ' enlarged' : '')} ref={viewport}>
          {ready ? (
            <canvas
              ref={canvas}
              width={width * 2}
              height={HEIGHT * 2}
              aria-label="Pip’s room. Tap a piece to pick it up or tap the floor to walk."
              style={{
                aspectRatio: width + '/' + HEIGHT,
                touchAction: zoom && !held ? 'pan-x pan-y' : 'none',
              }}
              onPointerDown={start}
              onPointerMove={move}
              onPointerUp={end}
              onPointerCancel={() => {
                press.current = null;
              }}
            />
          ) : (
            <p>
              {error
                ? 'Couldn’t load the room. Reopen online once to download it.'
                : 'Opening Pip’s place…'}
            </p>
          )}
        </div>
        <div className="flat-tools">
          <button onClick={toggleZoom} disabled={!ready}>
            {zoom ? 'Fit' : 'Zoom +'}
          </button>
          <button disabled={busy || !undo || !!held} onClick={() => undo && restore(undo)}>
            ↶ Undo
          </button>
        </div>
      </section>
      <section className="flat-shop" aria-label="Decorate your home">
        <div className="flat-status" role="status">
          {held ? (
            <b>
              {PIECES[held.kind].name} · {['Front', 'Right', 'Back', 'Left'][held.turn]}
            </b>
          ) : null}
          <span className={problem ? 'flat-error' : ''}>{problem || message}</span>
        </div>
        {held ? (
          <div className="flat-actions">
            <button disabled={busy} onClick={cancel}>
              Cancel
            </button>
            {original && (
              <button
                disabled={busy}
                onClick={() =>
                  commit(
                    { ...home, items: home.items.filter((i) => i.kind !== held.kind) },
                    'Stored. Choose it in Furniture to bring it back.',
                  )
                }
              >
                Store
              </button>
            )}
            <button className="gold" disabled={busy} onClick={() => hold(turnItem(held, 1))}>
              ↺ Turn
            </button>
            <button
              className="mint"
              disabled={busy || !!problem || cost > balance(home)}
              onClick={place}
            >
              {cost ? 'Buy · ' + cost : 'Place'}
            </button>
          </div>
        ) : (
          <div className="flat-tabs">
            {TABS.map((t) => (
              <button key={t} aria-pressed={tab === t} onClick={() => changeTab(t)}>
                {t}
              </button>
            ))}
          </div>
        )}
        {ready && tab === 'Furniture' && (
          <div className="flat-picks" aria-label="Furniture">
            {PIECES.map((it, i) => (
              <button
                key={it.name}
                aria-pressed={held?.kind === i}
                disabled={busy}
                onClick={() => choose(i)}
              >
                <img src={thumbnails[i]} alt="" />
                <b>{it.name}</b>
                <span>
                  {home.items.some((p) => p.kind === i)
                    ? 'In room'
                    : home.owned.includes(i)
                      ? 'Owned'
                      : it.price + ' coins'}
                </span>
              </button>
            ))}
          </div>
        )}
        {(tab === 'Walls' || tab === 'Floors') && (
          <div className="flat-picks">
            {THEMES.map((look, i) => {
              const field: Finish = tab === 'Walls' ? 'wall' : 'floor';
              const owned = (field === 'wall' ? home.walls : home.floors).includes(i);
              return (
                <button
                  key={look.art}
                  aria-pressed={preview[field] === i}
                  onClick={() => {
                    if (i === home[field]) {
                      setTrial(null);
                      say('Already in use.');
                      return;
                    }
                    setTrial({ field, id: i });
                    say('Previewing ' + look[field] + '.');
                  }}
                >
                  <span
                    className={'flat-swatch ' + field}
                    style={{ backgroundImage: 'url(' + url(look.art) + ')' }}
                  />
                  <b>{look[field]}</b>
                  <span>{home[field] === i ? 'In use' : owned ? 'Owned' : look.price + ' coins'}</span>
                </button>
              );
            })}
          </div>
        )}
        {trial && (
          <div className="flat-actions">
            <button onClick={cancel}>Cancel</button>
            <button className="mint" onClick={finishRoom} disabled={price > balance(home)}>
              {price ? 'Buy · ' + price : 'Apply'}
            </button>
          </div>
        )}
        {tab === 'Expand' && (
          <div className="flat-expand">
            <div className="flat-steps">
              {ROOMS.map((r, i) => (
                <span key={r.name} className={i <= home.size ? 'done' : ''}>
                  {r.cols}×{ROWS}
                </span>
              ))}
            </div>
            {next ? (
              <>
                <h2>{next.name}</h2>
                <p>+{(next.cols - room.cols) * ROWS} tiles · Furniture stays put</p>
                <label>
                  <input
                    type="checkbox"
                    checked={furnished}
                    onChange={(e) => setFurnished(e.target.checked)}
                  />{' '}
                  Apply the included {THEMES[LOOKS[home.size + 1]].wall} set
                </label>
                <button className="mint" disabled={balance(home) < next.price} onClick={expand}>
                  Expand · {money(next.price)} coins
                </button>
              </>
            ) : (
              <h2>Penthouse complete!</h2>
            )}
            {reset ? (
              <div className="flat-actions">
                <button onClick={() => setReset(false)}>Keep room</button>
                <button className="danger" onClick={() => restore(freshHome())}>
                  Confirm reset
                </button>
              </div>
            ) : (
              <button onClick={() => setReset(true)}>Reset preview</button>
            )}
          </div>
        )}
        <p className="flat-info">Home preview · Saved on this device · No career coins used</p>
      </section>
    </main>
  );
}
