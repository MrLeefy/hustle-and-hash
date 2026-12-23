import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { deliverPurchases, hasStarterPack, isConsumable, localDay, ownsSet, PRODUCT_IDS, STARTER_PACK, styleItem, type Amount, type VideoReward } from '../../data';
import { hasStore, hasVideos, playStore, videos } from '../../native/store';
import { count, note, reportError } from '../../reports/reports';
import type { SaveData } from '../../types';

/** Enough to be generous. A cap keeps the game about the diner, not the videos. */
export const VIDEOS_A_DAY = 8;
/** Google Play is asked for this many products at a time. */
const PRODUCTS_AT_ONCE = 20;
const VIDEO_KEY = 'diner_videos_v1';
const PAID_KEY = 'diner_videos_paid_v1';

function videosToday(): number {
  try {
    const { day, count } = JSON.parse(localStorage.getItem(VIDEO_KEY) ?? '{}');
    return day === localDay() && Number.isSafeInteger(count) ? count : 0;
  } catch { return 0; }
}

function paidVideos(): string[] {
  try {
    const ids = JSON.parse(localStorage.getItem(PAID_KEY) ?? '[]');
    return Array.isArray(ids) ? ids : [];
  } catch { return []; }
}

export interface Store {
  /** Google Play answered with real prices. */
  open: boolean;
  prices: Readonly<Record<string, string>>;
  /** The same prices as numbers, for comparing them. */
  amounts: Readonly<Record<string, Amount>>;
  busy: boolean;
  message: string | null;
  /** Resolves true once the purchase is delivered and stored. */
  buy: (id: string) => Promise<boolean>;
  restore: () => void;
  clearMessage: () => void;
  /** A video is loaded and today's limit is not used up. */
  videoReady: boolean;
  /** Resolves true once the whole video was watched and its reward is paid. */
  watch: (reward: VideoReward) => Promise<boolean>;
  /** For a newly opened screen, where an old note would make no sense. */
  refreshVideo: () => void;
  /** Why there is no video to watch, or why the last one paid nothing. */
  videoNote: string | null;
  privacyOptions?: () => void;
}

/**
 * Purchases are delivered from Google's own list, never from the buy button.
 * A purchase finished on a bad connection still arrives on the next launch.
 */
