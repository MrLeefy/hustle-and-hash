import { describe, expect, it, vi } from 'vitest';
import {
  AppUpdateAvailability as Availability, AppUpdateResultCode as Result,
  FlexibleUpdateInstallStatus as Status, type AppUpdateInfo, type FlexibleUpdateState,
} from '@capawesome/capacitor-app-update';
import { createPlayUpdates } from '../../src/native/playUpdates';

const offer: AppUpdateInfo = {
  currentVersionName: '1.0', currentVersionCode: '1', availableVersionCode: '2',
  updateAvailability: Availability.UPDATE_AVAILABLE, flexibleUpdateAllowed: true,
};

async function setup() {
  let notify!: (event: FlexibleUpdateState) => void;
  const play = {
    getAppUpdateInfo: vi.fn(async () => offer),
    startFlexibleUpdate: vi.fn(async () => ({ code: Result.OK as Result })),
    completeFlexibleUpdate: vi.fn(async () => {}),
    addListener: vi.fn(async (_: string, cb: typeof notify) => {
      notify = cb;
      return { remove: async () => {} };
    }),
  };
  const flow = createPlayUpdates(play);
  await flow.listen();
  const emit = (installStatus: Status) => notify({
    installStatus, bytesDownloaded: undefined, totalBytesToDownload: undefined,
  });
  return { flow, play, emit };
}

describe('Google Play flexible updates', () => {
  it('ignores unavailable, immediate-only and offline builds without launching a consent dialog', async () => {
    const { play, flow } = await setup();
    play.getAppUpdateInfo.mockRejectedValueOnce(new Error('not installed by Play'))
      .mockResolvedValueOnce({ ...offer, flexibleUpdateAllowed: false })
      .mockResolvedValueOnce({ ...offer, updateAvailability: Availability.UPDATE_NOT_AVAILABLE });
    for (let i = 0; i < 3; i++) {
      await flow.check();
      await flow.accept();
      expect(flow.snapshot()).toBe('idle');
    }
    expect(play.startFlexibleUpdate).not.toHaveBeenCalled();
  });

  it('coalesces rapid taps, waits for delivery and permits only one completion', async () => {
    const { play, flow, emit } = await setup();
    await Promise.all([flow.check(), flow.check()]);
    expect(play.getAppUpdateInfo).toHaveBeenCalledTimes(1);
    expect(flow.snapshot()).toBe('available');
    await Promise.all([flow.accept(), flow.accept()]);
    expect(play.startFlexibleUpdate).toHaveBeenCalledTimes(1);
    emit(Status.DOWNLOADING);
    await flow.install();
    expect(play.completeFlexibleUpdate).not.toHaveBeenCalled();
    emit(Status.DOWNLOADED);
    await Promise.all([flow.install(), flow.install()]);
    expect(play.completeFlexibleUpdate).toHaveBeenCalledTimes(1);
  });

  it('respects a declined Play prompt across reconnects and late callbacks', async () => {
    const { play, flow, emit } = await setup();
    play.startFlexibleUpdate.mockResolvedValueOnce({ code: Result.CANCELED });
    await flow.check();
    await flow.accept();
    emit(Status.DOWNLOADED);
    await flow.check();
    await flow.install();
    expect(flow.snapshot()).toBe('idle');
    expect(play.completeFlexibleUpdate).not.toHaveBeenCalled();
  });

  it('keeps the downloaded state if the activity result or a previous check arrives late', async () => {
    const { flow, emit } = await setup();
    await flow.check();
    const pending = flow.accept();
    emit(Status.DOWNLOADED);
    await pending;
    expect(flow.snapshot()).toBe('ready');
  });

  it('restores a pending download on a new process and retries failed installation', async () => {
    const { flow, play } = await setup();
    play.getAppUpdateInfo.mockResolvedValueOnce({ ...offer, installStatus: Status.DOWNLOADING })
      .mockResolvedValue({ ...offer, flexibleUpdateAllowed: false, installStatus: Status.DOWNLOADED });
    await flow.check();
    expect(flow.snapshot()).toBe('downloading');
    await flow.check();
    expect(flow.snapshot()).toBe('ready');
    play.completeFlexibleUpdate.mockRejectedValueOnce(new Error('low storage'));
    await flow.install();
    expect(flow.snapshot()).toBe('retry');
    await flow.check();
    await flow.install();
    expect(play.completeFlexibleUpdate).toHaveBeenCalledTimes(2);
    expect(play.startFlexibleUpdate).not.toHaveBeenCalled();
  });
});
