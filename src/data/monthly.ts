import type { StyleId } from '../types';
import { styleItem } from './styles';

/**
 * One featured look for each calendar month, the same every year. To add one:
 * draw it, list it in STYLES with monthly(), then put its ID in its month here.
 * A month without a look of its own features one that is sold all year.
 */
export const MONTHLY_LOOKS: readonly StyleId[] = [
  'hair_galaxy', 'gown_sweetheart', 'wings_fairy', 'trail_rainbow', 'gown_gold', 'hair_sunset',
  'trail_fireworks', 'wings_phoenix', 'trail_comet', 'wings_bat', 'gown_galaxy', 'wings_frost',
];

const names = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function monthlyLook(date = new Date()) {
  const month = date.getMonth();
  return { item: styleItem(MONTHLY_LOOKS[month])!, month: names[month] };
}

/** The month a look is sold in, or nothing when it is sold all year. */
export function onlyInMonth(id: string): string | undefined {
  return styleItem(id)?.monthOnly ? names[MONTHLY_LOOKS.indexOf(id as StyleId)] : undefined;
}

export const onSaleNow = (id: string, date = new Date()) =>
  !styleItem(id)?.monthOnly || MONTHLY_LOOKS[date.getMonth()] === id;
