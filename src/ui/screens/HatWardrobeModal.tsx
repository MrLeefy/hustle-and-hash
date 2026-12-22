import { Coin } from '../components/Coin';
import { dialogFocus } from '../helpers/dialogFocus';
import { useEffect, useMemo, useState } from 'react';
import {
  LEVELS, ALL_CLOTHING, HAT_LIST, gearItem, gearRank, itemPerks, MAX_RANK, nextRank, perkText, prizeVenue, shiftOutfit, VENUES,
} from '../../data';
import type { FacingDir, GearId, HatId, OutfitSlots, SaveData } from '../../types';
import { WardrobeIcon, WardrobePreview } from '../components/WardrobePreview';
import { hasShortcutModifierKey } from '../helpers/inputMapping';
import '../styles/wardrobe.css';

export interface HatWardrobeModalProps {
  save: SaveData;
  hasSuspendedShift: boolean;
  onBuyHat: (hatId: HatId) => void;
  onEquipHat: (hatId: HatId) => void;
  onPairHat: (hatId: HatId) => void;
  onChangeGear: (id: GearId, action: 'buy' | 'equip' | 'remove' | 'upgrade', rank: number) => void;
  onClose: () => void;
}

type Slot = 'hat' | keyof OutfitSlots;
const slots: [Slot, string][] = [['hat','Hats'],['uniform','Uniforms'],['shoes','Shoes'],['cape','Capes']];
const angles: FacingDir[] = ['down','right','up','left'];

function fitting(save: SaveData, preview: GearId | 'none' | null) {
  const look = { ...save.wardrobe?.look };
  let { equippedHat, pairedHat } = save;
  if (preview) {
    const item = preview !== 'none' && gearItem(preview);
    if (item && 'slot' in item) Object.assign(look, { [item.slot]: preview });
    else {
      if (preview === pairedHat && preview !== 'none') pairedHat = equippedHat;
      equippedHat = preview as HatId;
    }
  }
  const outfit = shiftOutfit({equippedHat, pairedHat, wardrobe: { look, ranks: save.wardrobe?.ranks ?? {} }});
  return { equippedHat, outfit };
}