export function useStore({ current, commit, stored, owned, payVideo }: {
  current: () => SaveData;
  /** Resolves false when this device could not store the save. */
  commit: (next: SaveData) => boolean;
  /** Whether everything so far is safely on this device. */
  stored: () => boolean;
  owned: (names: string) => void;
  /** Pays for a watched video, and says whether it is stored. `late` when it was cut off and arrives on a later visit. */
  payVideo: (reward: string, late: boolean) => boolean;
}): Store {
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [amounts, setAmounts] = useState<Record<string, Amount>>({});
  const [videoReady, setVideoReady] = useState(false);
  const [videoNote, setVideoNote] = useState<string | null>(null);
  const [privacy, setPrivacy] = useState(false);
  const act = useRef({ current, commit, stored, owned, payVideo });
  act.current = { current, commit, stored, owned, payVideo };
  const watching = useRef(false);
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
        const starter = hasStarterPack(next) && !hasStarterPack(before);
        const twice = next.tips2x && !before.tips2x, set = ownsSet(next) && !ownsSet(before);
        act.current.owned(twice ? '2x Tips are on for good' + (set ? ', and Dizzy is wearing the Headliner set' : '') + '. Thank you!'
          : !coins ? set ? 'Dizzy is wearing the Headliner set. Thank you!' : 'It’s in your wardrobe. Thank you!' : '+' + coins.toLocaleString() + ' coins' +
          (starter ? ' and ' + styleItem(STARTER_PACK.look)!.name : '') + ' added. Thank you!');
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
      const products = [];
      for (let i = 0; i < PRODUCT_IDS.length; i += PRODUCTS_AT_ONCE) {
        products.push(...(await playStore.getProducts({ ids: PRODUCT_IDS.slice(i, i + PRODUCTS_AT_ONCE) })).products);
      }
      setPrices(Object.fromEntries(products.map(product => [product.id, product.price])));
      setAmounts(Object.fromEntries(products.flatMap(({ id, micros, currency }) => micros && currency ? [[id, { micros, currency }]] : [])));
      await settle();
    } catch { /* Offline, or no Play Store. The shop stays closed and play goes on. */ }
  }, [settle]);

  const paidNow = useRef(new Set<string>());
  const settleVideo = useCallback((id: string, reward: string, late = false) => {
    let safe = act.current.stored();
    if (!paidNow.current.has(id) && !paidVideos().includes(id)) {
      safe = act.current.payVideo(reward, late);
      paidNow.current.add(id);
      try { localStorage.setItem(VIDEO_KEY, JSON.stringify({ day: localDay(), count: videosToday() + 1 })); } catch { /* full */ }
    }
    // The phone goes on owing it until this device has room to save it.
    if (!safe) return;
    try { localStorage.setItem(PAID_KEY, JSON.stringify([...new Set([...paidVideos(), id])].slice(-20))); } catch { /* full */ }
    void videos.settle({ id }).catch(() => {});
  }, []);

  const rollover = useRef(0);
  const prepareVideo = useCallback(async () => {
    window.clearTimeout(rollover.current);
    try {
      // The app may have closed between the end of a video and the save.
      const { rewards } = await videos.owed();
      if (!watching.current) for (const { id, reward } of rewards) settleVideo(id, reward, true);
      const { ready, privacyOptions } = await videos.prepare();
      const spent = videosToday() >= VIDEOS_A_DAY;
      if (watching.current) return;
      setVideoReady(ready && !spent);
      if (spent) {
        const midnight = new Date();
        midnight.setHours(24, 0, 1, 0);
        rollover.current = window.setTimeout(() => { setVideoNote(null); void prepareVideo(); }, midnight.getTime() - Date.now());
      }
      // Why the last one failed matters more than whether another is ready.
      setVideoNote(note => spent ? 'That’s every video for today. More tomorrow!' : note ?? (ready ? null : 'No video to watch right now.'));
      setPrivacy(privacyOptions);
    } catch {
      setVideoReady(false);
      setVideoNote(note => note ?? 'No video to watch right now.');
    }
  }, [settleVideo]);

  useEffect(() => {
    if (!hasStore && !hasVideos) return;
    const wake = () => {
      if (document.hidden) return;
      if (hasStore) void connect();
      if (hasVideos && !watching.current) {
        setVideoNote(null);
        void prepareVideo();
      }
    };
    wake();
    const listener = hasStore ? playStore.addListener('purchasesChanged', () => { void settle().catch(() => {}); }) : undefined;
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('online', wake);
    return () => {
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('online', wake);
      window.clearTimeout(rollover.current);
      void listener?.then(l => l.remove());
    };
  }, [connect, prepareVideo, settle]);

  const buy = useCallback(async (id: string) => {
    if (busy) return false;
    setBusy(true);
    setMessage(null);
    try {
      note('buy ' + id);
      const { state } = await playStore.buy({ id });
      count('buy', id + ':' + state);
      if (state === 'pending') setMessage('Google is waiting for the payment. It arrives here once that clears.');
      if (state === 'purchased') await settle();
      return state === 'purchased';
    } catch (error) {
      count('buy', id + ':failed');
      reportError('handled', error, 'buying ' + id);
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

  const watch = useCallback(async (reward: VideoReward) => {
    if (watching.current || videosToday() >= VIDEOS_A_DAY) return false;
    watching.current = true;
    setVideoReady(false);
    setVideoNote(null);
    try {
      const id = 'v' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
      const { earned, shown } = await videos.watch({ id, reward });
      count('video', reward.split(':')[0] + ':' + (earned ? 'earned' : shown === false ? 'not_shown' : 'stopped'));
      if (!earned) setVideoNote(shown === false ? 'The video didn’t load, so nothing was added.' : 'The video stopped early, so nothing was added.');
      if (earned) settleVideo(id, reward);
      return earned;
    } catch (error) {
      count('video', reward.split(':')[0] + ':failed');
      reportError('handled', error, 'video for ' + reward);
      setVideoNote('The video didn’t load, so nothing was added.');
      return false;
    } finally {
      watching.current = false;
      void prepareVideo();
    }
  }, [prepareVideo, settleVideo]);

  const refreshVideo = useCallback(() => {
    if (!hasVideos || watching.current) return;
    setVideoNote(null);
    void prepareVideo();
  }, [prepareVideo]);

  return useMemo(() => ({
    open: Object.keys(prices).length > 0, prices, amounts, busy, message, buy, restore,
    clearMessage: () => setMessage(null), videoReady, watch, refreshVideo, videoNote,
    privacyOptions: privacy ? () => { void videos.showPrivacyOptions().catch(() => {}); } : undefined,
  }), [prices, amounts, busy, message, buy, restore, videoReady, watch, refreshVideo, videoNote, privacy]);
}
