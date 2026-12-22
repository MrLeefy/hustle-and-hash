// Optional Clerk Google Sign-In + Neon Postgres cloud save synchronization.
// Designed to fail open into instant localStorage play whenever offline, unconfigured, or automated.

import { ClerkProvider, useAuth, useClerk, useUser } from '@clerk/react';
import {
  Component,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ErrorInfo,
  type ReactNode,
} from 'react';
import { sanitizeSaveData } from '../storage';
import type { SaveData } from '../types';
import { getClerkPublishableKey, shouldEnableCloudAuth } from './authConfig';
import { isAndroidApp } from '../native/platform';
import { createSyncSession } from './syncSession';

export type CloudSyncStatus = 'disabled' | 'signed_out' | 'syncing' | 'synced' | 'offline' | 'error';

export interface CloudSyncContextValue {
  /** True when Clerk auth is mounted and active in this session. */
  available: boolean;
  /** True when a publishable key is configured (even if currently offline). */
  configured: boolean;
  authLoaded: boolean;
  isSignedIn: boolean;
  userDisplayName: string | null;
  userEmail: string | null;
  userAvatarUrl: string | null;
  status: CloudSyncStatus;
  lastSyncedIso: string | null;
  errorMessage: string | null;
  signInWithGoogle: () => void;
  signOut: () => Promise<void>;
  pushSave: (save: SaveData, opts?: { forceOverwrite?: boolean; immediate?: boolean }) => void;
  syncNow: () => Promise<void>;
}

const NOOP_ASYNC = async (): Promise<void> => {};
const NOOP = (): void => {};

const DEFAULT_CONTEXT: CloudSyncContextValue = {
  available: false,
  configured: false,
  authLoaded: true,
  isSignedIn: false,
  userDisplayName: null,
  userEmail: null,
  userAvatarUrl: null,
  status: 'disabled',
  lastSyncedIso: null,
  errorMessage: null,
  signInWithGoogle: NOOP,
  signOut: NOOP_ASYNC,
  pushSave: NOOP,
  syncNow: NOOP_ASYNC,
};

const CloudSyncContext = createContext<CloudSyncContextValue>(DEFAULT_CONTEXT);

export function useCloudSync(): CloudSyncContextValue {
  return useContext(CloudSyncContext);
}

interface CloudSyncBridgeProps {
  getLocalSave: () => SaveData;
  onApplyCloudSave: (merged: SaveData) => void;
  publish: (value: CloudSyncContextValue | null) => void;
}

interface SaveApiResponse {
  save: SaveData | null;
  updatedAt: string | null;
  error?: string;
}

