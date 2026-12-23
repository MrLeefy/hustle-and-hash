import type { SaveData, StyleId } from '../types';
import { ownsStyle, SET_STYLES, styleItem, wearSet, type StyleItem } from './styles';

// Bought once and kept. Both only add coins after a shift has been scored, so
// the score, stars and goals are the same with or without them. The engine
// never hears about any of this.
export const TIPS_2X = 'tips_2x';
export const VIP_PACK = 'vip_pack';
/** The outfit alone, for someone who already has 2x tips. */
export const VIP_OUTFIT = 'vip_outfit';
export const TIP_PRODUCTS: readonly string[] = [TIPS_2X, VIP_PACK, VIP_OUTFIT];

export const ownsSet = (save: Pick<SaveData, 'styles'>) => SET_STYLES.every(item => ownsStyle(save, item.id));

/** What the store may offer. Nobody is ever asked to pay for 2x tips or the outfit twice. */
export function tipOffers(save: Pick<SaveData, 'styles' | 'tips2x'>): readonly string[] {
  const set = ownsSet(save);
  return save.tips2x ? set ? [] : [VIP_OUTFIT] : set ? [TIPS_2X] : [VIP_PACK, TIPS_2X];
}

/** Applies one of these products. Repeating it changes nothing. */
export function grantTips(save: SaveData, id: string, now: () => string): SaveData {
  let next = save;
  if (id !== VIP_OUTFIT && !next.tips2x) next = { ...next, tips2x: true, updatedAtIso: now() };
  // Each piece only pays while it is worn, so a new set goes straight on.
  if (id !== TIPS_2X && !ownsSet(next)) next = wearSet(next, now);
  return next;
}

/** The worn pieces that add coins. Read once, when a shift starts. */
export const tipLooks = (save: Pick<SaveData, 'styles'>): StyleId[] =>
  SET_STYLES.filter(item => save.styles?.worn[item.slot] === item.id && ownsStyle(save, item.id)).map(item => item.id);

/** For a stored shift, which anything could have been written into. */
export const cleanTipLooks = (raw: unknown): StyleId[] =>
  Array.isArray(raw) ? SET_STYLES.filter(item => raw.includes(item.id)).map(item => item.id) : [];

export const tipPct = (looks: readonly StyleId[]) => looks.reduce((sum, id) => sum + (styleItem(id)?.tipPct ?? 0), 0);

export interface TipLine { look?: StyleItem; name: string; coins: number }
export interface Payout { base: number; lines: readonly TipLine[]; total: number; double: boolean }

/**
 * Every bonus counts from the shift's own coins, never from another bonus.
 * Each line rounds up to a whole coin, and the total is exactly their sum.
 */
export function shiftPayout(base: number, double: boolean, looks: readonly StyleId[]): Payout {
  const lines: TipLine[] = [];
  if (base > 0) {
    if (double) lines.push({ name: '2x Tips', coins: base });
    for (const id of cleanTipLooks(looks)) {
      const look = styleItem(id)!;
      lines.push({ look, name: look.name, coins: Math.ceil(base * look.tipPct! / 100) });
    }
  }
  return { base, lines, total: lines.reduce((sum, line) => sum + line.coins, base), double };
}
