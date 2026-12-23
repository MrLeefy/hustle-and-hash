import { useEffect, useState } from 'react';
import { DAILY_GIFTS, dailyGift, localDay, videoCoins } from '../../data';
import type { SaveData } from '../../types';
import { Coin } from '../components/Coin';
import { dialogFocus } from '../helpers/dialogFocus';
import '../styles/store.css';

export function DailyGiftModal({ save, videoReady, videoNote, onCollect, onDouble, onClose }: {
  save: SaveData; videoReady: boolean; videoNote?: string | null;
  onCollect: () => void; onDouble: (coins: number) => Promise<boolean>; onClose: () => void;
}) {
  const { ready, step, coins } = dailyGift(save, localDay());
  // Doubling is offered once, right after collecting, and only by choice.
  const [doubling, setDoubling] = useState<'offer' | 'watching' | 'done' | null>(null);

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
      <section className="modal-panel gift-panel" ref={dialogFocus} role="dialog" aria-modal="true"
        aria-labelledby="gift-heading" data-testid="modal-daily-gift" onClick={e => e.stopPropagation()}>
        <h2 id="gift-heading">Daily tip jar</h2>
        <p>{ready ? 'One gift a day. Missing a day never loses your place.' : 'Collected. Come back tomorrow for the next one.'}</p>
        <ol>
          {DAILY_GIFTS.map((amount, i) => (
            <li key={i} data-done={i < step || (i === step && !ready)} data-today={i === step} aria-current={i === step ? 'step' : undefined}>
              <span>Day {i + 1}</span><Coin /><b>{amount}</b>
            </li>
          ))}
        </ol>
        {doubling === 'offer' && videoNote && <p className="video-note" role="status">{videoNote}</p>}
        <footer>
          {ready
            ? <button type="button" className="btn-enamel btn-green" data-testid="btn-collect-gift"
                onClick={() => { onCollect(); setDoubling('offer'); }}>Collect {coins} <Coin /></button>
            : doubling === 'offer' && videoReady
              ? <button type="button" className="btn-enamel btn-gold" data-testid="btn-double-gift"
                  onClick={async () => { setDoubling('watching'); setDoubling(await onDouble(videoCoins(coins)) ? 'done' : 'offer'); }}>
                  ▶ Watch a video for +{videoCoins(coins)} coins</button>
              : doubling === 'done' && <strong role="status">Thanks for watching! +{videoCoins(coins)} coins</strong>}
          <button type="button" className="btn-enamel btn-chrome" data-testid="btn-close-gift" onClick={onClose}>
            {ready ? 'Later' : 'Done'}</button>
        </footer>
      </section>
    </div>
  );
}
