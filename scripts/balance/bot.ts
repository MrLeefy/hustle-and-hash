import { createInitialState, dispatchAction, stepSimulation, consumeEvents } from '../../src/engine';
import { evaluateSeatingPreview, fireLow, pianoReady } from '../../src/engine';
import { CUSTOMER_ARCHETYPES, seatsRequired, DEFAULT_VENUE_UPGRADES, DEFAULT_VENUE_DECOR, getLevelById, getEndlessById } from '../../src/data';
import type { GameState, GameAction } from '../../src/types';

// A simulated player. It sees what a person would, a moment late, taps at a human pace and sometimes misses.
export interface Skill { name: string; tap: number; notice: number; miss: number; color: number; queue: number; soothe: number; chain: boolean }
// tap = seconds between deliberate taps, notice = delay before acting on a new need,
// miss = chance a tap is wasted, color = chance of picking the matching booth, queue = taps planned ahead
export const SKILLS: Record<string, Skill> = {
  weak:    { name: 'weak',    tap: 1.8, notice: 2.5, miss: .15, color: .3, queue: 1, soothe: 0,  chain: false },
  average: { name: 'average', tap: 1.0, notice: 1.2, miss: .07, color: .7, queue: 2, soothe: .5, chain: false },
  strong:  { name: 'strong',  tap: .45, notice: .4,  miss: .01, color: 1,  queue: 4, soothe: 1,  chain: true },
  expert:  { name: 'expert',  tap: .45, notice: .4,  miss: .01, color: 1,  queue: 4, soothe: 1,  chain: true },
};
export interface Opts { losses?: number; upgrades?: any; hat?: any; pairedHat?: any; wardrobe?: any; boosts?: any[]; seed?: number; maxSec?: number; unlockedVenues?: any[] }
export interface Out { won: boolean; stars: number; score: number; reason: string | null; walk: number; served: number; sec: number; coins: number; falls: number; colorPts: number; chainPts: number; penalties: number; tips: number; idle: number; dead: number; waitPeak: number; taps: number; stuck: boolean; rejects: Record<string, number>; lastCallSec: number; events: Record<string, number>; mood: number; state: GameState }

