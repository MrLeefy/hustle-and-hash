// Retro diner Google Sign-In & Cloud Save status controls for Title Screen and Venue Map.

import { useRef, useState } from 'react';
import { useCloudSync } from '../../cloud/CloudSyncContext';
import { legalSite } from '../../native/platform';

export interface CloudAccountChipProps {
  variant: 'topbar' | 'strip';
}

function GoogleMark() {
  return (
    <svg className="cloud-google-icon" viewBox="0 0 18 18" width="15" height="15" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62z"
      />
      <path
        fill="#34A853"
        d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.96v2.33A9 9 0 0 0 9 18z"
      />
      <path
        fill="#FBBC05"
        d="M3.97 10.72A5.41 5.41 0 0 1 3.69 9c0-.6.1-1.18.28-1.72V4.95H.96A9 9 0 0 0 0 9c0 1.45.35 2.83.96 4.05l3.01-2.33z"
      />
      <path
        fill="#EA4335"
        d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58C13.46.89 11.43 0 9 0A9 9 0 0 0 .96 4.95l3.01 2.33C4.68 5.16 6.66 3.58 9 3.58z"
      />
    </svg>
  );
}

export function CloudAccountChip({ variant }: CloudAccountChipProps) {
  const cloud = useCloudSync();
  const panel = useRef<HTMLDialogElement>(null);
  const [deleting, setDeleting] = useState<'ask' | 'busy' | 'failed' | null>(null);

  if (!cloud.available) {
    if (cloud.configured && cloud.status === 'offline') {
      return (
        <span
          className="cloud-status-pill cloud-status-offline"
          data-testid={`cloud-status-${variant}`}
          title="Playing offline — your progress is saved on this device and will sync once online"
        >
          ☁ Offline<span> · Local Save</span>
        </span>
      );
    }
    return null;
  }

  if (!cloud.authLoaded) {
    return (
      <span className="cloud-status-pill" data-testid={`cloud-status-${variant}`}>
        ☁ Checking<span>account…</span>
      </span>
    );
  }

  if (!cloud.isSignedIn) {
    return (
      <button
        type="button"
        className="btn-enamel btn-sm btn-pill btn-google-signin"
        data-testid={`btn-google-signin-${variant}`}
        aria-label={cloud.errorMessage ? cloud.errorMessage + ' Retry Google sign-in' :
          variant === 'topbar' ? 'Sign in with Google' : 'Google Cloud Save'}
        onClick={cloud.signInWithGoogle}
        title={cloud.errorMessage ?? 'Sign in with Google to back up your saves across phones and browsers'}
      >
        <GoogleMark />
        {cloud.errorMessage ? 'Retry sign-in' : variant === 'topbar' ? (
          <span>
            Sign in<span> with Google</span>
          </span>
        ) : (
          'Google Cloud Save'
        )}
      </button>
    );
  }

  const syncLabel =
    cloud.status === 'syncing'
      ? 'Syncing'
      : cloud.status === 'offline'
        ? 'Offline'
        : cloud.status === 'error'
          ? 'Retry Sync'
          : 'Synced';

  const syncBadge = `☁ ${syncLabel}`;
  const avatar = cloud.userAvatarUrl && (
    <img
      src={cloud.userAvatarUrl}
      alt=""
      className="cloud-avatar"
      width={18}
      height={18}
      referrerPolicy="no-referrer"
    />
  );
  const tone =
    cloud.status === 'error' ? 'btn-cherry' : cloud.status === 'offline' ? 'btn-chrome' : 'btn-green';

  if (variant === 'topbar') {
    return (
      <>
        <button
          type="button"
          data-testid="cloud-account-topbar"
          aria-label={`Cloud save, ${syncLabel}. Open account`}
          aria-haspopup="dialog"
          className={`btn-enamel btn-sm btn-pill account-toggle ${tone}`}
          onClick={() => { setDeleting(null); panel.current?.showModal(); }}
        >
          {avatar || (
            <span aria-hidden="true" className="cloud-icon">
              ☁
            </span>
          )}
          <span>{cloud.status === 'error' ? 'Retry' : syncLabel}</span>
          <svg viewBox="0 0 12 8" aria-hidden="true">
            <path d="m1 1 5 5 5-5" fill="none" stroke="currentColor" strokeWidth="2" />
          </svg>
        </button>
        <dialog ref={panel} aria-label="Cloud save" className="title-account-panel" data-testid="title-account-panel">
          <form method="dialog">
            <strong>Cloud save</strong>
            <button className="btn-enamel btn-chrome btn-sm" aria-label="Close account">
              ✕
            </button>
          </form>
          <div className="account-identity">
            {avatar}
            <b>{cloud.userDisplayName ?? 'Player'}</b>
          </div>
          {deleting ? <>
            <p role="status">{deleting === 'failed'
              ? 'That didn’t finish. Check your connection and try again.'
              : 'This permanently deletes your cloud save, your sign-in and this device’s career, coins included. It can’t be undone. Legendary looks can be restored from Google Play.'}</p>
            <div className="account-actions">
              <button type="button" className="btn-enamel btn-chrome" disabled={deleting === 'busy'}
                onClick={() => setDeleting(null)}>Keep it</button>
              <button type="button" className="btn-enamel btn-cherry" data-testid="btn-confirm-delete-account"
                disabled={deleting === 'busy'}
                onClick={async () => {
                  setDeleting('busy');
                  if (await cloud.deleteAccount()) window.location.replace('/');
                  else setDeleting('failed');
                }}>{deleting === 'busy' ? 'Deleting…' : 'Delete forever'}</button>
            </div>
          </> : <>
          <p role="status">{cloud.errorMessage ?? syncBadge}</p>
          <div className="account-actions">
            <button
              type="button"
              className="btn-enamel btn-teal"
              data-testid="btn-cloud-sync-topbar"
              disabled={cloud.status === 'syncing'}
              onClick={() => void cloud.syncNow()}
            >
              {cloud.status === 'error' ? 'Retry Sync' : 'Sync Now'}
            </button>
            <button
              type="button"
              className="btn-enamel btn-chrome"
              data-testid="btn-google-signout-topbar"
              onClick={() => void cloud.signOut()}
            >
              Sign Out
            </button>
          </div>
          <div className="account-legal">
            <a href={legalSite + '/privacy.html'} target="_blank" rel="noreferrer">Privacy</a>
            <button type="button" data-testid="btn-delete-account" onClick={() => setDeleting('ask')}>Delete account</button>
          </div>
          </>}
        </dialog>
      </>
    );
  }

  return (
    <div
      className={`cloud-account-group cloud-account-${variant}`}
      data-testid={`cloud-account-${variant}`}
    >
      <button
        type="button"
        className={`btn-enamel btn-sm btn-pill ${tone}`}
        data-testid={`btn-cloud-sync-${variant}`}
        onClick={() => void cloud.syncNow()}
        title={
          cloud.errorMessage ??
          (cloud.lastSyncedIso
            ? `Signed in as ${cloud.userEmail ?? cloud.userDisplayName ?? 'Player'} — click to sync now`
            : 'Click to sync save to Vercel Neon database')
        }
      >
        {avatar}
        <span className="cloud-account-name">{cloud.userDisplayName ?? 'Player'}</span>
        <span className="cloud-sync-tag">{syncBadge}</span>
      </button>

      <button
        type="button"
        className="btn-enamel btn-sm btn-pill btn-chrome"
        data-testid={`btn-google-signout-${variant}`}
        onClick={() => void cloud.signOut()}
        title="Sign out of cloud saves (your local copy stays on this device)"
      >
        Sign Out
      </button>
    </div>
  );
}
