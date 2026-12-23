import { useEffect } from 'react';
import {
  COIN_PACKS, COLLECTION_STYLES, collectionSaving, LEGENDARY_BUNDLE, monthlyLook, offersStarterPack, ownsStyle, RARITY_NAMES,
  STARTER_PACK, styleItem,
} from '../../data';
import type { SaveData, StyleSlot } from '../../types';
import { Coin } from '../components/Coin';
import { WardrobeIcon } from '../components/WardrobePreview';
import { dialogFocus } from '../helpers/dialogFocus';
import type { Store } from '../helpers/useStore';
import { StoreTips } from './StoreTips';
import '../styles/wardrobe.css';
import '../styles/store.css';

export function StoreModal({ save, store, onTryOn, onClose }: {
  save: SaveData; store: Store; onTryOn: (slot: StyleSlot) => void; onClose: () => void;
}) {
  const all = COLLECTION_STYLES.length;
  const owned = COLLECTION_STYLES.filter(item => ownsStyle(save, item.id)).length;
  const saving = collectionSaving(save, store.amounts);
  const { item: featured, month } = monthlyLook();
  const starterLook = styleItem(STARTER_PACK.look)!;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const buy = (id: string, have = false) => (
    <button type="button" className="btn-enamel btn-green" data-testid={'store-buy-' + id}
      disabled={have || store.busy || !store.prices[id]} onClick={() => void store.buy(id)}>
      {have ? 'Owned' : store.prices[id] ?? 'Not on sale'}
    </button>
  );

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
          <StoreTips save={save} buy={buy} onTryOn={onTryOn} />
          <div className="store-offers">
            <section className="store-offer" data-testid="store-monthly">
              <WardrobeIcon id={featured.id} />
              <div>
                <em className="rarity" data-rarity="legendary">{month}’s look</em>
                <h3>{featured.name}</h3>
                <p>{featured.blurb}. {featured.monthOnly
                  ? `Sold in ${month}, and back every ${month}. Yours to keep.`
                  : 'Sold all year. Yours to keep.'}</p>
              </div>
              <div className="store-buy">
                {buy(featured.id, ownsStyle(save, featured.id))}
                <button type="button" className="btn-enamel btn-chrome" data-testid="store-try-month" onClick={() => onTryOn(featured.slot)}>Try it on</button>
              </div>
            </section>
            {offersStarterPack(save) && (
              <section className="store-offer" data-testid="store-starter">
                <WardrobeIcon id={starterLook.id} />
                <div>
                  <em className="rarity" data-rarity={starterLook.rarity}>One per player</em>
                  <h3>{STARTER_PACK.name}</h3>
                  <p>{STARTER_PACK.coins.toLocaleString()} coins and the {starterLook.name} {starterLook.slot} ({RARITY_NAMES[starterLook.rarity]}).
                    You can also earn both by playing.</p>
                </div>
                <div className="store-buy">{buy(STARTER_PACK.id)}</div>
              </section>
            )}
          </div>
          <section className="store-bundle">
            <div className="store-bundle-art" aria-hidden="true">
              {(['wings_phoenix', 'gown_galaxy', 'hair_sunset', 'trail_rainbow'] as const).map(id => <WardrobeIcon key={id} id={id} />)}
            </div>
            <div>
              <em className="rarity" data-rarity="legendary">Legendary</em>
              <h3>The {all}-look collection</h3>
              <p>{COLLECTION_STYLES.map(item => item.name).join(', ')}. Looks sold in only one month are separate.
                {owned > 0 && owned < all && ` You already own ${owned} of ${all}.`}
                {saving > 0 && <b data-testid="store-saving"> {saving}% less than buying {owned ? 'the rest' : 'them'} one at a time.</b>}</p>
            </div>
            <div className="store-buy">
              {buy(LEGENDARY_BUNDLE, owned === all)}
              <button type="button" className="btn-enamel btn-chrome" data-testid="store-try-on" onClick={() => onTryOn('wings')}>Try them on</button>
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
                {buy(pack.id)}
              </section>
            ))}
          </div>
          <footer>
            <p>Every shift can be played and won without paying. Looks never change a shift’s score or stars. Legendary looks sold all year can also turn up in
              the chests you earn by winning shifts, which are never sold.</p>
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
