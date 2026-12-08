import { describe, it, expect, afterEach, vi } from 'vitest';
import { checkForUpdatesOnVisible } from '../src/services/sw-update';

describe('checkForUpdatesOnVisible (an installed app picks up a deploy when it comes back into view)', () => {
  let stop: (() => void) | undefined;

  function setVisibility(state: DocumentVisibilityState) {
    Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  }

  afterEach(() => {
    stop?.();
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
  });

  it('asks the browser for a new service worker when the app becomes visible', () => {
    const registration = { update: vi.fn().mockResolvedValue(undefined) };
    stop = checkForUpdatesOnVisible(registration as unknown as ServiceWorkerRegistration);

    setVisibility('visible');

    expect(registration.update).toHaveBeenCalledTimes(1);
  });

  it('does not check while the app is hidden', () => {
    const registration = { update: vi.fn().mockResolvedValue(undefined) };
    stop = checkForUpdatesOnVisible(registration as unknown as ServiceWorkerRegistration);

    setVisibility('hidden');

    expect(registration.update).not.toHaveBeenCalled();
  });

  it('ignores a failed check, e.g. when offline', async () => {
    const registration = { update: vi.fn().mockRejectedValue(new TypeError('Failed to fetch')) };
    stop = checkForUpdatesOnVisible(registration as unknown as ServiceWorkerRegistration);

    setVisibility('visible');
    await Promise.resolve();

    expect(registration.update).toHaveBeenCalledTimes(1);
  });

  it('stops checking once stopped', () => {
    const registration = { update: vi.fn().mockResolvedValue(undefined) };
    checkForUpdatesOnVisible(registration as unknown as ServiceWorkerRegistration)();

    setVisibility('visible');

    expect(registration.update).not.toHaveBeenCalled();
  });
});
