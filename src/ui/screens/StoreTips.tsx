import type { ReactNode } from 'react';
import { SET_STYLES, tipOffers, tipPct, TIPS_2X, VIP_OUTFIT, VIP_PACK } from '../../data';
import type { SaveData, StyleSlot } from '../../types';
import { WardrobeIcon } from '../components/WardrobePreview';
import '../styles/tips.css';

const slotNames: Record<StyleSlot, string> = { gown: 'gown', wings: 'wings', hair: 'hair', trail: 'trail' };
const all = tipPct(SET_STYLES.map(item => item.id));

/** 2x tips and the Headliner set. Only what this player doesn't have yet. */
export function StoreTips({ save, buy, onTryOn }: {
  save: SaveData; buy: (id: string) => ReactNode; onTryOn: (slot: StyleSlot) => void;
}) {
  const offers = tipOffers(save);
  const outfit = offers.find(id => id === VIP_PACK || id === VIP_OUTFIT);
  if (!offers.length) return null;
  return (
    <div className="store-tips" data-testid="store-tips">
      {offers.includes(TIPS_2X) && (
        <section className="store-tip" data-testid="store-tips-2x">
          <h3><i className="tips-2x">2x</i> 2x Tips for good</h3>
          <p>Every shift pays its coins twice, with no video to watch. Pay once and keep it. It adds coins only, never score or stars.</p>
          <div className="store-tip-buy">{buy(TIPS_2X)}</div>
        </section>
      )}
      {outfit && (
        <section className="store-tip" data-set="true" data-testid="store-tips-set">
          <h3>{outfit === VIP_PACK ? <><i className="tips-2x">2x</i> 2x Tips + Headliner set</> : 'The Headliner set'}</h3>
          <ul>
            {SET_STYLES.map(item => (
              <li key={item.id}><WardrobeIcon id={item.id} />{item.name} {slotNames[item.slot]}<b>+{item.tipPct}%</b></li>
            ))}
          </ul>
          <p>{outfit === VIP_PACK && 'Everything in 2x Tips, and four matching pieces. '}Each piece adds extra coins after a shift while Dizzy
            wears it: +{all}% for all four. The set is sold only here. It’s never in chests or the collection, and coins can’t buy it.</p>
          <div className="store-tip-buy">{buy(outfit)}
            <button type="button" className="btn-enamel btn-chrome" data-testid="store-try-set" onClick={() => onTryOn('gown')}>Try it on</button></div>
        </section>
      )}
    </div>
  );
}
