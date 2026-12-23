import type { DailyGift, SaveData } from '../types';

/** Seven gifts, then it starts over. A missed day never costs a player their place. */
export const DAILY_GIFTS = [50, 60, 75, 90, 110, 130, 200] as const;

export function localDay(date = new Date()): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return date.getFullYear() + '-' + two(date.getMonth() + 1) + '-' + two(date.getDate());
}

export function cleanDaily(raw: unknown): DailyGift | undefined {
  const { day, count } = (raw ?? {}) as Partial<DailyGift>;
  if (typeof day !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(day)) return;
  if (!Number.isSafeInteger(count) || count! < 1 || count! > 100000) return;
  return { day, count: count! };
}

export function mergeDaily(a: DailyGift | undefined, b: DailyGift | undefined): DailyGift | undefined {
  if (!a || !b) return a ?? b;
  if (a.count !== b.count) return a.count > b.count ? a : b;
  return a.day >= b.day ? a : b;
}

export function dailyGift(save: Pick<SaveData, 'daily'>, today: string) {
  const count = save.daily?.count ?? 0;
  const ready = save.daily?.day !== today;
  // After collecting, keep today's square highlighted until tomorrow.
  const step = (ready ? count : count - 1) % DAILY_GIFTS.length;
  return { ready, step, coins: DAILY_GIFTS[step] };
}

export function collectDaily(save: SaveData, today: string, now: () => string): SaveData {
  const gift = dailyGift(save, today);
  if (!gift.ready) return save;
  return addCoins({ ...save, daily: { day: today, count: (save.daily?.count ?? 0) + 1 } }, gift.coins, now);
}

export function addCoins(save: SaveData, coins: number, now: () => string): SaveData {
  const total = save.coins + coins;
  return coins > 0 && Number.isSafeInteger(total) ? { ...save, coins: total, updatedAtIso: now() } : save;
}
