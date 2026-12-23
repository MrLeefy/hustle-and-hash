import { Capacitor, registerPlugin } from '@capacitor/core';
import { useCallback, useEffect, useState } from 'react';
import type { PendingSave } from '../cloud/syncSession';
import type { SaveData } from '../types';
import { isAndroidApp } from './platform';
import { selectProfile } from './profiles';

type Player = { id: string; name: string; email: string | null };
interface DinerAccount {
  getSession(): Promise<Player | { id?: never }>;
  signIn(): Promise<Player>;
  signOut(): Promise<void>;
  deleteAccount(options: { id: string }): Promise<void>;
  sync(options: { id: string; write?: string }): Promise<{ save: SaveData | null; updatedAt: string | null }>;
}

export const hasNativeAccount = isAndroidApp && Capacitor.isPluginAvailable('DinerAccount');
const native = registerPlugin<DinerAccount>('DinerAccount');

export function useAndroidAccount() {
  const [player, setPlayer] = useState<Player | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  const activate = useCallback((profile: Player | { id?: never }) => {
    const next = profile.id ? profile : null;
    if (selectProfile(next?.id ?? null)) {
      window.location.reload();
      return;
    }
    setLoginError(null);
    setPlayer(next);
    setLoaded(true);
  }, []);

  const reauthenticate = useCallback(() => {
    setPlayer(null);
    setLoginError('Sign in again to sync your local save.');
    setLoaded(true);
  }, []);

  useEffect(() => {
    let active = true;
    const restore = () => native.getSession().then(profile => {
      if (active) activate(profile);
    }).catch(() => { if (active) reauthenticate(); });
    void restore();
    window.addEventListener('diner-account-restored', restore);
    return () => {
      active = false;
      window.removeEventListener('diner-account-restored', restore);
    };
  }, [activate, reauthenticate]);

  const signInWithGoogle = useCallback(() => {
    setLoaded(false);
    native.signIn().then(activate).catch(error => {
      setLoaded(true);
      if (error?.code !== 'CANCELED') setLoginError('Sign-in failed. Check your connection and try again.');
    });
  }, [activate]);

  const endAccount = useCallback(async () => {
    await native.signOut();
    activate({});
  }, [activate]);

  const eraseAccount = useCallback(async () => {
    if (!player) throw new Error('No active player.');
    await native.deleteAccount({ id: player.id });
  }, [player]);

  const request = async (signal: AbortSignal, write?: PendingSave) => {
    if (!player || signal.aborted) throw new Error('No active player.');
    try {
      return await native.sync({ id: player.id, write: write && JSON.stringify(write) });
    } catch (error) {
      if (!signal.aborted && (error as { code?: string })?.code === 'REAUTH') reauthenticate();
      throw new Error('Saved locally. Cloud sync will retry.');
    }
  };

  return {
    isLoaded: loaded, userId: player?.id, userDisplayName: player?.name ?? null,
    userEmail: player?.email ?? null, userAvatarUrl: null, loginError,
    signInWithGoogle, endAccount, eraseAccount, request,
  };
}
