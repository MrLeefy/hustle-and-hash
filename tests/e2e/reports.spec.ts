import { expect, test, type Page } from '@playwright/test';
import { goToVenueMap, launchLevel } from './helpers/dinerDriver';

async function collect(page: Page, status = 200) {
  const got: any[] = [];
  const server = { status };
  await page.route('**/api/report', route => {
    if (server.status === 200) got.push(...JSON.parse(route.request().postData()!).reports);
    return route.fulfill({ status: server.status, json: {} });
  });
  return { got, server };
}

test('a crash on a screen offers a way back and is reported once', async ({ page }) => {
  const { got } = await collect(page);
  await page.goto('/?seed=1&reports');
  await expect(page.getByTestId('btn-play-career')).toBeVisible();
  await page.evaluate(() => { Number.prototype.toLocaleString = () => { throw new Error('test fault for jo@mail.test'); }; });
  await page.getByTestId('btn-play-career').click();
  await expect(page.getByTestId('crash-screen')).toContainText('Your career is safe');
  await expect.poll(() => got.filter(r => r.kind === 'screen').length).toBe(1);
  const report = got.find(r => r.kind === 'screen');
  expect(report.message).toBe('Error: test fault for [email]');
  expect(report.stack).toContain('.js:');
  expect(report.device).toMatch(/Chrome \d+/);
  await page.getByRole('button', { name: 'Back to the diner' }).click();
  await expect(page.getByTestId('btn-play-career')).toBeVisible();
});

test('reports wait on the phone until the server takes them', async ({ page }) => {
  const { got, server } = await collect(page, 503);
  await page.goto('/?seed=1&reports');
  await page.evaluate(() => { for (let i = 0; i < 50; i++) setTimeout(() => { throw new Error('again'); }); void Promise.reject(new Error('later')); });
  await expect.poll(() => page.evaluate(() => localStorage.getItem('diner_reports_v1'))).toContain('later');
  expect(got).toHaveLength(0);
  server.status = 200;
  await page.reload();
  await expect.poll(() => got.filter(r => r.type === 'error').map(r => r.kind + ' ' + r.message).sort()).toEqual(['error Error: again', 'promise Error: later']);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('diner_reports_v1'))).toBeNull();
});

test('says so when the game died last time, but not after a normal exit', async ({ page }) => {
  const { got } = await collect(page);
  await page.goto('/?seed=1&reports');
  await page.reload();
  await expect.poll(() => got.filter(r => r.name === 'open').length).toBe(2);
  expect(got.filter(r => r.kind === 'closed')).toHaveLength(0);
  // A page that is killed never gets to clear its mark.
  await page.addInitScript(() => localStorage.setItem('diner_open_v1', 'hustle_hash_4'));
  await page.reload();
  await expect.poll(() => got.find(r => r.kind === 'closed')?.where).toBe('hustle_hash_4');
});

test('sends nothing once turned off', async ({ page }) => {
  const { got } = await collect(page);
  await page.goto('/?seed=1&reports');
  await page.getByTestId('btn-play-career').click();
  await page.getByTestId('btn-reports').click();
  await expect(page.getByTestId('btn-reports')).toHaveAttribute('aria-pressed', 'false');
  const before = got.length;
  await page.evaluate(() => { setTimeout(() => { throw new Error('quiet'); }); });
  await page.waitForTimeout(500);
  await page.reload();
  await page.waitForTimeout(500);
  expect(got).toHaveLength(before);
  expect(await page.evaluate(() => localStorage.getItem('diner_reports_v1'))).toBeNull();
});

test('the owner page asks for a sign-in and shows nothing else', async ({ page }) => {
  await page.goto('/?seed=1#home-base');
  await expect(page.getByTestId('home-base')).toContainText('Only the owner can see this');
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByTestId('btn-play-career')).toBeVisible();
});

test('an ordinary test or developer visit reports nothing', async ({ page }) => {
  const { got } = await collect(page);
  await page.goto('/?seed=1');
  await goToVenueMap(page);
  await launchLevel(page, 'hustle_hash_1');
  expect(got).toHaveLength(0);
});
