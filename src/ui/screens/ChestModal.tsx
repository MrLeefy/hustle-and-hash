import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CHEST_COINS, CHEST_LOOKS, CHEST_WINS, chestLooks, chestOdds, chestStatus, localDay, ownsStyle, RARITIES, RARITY_NAMES, readPrize,
  type ChestPrize,
} from '../../data';
import type { SaveData, StyleId } from '../../types';
import { Coin } from '../components/Coin';
import { WardrobePreview } from '../components/WardrobePreview';
import { dialogFocus } from '../helpers/dialogFocus';
import { fitting } from './HatWardrobeModal';
import '../styles/wardrobe.css';
import '../styles/store.css';
import '../styles/chest.css';

const OPENING_MS = 1300;

function ChestArt() {
  return (
    <svg className="chest-art" viewBox="0 0 220 190" aria-hidden="true" stroke="#37142b" strokeWidth="6" strokeLinejoin="round">
      <ellipse cx="110" cy="172" rx="92" ry="12" fill="#37142b55" stroke="none" />
      <path className="chest-glow" d="M32 92 4 14 78 52 110 0l32 52 74-38-28 78z" fill="#fff3a8" stroke="none" />
      <path d="M24 88h172v66q0 14-14 14H38q-14 0-14-14z" fill="#13918f" />
      <path d="M27 128h166v26q0 11-11 11H38q-11 0-11-11z" fill="#0b6c74" stroke="none" />
      <path d="M52 91v74M168 91v74" stroke="#ffbe51" strokeWidth="13" />
      <path d="M24 88h172v66q0 14-14 14H38q-14 0-14-14z" fill="none" />
      <g className="chest-lid">
        <path d="M18 92V72q0-46 50-46h84q50 0 50 46v20z" fill="#e8475c" />
        <path d="M32 66q4-28 36-28h40" fill="none" stroke="#ff9ba4" strokeWidth="7" strokeLinecap="round" />
        <path d="M52 89V30M168 89V30" stroke="#ffbe51" strokeWidth="13" />
        <path d="M18 92V72q0-46 50-46h84q50 0 50 46v20z" fill="none" />
        <path d="m110 74 8 16 18 2-13 13 3 18-16-9-16 9 3-18-13-13 18-2z" fill="#ffd75e" strokeWidth="5" />
      </g>
    </svg>
  );
}

