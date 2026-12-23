import type { Page } from '@playwright/test';

/**
 * Stands in for Google Play and the video player. Only the native end of the
 * bridge is fake, so the shop, delivery and saves under test are the real ones.
 * Purchases live in sessionStorage and survive a reload, as they do in Play.
 */
export async function usePlayStore(page: Page, options: { videos?: boolean; account?: boolean } = {}) {
  await page.addInitScript(({ videos, account }) => {
    const promises = (names: string[]) => names.map(name => ({ name, rtype: 'promise' }));
    const read = () => JSON.parse(sessionStorage.getItem('play') ?? '[]') as { id: string; token: string; acknowledged: boolean }[];
    const write = (list: unknown) => sessionStorage.setItem('play', JSON.stringify(list));
    const note = (name: string) => sessionStorage.setItem(name, String(Number(sessionStorage.getItem(name)) + 1));
    Object.assign(window, {
      androidBridge: {},
      Capacitor: {
        PluginHeaders: [
          { name: 'DinerStore', methods: [...promises(['getProducts', 'buy', 'getPurchases', 'finish', 'removeListener']), { name: 'addListener', rtype: 'callback' }] },
          ...(videos === false ? [] : [{ name: 'DinerVideos', methods: promises(['prepare', 'watch', 'owed', 'settle', 'showPrivacyOptions']) }]),
          ...(account ? [{ name: 'DinerAccount', methods: promises(['getSession', 'signIn', 'signOut', 'sync']) }] : []),
        ],
        nativeCallback: () => 'listener',
        async nativePromise(plugin: string, method: string, payload: { ids?: string[]; id?: string; reward?: string; token?: string; consume?: boolean; write?: string }) {
          if (plugin === 'DinerAccount') {
            if (method !== 'sync') return { id: 'one', name: 'Player' };
            if (payload.write) sessionStorage.setItem('remote', JSON.stringify(JSON.parse(payload.write).save));
            return { save: JSON.parse(sessionStorage.getItem('remote') ?? 'null'), updatedAt: null };
          }
          // The phone's own list of rewards works without a connection, and outlives the page.
          const owed = JSON.parse(sessionStorage.getItem('owed') ?? '[]') as { id: string; reward: string }[];
          if (method === 'owed') return { rewards: owed };
          if (method === 'settle') {
            note('settled');
            sessionStorage.setItem('owed', JSON.stringify(owed.filter(r => r.id !== payload.id)));
            return;
          }
          if (sessionStorage.getItem('offline')) throw { code: 'NETWORK' };
          if (plugin === 'DinerVideos') {
            if (method === 'prepare') return { ready: !sessionStorage.getItem('not-ready'), privacyOptions: true };
            if (method === 'watch') {
              note('watched');
              // Holds the video open until the test ends it, as a real one stays up for half a minute.
              while (sessionStorage.getItem('playing')) await new Promise(done => setTimeout(done, 30));
              if (sessionStorage.getItem('no-video')) return { earned: false, shown: false };
              if (sessionStorage.getItem('close-early')) return { earned: false, shown: true };
              sessionStorage.setItem('owed', JSON.stringify([...owed, { id: payload.id, reward: payload.reward }]));
              // The app dies after the video, before the game hears about it.
              if (sessionStorage.getItem('crash')) return new Promise(() => {});
              return { earned: true, shown: true };
            }
            return;
          }
          if (method === 'getProducts') {
            return { products: payload.ids!.map(id => {
              const dollars = ({ legendary_collection: 14.99, starter_pack: 1.99, coins_1000: .99, coins_10000: 5.99, tips_2x: 7.99, vip_pack: 9.99, vip_outfit: 4.99 } as Record<string, number>)[id] ?? 2.99;
              return { id, price: '$' + dollars.toFixed(2), micros: Math.round(dollars * 1e6), currency: 'USD' };
            }) };
          }
          if (method === 'buy') {
            const state = sessionStorage.getItem('next-state') ?? 'purchased';
            if (state === 'purchased') write([...read(), { id: payload.id, token: 'token-' + payload.id + '-' + Math.random(), acknowledged: false }]);
            return { state };
          }
          if (method === 'getPurchases') return { purchases: read() };
          if (method === 'finish') {
            if (sessionStorage.getItem('finish-fails')) throw { code: 'NETWORK' };
            note('finished');
            write(payload.consume ? read().filter(p => p.token !== payload.token)
              : read().map(p => p.token === payload.token ? { ...p, acknowledged: true } : p));
          }
        },
      },
    });
  }, options);
}