function ClerkSyncBridge({ getLocalSave, onApplyCloudSave, publish }: CloudSyncBridgeProps) {
  const { isLoaded, isSignedIn, getToken, userId } = useAuth();
  const { user } = useUser();
  const clerk = useClerk();

  const [status, setStatus] = useState<CloudSyncStatus>('signed_out');
  const [lastSyncedIso, setLastSyncedIso] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const getLocalSaveRef = useRef(getLocalSave);
  getLocalSaveRef.current = getLocalSave;
  const onApplyCloudSaveRef = useRef(onApplyCloudSave);
  onApplyCloudSaveRef.current = onApplyCloudSave;

  const sessionRef = useRef<ReturnType<typeof createSyncSession> | null>(null);
  const getTokenRef = useRef(getToken);
  getTokenRef.current = getToken;
  const debounceTimerRef = useRef<number | null>(null);

  const syncWithCloud = useCallback(async () => {
    const session = sessionRef.current;
    if (!session) return;
    if (!navigator.onLine) {
      setStatus('offline');
      return;
    }
    setStatus('syncing');
    setErrorMessage(null);
    try {
      await session.sync();
    } catch (error) {
      if (sessionRef.current !== session) return;
      setStatus(navigator.onLine ? 'error' : 'offline');
      setErrorMessage(error instanceof Error ? error.message : 'Saved locally. Cloud sync will retry.');
    }
  }, []);

  useEffect(() => {
    if (!isLoaded || !isSignedIn || !userId) {
      setStatus('signed_out');
      setLastSyncedIso(null);
      setErrorMessage(null);
      return;
    }
    const session = createSyncSession({
      local: () => getLocalSaveRef.current(),
      apply: save => onApplyCloudSaveRef.current(save),
      request: async (signal, write) => {
        const token = await getTokenRef.current();
        if (!token) throw new Error('Sign in again to sync your local save.');
        const response = await fetch('/api/save', {
          signal, method: write ? 'PUT' : 'GET',
          headers: { Authorization: 'Bearer ' + token, ...(write && { 'Content-Type': 'application/json' }) },
          body: write ? JSON.stringify(write) : undefined,
        });
        if (!response.ok) throw new Error('Saved locally. Cloud sync failed (' + response.status + ').');
        const payload = await response.json() as SaveApiResponse;
        return { ...payload, save: payload.save ? sanitizeSaveData(payload.save) : null };
      },
      synced: updatedAt => {
        setLastSyncedIso(updatedAt ?? new Date().toISOString());
        setStatus('synced');
      },
    });
    sessionRef.current = session;
    void syncWithCloud();
    return () => {
      if (debounceTimerRef.current !== null) window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
      session.close();
      sessionRef.current = null;
    };
  }, [isLoaded, isSignedIn, userId, syncWithCloud]);

  // Auto-sync when coming back online or returning to the installed PWA / tab.
  useEffect(() => {
    if (!isLoaded || !isSignedIn) return;
    const handleOnline = () => {
      void syncWithCloud();
    };
    const handleOffline = () => {
      setStatus('offline');
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void syncWithCloud();
      }
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [isLoaded, isSignedIn, syncWithCloud]);

  const pushSave = useCallback<CloudSyncContextValue['pushSave']>((save, opts) => {
    const session = sessionRef.current;
    if (!session) return;
    session.queue(save, opts?.forceOverwrite);
    if (debounceTimerRef.current !== null) window.clearTimeout(debounceTimerRef.current);
    debounceTimerRef.current = null;
    if (opts?.immediate || opts?.forceOverwrite) {
      void syncWithCloud();
    } else {
      debounceTimerRef.current = window.setTimeout(() => {
        debounceTimerRef.current = null;
        void syncWithCloud();
      }, 650);
    }
  }, [syncWithCloud]);

  const signInWithGoogle = useCallback(() => {
    clerk.openSignIn({
      appearance: {
        variables: {
          colorPrimary: '#e63946',
          colorBackground: '#fff8e7',
          colorForeground: '#2b1d17',
          borderRadius: '14px',
        },
      },
    });
  }, [clerk]);

  const signOut = useCallback(async () => {
    const session = sessionRef.current;
    if (!session) return;
    try {
      await session.signOut(() => clerk.signOut({ redirectUrl: '/' }));
    } catch {
      if (sessionRef.current === session) {
        setStatus('error');
        setErrorMessage('Could not sign out. You’re still signed in. Try again.');
      }
      return;
    }
    if (sessionRef.current !== session) return;
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    sessionRef.current = null;
  }, [clerk]);

  const userDisplayName =
    user?.firstName?.trim() ||
    user?.fullName?.trim() ||
    user?.username?.trim() ||
    user?.primaryEmailAddress?.emailAddress?.split('@')[0] ||
    null;

  const value = useMemo<CloudSyncContextValue>(
    () => ({
      available: true,
      configured: true,
      authLoaded: isLoaded,
      isSignedIn: Boolean(isSignedIn),
      userDisplayName,
      userEmail: user?.primaryEmailAddress?.emailAddress ?? null,
      userAvatarUrl: user?.imageUrl ?? null,
      status,
      lastSyncedIso,
      errorMessage,
      signInWithGoogle,
      signOut,
      pushSave,
      syncNow: syncWithCloud,
    }),
    [
      isLoaded,
      isSignedIn,
      userDisplayName,
      user?.primaryEmailAddress?.emailAddress,
      user?.imageUrl,
      status,
      lastSyncedIso,
      errorMessage,
      signInWithGoogle,
      signOut,
      pushSave,
      syncWithCloud,
    ],
  );

  useEffect(() => {
    publish(value);
    return () => publish(null);
  }, [publish, value]);
  return null;
}

interface ErrorBoundaryProps {
  fallback: ReactNode;
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

class ClerkErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Non-fatal: fall back to offline/local save mode cleanly.
  }

  render() {
    if (this.state.hasError) {
      return this.props.fallback;
    }
    return this.props.children;
  }
}

export interface CloudSyncProviderProps {
  getLocalSave: () => SaveData;
  onApplyCloudSave: (merged: SaveData) => void;
  children: ReactNode;
}

/**
 * Wraps the application with Clerk Google Sign-In & Neon cloud sync when configured and online.
 * If offline, unconfigured, or under automated webdriver tests, renders children directly with
 * zero external script requests so the PWA & E2E suites stay 100% resilient.
 */
export function CloudSyncProvider({
  getLocalSave,
  onApplyCloudSave,
  children,
}: CloudSyncProviderProps) {
  // The bundled origin has no /api/save and Google does not support WebView OAuth.
  // Keep the Android build local until native sign-in and API routing are configured.
  const publishableKey = isAndroidApp ? '' : getClerkPublishableKey();
  const [online, setOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine !== false : true,
  );

  useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const enabled = shouldEnableCloudAuth({ publishableKey, online });

  const offlineFallbackValue = useMemo<CloudSyncContextValue>(
    () => ({
      ...DEFAULT_CONTEXT,
      configured: publishableKey.length > 0,
      status: publishableKey.length > 0 && !online ? 'offline' : 'disabled',
    }),
    [publishableKey, online],
  );

  // Only the optional account bridge mounts/unmounts when connectivity
  // changes. Keep the same game tree across offline, sign-in and auth errors.
  const [bridge, publish] = useState<CloudSyncContextValue | null>(null);
  const account = useMemo(() => enabled ? (
    <ClerkErrorBoundary fallback={null}>
      <ClerkProvider publishableKey={publishableKey} afterSignOutUrl="/">
        <ClerkSyncBridge getLocalSave={getLocalSave} onApplyCloudSave={onApplyCloudSave} publish={publish} />
      </ClerkProvider>
    </ClerkErrorBoundary>
  ) : null, [enabled, publishableKey, getLocalSave, onApplyCloudSave]);

  return (
    <CloudSyncContext.Provider value={enabled && bridge ? bridge : offlineFallbackValue}>
      {children}
      {account}
    </CloudSyncContext.Provider>
  );
}
