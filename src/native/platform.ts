import { Capacitor } from '@capacitor/core';

export const isAndroidApp = Capacitor.getPlatform() === 'android';

/** The app opens its policies in the browser, never on top of the game. */
export const legalSite = isAndroidApp ? 'https://dizzys-diner.vercel.app' : '';
