import { describe, it, expect, afterEach, vi } from 'vitest';
import { isPushSupported, hasPushSubscription, getPushSubscription, urlBase64ToUint8Array } from '../src/services/push-registration';

describe('isPushSupported (browser-support feature-detection gate, FR-014)', () => {
  const originalServiceWorker = navigator.serviceWorker;

  afterEach(() => {
    Object.defineProperty(navigator, 'serviceWorker', { value: originalServiceWorker, configurable: true });
    // @ts-expect-error test cleanup
    delete window.PushManager;
    // @ts-expect-error test cleanup
    delete window.Notification;
  });

  it('returns true when serviceWorker, PushManager, and Notification are all available', () => {
    Object.defineProperty(navigator, 'serviceWorker', { value: {}, configurable: true });
    // @ts-expect-error test stub
    window.PushManager = function () {};
    // @ts-expect-error test stub
    window.Notification = function () {};

    expect(isPushSupported()).toBe(true);
  });

  it('returns false when PushManager is missing (e.g. iOS Safari < 16.4)', () => {
    Object.defineProperty(navigator, 'serviceWorker', { value: {}, configurable: true });
    // @ts-expect-error test cleanup
    delete window.PushManager;
    // @ts-expect-error test stub
    window.Notification = function () {};

    expect(isPushSupported()).toBe(false);
  });

  it('returns false when serviceWorker is missing', () => {
    // @ts-expect-error simulating an old browser without service worker support
    delete navigator.serviceWorker;
    // @ts-expect-error test stub
    window.PushManager = function () {};
    // @ts-expect-error test stub
    window.Notification = function () {};

    expect(isPushSupported()).toBe(false);
  });
});

describe('Web Push subscription (spec 004 US3)', () => {
  const originalServiceWorker = navigator.serviceWorker;

  function stubPush(existing: { toJSON(): unknown } | null) {
    const subscribe = vi.fn(async () => ({ toJSON: () => ({ endpoint: 'https://push.example/new', keys: { p256dh: 'p', auth: 'a' } }) }));
    const pushManager = { getSubscription: vi.fn(async () => existing), subscribe };
    Object.defineProperty(navigator, 'serviceWorker', { value: { ready: Promise.resolve({ pushManager }) }, configurable: true });
    // @ts-expect-error test stub
    window.PushManager = function () {};
    // @ts-expect-error test stub
    window.Notification = { permission: 'granted' };
    return { subscribe, pushManager };
  }

  afterEach(() => {
    Object.defineProperty(navigator, 'serviceWorker', { value: originalServiceWorker, configurable: true });
    // @ts-expect-error test cleanup
    delete window.PushManager;
    // @ts-expect-error test cleanup
    delete window.Notification;
    vi.unstubAllGlobals();
  });

  it('decodes a base64url VAPID key to bytes', () => {
    expect(Array.from(urlBase64ToUint8Array('AQID_-8'))).toEqual([1, 2, 3, 255, 239]);
  });

  it('reports whether the device has a subscription', async () => {
    stubPush(null);
    expect(await hasPushSubscription()).toBe(false);
    stubPush({ toJSON: () => ({}) });
    expect(await hasPushSubscription()).toBe(true);
  });

  it('reuses an existing subscription without fetching the key', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const { subscribe } = stubPush({ toJSON: () => ({ endpoint: 'https://push.example/old' }) });
    expect(await getPushSubscription()).toEqual({ endpoint: 'https://push.example/old' });
    expect(subscribe).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('subscribes with the instance key when there is no subscription yet', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ success: true, data: { publicKey: 'AQID' } }) })));
    const { subscribe } = stubPush(null);
    expect(await getPushSubscription()).toEqual({ endpoint: 'https://push.example/new', keys: { p256dh: 'p', auth: 'a' } });
    expect(subscribe).toHaveBeenCalledWith({ userVisibleOnly: true, applicationServerKey: new Uint8Array([1, 2, 3]) });
  });
});
