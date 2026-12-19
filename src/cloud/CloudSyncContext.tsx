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
import { areSavesEquivalent, mergeSaveData } from './mergeSave';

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
  children: ReactNode;
}

interface SaveApiResponse {
  save: SaveData | null;
  updatedAt: string | null;
  error?: string;
}

function ClerkSyncBridge({ getLocalSave, onApplyCloudSave, children }: CloudSyncBridgeProps) {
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

  const syncedUserIdRef = useRef<string | null>(null);
  const dirtySaveRef = useRef<{ save: SaveData; forceOverwrite: boolean } | null>(null);
  const debounceTimerRef = useRef<number | null>(null);
  const inFlightRef = useRef<boolean>(false);

  const uploadToCloud = useCallback(
    async (saveToPush: SaveData, forceOverwrite: boolean): Promise<boolean> => {
      if (!isLoaded || !isSignedIn) return false;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        dirtySaveRef.current = { save: saveToPush, forceOverwrite };
        setStatus('offline');
        return false;
      }

      setStatus('syncing');
      setErrorMessage(null);
      try {
        const token = await getToken();
        if (!token) {
          setStatus('signed_out');
          return false;
        }
        const res = await fetch('/api/save', {
          method: 'PUT',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ save: saveToPush, forceOverwrite }),
        });

        if (!res.ok) {
          const errPayload = (await res.json().catch(() => null)) as { error?: string } | null;
          dirtySaveRef.current = { save: saveToPush, forceOverwrite };
          setStatus('error');
          setErrorMessage(errPayload?.error ?? `Cloud save failed (${res.status})`);
          return false;
        }

        const payload = (await res.json()) as SaveApiResponse;
        if (payload.save) {
          const canonical = sanitizeSaveData(payload.save);
          if (!areSavesEquivalent(canonical, getLocalSaveRef.current())) {
            onApplyCloudSaveRef.current(canonical);
          }
        }
        dirtySaveRef.current = null;
        setLastSyncedIso(payload.updatedAt ?? new Date().toISOString());
        setStatus('synced');
        return true;
      } catch {
        dirtySaveRef.current = { save: saveToPush, forceOverwrite };
        setStatus(typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'error');
        setErrorMessage('Offline — saved locally and will sync when back online.');
        return false;
      }
    },
    [getToken, isLoaded, isSignedIn],
  );

  const syncWithCloud = useCallback(async (): Promise<void> => {
    if (!isLoaded || !isSignedIn || inFlightRef.current) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setStatus('offline');
      return;
    }

    // If an explicit dirty write (e.g. offline progress or reset) is queued, flush it first.
    if (dirtySaveRef.current) {
      const pending = dirtySaveRef.current;
      inFlightRef.current = true;
      try {
        await uploadToCloud(pending.save, pending.forceOverwrite);
      } finally {
        inFlightRef.current = false;
      }
      return;
    }

    inFlightRef.current = true;
    setStatus('syncing');
    setErrorMessage(null);
    try {
      const token = await getToken();
      if (!token) {
        setStatus('signed_out');
        return;
      }

      const res = await fetch('/api/save', {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
      });

      if (!res.ok) {
        const errPayload = (await res.json().catch(() => null)) as { error?: string } | null;
        setStatus('error');
        setErrorMessage(errPayload?.error ?? `Cloud sync failed (${res.status})`);
        return;
      }

      const payload = (await res.json()) as SaveApiResponse;
      const localSave = getLocalSaveRef.current();

      if (payload.save === null) {
        // First time this Google account has synced — upload local progress right away.
        await uploadToCloud(localSave, false);
        return;
      }

      const remoteSave = sanitizeSaveData(payload.save);
      const merged = mergeSaveData(localSave, remoteSave);

      if (!areSavesEquivalent(merged, localSave)) {
        onApplyCloudSaveRef.current(merged);
      }

      if (!areSavesEquivalent(merged, remoteSave)) {
        await uploadToCloud(merged, false);
      } else {
        setLastSyncedIso(payload.updatedAt ?? new Date().toISOString());
        setStatus('synced');
      }
    } catch {
      setStatus(typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'error');
      setErrorMessage('Could not reach cloud save right now.');
    } finally {
      inFlightRef.current = false;
    }
  }, [getToken, isLoaded, isSignedIn, uploadToCloud]);

  // Initial sync upon signing in (or switching Google accounts).
  useEffect(() => {
    if (!isLoaded) return;
    if (!isSignedIn || !userId) {
      syncedUserIdRef.current = null;
      dirtySaveRef.current = null;
      setStatus('signed_out');
      setLastSyncedIso(null);
      setErrorMessage(null);
      return;
    }

    if (syncedUserIdRef.current !== userId) {
      syncedUserIdRef.current = userId;
      void syncWithCloud();
    }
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

  // Cleanup debounce timer on unmount.
  useEffect(() => {
    return () => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
      }
    };
  }, []);

  const pushSave = useCallback(
    (save: SaveData, opts?: { forceOverwrite?: boolean; immediate?: boolean }) => {
      if (!isLoaded || !isSignedIn) return;
      const forceOverwrite = opts?.forceOverwrite === true;
      dirtySaveRef.current = { save, forceOverwrite };

      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }

      if (opts?.immediate || forceOverwrite) {
        void uploadToCloud(save, forceOverwrite);
        return;
      }

      debounceTimerRef.current = window.setTimeout(() => {
        debounceTimerRef.current = null;
        const latest = dirtySaveRef.current;
        if (latest) {
          void uploadToCloud(latest.save, latest.forceOverwrite);
        }
      }, 650);
    },
    [isLoaded, isSignedIn, uploadToCloud],
  );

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
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    dirtySaveRef.current = null;
    syncedUserIdRef.current = null;
    await clerk.signOut({ redirectUrl: '/' });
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

  return <CloudSyncContext.Provider value={value}>{children}</CloudSyncContext.Provider>;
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
  const publishableKey = getClerkPublishableKey();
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

  if (!enabled) {
    return (
      <CloudSyncContext.Provider value={offlineFallbackValue}>{children}</CloudSyncContext.Provider>
    );
  }

  const fallbackTree = (
    <CloudSyncContext.Provider value={offlineFallbackValue}>{children}</CloudSyncContext.Provider>
  );

  return (
    <ClerkErrorBoundary fallback={fallbackTree}>
      <ClerkProvider publishableKey={publishableKey} afterSignOutUrl="/">
        <ClerkSyncBridge getLocalSave={getLocalSave} onApplyCloudSave={onApplyCloudSave}>
          {children}
        </ClerkSyncBridge>
      </ClerkProvider>
    </ClerkErrorBoundary>
  );
}
