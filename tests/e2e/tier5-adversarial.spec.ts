import { expect, test, type Page } from '@playwright/test';
import {
  ALL_VENUES_PATCH,
  BASE_FLO_SPEED,
  assertZeroExternalAudioRequests,
  assertZeroRuntimeErrors,
  attachTelemetry,
  clickBound,
  clickStation,
  clickTable,
  findEmptyFloorClientPoint,
  getBounds,
  getSnapshot,
  isReadyInLine,
  isSeatReadyInLine,
  launchLevel,
  openGame,
  openLevelBriefing,
  readPersistedSave,
  seedProfile,
  startShift,
  waitForDebugHandle,
  waitForEntityBound,
  waitForSnapshot,
} from './helpers/dinerDriver';

async function dispatchCanvasPointer(
  page: Page,
  type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel' | 'lostpointercapture',
  opts: { pointerId: number; clientX: number; clientY: number; pointerType?: string; button?: number },
): Promise<void> {
  await page.evaluate(
    ({ eventType, payload }) => {
      const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="game-canvas"]');
      if (!canvas) throw new Error('game-canvas not found');
      const evt = new PointerEvent(eventType, {
        bubbles: true,
        cancelable: true,
        pointerId: payload.pointerId,
        pointerType: payload.pointerType ?? 'touch',
        isPrimary: payload.pointerId === 1 || payload.pointerId === 31 || payload.pointerId === 32 || payload.pointerId === 33 || payload.pointerId === 41 || payload.pointerId === 51,
        button: payload.button ?? 0,
        buttons: eventType === 'pointerup' || eventType === 'pointercancel' ? 0 : 1,
        clientX: payload.clientX,
        clientY: payload.clientY,
      });
      canvas.dispatchEvent(evt);
    },
    { eventType: type, payload: opts },
  );
}

async function dispatchCanvasContextMenu(page: Page, clientX: number, clientY: number): Promise<void> {
  await page.evaluate(
    ({ x, y }) => {
      const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="game-canvas"]');
      if (!canvas) throw new Error('game-canvas not found');
      const evt = new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        button: 2,
        clientX: x,
        clientY: y,
      });
      canvas.dispatchEvent(evt);
    },
    { x: clientX, y: clientY },
  );
}

