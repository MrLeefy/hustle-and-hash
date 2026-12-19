import { useEffect, useRef } from 'react';
import { MAX_DPR } from '../../data';
import { renderStorefrontBackdrop } from '../../renderer';
import type { SaveData } from '../../types';
import { CloudAccountChip } from '../components/CloudAccountChip';
import { isDocumentHidden } from '../helpers/shiftFlow';

export interface TitleScreenProps {
  save: SaveData;
  onPlayCareer: () => void;
  onStartEndless: () => void;
  onOpenHowToPlay: () => void;
  onToggleSfx: () => void;
  onToggleBgm: () => void;
  /** Present only when the browser can show a native install prompt and the app is not installed. */
  onInstallApp?: () => void;
}

export function TitleScreen({
  save,
  onPlayCareer,
  onStartEndless,
  onOpenHowToPlay,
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
      if (!isDocumentHidden(document) && syncSize()) {
        // CRITICAL: Identity transform + backing-store pixel dimensions (avoid dpr^2 double-scaling!)
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        renderStorefrontBackdrop(ctx, canvas.width, canvas.height, nowMs);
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

  return (
    <main className="title-screen" data-testid="screen-title">
      <canvas ref={canvasRef} className="title-backdrop-canvas" aria-hidden="true" />

      <div className="title-overlay">
        <div className="title-topbar">
          {(save.totalStars > 0 || save.coins > 0) && (
            <div className="title-profile-chip" aria-label="Player progress">
              <span>★ {save.totalStars}/45</span>
              <span>🪙 {save.coins.toLocaleString()}</span>
            </div>
          )}

          <div className="title-audio-group">
            <CloudAccountChip variant="topbar" />
            {onInstallApp && (
              <button
                type="button"
                className="btn-enamel btn-sm btn-pill btn-cherry"
                data-testid="btn-install-title"
                onClick={onInstallApp}
              >
                ⬇ Install
              </button>
            )}
            <button
              type="button"
              className={`btn-enamel btn-sm btn-pill ${sfxMuted ? 'btn-chrome' : 'btn-teal'}`}
              data-testid="btn-toggle-sfx"
              aria-pressed={sfxMuted}
              data-muted={String(sfxMuted)}
              onClick={onToggleSfx}
            >
              {sfxMuted ? 'SFX OFF' : 'SFX ON'}
            </button>
            <button
              type="button"
              className={`btn-enamel btn-sm btn-pill ${bgmMuted ? 'btn-chrome' : 'btn-teal'}`}
              data-testid="btn-toggle-bgm"
              aria-pressed={bgmMuted}
              data-muted={String(bgmMuted)}
              onClick={onToggleBgm}
            >
              {bgmMuted ? 'BGM OFF' : 'BGM ON'}
            </button>
          </div>
        </div>

        <div className="title-hero">
          <div className="title-marquee">
            <span className="title-marquee-kicker">Original Table-Service Game</span>
            <h1 className="title-logo">HUSTLE &amp; HASH</h1>
            <p className="title-tagline">
              Seat Guests · Chef Bram Cooks · Deliver Hot Plates Straight to Booths!
            </p>
          </div>

          <div className="title-cta-stack">
            <button
              type="button"
              className="btn-enamel btn-cherry title-cta-hero"
              data-testid="btn-play-career"
              onClick={onPlayCareer}
            >
              ★ Play Career
            </button>

            <div className="title-cta-row">
              <button
                type="button"
                className="btn-enamel btn-teal"
                data-testid="btn-endless-shift"
                onClick={onStartEndless}
              >
                Endless Shift
              </button>
              <button
                type="button"
                className="btn-enamel btn-gold"
                data-testid="btn-how-to-play"
                onClick={onOpenHowToPlay}
              >
                How to Play
              </button>
            </div>
          </div>
        </div>

        <div className="title-footer-note">
          Hustle &amp; Hash Diner · Lagoon Luau Lounge · Moonbase Malt Shop · 100% Skill-Earned Coins &amp; Unlimited Play
        </div>
      </div>
    </main>
  );
}
