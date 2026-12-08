import { getPushPublicKey, registerDevice, RegisterDeviceResponse } from './api-client';

/** Feature-detects installable-PWA + push support (research.md §10). No UA sniffing — versions change too often. */
export function isPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export async function requestNotificationPermission(): Promise<NotificationPermission> {
  return Notification.requestPermission();
}

/** VAPID keys are base64url; PushManager.subscribe wants the raw bytes */
export function urlBase64ToUint8Array(base64Url: string): Uint8Array<ArrayBuffer> {
  const base64 = (base64Url + '='.repeat((4 - (base64Url.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

/** Whether this device currently has a Web Push subscription (FR-018: offer to turn notifications back on if not) */
export async function hasPushSubscription(): Promise<boolean> {
  if (!isPushSupported()) return false;
  const registration = await navigator.serviceWorker.ready;
  return (await registration.pushManager.getSubscription()) !== null;
}

/**
 * Web Push subscription for this device (spec 004 US3): reuses the existing one, or subscribes with the
 * instance's VAPID public key. Null when permission or support is missing, or subscribing fails.
 */
export async function getPushSubscription(): Promise<PushSubscriptionJSON | null> {
  if (!isPushSupported()) return null;
  if (Notification.permission !== 'granted') return null;

  try {
    const registration = await navigator.serviceWorker.ready;
    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      const key = await getPushPublicKey();
      if (!key.success || !key.data) return null;
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(key.data.publicKey)
      });
    }
    return subscription.toJSON();
  } catch (error) {
    console.error('[push] Failed to subscribe to Web Push', error);
    return null;
  }
}

/**
 * Ask for permission, subscribe and register this device with the household (SetupPage, and the
 * "notifications are off" notice on the home screen). Needs the household key and device name stored first.
 * Makes one registration attempt: a refused key counts towards the backend's lockout (spec 004 FR-013).
 */
export async function enablePushOnThisDevice(): Promise<
  { ok: true; data: RegisterDeviceResponse } | { ok: false; error: string; code?: string }
> {
  const permission = await requestNotificationPermission();
  if (permission !== 'granted') {
    return { ok: false, error: 'Meldingen moeten aan staan om de app te laten werken. Zet ze aan en probeer het opnieuw.', code: 'PERMISSION_DENIED' };
  }

  const subscription = await getPushSubscription();
  if (!subscription) {
    return { ok: false, error: 'Pushmeldingen instellen op dit toestel is mislukt. Probeer het opnieuw.', code: 'SUBSCRIBE_FAILED' };
  }

  const result = await registerDevice(subscription).catch(() => null);
  if (!result) return { ok: false, error: 'Registreren mislukt. Ben je online?', code: 'NETWORK_ERROR' };
  if (!result.success || !result.data) {
    const code = result.error?.code;
    if (code === 'INVALID_API_KEY') return { ok: false, error: 'Deze huishoudsleutel wordt niet geaccepteerd.', code };
    return { ok: false, error: result.error?.message ?? 'Registreren mislukt. Controleer de huishoudsleutel en probeer het opnieuw.', code };
  }
  return { ok: true, data: result.data };
}

/** Push received while the app is open: the service worker shows it and also posts it here */
export function onForegroundMessage(callback: (title: string, body: string, link?: string) => void): () => void {
  const listener = (event: MessageEvent) => {
    if (event.data?.type === 'push') {
      callback(event.data.title ?? 'Laadplanner', event.data.body ?? '', event.data.deepLink);
    }
  };
  navigator.serviceWorker?.addEventListener('message', listener);
  return () => navigator.serviceWorker?.removeEventListener('message', listener);
}
