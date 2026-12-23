import { Coin } from './Coin';
import { CoinReceipt } from './CoinReceipt';
import { dialogFocus } from '../helpers/dialogFocus';
import '../styles/chest.css';
import { useEffect, useRef, useState } from 'react';
import { ENDLESS_FULL_COINS, ENDLESS_MAX_COINS, MASTERY_PRIZES, VENUES, chestStatus, shiftPayout, videoCoins, type Payout } from '../../data';
import type { SaveData, ShiftResult } from '../../types';
import {
  computeReceiptRows,
  formatReceiptStatus,
  modeLabel,
  receiptNote,
  resolveNextCareerLevel,
  shortVenueName,
  suggestUpgrade,
  type ShiftGains,
} from '../helpers/shiftFlow';

export interface ShiftResultModalProps {
  result: ShiftResult;
  save: SaveData;
  /** The score for each star on this shift. */
  goals: readonly number[];
  gains?: ShiftGains | null;
  retrySave?: () => void;
  /** What was saved for this shift, bonus by bonus. */
  payout?: Payout;
  /** Opens the store. Present only while 2x tips are on sale to this player. */
  onGet2x?: () => void;
  /** Present only while a video is ready. Resolves true once the coins are paid. */
  onDoubleCoins?: (coins: number) => Promise<boolean>;
  videoNote?: string | null;
  onOpenChest: () => void;
  onNextShift: (nextLevelId: string) => void;
  onReplayShift: () => void;
  onOpenShop: () => void;
  onReturnToMap: () => void;
}

