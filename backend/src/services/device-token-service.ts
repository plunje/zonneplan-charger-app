import { EntityStore } from '../clients/entity-store';
import { DeviceToken } from '../models/device-token';

/** A browser PushSubscription as the app sends it (PushSubscription.toJSON()) */
export interface PushSubscriptionInput {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

/**
 * Service for device registrations (Web Push subscriptions)
 */
export class DeviceTokenService {
  constructor(private tableClient: EntityStore) {}

  /**
   * Register or update device token
   */
  async registerDeviceToken(
    apiKeyHash: string,
    deviceId: string,
    subscription: PushSubscriptionInput,
    deviceName: string,
    deviceOS: 'web' | 'android' | 'ios' = 'web'
  ): Promise<DeviceToken> {
    const now = new Date().toISOString();

    const deviceToken: DeviceToken = {
      partitionKey: apiKeyHash,
      rowKey: deviceId,
      deviceId,
      pushEndpoint: subscription.endpoint,
      pushP256dh: subscription.keys.p256dh,
      pushAuth: subscription.keys.auth,
      deviceName,
      deviceOS,
      registeredAt: now,
      lastHeartbeat: now,
      lastHeartbeatStatus: 'online',
      isActive: true,
      metadata: {
        pushNotificationsEnabled: true
      }
    };

    await this.tableClient.upsertEntity('DeviceTokens', deviceToken as any);
    return deviceToken;
  }

  /**
   * Get device token
   */
  async getDeviceToken(apiKeyHash: string, deviceId: string): Promise<DeviceToken | null> {
    return this.tableClient.getEntity('DeviceTokens', apiKeyHash, deviceId);
  }

  /**
   * Get all active device tokens for household
   */
  async getActiveDeviceTokens(apiKeyHash: string): Promise<DeviceToken[]> {
    const tokens = await this.tableClient.queryByPartitionKey<DeviceToken>('DeviceTokens', apiKeyHash);

    // Only active devices. No age limit: nothing refreshes lastHeartbeat, and the push service itself
    // reports a dead subscription (404/410), which removes the device (spec 004 FR-019)
    return tokens.filter(token => token.isActive);
  }

  /**
   * Update device heartbeat (ping)
   */
  async updateHeartbeat(apiKeyHash: string, deviceId: string): Promise<void> {
    const token = await this.getDeviceToken(apiKeyHash, deviceId);
    if (token) {
      token.lastHeartbeat = new Date().toISOString();
      token.lastHeartbeatStatus = 'online';
      await this.tableClient.upsertEntity('DeviceTokens', token as any);
    }
  }

  /**
   * Deactivate device token
   */
  async deactivateDevice(apiKeyHash: string, deviceId: string): Promise<void> {
    const token = await this.getDeviceToken(apiKeyHash, deviceId);
    if (token) {
      token.isActive = false;
      await this.tableClient.upsertEntity('DeviceTokens', token as any);
    }
  }

  /**
   * Delete device token
   */
  async deleteDevice(apiKeyHash: string, deviceId: string): Promise<void> {
    await this.tableClient.deleteEntity('DeviceTokens', apiKeyHash, deviceId);
  }

  /** Devices to notify, optionally skipping the device that caused the event */
  async getPushTargetsForHousehold(apiKeyHash: string, excludeDeviceId?: string): Promise<DeviceToken[]> {
    const devices = await this.getActiveDeviceTokens(apiKeyHash);
    return devices.filter(d => !excludeDeviceId || d.deviceId !== excludeDeviceId);
  }
}
