/** Endless pays in full up to here, about what a very good Story shift pays. */
export const ENDLESS_FULL_COINS = 800;
export const ENDLESS_MAX_COINS = 2000;
export const VIDEO_MAX_COINS = 300;

/** Past a full payout a long Endless run earns half as fast, then stops at the top. */
export function endlessCoins(tips: number): number {
  return Math.min(ENDLESS_MAX_COINS, tips <= ENDLESS_FULL_COINS ? tips
    : ENDLESS_FULL_COINS + Math.floor((tips - ENDLESS_FULL_COINS) / 2));
}

/** What one video adds. The button always shows this number. */
export const videoCoins = (earned: number) => Math.min(VIDEO_MAX_COINS, earned);

/** What a video was watched for. The phone keeps this word until it is paid, even through a crash. */
export type VideoReward = 'boost' | `coins:${number}` | `chest:${string}`;

export function readVideoReward(reward: string): { coins?: number; boost?: true; chestDay?: string } | undefined {
  if (reward === 'boost') return { boost: true };
  const [kind, value = ''] = reward.split(':');
  if (kind === 'chest' && /^\d{4}-\d\d-\d\d$/.test(value)) return { chestDay: value };
  const coins = Number(value);
  if (kind === 'coins' && Number.isInteger(coins) && coins > 0 && coins <= VIDEO_MAX_COINS) return { coins };
}
