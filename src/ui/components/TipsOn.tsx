import { tipLooks, tipPct } from '../../data';
import type { SaveData } from '../../types';
import '../styles/tips.css';

/** Shows an owner that their bonuses are on before a shift starts. */
export function TipsOn({ save }: { save: SaveData }) {
  const extra = tipPct(tipLooks(save));
  if (!save.tips2x && !extra) return null;
  return (
    <span className="tips-on" data-testid="tips-on">
      {save.tips2x && <i className="tips-2x">2x</i>} {save.tips2x && 'tips'}{save.tips2x && extra > 0 && ' · '}
      {extra > 0 && `outfit +${extra}% coins`}
    </span>
  );
}
