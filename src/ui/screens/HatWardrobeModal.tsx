import { Coin } from '../components/Coin';
import { dialogFocus } from '../helpers/dialogFocus';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  LEVELS, ALL_CLOTHING, HAT_LIST, gearItem, gearRank, gearRarity, itemPerks, MAX_RANK, nextRank, onlyInMonth, onSaleNow, perkText, prizeVenue, RARITY_NAMES,
  shiftOutfit, styleItem, STYLES, tipPct, VENUES, type Rarity,
} from '../../data';
import type { FacingDir, GearId, HatId, OutfitSlots, SaveData, StyleId, StyleSlot } from '../../types';
import { WardrobeIcon, WardrobePreview } from '../components/WardrobePreview';
import { hasShortcutModifierKey } from '../helpers/inputMapping';
import '../styles/wardrobe.css';
import '../styles/store.css';
import '../styles/tips.css';

export interface HatWardrobeModalProps {
  save: SaveData;
  hasSuspendedShift: boolean;
  onBuyHat: (hatId: HatId) => void;
  onEquipHat: (hatId: HatId) => void;
  onPairHat: (hatId: HatId) => void;
  onChangeGear: (id: GearId, action: 'buy' | 'equip' | 'remove' | 'upgrade', rank: number) => void;
  onChangeStyle: (id: StyleId, action: 'buy' | 'wear' | 'remove') => void;
  /** Google Play prices, only inside the Android app. */
  prices?: Readonly<Record<string, string>>;
  buying?: boolean;
  onBuyProduct?: (id: string) => void;
  onOpenStore?: () => void;
  storeMessage?: string | null;
  /** Opens on the legendary looks when arriving from the store. */
  initialSlot?: Slot;
  onClose: () => void;
}

type Slot = 'hat' | keyof OutfitSlots | StyleSlot;
const slots: [Slot, string][] = [
  ['hat','Hats'],['uniform','Uniforms'],['shoes','Shoes'],['cape','Capes'],
  ['hair','Hair'],['wings','Wings'],['gown','Gowns'],['trail','Trails'],
];
const isStyleSlot = (slot: Slot): slot is StyleSlot => STYLES.some(item => item.slot === slot);
const angles: FacingDir[] = ['down','right','up','left'];

function Tier({ rarity }: { rarity: Rarity }) {
  return <em className="rarity" data-rarity={rarity}>{RARITY_NAMES[rarity]}</em>;
}

type Trying = GearId | StyleId | 'none' | null;

/** What Dizzy models when a tab opens. Anything she already wears there stays on. */
function firstLook(save: SaveData, slot: Slot): Trying {
  if (slot === 'hat') return save.equippedHat === 'none' ? HAT_LIST.find(hat => hat.id !== 'none')!.id : null;
  if (isStyleSlot(slot)) return save.styles?.worn[slot] ? null : STYLES.find(item => item.slot === slot)!.id;
  return save.wardrobe?.look[slot] ? null : ALL_CLOTHING.find(item => item.slot === slot)!.id;
}

export function fitting(save: SaveData, preview: Trying) {
  const look = { ...save.wardrobe?.look };
  const worn = { ...save.styles?.worn };
  let { equippedHat, pairedHat } = save;
  const style = preview && styleItem(preview);
  if (style) Object.assign(worn, { [style.slot]: style.id });
  else if (preview) {
    const item = preview !== 'none' && gearItem(preview as GearId);
    if (item && 'slot' in item) Object.assign(look, { [item.slot]: preview });
    else {
      if (preview === pairedHat && preview !== 'none') pairedHat = equippedHat;
      equippedHat = preview as HatId;
    }
  }
  const outfit = shiftOutfit({equippedHat, pairedHat, wardrobe: { look, ranks: save.wardrobe?.ranks ?? {} }, styles: { worn }});
  return { equippedHat, outfit };
}

