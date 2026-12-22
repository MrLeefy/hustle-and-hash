import { useSyncExternalStore } from 'react';
import { shiftOutfit } from '../../data';
import type { SaveData } from '../../types';
import { WardrobePreview } from './WardrobePreview';

// The game is played sideways. The Android app locks the screen, but a website
// cannot turn an iPhone. A tall window on a computer still shows the whole room.
const UPRIGHT = '(orientation: portrait) and (pointer: coarse)';

function subscribe(changed: () => void) {
  const query = window.matchMedia?.(UPRIGHT);
  query?.addEventListener('change', changed);
  return () => query?.removeEventListener('change', changed);
}

/** Whether a phone or tablet is held upright. */
export function useUpright(): boolean {
  return useSyncExternalStore(subscribe, () => window.matchMedia?.(UPRIGHT).matches ?? false, () => false);
}

export function TurnPhone({ save, playing }: { save: SaveData; playing: boolean }) {
  const device = Math.min(window.innerWidth, window.innerHeight) >= 600 ? 'tablet' : 'phone';
  return (
    <section className="turn-phone" role="alert" data-testid="turn-phone">
      <div className="turn-dizzy"><WardrobePreview hat={save.equippedHat} outfit={shiftOutfit(save)} facing="down" /></div>
      <svg className="turn-icon" aria-hidden="true" viewBox="-14 0 148 120" fill="none" strokeLinecap="round" strokeLinejoin="round">
        <g className="turn-device">
          <rect x="38" y="20" width="44" height="80" rx="9" fill="#fff6df" stroke="#321320" strokeWidth="5" />
          <rect x="45" y="30" width="30" height="56" rx="2" fill="#19bcbc" />
          <circle cx="60" cy="93" r="2.6" fill="#321320" />
        </g>
        <path d="M103 20a48 48 0 0 1 17 33M111 47l9 7 7-9" stroke="#ffcf65" strokeWidth="6" />
      </svg>
      <h1>Turn your {device} sideways</h1>
      <p>{playing && <strong>Your shift is paused. </strong>}If the screen doesn’t turn, switch off rotation lock.</p>
    </section>
  );
}