test.describe('Tier 5 — Adversarial Hardening & Edge Resilience (@tier5)', () => {
  test('T5-01 Same-JS-turn double click on btn-start-shift deducts boost coins strictly once', async ({
    page,
  }) => {
    test.setTimeout(45_000);
    const telemetry = attachTelemetry(page);
    await seedProfile(page, { coins: 200 }, { seed: 50101 });
    await openLevelBriefing(page, 'greasy_spoon_1');

    const fastFloBtn = page.getByTestId('boost-toggle-fast_flo');
    await fastFloBtn.click();
    await expect(fastFloBtn).toHaveAttribute('data-selected', 'true');

    // Synchronous double click in the exact same JS turn before React unmounts PreShiftModal
    await page.evaluate(() => {
      const btn = document.querySelector<HTMLButtonElement>('[data-testid="btn-start-shift"]');
      if (!btn) throw new Error('btn-start-shift not found');
      btn.click();
      btn.click();
    });

    await expect(page.getByTestId('screen-gameplay')).toBeVisible({ timeout: 10_000 });
    await waitForDebugHandle(page);

    const snap = await getSnapshot(page);
    expect(snap.status).toBe('active');
    expect(snap.flo.speed).toBeGreaterThan(BASE_FLO_SPEED);

    const persisted = await readPersistedSave(page);
    expect(persisted).not.toBeNull();
    expect(persisted!.coins).toBe(125); // 200 - 75 strictly once (NEVER 50!)

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T5-02 OS/browser modifier combos do not hijack shortcuts while unmodified keys execute cleanly', async ({
    page,
  }) => {
    test.setTimeout(45_000);
    const telemetry = attachTelemetry(page);
    await openGame(page, { seed: 50102, clearStorage: true });
    await launchLevel(page, 'greasy_spoon_1');

    // Wait for Wave 1 party in line
    await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => isSeatReadyInLine(p)),
      15_000,
      100,
      'Wave 1 party waiting in line',
    );

    // Queue 2 station actions so Flo has >= 1 queued item in flo.queue
    await clickStation(page, 'coffee_station');
    await clickStation(page, 'podium');
    await clickStation(page, 'coffee_station');
    const beforeMod = await waitForSnapshot(
      page,
      (s) => s.flo.queueLength >= 1,
      5_000,
      60,
      'Flo has at least 1 queued action',
    );
    expect(beforeMod.status).toBe('active');
    expect(beforeMod.selectedPartyId).toBeNull();

    const sfxBefore = await page.getByTestId('btn-hud-mute-sfx').getAttribute('aria-pressed');
    const bgmBefore = await page.getByTestId('btn-hud-mute-bgm').getAttribute('aria-pressed');
    expect(sfxBefore).toBe('false');
    expect(bgmBefore).toBe('false');

    // Fire OS/browser modifier combos — ALL MUST BE IGNORED
    await page.keyboard.press('Control+m');
    await page.keyboard.press('Meta+Digit1');
    await page.keyboard.press('Alt+Space');
    await page.keyboard.press('Control+Backspace');
    await page.waitForTimeout(150);

    const afterMod = await getSnapshot(page);
    expect(afterMod.status).toBe('active');
    expect(afterMod.selectedPartyId).toBeNull();
    expect(afterMod.flo.queueLength).toBeGreaterThanOrEqual(1);
    await expect(page.getByTestId('modal-pause')).toHaveCount(0);
    await expect(page.getByTestId('btn-hud-mute-sfx')).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByTestId('btn-hud-mute-bgm')).toHaveAttribute('aria-pressed', 'false');

    // Unmodified shortcuts MUST still work cleanly
    await page.keyboard.press('Digit1');
    const afterDigit1 = await waitForSnapshot(
      page,
      (s) => s.selectedPartyId !== null,
      4_000,
      60,
      'Digit1 selects waiting queue slot 0',
    );
    expect(afterDigit1.selectedPartyId).not.toBeNull();

    await page.keyboard.press('Backspace');
    const afterBackspace = await waitForSnapshot(
      page,
      (s) => s.flo.queueLength === 0,
      4_000,
      60,
      'Backspace clears Flo queue',
    );
    expect(afterBackspace.flo.queueLength).toBe(0);

    await page.keyboard.press('KeyM');
    await expect(page.getByTestId('btn-hud-mute-sfx')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('btn-hud-mute-bgm')).toHaveAttribute('aria-pressed', 'true');

    await page.keyboard.press('Space');
    await expect(page.getByTestId('modal-pause')).toBeVisible({ timeout: 5_000 });
    const afterSpace = await getSnapshot(page);
    expect(afterSpace.status).toBe('paused');

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T5-03 PauseModal auto-focuses btn-resume so Enter and Space resume cleanly without mutating hidden HUD controls', async ({
    page,
  }) => {
    test.setTimeout(45_000);
    const telemetry = attachTelemetry(page);
    await openGame(page, { seed: 50103, clearStorage: true });
    await launchLevel(page, 'greasy_spoon_1');

    // Case A: Click btn-speed-toggle (1.5x) -> Space pause -> Enter resumes keeping 1.5x!
    await page.getByTestId('btn-speed-toggle').click();
    await waitForSnapshot(page, (s) => s.speedMultiplier === 1.5, 5_000, 60, 'Speed 1.5x active');

    await page.keyboard.press('Space');
    await expect(page.getByTestId('modal-pause')).toBeVisible({ timeout: 5_000 });
    const activeAfterSpace = await page.evaluate(() =>
      document.activeElement?.getAttribute('data-testid'),
    );
    expect(activeAfterSpace).toBe('btn-resume');

    await page.keyboard.press('Enter');
    await expect(page.getByTestId('modal-pause')).toHaveCount(0);
    const snapAfterEnterA = await waitForSnapshot(
      page,
      (s) => s.status === 'active',
      4_000,
      60,
      'Resumed active via Enter',
    );
    expect(snapAfterEnterA.speedMultiplier).toBe(1.5);

    // Case B: Click btn-pause -> btn-resume auto-focused -> Enter resumes cleanly
    await page.getByTestId('btn-pause').click();
    await expect(page.getByTestId('modal-pause')).toBeVisible({ timeout: 5_000 });
    const activeAfterPauseBtn = await page.evaluate(() =>
      document.activeElement?.getAttribute('data-testid'),
    );
    expect(activeAfterPauseBtn).toBe('btn-resume');

    await page.keyboard.press('Enter');
    await expect(page.getByTestId('modal-pause')).toHaveCount(0);
    const snapAfterEnterB = await getSnapshot(page);
    expect(snapAfterEnterB.status).toBe('active');

    // Case C: Pause via Space -> Space on focused btn-resume resumes ONCE without double-toggling
    await page.keyboard.press('Space');
    await expect(page.getByTestId('modal-pause')).toBeVisible({ timeout: 5_000 });
    await page.keyboard.press('Space');
    await expect(page.getByTestId('modal-pause')).toHaveCount(0);
    const snapAfterSpaceResume = await getSnapshot(page);
    expect(snapAfterSpaceResume.status).toBe('active');
    expect(snapAfterSpaceResume.speedMultiplier).toBe(1.5);

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T5-04 Multi-touch second-finger resilience, lostpointercapture/pointercancel cleanup, and right-click mid-drag cancel', async ({
    page,
  }) => {
    test.setTimeout(45_000);
    const telemetry = attachTelemetry(page);
    await openGame(page, { seed: 50104, clearStorage: true });
    await launchLevel(page, 'greasy_spoon_1');

    const readySnap = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => isSeatReadyInLine(p)),
      15_000,
      100,
      'Wave 1 party waiting in line',
    );
    const partyId = readySnap.waitingParties.find((p) => isSeatReadyInLine(p))!.id;
    const partyBound = await waitForEntityBound(page, 'waiting_party', partyId);
    const t1Bound = await waitForEntityBound(page, 'table', 'table_1');
    const t2Bound = await waitForEntityBound(page, 'table', 'table_2');
    const midX = (partyBound.cx + t1Bound.cx) / 2;
    const midY = (partyBound.cy + t1Bound.cy) / 2;

    // 1. Right-click (contextmenu) mid-drag cancels drag cleanly
    await dispatchCanvasPointer(page, 'pointerdown', {
      pointerId: 31,
      clientX: partyBound.cx,
      clientY: partyBound.cy,
      pointerType: 'mouse',
    });
    await dispatchCanvasPointer(page, 'pointermove', {
      pointerId: 31,
      clientX: midX,
      clientY: midY,
      pointerType: 'mouse',
    });
    await dispatchCanvasContextMenu(page, midX, midY);
    await dispatchCanvasPointer(page, 'pointerup', {
      pointerId: 31,
      clientX: t1Bound.cx,
      clientY: t1Bound.cy,
      pointerType: 'mouse',
    });
    await page.waitForTimeout(100);
    let snap = await getSnapshot(page);
    expect(snap.tables.find((t) => t.id === 'table_1')!.occupiedByPartyId).toBeNull();
    expect(snap.waitingParties.some((p) => p.id === partyId)).toBe(true);

    // 2. lostpointercapture clears active drag so stale pointerup does not seat
    await dispatchCanvasPointer(page, 'pointerdown', {
      pointerId: 32,
      clientX: partyBound.cx,
      clientY: partyBound.cy,
    });
    await dispatchCanvasPointer(page, 'pointermove', {
      pointerId: 32,
      clientX: midX,
      clientY: midY,
    });
    await dispatchCanvasPointer(page, 'lostpointercapture', {
      pointerId: 32,
      clientX: midX,
      clientY: midY,
    });
    await dispatchCanvasPointer(page, 'pointerup', {
      pointerId: 32,
      clientX: t1Bound.cx,
      clientY: t1Bound.cy,
    });
    await page.waitForTimeout(100);
    snap = await getSnapshot(page);
    expect(snap.tables.find((t) => t.id === 'table_1')!.occupiedByPartyId).toBeNull();
    expect(snap.waitingParties.some((p) => p.id === partyId)).toBe(true);

    // 3. pointercancel clears active drag so stale pointerup does not seat
    await dispatchCanvasPointer(page, 'pointerdown', {
      pointerId: 33,
      clientX: partyBound.cx,
      clientY: partyBound.cy,
    });
    await dispatchCanvasPointer(page, 'pointermove', {
      pointerId: 33,
      clientX: midX,
      clientY: midY,
    });
    await dispatchCanvasPointer(page, 'pointercancel', {
      pointerId: 33,
      clientX: midX,
      clientY: midY,
    });
    await dispatchCanvasPointer(page, 'pointerup', {
      pointerId: 33,
      clientX: t1Bound.cx,
      clientY: t1Bound.cy,
    });
    await page.waitForTimeout(100);
    snap = await getSnapshot(page);
    expect(snap.tables.find((t) => t.id === 'table_1')!.occupiedByPartyId).toBeNull();
    expect(snap.waitingParties.some((p) => p.id === partyId)).toBe(true);

    // 4. Multi-touch: Finger 2 touching table_2 mid-drag does NOT abort Finger 1's active drag
    await dispatchCanvasPointer(page, 'pointerdown', {
      pointerId: 41,
      clientX: partyBound.cx,
      clientY: partyBound.cy,
    });
    await dispatchCanvasPointer(page, 'pointermove', {
      pointerId: 41,
      clientX: midX,
      clientY: midY,
    });
    // Second finger interacts with table_2 and lifts
    await dispatchCanvasPointer(page, 'pointerdown', {
      pointerId: 42,
      clientX: t2Bound.cx,
      clientY: t2Bound.cy,
    });
    await dispatchCanvasPointer(page, 'pointermove', {
      pointerId: 42,
      clientX: t2Bound.cx + 8,
      clientY: t2Bound.cy + 4,
    });
    await dispatchCanvasPointer(page, 'pointerup', {
      pointerId: 42,
      clientX: t2Bound.cx + 8,
      clientY: t2Bound.cy + 4,
    });
    // Finger 1 finishes drop onto table_1 -> MUST seat cleanly!
    await dispatchCanvasPointer(page, 'pointermove', {
      pointerId: 41,
      clientX: t1Bound.cx,
      clientY: t1Bound.cy,
    });
    await dispatchCanvasPointer(page, 'pointerup', {
      pointerId: 41,
      clientX: t1Bound.cx,
      clientY: t1Bound.cy,
    });

    const seatedSnap = await waitForSnapshot(
      page,
      (s) => s.tables.find((t) => t.id === 'table_1')?.occupiedByPartyId === partyId,
      5_000,
      60,
      'Finger 1 completed drag-seat after Finger 2 interference',
    );
    expect(seatedSnap.tables.find((t) => t.id === 'table_1')!.occupiedByPartyId).toBe(partyId);

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T5-05 PreShift -> Shop stacked z-index (50 > 40), consistent 5 Walkouts copy, boost pruning, isolated Escape, and live upgraded launch', async ({
    page,
  }) => {
    test.setTimeout(45_000);
    const telemetry = attachTelemetry(page);
    await seedProfile(page, { coins: 200 }, { seed: 50105 });
    await openLevelBriefing(page, 'greasy_spoon_1');

    // G2-07: Consistent 5 Walkouts wording (never contradictory "Max 4 Walkouts")
    const goalText = (await page.getByTestId('pre-shift-goal').textContent()) ?? '';
    expect(goalText).not.toContain('Max 4 Walkouts');
    expect(goalText).toContain('5 Walkouts');

    // Select fast_flo (75c) + carry_four (90c) = 165c <= 200c
    const fastFloBtn = page.getByTestId('boost-toggle-fast_flo');
    const carryFourBtn = page.getByTestId('boost-toggle-carry_four');
    await fastFloBtn.click();
    await carryFourBtn.click();
    await expect(fastFloBtn).toHaveAttribute('data-selected', 'true');
    await expect(carryFourBtn).toHaveAttribute('data-selected', 'true');

    // Open Upgrade Shop stacked over PreShiftModal
    await page.getByTestId('btn-pre-shift-shop').click();
    await expect(page.getByTestId('modal-upgrade-shop')).toBeVisible({ timeout: 5_000 });
    await expect(page.getByTestId('modal-pre-shift')).toBeVisible();

    // G2-06: Explicit z-index stacking (Shop backdrop 50 > PreShift backdrop 40)
    const zCheck = await page.evaluate(() => {
      const preShiftBackdrop = document
        .querySelector('[data-testid="modal-pre-shift"]')
        ?.closest('.modal-backdrop');
      const shopBackdrop = document
        .querySelector('[data-testid="modal-upgrade-shop"]')
        ?.closest('.modal-backdrop');
      if (!preShiftBackdrop || !shopBackdrop) return null;
      return {
        preShiftZ: Number(getComputedStyle(preShiftBackdrop).zIndex),
        shopZ: Number(getComputedStyle(shopBackdrop).zIndex),
      };
    });
    expect(zCheck).not.toBeNull();
    expect(zCheck!.shopZ).toBeGreaterThan(zCheck!.preShiftZ);
    expect(zCheck!.shopZ).toBe(50);
    expect(zCheck!.preShiftZ).toBe(40);

    // Buy flo_shoes T1 (110c): coins 200 -> 90
    await page.getByTestId('btn-buy-upgrade-flo_shoes').click();
    await expect(page.getByTestId('shop-coin-bank')).toHaveAttribute('data-coins', '90');

    // Isolated Escape closes ONLY Upgrade Shop while PreShiftModal stays open
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('modal-upgrade-shop')).toHaveCount(0);
    await expect(page.getByTestId('modal-pre-shift')).toBeVisible();

    // pruneAffordableBoosts kept fast_flo (75c <= 90c) and pruned + disabled carry_four (75 + 90 > 90)
    await expect(fastFloBtn).toHaveAttribute('data-selected', 'true');
    await expect(carryFourBtn).toHaveAttribute('data-selected', 'false');
    await expect(carryFourBtn).toBeDisabled();

    // Launch shift -> live upgraded shoeTier === 1 + fast_flo stacked speed + exact 15 coins remaining
    await page.getByTestId('btn-start-shift').click();
    await expect(page.getByTestId('screen-gameplay')).toBeVisible({ timeout: 10_000 });
    await waitForDebugHandle(page);

    const snap = await getSnapshot(page);
    expect(snap.flo.shoeTier).toBe(1);
    expect(snap.flo.speed).toBeGreaterThan(285); // Tier 1 shoes (285) * Fast Flo (1.4) = 399
    expect(snap.flo.maxHands).toBe(2); // carry_four was pruned

    const persisted = await readPersistedSave(page);
    expect(persisted).not.toBeNull();
    expect(persisted!.coins).toBe(15); // 200 - 110 - 75

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T5-06 visibilitychange mid-drag auto-pauses & discards stale drag, plus live canvas right-click & Backspace queue cancel', async ({
    page,
  }) => {
    test.setTimeout(45_000);
    const telemetry = attachTelemetry(page);
    await openGame(page, { seed: 50106, clearStorage: true });
    await launchLevel(page, 'greasy_spoon_1');

    const readySnap = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => isSeatReadyInLine(p)),
      15_000,
      100,
      'Wave 1 party waiting in line',
    );
    const partyId = readySnap.waitingParties.find((p) => isSeatReadyInLine(p))!.id;
    const partyBound = await waitForEntityBound(page, 'waiting_party', partyId);
    const t1Bound = await waitForEntityBound(page, 'table', 'table_1');
    const midX = (partyBound.cx + t1Bound.cx) / 2;
    const midY = (partyBound.cy + t1Bound.cy) / 2;

    // Start drag halfway toward table_1
    await dispatchCanvasPointer(page, 'pointerdown', {
      pointerId: 51,
      clientX: partyBound.cx,
      clientY: partyBound.cy,
    });
    await dispatchCanvasPointer(page, 'pointermove', {
      pointerId: 51,
      clientX: midX,
      clientY: midY,
    });

    // Simulate tab hide (visibilitychange -> hidden)
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => 'hidden',
      });
      document.dispatchEvent(new Event('visibilitychange'));
    });

    await expect(page.getByTestId('modal-pause')).toBeVisible({ timeout: 5_000 });
    const pausedSnap = await getSnapshot(page);
    expect(pausedSnap.status).toBe('paused');

    // Restore visibility & click btn-resume
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => 'visible',
      });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.getByTestId('btn-resume').click();
    await expect(page.getByTestId('modal-pause')).toHaveCount(0);

    // Stale pointerup after resume MUST NOT seat the party
    await dispatchCanvasPointer(page, 'pointerup', {
      pointerId: 51,
      clientX: t1Bound.cx,
      clientY: t1Bound.cy,
    });
    await page.waitForTimeout(100);
    const afterResume = await getSnapshot(page);
    expect(afterResume.status).toBe('active');
    expect(afterResume.tables.find((t) => t.id === 'table_1')!.occupiedByPartyId).toBeNull();
    expect(afterResume.waitingParties.some((p) => p.id === partyId)).toBe(true);

    // Live canvas right-click (contextmenu) cancels last queued task, then Backspace clears remaining queue
    await clickStation(page, 'podium');
    await clickStation(page, 'coffee_station');
    await clickStation(page, 'podium');
    const queued = await waitForSnapshot(
      page,
      (s) => s.flo.queueLength >= 2,
      4_000,
      50,
      'Flo has >= 2 queued station actions',
    );
    const qBeforeRightClick = queued.flo.queueLength;
    const emptyPt = await findEmptyFloorClientPoint(page);
    await dispatchCanvasContextMenu(page, emptyPt.x, emptyPt.y);

    const afterRightClick = await waitForSnapshot(
      page,
      (s) => s.flo.queueLength === qBeforeRightClick - 1,
      4_000,
      50,
      'Right-click decremented Flo queue by 1',
    );
    expect(afterRightClick.flo.queueLength).toBe(qBeforeRightClick - 1);

    await page.keyboard.press('Backspace');
    const afterBackspace = await waitForSnapshot(
      page,
      (s) => s.flo.queueLength === 0 && s.flo.currentTask === null,
      4_000,
      50,
      'Backspace cleared Flo queue and currentTask',
    );
    expect(afterBackspace.flo.queueLength).toBe(0);
    expect(afterBackspace.flo.currentTask).toBeNull();

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T5-07 ShiftResultModal auto-focuses primary action and btn-replay-shift resets cleanly without double-charging prior boosts', async ({
    page,
  }) => {
    test.setTimeout(95_000);
    const telemetry = attachTelemetry(page);
    await seedProfile(page, { coins: 200 }, { seed: 50107 });
    await openLevelBriefing(page, 'greasy_spoon_1');
    await startShift(page, { boosts: ['fast_flo'], speed15x: true });

    const initialSnap = await getSnapshot(page);
    expect(initialSnap.flo.speed).toBeGreaterThan(BASE_FLO_SPEED);
    const coinsAfterStart = (await readPersistedSave(page))!.coins;
    expect(coinsAfterStart).toBe(125); // 200 - 75

    // Do not seat any guests -> 5 walkouts triggers immediate shift failure receipt
    await waitForSnapshot(
      page,
      (s) => s.status === 'lost' && s.walkouts === 5,
      75_000,
      300,
      '5 walkouts trigger shift failure',
    );
    await expect(page.getByTestId('modal-shift-result')).toBeVisible({ timeout: 8_000 });

    // Primary button (btn-replay-shift on fail receipt) auto-focused on mount (G2-03)
    const focusedOnResult = await page.evaluate(() =>
      document.activeElement?.getAttribute('data-testid'),
    );
    expect(focusedOnResult).toBe('btn-replay-shift');

    const coinsAtReceipt = (await readPersistedSave(page))!.coins;
    expect(coinsAtReceipt).toBeGreaterThanOrEqual(125);

    // Click Replay -> clean reset, single-shift boost cleared, ZERO double-charge
    await page.getByTestId('btn-replay-shift').click();
    await expect(page.getByTestId('modal-shift-result')).toHaveCount(0);
    await waitForDebugHandle(page);

    const replayed = await waitForSnapshot(
      page,
      (s) => s.status === 'active' && s.walkouts === 0 && s.score === 0 && s.elapsedSec < 3,
      8_000,
      80,
      'Fresh replayed shift active',
    );
    expect(replayed.flo.speed).toBe(BASE_FLO_SPEED);

    const coinsAfterReplay = (await readPersistedSave(page))!.coins;
    expect(coinsAfterReplay).toBe(coinsAtReceipt);

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T5-08 Live deep_sea_2 Podium->Hennui menu commitment never locks out tap-to-seat for Rosie and still cures Hennui', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const telemetry = attachTelemetry(page);
    await seedProfile(page, ALL_VENUES_PATCH, { seed: 2022 });
    await launchLevel(page, 'deep_sea_2', { speed15x: true });

    // Wait for BOTH Rosie (seat-ready) and Hennui (blue hearts) in waiting line
    const arrived = await waitForSnapshot(
      page,
      (s) =>
        s.waitingParties.some((p) => p.archetype === 'rosie' && isSeatReadyInLine(p)) &&
        s.waitingParties.some((p) => p.archetype === 'hennui' && p.blueHearts && isReadyInLine(p)),
      25_000,
      100,
      'Both Rosie and gloomy Hennui waiting in line on deep_sea_2',
    );
    const rosie = arrived.waitingParties.find(
      (p) => p.archetype === 'rosie' && isSeatReadyInLine(p),
    )!;
    const hennui = arrived.waitingParties.find(
      (p) => p.archetype === 'hennui' && p.blueHearts && isReadyInLine(p),
    )!;

    // Fetch 1 menu from Podium and immediately commit it to Hennui
    await clickStation(page, 'podium');
    const hennuiBound = await waitForEntityBound(page, 'waiting_party', hennui.id);
    await clickBound(page, hennuiBound);

    // Immediately tap-to-seat Rosie onto table_1 while Flo is walking to Podium / delivering Hennui's menu
    const bounds = await getBounds(page);
    const rosieBound = bounds.find((b) => b.kind === 'waiting_party' && b.id === rosie.id);
    expect(rosieBound).toBeDefined();
    await clickBound(page, rosieBound!);

    const afterTapRosie = await getSnapshot(page);
    expect(afterTapRosie.selectedPartyId).toBe(rosie.id);

    await clickTable(page, 'table_1');
    const afterSeatRosie = await waitForSnapshot(
      page,
      (s) => s.tables.find((t) => t.id === 'table_1')?.occupiedByPartyId === rosie.id,
      5_000,
      60,
      'Rosie seated cleanly at table_1 while Hennui menu is in progress',
    );
    expect(afterSeatRosie.tables.find((t) => t.id === 'table_1')!.occupiedByPartyId).toBe(rosie.id);

    // Confirm Flo still delivers the menu and cures Hennui's blue hearts
    const hennuiCuredSnap = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => p.id === hennui.id && !p.blueHearts && isSeatReadyInLine(p)),
      15_000,
      100,
      'Hennui cured (blueHearts === false) after Flo delivers committed menu',
    );
    expect(
      hennuiCuredSnap.waitingParties.some((p) => p.id === hennui.id && !p.blueHearts),
    ).toBe(true);

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T5-09 Live deep_sea_2 causal queue pruning on badge #1 cancel/re-queue AND Dish Bin menu-discard tap-to-seat', async ({
    page,
  }) => {
    test.setTimeout(75_000);
    const telemetry = attachTelemetry(page);
    await seedProfile(page, ALL_VENUES_PATCH, { seed: 2022 });
    await launchLevel(page, 'deep_sea_2'); // 1x speed gives ample walk headroom for both live flows

    // Wait for BOTH Rosie (seat-ready) and gloomy Hennui (blue hearts) in waiting line
    const arrived = await waitForSnapshot(
      page,
      (s) =>
        s.waitingParties.some((p) => p.archetype === 'rosie' && isSeatReadyInLine(p)) &&
        s.waitingParties.some((p) => p.archetype === 'hennui' && p.blueHearts && isReadyInLine(p)),
      25_000,
      100,
      'Both Rosie and gloomy Hennui waiting in line on deep_sea_2',
    );
    const rosie = arrived.waitingParties.find(
      (p) => p.archetype === 'rosie' && isSeatReadyInLine(p),
    )!;
    const hennui = arrived.waitingParties.find(
      (p) => p.archetype === 'hennui' && p.blueHearts && isReadyInLine(p),
    )!;

    // ── Flow (a): Busy Flo (coffee_station) -> queue podium + hennui -> cancel badge #1 -> re-queue cures Hennui ──
    const coffeeBound = await waitForEntityBound(page, 'coffee_station', 'coffee_station');
    const podiumBound = await waitForEntityBound(page, 'podium', 'podium');
    const hennuiBound = await waitForEntityBound(page, 'waiting_party', hennui.id);

    await clickBound(page, coffeeBound);
    await clickBound(page, podiumBound);
    await clickBound(page, hennuiBound);

    const queuedSnap = await waitForSnapshot(
      page,
      (s) =>
        s.flo.currentTask?.actionType === 'PICK_UP_COFFEE' &&
        s.flo.queue.length === 2 &&
        s.flo.queue[0]?.actionType === 'PICK_UP_MENU' &&
        s.flo.queue[1]?.actionType === 'DELIVER_MENU' &&
        s.flo.queue[1]?.targetId === hennui.id,
      4_000,
      40,
      'Busy Flo queued [PICK_UP_MENU, DELIVER_MENU(hennui)]',
    );
    expect(queuedSnap.flo.queueLength).toBe(2);

    // Click queue badge #1 (queueIndex === 0 -> PICK_UP_MENU) to cancel it
    const badge1 = (await getBounds(page)).find(
      (b) => b.kind === 'queue_badge' && b.meta?.queueIndex === 0,
    );
    expect(badge1).toBeDefined();
    expect(badge1!.meta?.actionType).toBe('PICK_UP_MENU');
    await clickBound(page, badge1!);

    // Orphaned DELIVER_MENU(hennui) MUST disappear immediately (queueLength === 0)
    const afterCancelSnap = await waitForSnapshot(
      page,
      (s) => s.flo.queueLength === 0,
      4_000,
      40,
      'Cancelling badge #1 immediately pruned orphaned DELIVER_MENU(hennui)',
    );
    expect(afterCancelSnap.flo.queueLength).toBe(0);
    expect(afterCancelSnap.flo.queue).toEqual([]);

    // Re-click podium + hennui -> cleanly queues menu delivery and cures Hennui
    const podiumBoundRe = await waitForEntityBound(page, 'podium', 'podium');
    const hennuiBoundRe = await waitForEntityBound(page, 'waiting_party', hennui.id);
    await clickBound(page, podiumBoundRe);
    await clickBound(page, hennuiBoundRe);

    const hennuiCuredSnap = await waitForSnapshot(
      page,
      (s) =>
        s.waitingParties.some((p) => p.id === hennui.id && !p.blueHearts && isSeatReadyInLine(p)) &&
        !s.flo.hands.some((h) => h.kind === 'MENU'),
      18_000,
      100,
      'Hennui cured (blueHearts === false) after re-queuing podium + hennui',
    );
    expect(
      hennuiCuredSnap.waitingParties.some((p) => p.id === hennui.id && !p.blueHearts),
    ).toBe(true);
    expect(hennuiCuredSnap.flo.hands.some((h) => h.kind === 'MENU')).toBe(false);

    // ── Flow (b): Holding MENU -> click dish_bin -> immediately tap-to-seat Rosie onto table_1 ──
    await waitForSnapshot(
      page,
      (s) =>
        s.stations.podiumReadyMenus >= 1 &&
        s.flo.currentTask === null &&
        s.flo.queueLength === 0,
      10_000,
      100,
      'Podium restocked and Flo idle for Dish Bin discard flow',
    );

    await clickStation(page, 'podium');
    const holdingMenuSnap = await waitForSnapshot(
      page,
      (s) =>
        s.flo.hands.some((h) => h.kind === 'MENU') &&
        !s.flo.hands.some((h) => h.kind === 'DIRTY_DISHES') &&
        s.flo.currentTask === null,
      8_000,
      60,
      'Flo holding MENU with 0 dirty dishes at Podium',
    );
    expect(holdingMenuSnap.flo.hands.some((h) => h.kind === 'MENU')).toBe(true);

    // Pre-resolve dish_bin and Rosie bounds, click dish_bin, then immediately tap-to-seat Rosie onto table_1
    const dishBinBound = await waitForEntityBound(page, 'dish_bin', 'dish_bin');
    const rosieBound = await waitForEntityBound(page, 'waiting_party', rosie.id);
    await clickBound(page, dishBinBound);

    const walkingToBinSnap = await waitForSnapshot(
      page,
      (s) => s.flo.currentTask?.actionType === 'DROP_DISH_BIN',
      4_000,
      40,
      'Flo walking to Dish Bin to discard held MENU',
    );
    expect(walkingToBinSnap.flo.currentTask?.actionType).toBe('DROP_DISH_BIN');

    // Immediately click waiting Rosie -> MUST select Rosie (0 phantom DELIVER_MENU(rosie)!)
    await clickBound(page, rosieBound);
    const afterRosieTap = await waitForSnapshot(
      page,
      (s) => s.selectedPartyId === rosie.id,
      4_000,
      40,
      'Rosie selected for tap-to-seat while Flo walks to Dish Bin',
    );
    expect(afterRosieTap.selectedPartyId).toBe(rosie.id);
    expect(afterRosieTap.flo.queue.filter((q) => q.actionType === 'DELIVER_MENU')).toEqual([]);

    // Seat Rosie onto table_1 while Flo is still en route to Dish Bin
    await clickTable(page, 'table_1');
    const seatedSnap = await waitForSnapshot(
      page,
      (s) => s.tables.find((t) => t.id === 'table_1')?.occupiedByPartyId === rosie.id,
      5_000,
      60,
      'Rosie seated cleanly onto table_1 with 0 phantom DELIVER_MENU tasks',
    );
    expect(seatedSnap.tables.find((t) => t.id === 'table_1')!.occupiedByPartyId).toBe(rosie.id);
    expect(seatedSnap.flo.queue.filter((q) => q.actionType === 'DELIVER_MENU')).toEqual([]);

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });
});
