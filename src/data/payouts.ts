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
