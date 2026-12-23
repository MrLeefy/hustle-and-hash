import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { deliverPurchases, isConsumable, localDay, PRODUCT_IDS } from '../../data';
import { hasStore, hasVideos, playStore, videos } from '../../native/store';
import type { SaveData } from '../../types';

/** Enough to be generous. A cap keeps the game about the diner, not the videos. */
export const VIDEOS_A_DAY = 8;
const VIDEO_KEY = 'diner_videos_v1';

function videosToday(): number {
  try {
    const { day, count } = JSON.parse(localStorage.getItem(VIDEO_KEY) ?? '{}');
    return day === localDay() && Number.isSafeInteger(count) ? count : 0;
  } catch { return 0; }
}

export interface Store {
  /** Google Play answered with real prices. */
  open: boolean;
  prices: Readonly<Record<string, string>>;
  busy: boolean;
  message: string | null;
  /** Resolves true once the purchase is delivered and stored. */
  buy: (id: string) => Promise<boolean>;
  restore: () => void;
  clearMessage: () => void;
  /** A video is loaded and today's limit is not used up. */
  videoReady: boolean;
  watch: () => Promise<boolean>;
  privacyOptions?: () => void;
}

/**
 * Purchases are delivered from Google's own list, never from the buy button.
 * A purchase finished on a bad connection still arrives on the next launch.
 */
export function useStore({ current, commit, stored, owned }: {
  current: () => SaveData;
  /** Resolves false when this device could not store the save. */
  commit: (next: SaveData) => boolean;
  /** Whether everything so far is safely on this device. */
  stored: () => boolean;
  owned: (names: string) => void;
}): Store {
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [videoReady, setVideoReady] = useState(false);
  const [privacy, setPrivacy] = useState(false);
  const act = useRef({ current, commit, stored, owned });
  act.current = { current, commit, stored, owned };
  const settling = useRef<Promise<boolean> | null>(null);

  const settle = useCallback(async () => {
    // Two overlapping calls could each read the same unfinished purchase.
    while (settling.current) await settling.current.catch(() => false);
    const run = (async () => {
      const { purchases } = await playStore.getPurchases();
      const before = act.current.current();
      const next = deliverPurchases(before, purchases, () => new Date().toISOString());
      // Never tell Google it was delivered until it is safely stored here.
      if (!(next === before ? act.current.stored() : act.current.commit(next))) return false;
      if (next !== before) {
        const coins = next.coins - before.coins;
        act.current.owned(coins ? '+' + coins.toLocaleString() + ' coins added. Thank you!' : 'It’s in your wardrobe. Thank you!');
      }
      for (const { id, token, acknowledged } of purchases) {
        const consume = isConsumable(id);
        if (consume || !acknowledged) await playStore.finish({ token, consume });
      }
      return next !== before;
    })();
    settling.current = run;
    try { return await run; } finally { settling.current = null; }
  }, []);

  const connect = useCallback(async () => {
    try {
      const { products } = await playStore.getProducts({ ids: [...PRODUCT_IDS] });
      setPrices(Object.fromEntries(products.map(product => [product.id, product.price])));
      await settle();
    } catch { /* Offline, or no Play Store. The shop stays closed and play goes on. */ }
  }, [settle]);

  const prepareVideo = useCallback(async () => {
    try {
      const { ready, privacyOptions } = await videos.prepare();
      setVideoReady(ready && videosToday() < VIDEOS_A_DAY);
      setPrivacy(privacyOptions);
    } catch { setVideoReady(false); }
  }, []);

  useEffect(() => {
    if (!hasStore && !hasVideos) return;
    const wake = () => {
      if (document.hidden) return;
      if (hasStore) void connect();
      if (hasVideos) void prepareVideo();
    };
    wake();
    const listener = hasStore ? playStore.addListener('purchasesChanged', () => { void settle().catch(() => {}); }) : undefined;
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('online', wake);
    return () => {
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('online', wake);
      void listener?.then(l => l.remove());
    };
  }, [connect, prepareVideo, settle]);

  const buy = useCallback(async (id: string) => {
    if (busy) return false;
    setBusy(true);
    setMessage(null);
    try {
      const { state } = await playStore.buy({ id });
      if (state === 'pending') setMessage('Google is waiting for the payment. It arrives here once that clears.');
      if (state === 'purchased') await settle();
      return state === 'purchased';
    } catch {
      setMessage('That didn’t go through. If you were charged, it arrives next time you open the game.');
      return false;
    } finally { setBusy(false); }
  }, [busy, settle]);

  const restore = useCallback(() => {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    settle().then(changed => { if (!changed) setMessage('Everything you bought is already here.'); })
      .catch(() => setMessage('Could not reach Google Play. Check your connection and try again.'))
      .finally(() => setBusy(false));
  }, [busy, settle]);

  const watching = useRef(false);
  const watch = useCallback(async () => {
    if (watching.current || videosToday() >= VIDEOS_A_DAY) return false;
    watching.current = true;
    setVideoReady(false);
    try {
      const { earned } = await videos.watch();
      if (earned) {
        try { localStorage.setItem(VIDEO_KEY, JSON.stringify({ day: localDay(), count: videosToday() + 1 })); } catch { /* full */ }
      }
      return earned;
    } catch { return false; } finally {
      watching.current = false;
      void prepareVideo();
    }
  }, [prepareVideo]);

  return useMemo(() => ({
    open: Object.keys(prices).length > 0, prices, busy, message, buy, restore,
    clearMessage: () => setMessage(null), videoReady, watch,
    privacyOptions: privacy ? () => { void videos.showPrivacyOptions().catch(() => {}); } : undefined,
  }), [prices, busy, message, buy, restore, videoReady, watch, privacy]);
}