export function play(levelId: string, sk: Skill, o: Opts = {}): Out {
  const cfg = (getLevelById(levelId) ?? getEndlessById(levelId))!;
  let r = ((o.seed ?? 1) * 2654435761) >>> 0;
  const rnd = () => { r = (r + 0x6D2B79F5) >>> 0; let t = r; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  let s = createInitialState({ levelId, seed: o.seed ?? 1, losses: o.losses, upgrades: o.upgrades ?? { ...DEFAULT_VENUE_UPGRADES }, decor: { ...DEFAULT_VENUE_DECOR[cfg.venueId] }, activeBoosts: o.boosts ?? [], equippedHat: o.hat ?? 'none', pairedHat: o.pairedHat, wardrobe: o.wardrobe, unlockedVenues: o.unlockedVenues } as any);
  const seen = new Map<string, number>(), mood = new Map<string, number>();
  let next = 0, idle = 0, dead = 0, waitPeak = 0, taps = 0, falls = 0, prevSlip = false, lastCallAt = 0, wall = 0;
  const rejects: Record<string, number> = {}, events: Record<string, number> = {};
  const colorPick = new Map<string, boolean>(); const DT = .1; const maxSec = o.maxSec ?? 600;
  while ((s.status === 'active' || s.status === 'last_call') && wall < maxSec) {
    s = stepSimulation(s, DT); wall += DT; for (const p of s.parties) mood.set(p.id, p.state === 'PAID_LEAVING' ? mood.get(p.id) ?? p.hearts : p.state.startsWith('WALKOUT') ? 0 : p.hearts);
    const c = consumeEvents(s); s = c.state;
    for (const e of c.events as any[]) { events[e.type] = (events[e.type] ?? 0) + 1; if (e.type === 'ACTION_REJECTED') rejects[e.reason] = (rejects[e.reason] ?? 0) + 1; }
    const w = s.waitress; const slip = !!w.slipRemaining; if (slip && !prevSlip) falls++; prevSlip = slip;
    if (s.status === 'last_call' && !lastCallAt) lastCallAt = s.elapsedSec;
    waitPeak = Math.max(waitPeak, s.waitingQueueIds.length);
    if (!w.currentTask && !w.queue.length && !w.escortId && !w.taskTimer) idle += DT;
    // needs[]: every thing a player could usefully do now
    const needs = list(s, sk, colorPick, rnd);
    if (!needs.length && !w.currentTask && !w.queue.length && !w.escortId) dead += DT;
    const keys = new Set(needs.map(n => n.key));
    for (const k of [...seen.keys()]) if (!keys.has(k)) seen.delete(k);
    for (const n of needs) if (!seen.has(n.key)) seen.set(n.key, wall);
    if (wall < next) continue;
    const pending = (w.currentTask ? 1 : 0) + w.queue.length + (w.escortId ? 1 : 0);
    const ready = needs.filter(n => wall - seen.get(n.key)! >= sk.notice && (n.instant || pending < sk.queue));
    if (!ready.length) continue;
    ready.sort((a, b) => b.pri - a.pri);
    next = wall + sk.tap * (.7 + rnd() * .6); taps++;
    if (rnd() < sk.miss) continue;
    for (const a of ready[0].acts) s = dispatchAction(s, a);
  }
  const b = s.breakdown;
  return { won: s.result?.won ?? false, stars: s.result?.starsEarned ?? 0, score: s.score, reason: s.result ? s.result.failReason : 'TIMEOUT', walk: s.walkouts, served: s.partiesServed, sec: s.elapsedSec, coins: s.result?.totalCoinsEarned ?? 0, falls, colorPts: b.colorBonusPoints, chainPts: b.actionChainBonusPoints, penalties: b.walkoutPenalties, tips: b.checkAndTipPoints, idle, dead, waitPeak, taps, stuck: !s.result, rejects, lastCallSec: lastCallAt ? s.elapsedSec - lastCallAt : 0, events, mood: avg([...mood.values()]), state: s };
}

interface Need { key: string; pri: number; acts: GameAction[]; instant?: boolean }
function list(s: GameState, sk: Skill, pick: Map<string, boolean>, rnd: () => number): Need[] {
  const out: Need[] = []; const w = s.waitress; const tasks = [w.currentTask, ...w.queue].filter(Boolean) as any[];
  const busy = (id: string) => tasks.some(t => t.targetId === id);
  const doing = (a: string) => tasks.some(t => t.actionType === a);
  const free = w.maxHands - w.hands.length - tasks.filter(t => ['PICK_UP_COFFEE', 'PICK_UP_SNACK', 'PICK_UP_MENU', 'PICK_UP_COOKED_DISH'].includes(t.actionType)).length;
  const P = new Map(s.parties.map(p => [p.id, p])); const danger = (h: number) => (3 - h) * 6;
  const last = s.actionChain.lastAction; const ch = (a: string) => sk.chain && last === a ? 6 : 0;
  // instant taps
  for (const p of s.parties) if (p.state === 'JINX_ESCAPING') out.push({ key: 'jinx' + p.id, pri: 100, instant: true, acts: [{ type: 'TAP_JINX_ESCAPING', partyId: p.id } as any] });
  for (const p of s.hazards.paparazzi) out.push({ key: 'pap' + p.id, pri: 98, instant: true, acts: [{ type: 'TAP_PAPARAZZI', paparazziId: p.id } as any] });
  for (const a of s.hazards.bossAttacks) out.push({ key: 'boss' + a.id, pri: 99, instant: true, acts: [{ type: 'TAP_BOSS_ATTACK', attackId: a.id } as any] });
  for (const k of s.hazards.rocketWarnings) if (k.shieldedBy === 'none' && !busy(k.id)) out.push({ key: 'rock' + k.id, pri: 90, acts: [{ type: 'TAP_ROCKET_WARNING', rocketId: k.id } as any] });
  for (const m of s.hazards.spills) { const h = s.stations.helper; if (!busy(m.id) && w.moppingSpillId !== m.id && !(h && (h as any).targetHazardId === m.id)) out.push({ key: 'spill' + m.id, pri: 26 + Math.min(20, m.ageSec), acts: [{ type: 'TAP_SPILL', spillId: m.id } as any] }); }
  // seating
  for (const id of s.waitingQueueIds) {
    const p = P.get(id)!; const blue = p.state === 'WAITING_BLUE_HEARTS';
    if (blue) {
      if (w.hands.some(h => h.kind === 'MENU') && !busy(p.id)) out.push({ key: 'menu' + id, pri: 60, acts: [{ type: 'TAP_WAITING_PARTY', partyId: id } as any] });
      else if (free > 0 && !w.hands.some(h => h.kind === 'MENU') && !doing('PICK_UP_MENU') && s.stations.podium.readyMenus > 0) out.push({ key: 'getmenu' + id, pri: 55, acts: [{ type: 'TAP_PODIUM' } as any] });
      continue;
    }
    if (p.state !== 'WAITING_IN_LINE') continue;
    const opts = s.tables.map(t => ({ t, v: evaluateSeatingPreview(s, id, t.id) })).filter(x => x.v.canSeat)
      .filter(x => sk.name === 'weak' || !CUSTOMER_ARCHETYPES[p.archetype].dislikedTableSizes?.includes(x.t.capacity));
    if (!opts.length) continue;
    // A player who is asked for matches looks for them.
    if (!pick.has(id)) pick.set(id, rnd() < (s.objective.type === 'color_matches' ? 1 - (1 - sk.color) / 2 : sk.color));
    const useColor = pick.get(id)!;
    opts.sort((a, b) => (useColor ? (b.v.colorBonus ?? 0) - (a.v.colorBonus ?? 0) : 0) || (sk.name === 'weak' ? 0 : a.t.capacity - b.t.capacity) || a.t.tableNumber - b.t.tableNumber);
    if (sk.name === 'expert') {
      // Hold the party for a matching booth while it still has patience; otherwise spoil the least valuable booth.
      const color = p.seatColors[0]; const need = seatsRequired(p);
      if (!(opts[0].v.colorBonus) && p.hearts > 1.7 && s.waitingQueueIds.length < 4 && s.tables.some(t => t.capacity >= need && t.tableColors[0] === color)) continue;
      opts.sort((a, b) => (b.v.colorBonus ?? 0) - (a.v.colorBonus ?? 0) || (a.t.tableColors[0] ? 1 : 0) - (b.t.tableColors[0] ? 1 : 0) || a.t.colorStreak - b.t.colorStreak || a.t.capacity - b.t.capacity);
    }
    let target = opts[0];
    if (sk.name === 'weak' && !useColor) target = opts[Math.floor((Number(id.replace(/\D/g, '')) * 7) % opts.length)];
    out.push({ key: 'seat' + id, pri: 50 + danger(p.hearts), acts: [{ type: 'SEAT_PARTY', partyId: id, tableId: target.t.id } as any], instant: true });
  }
  // held items
  const tickets = w.hands.filter(h => h.kind === 'ORDER_TICKET').length;
  if (tickets && !doing('DROP_ORDER_WHEEL')) out.push({ key: 'wheel', pri: sk.chain && free > 0 && s.parties.some(p => p.state === 'READY_TO_ORDER' && !busy(p.assignedTableId!)) ? 40 : 70, acts: [{ type: 'TAP_ORDER_WHEEL' } as any] });
  for (const h of w.hands as any[]) if (h.kind === 'COOKED_DISH' && !busy(h.tableId)) out.push({ key: 'serve' + h.tableId, pri: 80, acts: [{ type: 'TAP_TABLE', tableId: h.tableId } as any] });
  const dirtyHeld = w.hands.some(h => h.kind === 'DIRTY_DISHES');
  if (dirtyHeld && !doing('DROP_DISH_BIN')) out.push({ key: 'bin', pri: free > 0 ? 45 : 72, acts: [{ type: 'TAP_DISH_BIN' } as any] });
  const cup = w.hands.some(h => h.kind === 'COFFEE_CUP'), snack = w.hands.some(h => h.kind === 'SNACK_PLATE');
  let cupUsed = false, snackUsed = false;
  for (const t of s.tables) {
    const p = t.occupiedByPartyId ? P.get(t.occupiedByPartyId) : undefined; const a = p && CUSTOMER_ARCHETYPES[p.archetype];
    const tap = [{ type: 'TAP_TABLE', tableId: t.id, doubleTap: false } as any];
    if (!p) { if (t.cleanState === 'dirty' && !t.wreckedTimer && !busy(t.id) && free > 0) out.push({ key: 'bus' + t.id, pri: 42 + s.waitingQueueIds.length * 5 + ch('CLEAR_DISHES'), acts: tap }); continue; }
    if (busy(t.id)) continue;
    if (p.state === 'READY_FOR_CHECK') out.push({ key: 'check' + t.id, pri: 62 + danger(p.hearts) + ch('PICK_UP_CHECK'), acts: tap });
    else if (p.state === 'READY_TO_ORDER' && a!.coffeeOnly) {
      if (cup) { cupUsed = true; out.push({ key: 'fizz' + t.id, pri: 75, acts: tap }); }
      else if (free > 0 && s.stations.coffee.readyCups > 0 && !doing('PICK_UP_COFFEE')) out.push({ key: 'cof' + t.id, pri: 58 + danger(p.hearts), acts: [{ type: 'TAP_COFFEE_STATION' } as any] });
    } else if (p.state === 'READY_TO_ORDER' && free > 0) out.push({ key: 'order' + t.id, pri: 56 + danger(p.hearts) + ch('TAKE_ORDER'), acts: tap });
    if (t.snackRequestedDishId) { const want = s.objective.type === 'serve_snacks' && !s.objective.completed ? 14 : 0; if (snack) { snackUsed = true; out.push({ key: 'sn' + t.id, pri: 66 + want, acts: tap }); } else if (free > 0 && s.stations.snack.readySnacks > 0 && !doing('PICK_UP_SNACK')) out.push({ key: 'gsn' + t.id, pri: 48 + want, acts: [{ type: 'TAP_SNACK_STATION' } as any] }); }
    // emergency / objective coffee
    const wantCup = !a!.coffeeOnly && ['READY_TO_ORDER', 'WAITING_FOR_FOOD', 'READY_FOR_CHECK'].includes(p.state) && (p.hearts < 1.3 || (p.isVip && p.hearts < 2.3));
    if (wantCup && sk.soothe > 0) { if (cup && !cupUsed) { cupUsed = true; out.push({ key: 'so' + t.id, pri: 74, acts: tap }); } else if (!cup && free > 0 && s.stations.coffee.readyCups > 0 && !doing('PICK_UP_COFFEE')) out.push({ key: 'gso' + t.id, pri: 52 * sk.soothe + 5, acts: [{ type: 'TAP_COFFEE_STATION' } as any] }); }
  }
  // goal: extra coffees
  if (s.objective.type === 'serve_coffees' && !s.objective.completed) {
    const seat = s.parties.find(p => ['READY_TO_ORDER', 'WAITING_FOR_FOOD', 'EATING', 'READING_MENU', 'READY_FOR_CHECK'].includes(p.state) && !CUSTOMER_ARCHETYPES[p.archetype].coffeeOnly && !busy(p.assignedTableId!) && p.state === 'WAITING_FOR_FOOD');
    if (cup && !cupUsed && seat) { cupUsed = true; out.push({ key: 'gc' + seat.id, pri: 47, acts: [{ type: 'TAP_TABLE', tableId: seat.assignedTableId! } as any] }); }
    else if (!cup && seat && free > 1 && s.stations.coffee.readyCups > 0 && !doing('PICK_UP_COFFEE')) out.push({ key: 'ggc', pri: 38, acts: [{ type: 'TAP_COFFEE_STATION' } as any] });
  }
  if (((cup && !cupUsed) || (snack && !snackUsed)) && !doing('DROP_DISH_BIN')) out.push({ key: 'junk', pri: free > 0 ? 10 : 65, acts: [{ type: 'TAP_DISH_BIN' } as any] });
  for (const slot of s.kitchen.passSlots) if (slot.dishId && slot.tableId && free > 0 && !tasks.some(t => t.actionType === 'PICK_UP_COOKED_DISH' && t.slotIndex === slot.slotIndex) && !busy(slot.tableId)) out.push({ key: 'pass' + slot.slotIndex + slot.partyId, pri: 64 + ch('DELIVER_FOOD'), acts: [{ type: 'TAP_PASS_SLOT', slotIndex: slot.slotIndex } as any] });
  if (sk.soothe > 0 && s.stations.jukebox.unlocked && s.stations.jukebox.cooldownTimer <= 0 && !doing('ACTIVATE_JUKEBOX')) {
    const line = s.parties.filter(p => p.state === 'WAITING_IN_LINE'); if (line.some(p => p.hearts < 1.4) && !line.some(p => p.archetype === 'marlowe')) out.push({ key: 'juke', pri: 57, acts: [{ type: 'TAP_JUKEBOX' } as any] });
  }
  // The room's own feature: play the piano when somebody is getting impatient, keep the fire lit.
  if (sk.soothe > 0 && pianoReady(s) && s.parties.filter(p => p.hearts < 2).length > 1) out.push({ key: 'piano', pri: 59, acts: [{ type: 'TAP_ROOM_FEATURE' }] });
  if (sk.soothe > 0 && fireLow(s) && !tasks.some(t => t.actionType === 'STOKE_FIRE')) out.push({ key: 'fire', pri: 41, acts: [{ type: 'TAP_ROOM_FEATURE' }] });
  return out;
}
const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / (a.length || 1);
