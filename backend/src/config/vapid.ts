import webpush from 'web-push';
import { EntityStore } from '../clients/entity-store';
import { Settings } from './settings';

/**
 * The instance's own Web Push identity (spec 004 FR-017, research §7): VAPID keys from the settings,
 * else the pair stored in the data folder, else a new pair generated and stored on first start.
 * The pair must never change afterwards, or every device has to turn notifications on again.
 */
interface VapidRow {
  partitionKey: 'instance';
  rowKey: 'vapid';
  publicKey: string;
  privateKey: string;
  createdAt: string;
  [key: string]: unknown;
}

let publicKey: string | undefined;

/** Load or create the key pair and configure web-push with it; call once at start-up */
export async function loadOrCreateVapidKeys(store: EntityStore, settings: Settings): Promise<{ publicKey: string; privateKey: string }> {
  let keys: { publicKey: string; privateKey: string };
  if (settings.vapidPublicKey && settings.vapidPrivateKey) {
    keys = { publicKey: settings.vapidPublicKey, privateKey: settings.vapidPrivateKey };
  } else {
    const stored = await store.getEntity<VapidRow>('InstanceSettings', 'instance', 'vapid');
    if (stored) {
      keys = { publicKey: stored.publicKey, privateKey: stored.privateKey };
    } else {
      keys = webpush.generateVAPIDKeys();
      await store.upsertEntity<VapidRow>(
        'InstanceSettings',
        { partitionKey: 'instance', rowKey: 'vapid', ...keys, createdAt: new Date().toISOString() },
        'Replace'
      );
      console.log('[push] generated VAPID key pair');
    }
  }

  // Apple rejects a mailto: subject on an invalid domain, so iPhone push needs an https PUBLIC_URL (settings warns);
  // web-push itself refuses http subjects, so local development (http://localhost) falls back to mailto:
  const subject = settings.publicUrl?.startsWith('https://') ? settings.publicUrl : 'mailto:admin@example.com';
  webpush.setVapidDetails(subject, keys.publicKey, keys.privateKey);
  publicKey = keys.publicKey;
  return keys;
}

/** Public key devices subscribe with (GET /api/push/public-key) */
export function getVapidPublicKey(): string {
  if (!publicKey) throw new Error('VAPID keys not loaded; call loadOrCreateVapidKeys() at start-up');
  return publicKey;
}
