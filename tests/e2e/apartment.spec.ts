import { expect, test } from '@playwright/test';
import { HOME_KEY, type Home } from '../../src/home/room';
import {
  assertZeroRuntimeErrors,
  attachTelemetry,
  getSnapshot,
  goToVenueMap,
  launchLevel,
  openGame,
} from './helpers/dinerDriver';

test('grab, rotate, move and expand without touching career data @home', async ({ page }) => {
  const telemetry = attachTelemetry(page);
  await openGame(page, { path: '/?home' });
  const open = page.getByTestId('btn-home');
  await expect(page.locator('.flat')).toHaveCount(0);
  await open.click();
  const room = page.locator('.flat-viewport canvas');
  await expect(room).toBeVisible();
  const otherKeys = () =>
    page.evaluate((key) => Object.entries(localStorage).filter(([k]) => k !== key), HOME_KEY);
  const before = await otherKeys();
  const saved = () => page.evaluate((key) => JSON.parse(localStorage.getItem(key)!) as Home, HOME_KEY);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const r = (await room.boundingBox())!;
  const point = (x: number, y: number) => ({
    x: r.x + (x / 896) * r.width,
    y: r.y + (y / 716) * r.height,
  });
  const bed = point(736, 397);
  const free = point(418, 502);
  await page.mouse.move(bed.x, bed.y);
  await page.mouse.down();
  await page.mouse.move(free.x, free.y, { steps: 5 });
  await page.mouse.up();
  const turn = button('↺ Turn');
  await expect(turn).toBeVisible();
  for (const view of ['Right', 'Back', 'Left', 'Front']) {
    await turn.click();
    await expect(page.getByRole('status')).toContainText(view);
  }
  await button('Place').click();
  await expect(turn).toBeHidden();
  const first = await saved();
  expect(first.items.find((i) => i.kind === 6)).toMatchObject({ x: 5, y: 3, turn: 0 });
  await button('Expand').click();
  for (let i = 1; i <= 4; i++) {
    await page.getByRole('button', { name: /Expand ·/ }).click();
    const next = await saved();
    expect(next.size).toBe(i);
    expect(next.items).toEqual(first.items);
  }
  expect(await otherKeys()).toEqual(before);
  await page.reload();
  await expect(page.getByTestId('screen-title')).toBeVisible();
  await expect(room).toHaveCount(0);
  await open.click();
  await expect(room).toBeVisible();
  expect((await saved()).items).toEqual(first.items);
  await page.getByTestId('btn-close-home').click();
  await expect(room).toHaveCount(0);
  await expect(page.getByTestId('btn-play-career')).toBeVisible();
  assertZeroRuntimeErrors(telemetry);
});

test('Home returns to the map or a frozen shift without restarting @home', async ({ page }) => {
  const telemetry = attachTelemetry(page);
  await openGame(page);
  await goToVenueMap(page);
  const button = page.getByTestId('btn-home');
  const room = page.locator('.flat-viewport canvas');
  await button.click();
  await expect(room).toBeVisible();
  await page.goBack();
  await expect(room).toHaveCount(0);
  await expect(page.getByTestId('screen-venue-map')).toBeVisible();

  await launchLevel(page, 'hustle_hash_1');
  await page.getByTestId('btn-pause').click();
  const pause = page.getByTestId('modal-pause');
  await expect(pause).toBeVisible();
  const before = await getSnapshot(page);
  expect(before.status).toBe('paused');
  await button.click();
  await expect(room).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(room).toHaveCount(0);
  await expect(pause).toBeVisible();
  expect(await getSnapshot(page)).toEqual(before);
  await page.getByTestId('btn-resume').click();
  await expect.poll(async () => (await getSnapshot(page)).elapsedSec).toBeGreaterThan(before.elapsedSec);
  assertZeroRuntimeErrors(telemetry);
});
