import { createTick, msUntilNextSlot, pollState } from '../../src/server/scheduler';

describe('poll scheduler', () => {
  beforeEach(() => {
    pollState.lastPollAt = null;
    pollState.lastPollOk = null;
  });

  it('waits until the next whole 5 minutes', () => {
    expect(msUntilNextSlot(new Date('2026-10-25T12:03:20Z'))).toBe(100_000);
    expect(msUntilNextSlot(new Date('2026-10-25T12:05:00Z'))).toBe(300_000);
    expect(msUntilNextSlot(new Date('2026-10-25T12:04:59.500Z'))).toBe(500);
  });

  it('records a successful and a failed poll', async () => {
    const ok = createTick({ pollOnce: async () => {}, log: () => {} });
    await ok();
    expect(pollState.lastPollOk).toBe(true);
    expect(pollState.lastPollAt).not.toBeNull();

    const failing = createTick({ pollOnce: async () => { throw new Error('zonneplan down'); }, log: () => {} });
    await failing();
    expect(pollState.lastPollOk).toBe(false);
  });

  it('skips a tick while the previous poll is still running', async () => {
    let release!: () => void;
    const pollOnce = jest.fn(async () => {});
    pollOnce.mockImplementationOnce(() => new Promise<void>((resolve) => (release = resolve)));
    const log = jest.fn();
    const tick = createTick({ pollOnce, log });

    const first = tick();
    await tick();
    expect(pollOnce).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith('[POLL] previous poll still running; skipping');

    release();
    await first;
    await tick();
    expect(pollOnce).toHaveBeenCalledTimes(2);
  });

  it('skips while the clock is earlier than the build time', async () => {
    const pollOnce = jest.fn(async () => {});
    const log = jest.fn();
    await createTick({ pollOnce, log, buildTime: new Date(Date.now() + 86_400_000) })();
    expect(pollOnce).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith('[POLL] clock earlier than build time; skipping');
    expect(pollState.lastPollAt).toBeNull();
  });
});
