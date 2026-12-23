import { useEffect, useState } from 'react';
import type { Payout } from '../../data';
import type { ShiftResult } from '../../types';
import { Coin } from './Coin';
import { WardrobeIcon } from './WardrobePreview';
import '../styles/tips.css';

const STEP_MS = 160;

/**
 * Where the coins came from, one line for each bonus. The lines add up to the
 * total, which is already saved. The counting is only for show: a tap ends it.
 */
export function CoinReceipt({ payout, result, video = 0 }: { payout: Payout; result: ShiftResult; video?: number }) {
  const { base, lines, total } = payout;
  const final = total + video;
  const [step, setStep] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches ? lines.length : 0);
  useEffect(() => {
    if (step >= lines.length) return;
    const timer = window.setTimeout(() => setStep(step + 1), STEP_MS * (step ? 1 : 2));
    return () => window.clearTimeout(timer);
  }, [step, lines.length]);
  const done = step >= lines.length;
  const counted = done ? final : lines.slice(0, step).reduce((sum, line) => sum + line.coins, base);
  return (
    <section className="coin-receipt" aria-label={`Coins: ${final.toLocaleString()} in total`} data-testid="coin-receipt"
      onClick={() => setStep(lines.length)}>
      <ul>
        <li data-wide data-testid="tip-line-base"><span>Shift coins
          {result.coinsFromStarBonus > 0 && <small> Tips {result.coinsFromTips} · Stars {result.coinsFromStarBonus}</small>}</span>
          <b>+{base.toLocaleString()}</b></li>
        {lines.map((line, i) => (
          <li key={line.name} data-wide={!line.look || undefined} data-hidden={i >= step || undefined}
            data-testid={'tip-line-' + (line.look?.id ?? '2x')} data-coins={line.coins}>
            {line.look ? <WardrobeIcon id={line.look.id} /> : <i className="tips-2x" aria-hidden="true">2x</i>}
            <span>{line.name}{line.look && <em> +{line.look.tipPct}%</em>}</span>
            <b>+{line.coins.toLocaleString()}</b>
          </li>
        ))}
        {video > 0 && <li data-wide data-testid="tip-line-video"><span>▶ Video bonus</span><b>+{video.toLocaleString()}</b></li>}
      </ul>
      <strong className="coin-receipt-total">
        <span>COINS EARNED</span>
        <span data-testid="receipt-coins-earned" data-coins={final}><span aria-hidden={!done}>+{counted.toLocaleString()}</span> <Coin /></span>
      </strong>
    </section>
  );
}
