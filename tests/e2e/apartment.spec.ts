import { expect, test } from '@playwright/test';
import { HOME_KEY, type Home } from '../../src/home/room';
import { assertZeroRuntimeErrors, attachTelemetry } from './helpers/dinerDriver';

test('grab, rotate, move and expand without touching career data @home', async ({ page }) => {
  const telemetry = attachTelemetry(page);
  await page.goto('/?home');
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
  await page.reload();
  await expect(room).toBeVisible();
  expect((await saved()).items).toEqual(first.items);
  expect(await otherKeys()).toEqual(before);
  assertZeroRuntimeErrors(telemetry);
});