export function ChestModal({ save, videoReady, videoNote, onOpen, onWatch, onReveal, onWear, onClose }: {
  save: SaveData; videoReady: boolean; videoNote?: string | null;
  /** Picks the prize and stores it. The opening only shows what is already safe. */
  onOpen: () => ChestPrize | undefined;
  onWatch: (day: string) => void;
  onReveal: () => void;
  onWear: (id: StyleId) => void; onClose: () => void;
}) {
  const [prize, setPrize] = useState<ChestPrize>();
  const [phase, setPhase] = useState<'closed' | 'opening' | 'open'>('closed');
  const [inside, setInside] = useState(false);
  const busy = useRef(false);
  const action = useRef<HTMLButtonElement>(null);
  const status = chestStatus(save);
  const odds = chestOdds(save);
  const today = localDay();
  const last = readPrize(status.last);
  const look = prize?.look;
  const { equippedHat, outfit } = useMemo(() => fitting(save, look?.id ?? null), [save, look]);
  const worn = !!look && save.styles?.worn[look.slot] === look.id;

  function open() {
    if (busy.current) return;
    const found = onOpen();
    if (!found) return;
    busy.current = true;
    setPrize(found);
    setPhase(window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'open' : 'opening');
  }

  useEffect(() => {
    // The button that was pressed has gone. Keep the keyboard on the next one.
    action.current?.focus({ preventScroll: true });
    if (phase === 'opening') {
      const timer = window.setTimeout(() => setPhase('open'), OPENING_MS);
      return () => window.clearTimeout(timer);
    }
    if (phase === 'open') {
      busy.current = false;
      onReveal();
    }
  // Runs once for each step of the opening.
  }, [phase]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      if (phase === 'opening') setPhase('open');
      else if (inside) setInside(false);
      else onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, phase, inside]);

  const wins = CHEST_WINS - Math.min(CHEST_WINS, status.winsLeft);
  return (
    <div className="modal-backdrop modal-backdrop-top" onClick={phase === 'opening' ? () => setPhase('open') : onClose}>
      <section className="modal-panel dressing-room chest-room" ref={dialogFocus} role="dialog" aria-modal="true"
        aria-labelledby="chest-heading" data-testid="modal-chest" data-phase={phase} onClick={e => e.stopPropagation()}>
        <header className="dress-header">
          <h2 id="chest-heading">Dress-Up Chest</h2>
          <span className="bank-pill" data-testid="chest-coins"><Coin /> {(save.coins - (phase === 'opening' && prize?.coins || 0)).toLocaleString()}</span>
          <button type="button" className="btn-enamel btn-cherry" aria-label="Close chest" data-testid="btn-close-chest" onClick={onClose}>×</button>
        </header>
        <div className="dress-stage">
          <div className="dress-mirror">
            <div className="dress-platform">
              {phase === 'open' && prize
                ? look ? <WardrobePreview hat={equippedHat} outfit={outfit} facing="down" />
                  : <div className="chest-coins" aria-hidden="true">{Array.from({ length: 7 }, (_, i) => <Coin key={i} />)}</div>
                : <ChestArt />}
            </div>
          </div>

          <div className="chest-side">
            <div role="status" className="chest-news" data-testid="chest-news">
              {phase === 'open' && prize && (look
                ? <>
                    <em className="rarity" data-rarity={look.rarity}>{RARITY_NAMES[look.rarity]}</em>
                    <h3>{look.name}</h3>
                    <p>{look.blurb}. New in your wardrobe, and yours to keep.</p>
                  </>
                : <><h3>+{prize.coins} coins</h3><p>Added to your tip jar.</p></>)}
            </div>

            {phase === 'closed' && inside && (
              <div className="chest-list" data-testid="chest-list">
                <h3>What can be inside</h3>
                {RARITIES.map(tier => (
                  <p key={tier}><em className="rarity" data-rarity={tier}>{RARITY_NAMES[tier]}</em>{' '}
                    {CHEST_LOOKS.filter(item => item.rarity === tier)
                      .map(item => item.name + (ownsStyle(save, item.id) ? ' (yours)' : '')).join(', ')}</p>
                ))}
                <p>Or {CHEST_COINS} coins. A chest is never empty, and never holds a look you own.</p>
              </div>
            )}
            {phase === 'closed' && !inside && <>
              <div className="chest-meter">
                <h3 data-testid="chest-ready">{status.ready > 1 ? status.ready + ' chests are ready' : status.ready ? 'A chest is ready'
                  : `Win ${status.winsLeft} more shift${status.winsLeft === 1 ? '' : 's'}`}</h3>
                <div role="progressbar" aria-label="Shifts won for the next chest" aria-valuemin={0} aria-valuemax={CHEST_WINS} aria-valuenow={wins}>
                  {Array.from({ length: CHEST_WINS }, (_, i) => <i key={i} data-lit={i < wins} />)}
                </div>
                <p>Every {CHEST_WINS} shifts you win brings a chest. Chests are never sold.
                  {last && <> Last time: {last.look?.name ?? last.coins + ' coins'}.</>}</p>
              </div>

              <div className="chest-odds" data-testid="chest-odds">
                <h4>Chances in your next chest</h4>
                <button type="button" className="chest-more" data-testid="btn-chest-list" onClick={() => setInside(true)}>See every look</button>
                <ul>
                  {RARITIES.map(tier => (
                    <li key={tier} data-tier={tier}><em className="rarity" data-rarity={tier}>{RARITY_NAMES[tier]}</em>
                      <b>{odds[tier] || chestLooks(save, tier).length ? odds[tier] + '%' : 'All found'}</b></li>
                  ))}
                  <li data-tier="coins"><span>{CHEST_COINS} <Coin /></span><b>{odds.coins}%</b></li>
                </ul>
                <p>Always a look Dizzy doesn’t own yet, or coins. Each look in a tier is equally likely. Monthly looks and
                  looks that cost 24,000 coins or more are never inside.</p>
              </div>

              {status.guaranteeIn !== undefined && (
                <div className="chest-promise" data-testid="chest-guarantee">
                  <span>{status.guaranteeIn === 1 ? <b>Your next chest holds a legendary look.</b>
                    : <>A <b>legendary look</b> is certain within <b>{status.guaranteeIn} chests</b>.</>}</span>
                  <div role="progressbar" aria-label="Chests toward a certain legendary look" aria-valuemin={0}
                    aria-valuemax={status.guarantee} aria-valuenow={status.guarantee - status.guaranteeIn}>
                    <i style={{ width: 100 * (status.guarantee - status.guaranteeIn) / status.guarantee + '%' }} />
                  </div>
                </div>
              )}
              {videoNote && !status.days.includes(today) && <p className="video-note" role="status">{videoNote}</p>}
            </>}

            <footer>
              {phase === 'closed' && inside &&
                <button type="button" className="btn-enamel btn-chrome" data-testid="btn-chest-list-back" autoFocus
                  onClick={() => setInside(false)}>Back</button>}
              {phase === 'closed' && !inside && status.ready > 0 &&
                <button type="button" ref={action} className="btn-enamel btn-green" data-testid="btn-open-chest" onClick={open}>Open it</button>}
              {phase === 'closed' && !inside && videoReady && !status.days.includes(today) &&
                <button type="button" className="btn-enamel btn-gold" data-testid="btn-video-chest" onClick={() => onWatch(today)}>
                  ▶ Watch a video for a chest</button>}
              {phase === 'opening' &&
                <button type="button" ref={action} className="btn-enamel btn-chrome" data-testid="btn-skip-chest" onClick={() => setPhase('open')}>Skip</button>}
              {phase === 'open' && look &&
                <button type="button" ref={action} className="btn-enamel btn-green" data-testid="btn-wear-prize" disabled={worn}
                  onClick={() => onWear(look.id)}>{worn ? 'Wearing it' : 'Wear it'}</button>}
              {phase === 'open' &&
                <button type="button" ref={look ? undefined : action} className="btn-enamel btn-chrome" data-testid="btn-chest-back"
                  onClick={() => { setPrize(undefined); setPhase('closed'); }}>{status.ready ? 'Next chest' : 'Done'}</button>}
            </footer>
          </div>
        </div>
      </section>
    </div>
  );
}
