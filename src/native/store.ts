import { Capacitor, registerPlugin } from '@capacitor/core';
import { isAndroidApp } from './platform';

type Listener = { remove(): Promise<void> };
export interface OwnedPurchase { id: string; token: string; acknowledged: boolean }

/** Google Play Billing, reached through DinerStorePlugin.java. */
interface DinerStore {
  getProducts(options: { ids: string[] }): Promise<{ products: { id: string; price: string; micros?: number; currency?: string }[] }>;
  buy(options: { id: string }): Promise<{ state: 'purchased' | 'pending' | 'canceled' }>;
  getPurchases(): Promise<{ purchases: OwnedPurchase[] }>;
  finish(options: { token: string; consume: boolean }): Promise<void>;
  addListener(event: 'purchasesChanged', run: () => void): Promise<Listener>;
}

/** Videos a player chooses to watch. The plugin has no way to show one unasked. */
interface DinerVideos {
  prepare(): Promise<{ ready: boolean; privacyOptions: boolean }>;
  /** The phone writes the reward down the moment it is earned. */
  watch(options: { id: string; reward: string }): Promise<{ earned: boolean; shown?: boolean }>;
  /** Rewards earned but not yet confirmed as saved, such as after a crash. */
  owed(): Promise<{ rewards: { id: string; reward: string }[] }>;
  settle(options: { id: string }): Promise<void>;
  showPrivacyOptions(): Promise<void>;
}

// Neither plugin exists on the web, so the website never offers a purchase or a video.
export const hasStore = isAndroidApp && Capacitor.isPluginAvailable('DinerStore');
export const hasVideos = isAndroidApp && Capacitor.isPluginAvailable('DinerVideos');
export const playStore = registerPlugin<DinerStore>('DinerStore');
export const videos = registerPlugin<DinerVideos>('DinerVideos');
