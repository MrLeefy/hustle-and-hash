import { useEffect } from 'react';
import { COIN_PACKS, LEGENDARY_BUNDLE, LEGENDARY_STYLES } from '../../data';
import type { SaveData } from '../../types';
import { Coin } from '../components/Coin';
import { WardrobeIcon } from '../components/WardrobePreview';
import { dialogFocus } from '../helpers/dialogFocus';
import type { Store } from '../helpers/useStore';
import '../styles/wardrobe.css';
import '../styles/store.css';

export function StoreModal({ save, store, onTryOn, onClose }: {
  save: SaveData; store: Store; onTryOn: () => void; onClose: () => void;
}) {
  const owned = LEGENDARY_STYLES.filter(item => save.styles?.owned.includes(item.id)).length;
  const whole = owned === LEGENDARY_STYLES.length;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div className="modal-backdrop modal-backdrop-top" onClick={onClose}>
      <section className="modal-panel dressing-room" ref={dialogFocus} role="dialog" aria-modal="true"
        aria-labelledby="store-heading" data-testid="modal-store" onClick={e => e.stopPropagation()}>
        <header className="dress-header">
          <h2 id="store-heading">Diner Store</h2>
          <span className="bank-pill" data-testid="store-coins"><Coin /> {save.coins.toLocaleString()}</span>
          <button type="button" className="btn-enamel btn-cherry" aria-label="Close store"
            data-testid="btn-close-store" onClick={onClose}>×</button>
        </header>
        <div className="store-shelf">
          {store.message && <p className="store-message" role="status">{store.message}</p>}
          <section className="store-bundle">
            <div className="store-bundle-art" aria-hidden="true">
              {(['wings_phoenix', 'gown_galaxy', 'hair_sunset', 'trail_rainbow'] as const).map(id => <WardrobeIcon key={id} id={id} />)}
            </div>
            <div>
              <em className="rarity" data-rarity="legendary">Legendary</em>
              <h3>The whole collection</h3>
              <p>{LEGENDARY_STYLES.map(item => item.name).join(', ')}.
                {owned > 0 && !whole && ' You already own ' + owned + ' of ' + LEGENDARY_STYLES.length + '.'}</p>
            </div>
            <div className="store-bundle-buy">
              <button type="button" className="btn-enamel btn-green" data-testid={'store-buy-' + LEGENDARY_BUNDLE}
                disabled={whole || store.busy || !store.prices[LEGENDARY_BUNDLE]} onClick={() => void store.buy(LEGENDARY_BUNDLE)}>
                {whole ? 'Owned' : store.prices[LEGENDARY_BUNDLE] ?? 'Not on sale'}
              </button>
              <button type="button" className="btn-enamel btn-chrome" data-testid="store-try-on" onClick={onTryOn}>Try them on</button>
            </div>
          </section>
          <div className="store-packs">
            {COIN_PACKS.map((pack, i) => (
              <section key={pack.id}>
                <div className="store-coins" aria-hidden="true">
                  {Array.from({ length: 3 + i * 3 }, (_, k) => <Coin key={k} />)}
                </div>
                <h3>{pack.name}</h3>
                <p>{pack.coins.toLocaleString()} coins</p>
                <button type="button" className="btn-enamel btn-green" data-testid={'store-buy-' + pack.id}
                  disabled={store.busy || !store.prices[pack.id]} onClick={() => void store.buy(pack.id)}>
                  {store.prices[pack.id] ?? 'Not on sale'}
                </button>
              </section>
            ))}
          </div>
          <footer>
            <p>Every shift can be played and won without paying. Legendary looks are only for show.</p>
            <button type="button" className="btn-enamel btn-chrome" data-testid="store-restore"
              disabled={store.busy} onClick={store.restore}>Restore purchases</button>
            {store.privacyOptions &&
              <button type="button" className="btn-enamel btn-chrome" data-testid="store-ad-privacy"
                onClick={store.privacyOptions}>Ad privacy choices</button>}
          </footer>
        </div>
      </section>
    </div>
  );
}
