import type { Page } from '@playwright/test';

/**
 * Stands in for Google Play and the video player. Only the native end of the
 * bridge is fake, so the shop, delivery and saves under test are the real ones.
 * Purchases live in sessionStorage and survive a reload, as they do in Play.
 */
export async function usePlayStore(page: Page, options: { videos?: boolean } = {}) {
  await page.addInitScript(({ videos }) => {
    const promises = (names: string[]) => names.map(name => ({ name, rtype: 'promise' }));
    const read = () => JSON.parse(sessionStorage.getItem('play') ?? '[]') as { id: string; token: string; acknowledged: boolean }[];
    const write = (list: unknown) => sessionStorage.setItem('play', JSON.stringify(list));
    const note = (name: string) => sessionStorage.setItem(name, String(Number(sessionStorage.getItem(name)) + 1));
    Object.assign(window, {
      androidBridge: {},
      Capacitor: {
        PluginHeaders: [
          { name: 'DinerStore', methods: [...promises(['getProducts', 'buy', 'getPurchases', 'finish', 'removeListener']), { name: 'addListener', rtype: 'callback' }] },
          ...(videos === false ? [] : [{ name: 'DinerVideos', methods: promises(['prepare', 'watch', 'showPrivacyOptions']) }]),
        ],
        nativeCallback: () => 'listener',
        async nativePromise(plugin: string, method: string, payload: { ids?: string[]; id?: string; token?: string; consume?: boolean }) {
          if (sessionStorage.getItem('offline')) throw { code: 'NETWORK' };
          if (plugin === 'DinerVideos') {
            if (method === 'prepare') return { ready: true, privacyOptions: true };
            if (method === 'watch') { note('watched'); return { earned: !sessionStorage.getItem('close-early') && !sessionStorage.getItem('no-video'), shown: !sessionStorage.getItem('no-video') }; }
            return;
          }
          if (method === 'getProducts') {
            return { products: payload.ids!.map(id => {
              const dollars = ({ legendary_collection: 14.99, starter_pack: 1.99, coins_1000: .99, coins_10000: 5.99 } as Record<string, number>)[id] ?? 2.99;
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