export function HatWardrobeModal({
  save, hasSuspendedShift, onBuyHat, onEquipHat, onPairHat, onChangeGear, onClose,
}: HatWardrobeModalProps) {
  const [slot, setSlot] = useState<Slot>('hat');
  const [angle, setAngle] = useState(0);
  const [preview, setPreview] = useState<GearId | 'none' | null>(null);
  const [confirm, setConfirm] = useState<{ id: GearId; rank: number } | null>(null);
  const { equippedHat, outfit } = useMemo(() => fitting(save, preview), [save, preview]);
  const items = slot === 'hat' ? HAT_LIST : ALL_CLOTHING.filter(c => c.slot === slot);
  const price = confirm && nextRank(confirm.id, confirm.rank);
  const stars = save.totalStars;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (hasShortcutModifierKey(event) || event.key !== 'Escape') return;
      event.preventDefault();
      if (confirm) setConfirm(null);
      else onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirm, onClose]);

  function choose(next: Slot) {
    setSlot(next);
    setPreview(null);
    setAngle(next === 'cape' ? 2 : next === 'shoes' ? 1 : 0);
  }

  return (
    <div className="modal-backdrop modal-backdrop-top" onClick={onClose}>
      <section className="modal-panel dressing-room" ref={dialogFocus} role="dialog" aria-modal="true"
        aria-labelledby="hats-heading" data-testid="modal-hat-wardrobe" onClick={e => e.stopPropagation()}>
        <header className="dress-header" inert={!!confirm}>
          <h2 id="hats-heading">Dizzy’s Wardrobe</h2>
          <span className="bank-pill bank-pill-stars" title="Story stars">★ {stars}/{LEVELS.length * 3}</span>
          <span className="bank-pill" data-testid="wardrobe-coins"><Coin /> {save.coins.toLocaleString()}</span>
          <button type="button" className="btn-enamel btn-cherry" aria-label="Close Wardrobe"
            data-testid="btn-close-hats" onClick={onClose}>×</button>
        </header>
        <div className="dress-stage" inert={!!confirm}>
          <aside className="dress-mirror">
            <div className="dress-platform">
              <WardrobePreview hat={equippedHat} outfit={outfit} facing={angles[angle]} />
              <button type="button" className="dress-turn" aria-label="Turn Dizzy" data-testid="turn-pip"
                onClick={() => setAngle((angle + 1) % 4)}>↻</button>
            </div>
            <div className="dress-perks" data-testid="wardrobe-bonus" aria-live="polite">
              {preview
                ? <button type="button" onClick={() => setPreview(null)}>Preview · Undo</button>
                : <strong>{hasSuspendedShift ? 'Next shift bonuses' : 'Outfit bonuses'}</strong>}
              <div>{perkText(outfit.perks)}</div>
            </div>
          </aside>
          <div className="dress-stock">
            <nav aria-label="Wardrobe categories">
              {slots.map(([key,name]) => (
                <button key={key} type="button" aria-pressed={slot === key}
                  data-testid={'wardrobe-tab-' + key} onClick={() => choose(key)}>{name}</button>
              ))}
            </nav>
            <div className="dress-list" key={slot}>
              <p>{slot === 'hat' ? 'Wear one hat. Pair another for half its perks.' :
                'Tap a picture to try it on. Story stars unlock ranks. Pay with coins.'}</p>
              {items.map(item => {
                const { id } = item;
                const hat = !('slot' in item);
                const rank = id === 'none' ? 0 : gearRank(save, id);
                const owned = rank > 0 || id === 'none';
                const worn = hat ? save.equippedHat === id : save.wardrobe?.look[slot as keyof OutfitSlots] === id;
                const paired = id !== 'none' && save.pairedHat === id;
                const next = id === 'none' ? null : nextRank(id, rank);
                const venue = prizeVenue(id);
                const locked = !owned && (!!venue || stars < item.requiredStars);
                const action = !owned ? venue ? 'Mastery' : locked ? 'Need ' + item.requiredStars + ' ★' : 'Buy · ' + item.costCoins
                  : worn ? hat ? 'Equipped' : 'Remove' : paired && save.equippedHat !== 'none' ? 'Swap' : 'Equip';
                const handleClick = () => {
                  setPreview(null);
                  if (hat) {
                    if (owned) onEquipHat(item.id as HatId);
                    else onBuyHat(item.id as HatId);
                  } else if (id !== 'none') {
                    onChangeGear(id, owned ? worn ? 'remove' : 'equip' : 'buy', rank);
                  }
                };
                return (
                  <article key={id} className="dress-card" data-equipped={worn} data-owned={owned}
                    data-paired={paired} data-preview={preview === id}
                    data-testid={(hat ? 'hat-card-' : 'gear-card-') + id}>
                    <button type="button" aria-label={'Try on ' + item.name} aria-pressed={preview === id}
                      data-testid={'preview-' + id} className="dress-icon"
                      onClick={() => setPreview(preview === id || worn ? null : id)}>
                      <WardrobeIcon id={id} />
                    </button>
                    <div className="dress-info">
                      <h3>{item.name}</h3>
                      <span>{id === 'none' ? 'Dizzy’s original look' :
                        perkText(itemPerks(id, rank, paired))}</span>
                      {id !== 'none' && <div className="dress-rank">
                        {owned
                          ? <><b>{worn ? 'Wearing' : paired ? 'Paired' : 'Owned'}</b>
                              <span aria-label={'Rank ' + rank + ' of 5'} data-testid={'rank-' + id}>
                                {Array.from({length: MAX_RANK}, (_,i) => <i key={i} data-lit={i < rank} />)}
                              </span>{rank === MAX_RANK && <b>Max</b>}</>
                          : venue ? <b>Finish Mastery at {VENUES[venue].name}</b>
                          : <b>{item.requiredStars} ★ · {item.costCoins} coins</b>}
                      </div>}
                    </div>
                    <div className="dress-actions">
                      <button type="button" className={'btn-enamel ' + (worn ? 'btn-chrome' : owned ? 'btn-teal' : 'btn-green')}
                        data-testid={(hat ? 'btn-hat-action-' : 'btn-gear-action-') + id}
                        disabled={locked || (worn && hat) || (!owned && save.coins < item.costCoins)}
                        onClick={handleClick}>{action}</button>
                      {hat && owned && !worn && id !== 'none' &&
                        <button type="button" className="btn-enamel btn-gold" data-testid={'btn-pair-' + id}
                          aria-pressed={paired} onClick={() => { setPreview(null); onPairHat(paired ? 'none' : id as HatId); }}>
                          {paired ? 'Unpair' : 'Pair'}
                        </button>}
                      {owned && next && id !== 'none' &&
                        <button type="button" className="btn-enamel btn-cherry" data-testid={'upgrade-' + id} aria-label={'Rank up ' + item.name}
                          onClick={() => { setPreview(null); setConfirm({id, rank}); }}>Rank ↑</button>}
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        </div>

        {confirm && price &&
          <div className="dress-dialog" onClick={() => setConfirm(null)}>
            <section ref={dialogFocus} role="dialog" aria-modal="true" aria-label="Rank up" onClick={e => e.stopPropagation()}>
              <h3>{gearItem(confirm.id)?.name}</h3>
              <strong>Rank {confirm.rank} → {price.rank}</strong>
              <div>{perkText(itemPerks(confirm.id, confirm.rank, save.pairedHat === confirm.id))}</div>
              <b>{perkText(itemPerks(confirm.id, price.rank, save.pairedHat === confirm.id))}</b>
              <p>{price.stars} ★ required · {price.coins.toLocaleString()} coins</p>
              <span>{stars < price.stars ? 'Earn ' + (price.stars - stars) + ' more Story stars.' :
                save.coins < price.coins ? 'Earn ' + (price.coins - save.coins) + ' more coins.' :
                'You keep all your Story stars.'}</span>
              <footer>
                <button type="button" className="btn-enamel btn-chrome" onClick={() => setConfirm(null)}>Back</button>
                <button type="button" className="btn-enamel btn-green" data-testid="confirm-gear-upgrade"
                  disabled={stars < price.stars || save.coins < price.coins || gearRank(save, confirm.id) !== confirm.rank}
                  onClick={() => { onChangeGear(confirm.id, 'upgrade', confirm.rank); setConfirm(null); }}>Upgrade</button>
              </footer>
            </section>
          </div>}
      </section>
    </div>
  );
}
