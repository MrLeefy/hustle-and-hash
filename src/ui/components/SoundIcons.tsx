// One set of sound icons for the title screen and the shift HUD.
export function SoundIcon({ kind, muted }: { kind: 'sfx' | 'bgm'; muted: boolean }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
      {kind === 'sfx' ? (
        <>
          <path d="M2 9h4l6-5v16l-6-5H2z" />
          {!muted && <path d="M15 8q4 4 0 8M18 5q7 7 0 14" fill="none" stroke="currentColor" strokeWidth="2" />}
        </>
      ) : <path d="M8 5l13-3v14a4 3.5 0 1 1-2-3V8l-9 2v9a4 3.5 0 1 1-2-3z" />}
      {muted && <path d={kind === 'sfx' ? 'M15 9l6 6M21 9l-6 6' : 'M3 3l18 18'} fill="none"
        stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />}
    </svg>
  );
}