export function HatWardrobeModal({
  save, hasSuspendedShift, onBuyHat, onEquipHat, onPairHat, onChangeGear, onChangeStyle,
  prices, buying, onBuyProduct, onOpenStore, storeMessage, initialSlot = 'hat', onClose,
}: HatWardrobeModalProps) {
  const [slot, setSlot] = useState<Slot>(initialSlot);
  const [angle, setAngle] = useState(0);
  const [preview, setPreview] = useState<Trying>(() => firstLook(save, initialSlot));
  const settle = useRef(0);
  const [confirm, setConfirm] = useState<{ id: GearId; rank: number } | null>(null);
  const { equippedHat, outfit } = useMemo(() => fitting(save, preview), [save, preview]);
  const extra = tipPct(Object.values(outfit.style ?? {}) as StyleId[]);
  const items = slot === 'hat' ? HAT_LIST : ALL_CLOTHING.filter(c => c.slot === slot);
  const looks = STYLES.filter(item => item.slot === slot);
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

  useEffect(() => () => window.clearTimeout(settle.current), []);

  function show(next: Trying) {
    // A tap beats whatever the last scroll was about to put on her.
    window.clearTimeout(settle.current);
    setPreview(next);
  }

  function choose(next: Slot) {
    setSlot(next);
    show(firstLook(save, next));
    setAngle(next === 'cape' ? 2 : next === 'shoes' ? 1 : 0);
  }

  // Dizzy tries on whatever the player has scrolled to. The spot that counts
  // slides from the top of the list to the bottom, so every item gets a turn.
  function browse(list: HTMLElement) {
    window.clearTimeout(settle.current);
    settle.current = window.setTimeout(() => {
      const box = list.getBoundingClientRect();
      const spot = box.top + box.height * list.scrollTop / Math.max(1, list.scrollHeight - list.clientHeight);
      let nearest: HTMLElement | undefined, gap = Infinity;
      for (const card of list.querySelectorAll<HTMLElement>('[data-item]')) {
        const { top, bottom } = card.getBoundingClientRect();
        const distance = Math.max(top - spot, spot - bottom, 0);
        if (distance < gap) { gap = distance; nearest = card; }
      }
      if (nearest) setPreview(nearest.dataset.equipped === 'true' ? null : nearest.dataset.item as Trying);
    }, 90);
  }

  const tryingOn = preview && preview !== 'none' ? (styleItem(preview) ?? gearItem(preview as GearId))?.name : 'no hat';

  return (
    <div className="modal-backdrop modal-backdrop-top" onClick={onClose}>
      <section className="modal-panel dressing-room" ref={dialogFocus} role="dialog" aria-modal="true"
        aria-labelledby="hats-heading" data-testid="modal-hat-wardrobe" onClick={e => e.stopPropagation()}>
        <header className="dress-header" inert={!!confirm}>
          <h2 id="hats-heading">Dizzy’s Wardrobe</h2>
          <span className="bank-pill bank-pill-stars" title="Story stars">★ {stars}/{LEVELS.length * 3}</span>
          <span className="bank-pill" data-testid="wardrobe-coins"><Coin /> {save.coins.toLocaleString()}</span>
          {onOpenStore && <button type="button" className="btn-enamel btn-green dress-store"
            data-testid="btn-wardrobe-store" aria-label="Open store" onClick={onOpenStore}>+</button>}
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
                ? <button type="button" data-testid="btn-stop-trying" onClick={() => show(null)}>Trying on {tryingOn} ×</button>
                : <strong>{hasSuspendedShift ? 'Next shift bonuses' : 'Outfit bonuses'}</strong>}
              {(!extra || Object.values(outfit.perks).some(Boolean)) && <div>{perkText(outfit.perks)}</div>}
              {extra > 0 && <div data-testid="wardrobe-tip-pct">+{extra}% coins after each shift</div>}
            </div>
          </aside>
          <div className="dress-stock">
            <nav aria-label="Wardrobe categories">
              {slots.map(([key,name]) => (
                <button key={key} type="button" aria-pressed={slot === key}
                  data-testid={'wardrobe-tab-' + key} onClick={() => choose(key)}>{name}</button>
              ))}
            </nav>
            <div className="dress-list" key={slot} onScroll={e => browse(e.currentTarget)}>
              <p role={storeMessage ? 'status' : undefined} data-news={storeMessage ? true : undefined}>{storeMessage ? storeMessage :
                isStyleSlot(slot) ? 'They go over your outfit, and you keep its bonuses. No look changes your score or stars.' :
                slot === 'hat' ? 'Wear one hat. Pair another for half its bonus.' :
                slot === 'uniform' ? 'Better service means guests order and eat sooner, and tip a little more.' :
                'Scroll to try things on. Story stars and coins buy higher ranks.'}</p>
              {looks.map(item => {
                const owned = !!save.styles?.owned.includes(item.id);
                const worn = save.styles?.worn[item.slot] === item.id;
                const inSeason = onSaleNow(item.id);
                const month = onlyInMonth(item.id);
                const price = inSeason ? prices?.[item.id] : undefined;
                const afford = !!item.costCoins && save.coins >= item.costCoins;
                return (
                  <article key={item.id} className="dress-card" data-equipped={worn} data-owned={owned}
                    data-preview={preview === item.id} data-rarity={item.rarity} data-testid={'style-card-' + item.id}
                    data-item={item.id} onClick={() => show(worn ? null : item.id)}>
                    <button type="button" aria-label={'Try on ' + item.name} aria-pressed={preview === item.id}
                      data-testid={'preview-' + item.id} className="dress-icon">
                      <WardrobeIcon id={item.id} />
                    </button>
                    <div className="dress-info">
                      <Tier rarity={item.rarity} />
                      <h3>{item.name}</h3>
                      <span>{item.blurb}</span>
                      {item.tipPct && <span className="tip-pct">+{item.tipPct}% coins after each shift while worn</span>}
                      {(owned || !item.costCoins) && <div className="dress-rank">
                        <b>{worn ? 'Wearing' : owned ? 'Owned' : month ? inSeason ? `Sold in ${month}, every year` : `Back every ${month}`
                          : item.tipPct ? onBuyProduct ? 'Only in the Headliner set' : 'Headliner set, in the Android app'
                          : onBuyProduct ? 'Also in the chests you earn' : 'In chests you earn, or in the Android app'}</b>
                      </div>}
                    </div>
                    <div className="dress-actions" onClick={e => e.stopPropagation()}>
                      <button type="button" data-testid={'btn-style-action-' + item.id}
                        className={'btn-enamel ' + (worn ? 'btn-chrome' : owned ? 'btn-teal' : 'btn-green')}
                        disabled={!owned && (item.tipPct ? !onOpenStore : item.costCoins ? !afford : !price || buying)}
                        onClick={() => {
                          // Keep modelling a look while Google Play asks for payment.
                          if (owned || item.costCoins) show(null);
                          if (owned) onChangeStyle(item.id, worn ? 'remove' : 'wear');
                          else if (item.tipPct) onOpenStore?.();
                          else if (item.costCoins) onChangeStyle(item.id, 'buy');
                          else onBuyProduct?.(item.id);
                        }}>
                        {worn ? 'Remove' : owned ? 'Wear' : item.costCoins ? 'Buy · ' + item.costCoins.toLocaleString() : item.tipPct ? onOpenStore ? 'See set' : 'Android' : !inSeason ? month : price ?? (onBuyProduct ? 'Not on sale' : 'Android')}
                      </button>
                    </div>
                  </article>
                );
              })}
              {!looks.length && items.map(item => {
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
                  show(null);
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
                    data-testid={(hat ? 'hat-card-' : 'gear-card-') + id}
                    data-item={id} onClick={() => show(worn ? null : id)}>
                    <button type="button" aria-label={'Try on ' + item.name} aria-pressed={preview === id}
                      data-testid={'preview-' + id} className="dress-icon">
                      <WardrobeIcon id={id} />
                    </button>
                    <div className="dress-info">
                      {id !== 'none' && <Tier rarity={gearRarity(id)} />}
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
                    <div className="dress-actions" onClick={e => e.stopPropagation()}>
                      <button type="button" className={'btn-enamel ' + (worn ? 'btn-chrome' : owned ? 'btn-teal' : 'btn-green')}
                        data-testid={(hat ? 'btn-hat-action-' : 'btn-gear-action-') + id}
                        disabled={locked || (worn && hat) || (!owned && save.coins < item.costCoins)}
                        onClick={handleClick}>{action}</button>
                      {hat && owned && !worn && id !== 'none' &&
                        <button type="button" className="btn-enamel btn-gold" data-testid={'btn-pair-' + id}
                          aria-pressed={paired} onClick={() => { show(null); onPairHat(paired ? 'none' : id as HatId); }}>
                          {paired ? 'Unpair' : 'Pair'}
                        </button>}
                      {owned && next && id !== 'none' &&
                        <button type="button" className="btn-enamel btn-cherry" data-testid={'upgrade-' + id} aria-label={'Rank up ' + item.name}
                          onClick={() => { show(null); setConfirm({id, rank}); }}>Rank ↑</button>}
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