export function ShiftResultModal({
  result,
  save,
  goals,
  gains,
  retrySave,
  payout = shiftPayout(result.totalCoinsEarned, false, []),
  onGet2x,
  onDoubleCoins,
  videoNote,
  onOpenChest,
  onNextShift,
  onReplayShift,
  onOpenShop,
  onReturnToMap,
}: ShiftResultModalProps) {
  const primaryActionBtnRef = useRef<HTMLButtonElement | null>(null);
  const [doubled, setDoubled] = useState<'watching' | 'done' | null>(null);
  const venue = VENUES[result.venueId];
  const statusInfo = formatReceiptStatus({ ...result, totalCoinsEarned: payout.total });
  const rows = computeReceiptRows(result);
  const nextInfo = resolveNextCareerLevel(result, save);
  const canProceedNext = result.won && nextInfo.nextLevel !== null && nextInfo.isUnlocked;
  const chest = chestStatus(save);
  const extra = videoCoins(result.totalCoinsEarned);
  // 2x tips already pay what the video would. Together they would make 4x.
  const twice = payout.double || !!save.tips2x;
  const upgrade = suggestUpgrade(save, result.venueId);
  const opened = gains?.opened[0];

  useEffect(() => {
    primaryActionBtnRef.current?.focus();
  }, []);

  return (
    <div className="modal-backdrop" role="presentation">
      {result.won && (
        <div className="confetti" aria-hidden="true">
          {Array.from({length: 44}, (_, i) => (
            <i key={i} style={{
              left: ((i * 17) % 100) + '%',
              animationDelay: (i * 23 % 17) / 13 + 's',
              backgroundColor: ['#ffe360', '#ff5e52', '#40f7eb', '#ff99cc'][i%4],
            }} />
          ))}
        </div>
      )}
      <div
        className="modal-panel receipt-panel"
        ref={dialogFocus} role="dialog"
        aria-modal="true"
        aria-labelledby="receipt-heading"
        data-testid="modal-shift-result"
      >
        <div className="receipt-serrated-top" aria-hidden="true" />

        <div className="receipt-head">
          <div className="receipt-diner-name">
            ★ {modeLabel(result.levelId).toUpperCase()} · {venue.name} ★
          </div>
          <h2
            id="receipt-heading"
            className="receipt-stamp"
            data-testid="receipt-status"
            data-won={String(result.won)}
            data-fail-reason={result.failReason ?? ''}
          >
            {statusInfo.headline}
          </h2>
          <p className="receipt-subtext">{receiptNote(result, goals, gains)}</p>
          {result.won && result.levelId === 'mastery_' + venue.shiftIds.at(-1) &&
            <strong>{MASTERY_PRIZES[venue.id].name} is in your wardrobe!</strong>}
          {result.won && result.levelId === venue.shiftIds.at(-1) &&
            <strong>Mastery is open at {venue.name}!</strong>}
        </div>

        <div className="modal-body" data-opened={!!opened}>
          {retrySave && (
            <div role="alert">
              <button type="button" className="btn-enamel btn-sm btn-cherry"
                data-testid="retry-save" onClick={retrySave}>
                Device save failed · Retry
              </button>
            </div>
          )}
          {opened && (
            <div className="receipt-opened" data-testid="receipt-opened">
              <strong>{VENUES[opened].name} is open!</strong>
              <button type="button" className="btn-enamel btn-gold btn-sm" data-testid="btn-visit-venue"
                onClick={() => onNextShift(VENUES[opened].shiftIds[0])}>Visit {shortVenueName(opened)} →</button>
            </div>
          )}
          <div
            className="receipt-stars-box"
            data-testid="receipt-stars"
            data-stars={result.starsEarned}
            aria-label={`${result.starsEarned} of 3 stars earned`}
          >
            {[1, 2, 3].map((idx) => (
              <span
                key={idx}
                className={result.starsEarned >= idx ? 'star-lit' : 'star-empty'}
              >
                ★
              </span>
            ))}
            <span className="receipt-stars-count">{result.starsEarned}/3</span>
          </div>

          <div className="receipt-lines">
            <div className="receipt-row">
              <span>Service &amp; Meal Tips</span>
              <span className="receipt-dots" />
              <span>+${rows.mealTips.toLocaleString()}</span>
            </div>
            <div className="receipt-row">
              <span>Color Chain Bonuses ({result.colorMatches})</span>
              <span className="receipt-dots" />
              <span>+${rows.colorBonuses.toLocaleString()}</span>
            </div>
            <div className="receipt-row">
              <span>Action Combos (Max ×{Math.max(1, result.maxActionChain)})</span>
              <span className="receipt-dots" />
              <span>+${rows.comboBonuses.toLocaleString()}</span>
            </div>
            {rows.hazardBonuses > 0 && (
              <div className="receipt-row">
                <span>Hazard &amp; Hero Bonuses</span>
                <span className="receipt-dots" />
                <span>+${rows.hazardBonuses.toLocaleString()}</span>
              </div>
            )}
            {result.walkouts > 0 && (
              <div className="receipt-row receipt-penalty">
                <span>Walkout Penalties ({result.walkouts})</span>
                <span className="receipt-dots" />
                <span>-${rows.walkoutPenalties.toLocaleString()}</span>
              </div>
            )}
          </div>

          <div className="receipt-total-block">
            <div className="receipt-total-row">
              <span>TOTAL SCORE</span>
              <span
                data-testid="receipt-total-score"
                data-score={result.score}
              >
                ${result.score.toLocaleString()}
              </span>
            </div>

            {payout.lines.length > 0 ? <CoinReceipt payout={payout} result={result} video={doubled === 'done' ? extra : 0} /> : <div className="receipt-coins-row">
              <span>
                COINS EARNED
                {result.coinsFromStarBonus > 0 && (
                  <small style={{ marginLeft: 6, fontSize: 11, fontWeight: 700 }}>
                    (Tips +{result.coinsFromTips} · Star Bonus +{result.coinsFromStarBonus})
                  </small>
                )}
              </span>
              <span
                data-testid="receipt-coins-earned"
                data-coins={result.totalCoinsEarned}
              >
                +{result.totalCoinsEarned} <Coin />
              </span>
            </div>}
            {upgrade && (
              <p className="receipt-upgrade" data-testid="receipt-upgrade" data-ready={upgrade.affordable}>
                {upgrade.affordable
                  ? <>You have {save.coins.toLocaleString()} <Coin />, enough to <b>{upgrade.text}</b>!</>
                  : <>{(upgrade.cost - save.coins).toLocaleString()} <Coin /> more to <b>{upgrade.text}</b>.</>}
              </p>
            )}
            {result.mode === 'endless' && result.coinsFromTips > ENDLESS_FULL_COINS && (
              <p className="video-note">After {ENDLESS_FULL_COINS} coins an Endless run pays half, up to {ENDLESS_MAX_COINS.toLocaleString()}.</p>
            )}
            {videoNote && !twice && doubled === null && extra > 0 && <p className="video-note" role="status">{videoNote}</p>}
            {doubled === 'done'
              ? <strong className="receipt-doubled" role="status" data-testid="receipt-doubled">Thanks for watching! +{extra} <Coin /></strong>
              : onDoubleCoins && !twice && doubled === null && result.totalCoinsEarned > 0 && (<>
                <button type="button" className="btn-enamel btn-gold btn-sm receipt-double" data-testid="btn-double-coins"
                  onClick={async () => {
                    setDoubled('watching');
                    setDoubled(await onDoubleCoins(extra) ? 'done' : null);
                  }}>
                  ▶ Watch a video for +{extra} coins
                </button>
                {onGet2x && <button type="button" className="tips-always" data-testid="btn-get-2x" onClick={onGet2x}>Always get 2x tips</button>}
              </>)}
            {(chest.won > 0 || chest.ready > 0) && (
              <div className="receipt-chest" data-testid="receipt-chest">
                {chest.ready
                  ? <><span>A dress-up chest is ready!</span>
                      <button type="button" className="btn-enamel btn-teal btn-sm" data-testid="btn-result-chest" onClick={onOpenChest}>Open chest</button></>
                  : <span>{chest.winsLeft} more win{chest.winsLeft === 1 ? '' : 's'} for a dress-up chest</span>}
              </div>
            )}
          </div>

          {result.won && nextInfo.nextLevel && !nextInfo.isUnlocked && nextInfo.lockedMessage && (
            <div className="receipt-locked-hint">{nextInfo.lockedMessage}</div>
          )}
        </div>

        <div className="modal-footer">
          <button
            type="button"
            className="btn-enamel btn-wood btn-sm"
            data-testid="btn-result-map"
            onClick={onReturnToMap}
          >
            Map
          </button>

          <button
            type="button"
            className="btn-enamel btn-teal btn-sm"
            data-testid="btn-result-shop"
            onClick={onOpenShop}
          >
            {upgrade?.affordable && <span className="badge-dot" aria-hidden="true" />}
            Shop
          </button>


          <button
            ref={!canProceedNext ? primaryActionBtnRef : undefined}
            type="button"
            className="btn-enamel btn-gold btn-sm"
            data-testid="btn-replay-shift"
            onClick={onReplayShift}
          >
            Replay
          </button>

          {canProceedNext && nextInfo.nextLevel && (
            <button
              ref={primaryActionBtnRef}
              type="button"
              className="btn-enamel btn-green"
              data-testid="btn-next-shift"
              onClick={() => onNextShift(nextInfo.nextLevel!.id)}
            >
              Next Shift →
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
