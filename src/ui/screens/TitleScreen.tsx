import { Coin } from '../components/Coin';
import { chestStatus, dailyGift, LEVELS, localDay } from '../../data';
import { useEffect, useRef } from 'react';
import { MAX_DPR } from '../../data';
import { renderStorefrontBackdrop } from '../../renderer';
import type { SaveData } from '../../types';
import { CloudAccountChip } from '../components/CloudAccountChip';
import { SoundIcon } from '../components/SoundIcons';
import { isDocumentHidden, isNewPlayer } from '../helpers/shiftFlow';

export interface TitleScreenProps {
  save: SaveData;
  onContinue?: () => void;
  onPlayCareer: () => void;
  /** Straight into the first shift, for somebody who has never played. */
  onFirstShift: () => void;
  onStartEndless: () => void;
  onOpenWardrobe: () => void;
  onOpenHowToPlay: () => void;
  onOpenGift: () => void;
  onOpenChest: () => void;
  /** Present only when Google Play has prices. */
  onOpenStore?: () => void;
  onToggleSfx: () => void;
  onToggleBgm: () => void;
  /** Present only when the browser can show a native install prompt and the app is not installed. */
  onInstallApp?: () => void;
}

export function TitleScreen({
  save,
  onContinue,
  onPlayCareer,
  onFirstShift,
  onStartEndless,
  onOpenWardrobe,
  onOpenHowToPlay,
  onOpenGift,
  onOpenChest,
  onOpenStore,
  onToggleSfx,
  onToggleBgm,
  onInstallApp,
}: TitleScreenProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let lastFrame = -1000;

    const syncSize = () => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) return false;
      const dpr = Math.min(MAX_DPR, window.devicePixelRatio || 1);
      const nextW = Math.max(1, Math.round(rect.width * dpr));
      const nextH = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== nextW || canvas.height !== nextH) {
        canvas.width = nextW;
        canvas.height = nextH;
      }
      return true;
    };

    const drawFrame = (nowMs: number) => {
      if (!isDocumentHidden(document) && nowMs - lastFrame >= (motion.matches ? 200 : 15) && syncSize()) {
        lastFrame = nowMs;
        // CRITICAL: Identity transform + backing-store pixel dimensions (avoid dpr^2 double-scaling!)
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        renderStorefrontBackdrop(ctx, canvas.width, canvas.height, motion.matches ? 0 : nowMs);
      }
      rafId = window.requestAnimationFrame(drawFrame);
    };

    const resizeObserver =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => syncSize()) : null;
    resizeObserver?.observe(canvas);
    window.addEventListener('resize', syncSize);

    // Paint an immediate frame so first paint is never blank
    if (syncSize()) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      renderStorefrontBackdrop(ctx, canvas.width, canvas.height, performance.now());
    }
    rafId = window.requestAnimationFrame(drawFrame);

    return () => {
      window.cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      window.removeEventListener('resize', syncSize);
    };
  }, []);

  const { sfxMuted, bgmMuted } = save.settings;
  const chest = chestStatus(save);
  const newPlayer = !onContinue && isNewPlayer(save);
  const giftReady = dailyGift(save, localDay()).ready;

  return (
    <main className="title-screen" data-testid="screen-title">
      <div className="title-topbar">
        <button type="button" className="btn-enamel btn-sm btn-pill btn-cherry title-wardrobe"
          data-testid="btn-title-wardrobe" aria-label="Open wardrobe" onClick={onOpenWardrobe}>
          <svg viewBox="0 0 26 24" aria-hidden="true" fill="none" stroke="currentColor"
            strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
            <path d="M10 6a3 3 0 1 1 3 3v2L2.8 17.4Q1 19 3.3 20h19.4q2.3-1 .5-2.6L13 11"/>
          </svg>
          <span>Wardrobe</span>
        </button>
        <button type="button" className="btn-enamel btn-sm btn-pill btn-gold title-icon" data-testid="btn-daily-gift"
          aria-label={giftReady ? 'Daily gift ready' : 'Daily gift'} onClick={onOpenGift}>
          <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor"
            strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 11h16v10H4zM2.5 7h19v4h-19zM12 7v14M12 7C7 7 6 2.6 8.8 2.6 11 2.6 12 7 12 7c0 0 1-4.4 3.2-4.4C18 2.6 17 7 12 7"/>
          </svg>
          {giftReady && <span className="badge-dot" aria-hidden="true" />}
        </button>
        {(save.totalStars > 0 || chest.won > 0 || chest.days.length > 0) && <button type="button"
          className="btn-enamel btn-sm btn-pill btn-teal title-icon" data-testid="btn-title-chest"
          aria-label={chest.ready ? 'Dress-up chest ready' : 'Dress-up chest'} onClick={onOpenChest}>
          <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor"
            strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 11V9q0-5 5-5h8q5 0 5 5v2M3 11h18v9H3zM12 9.5v4"/>
          </svg>
          {chest.ready > 0 && <span className="badge-dot" aria-hidden="true" />}
        </button>}
        {onOpenStore && <button type="button" className="btn-enamel btn-sm btn-pill btn-green title-icon"
          data-testid="btn-title-store" aria-label="Open store" onClick={onOpenStore}>
          <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor"
            strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 10v11h16V10M2.5 10 5 3h14l2.5 7a3.2 3.2 0 0 1-6.3 0 3.2 3.2 0 0 1-6.4 0 3.2 3.2 0 0 1-6.3 0M10 21v-6h4v6"/>
          </svg>
        </button>}
        {(save.totalStars > 0 || save.coins > 0) && (
          <div className="title-profile-chip" aria-label="Player progress">
            <span>★ {save.totalStars}/{LEVELS.length * 3}</span>
            <span><Coin /> {save.coins.toLocaleString()}</span>
          </div>
        )}

        <div className="title-audio-group">
          <CloudAccountChip variant="topbar" />
          {onInstallApp && (
            <button
              type="button"
              className="btn-enamel btn-sm btn-pill btn-gold title-install"
              aria-label="Install game"
              data-testid="btn-install-title"
              onClick={onInstallApp}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" />
              </svg>
              <span>Install</span>
            </button>
          )}
          <button
            type="button"
            className={`btn-enamel btn-sm btn-pill ${sfxMuted ? 'btn-chrome' : 'btn-teal'}`}
            data-testid="btn-toggle-sfx"
            aria-pressed={sfxMuted}
            data-muted={String(sfxMuted)}
            aria-label={sfxMuted ? "Enable sounds" : "Mute sounds"}
            onClick={onToggleSfx}
          >
            <SoundIcon kind="sfx" muted={sfxMuted} />
          </button>
          <button
            type="button"
            className={`btn-enamel btn-sm btn-pill ${bgmMuted ? 'btn-chrome' : 'btn-teal'}`}
            data-testid="btn-toggle-bgm"
            aria-pressed={bgmMuted}
            data-muted={String(bgmMuted)}
            aria-label={bgmMuted ? "Enable music" : "Mute music"}
            onClick={onToggleBgm}
          >
            <SoundIcon kind="bgm" muted={bgmMuted} />
          </button>
        </div>
      </div>

      <div className="title-stage">
        <canvas ref={canvasRef} className="title-backdrop-canvas" aria-hidden="true" />
        <div className="title-overlay" aria-hidden="true" />
        <div className="title-hero">
          <h1 className="title-logo">
            <img src="/art/logo.webp" alt="Dizzys Diner" draggable={false} />
          </h1>
          <div className="title-cta-stack">
            <button
              type="button"
              className="btn-enamel btn-cherry title-cta-hero"
              data-testid={onContinue ? 'btn-continue-shift' : newPlayer ? 'btn-first-shift' : 'btn-play-career'}
              onClick={onContinue ?? (newPlayer ? onFirstShift : onPlayCareer)}
            >
              <svg viewBox="0 0 30 32" aria-hidden="true"><path d="M4 5Q4 1 8 3L27 14Q31 16 27 18L8 29Q4 31 4 27Z"/></svg> {onContinue ? 'Resume Shift' : newPlayer ? 'Start Playing' : 'Play Career'}
            </button>

            <div className="title-cta-row">
              <button
                type="button"
                className="btn-enamel btn-teal"
                data-testid={onContinue || newPlayer ? 'btn-play-career' : 'btn-endless-shift'}
                onClick={onContinue || newPlayer ? onPlayCareer : onStartEndless}
              >
                {onContinue ? 'Play Career' : newPlayer ? 'Town Map' : <><span aria-hidden="true">∞</span> Endless Shift</>}
              </button>
              <button
                type="button"
                className="btn-enamel btn-gold"
                data-testid="btn-how-to-play"
                onClick={onOpenHowToPlay}
              >
                <span aria-hidden="true">?</span> How to Play
              </button>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
