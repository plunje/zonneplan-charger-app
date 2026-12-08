import { StoredEntity } from '../clients/entity-store';

/**
 * DeviceToken entity - a device's Web Push subscription (spec 004 US3, data-model.md)
 */
export interface DeviceToken extends StoredEntity {
  partitionKey: string;    // api-key-hash
  rowKey: string;          // device-id (unique phone identifier)
  pushEndpoint: string;    // https URL of the browser's push service for this subscription
  pushP256dh: string;      // base64url public key of the subscription
  pushAuth: string;        // base64url auth secret of the subscription
  deviceId: string;        // Unique identifier for phone
  deviceName: string;      // User-chosen display name (e.g., "Alice's iPhone"), required as of FR-013
  deviceOS: 'web' | 'android' | 'ios';  // 'web' = installable PWA (current frontend); 'android'/'ios' kept for backward compatibility with legacy native registrations
  osVersion?: string;      // OS version
  appVersion?: string;     // App version
  registeredAt: string;    // ISO timestamp when device registered
  lastHeartbeat: string;   // ISO timestamp of last contact from device
  lastHeartbeatStatus: 'online' | 'offline';  // Device online status
  isActive: boolean;       // Whether device is actively receiving notifications
  metadata?: {
    model?: string;
    pushNotificationsEnabled: boolean;
  };
}

/**
 * Check if device token is stale (not heard from in > 30 days)
 */
export function isDeviceTokenStale(lastHeartbeat: string, nowTime: Date = new Date()): boolean {
  const heartbeatTime = new Date(lastHeartbeat);
  const daysSinceHeartbeat = (nowTime.getTime() - heartbeatTime.getTime()) / (1000 * 60 * 60 * 24);
  return daysSinceHeartbeat > 30;
}
