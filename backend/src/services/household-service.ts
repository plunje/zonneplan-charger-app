import crypto from 'crypto';
import { v4 as uuidv4 } from 'uuid';
import { EntityStore } from '../clients/entity-store';
import { Household } from '../models/household';

/**
 * Service for household operations
 * Handles device registration, household lookup, etc.
 */
export class HouseholdService {
  constructor(private tableClient: EntityStore) {}

  /**
   * Hash API key to use as partition key
   */
  static hashApiKey(apiKey: string): string {
    return crypto.createHash('md5').update(apiKey).digest('hex');
  }

  /**
   * Register a new device to household
   * Creates household record if it doesn't exist
   */
  async registerDevice(apiKey: string, deviceId: string): Promise<Household> {
    const apiKeyHash = HouseholdService.hashApiKey(apiKey);
    
    // Get or create household
    let household = await this.getHousehold(apiKeyHash);
    
    if (!household) {
      household = {
        partitionKey: apiKeyHash,
        rowKey: 'household',
        apiKeyHash,
        createdAt: new Date().toISOString(),
        lastUpdated: new Date().toISOString(),
        deviceCount: 1,
        status: 'active'
      } as Household;
    } else {
      // Update device count
      household.deviceCount = (household.deviceCount || 0) + 1;
      household.lastUpdated = new Date().toISOString();
    }

    await this.tableClient.upsertEntity('HouseholdSchedules', household as any);
    return household;
  }

  /**
   * Get household by API key hash
   */
  async getHousehold(apiKeyHash: string): Promise<Household | null> {
    return this.tableClient.getEntity('HouseholdSchedules', apiKeyHash, 'household');
  }

  /**
   * Get household by API key
   */
  async getHouseholdByApiKey(apiKey: string): Promise<Household | null> {
    const apiKeyHash = HouseholdService.hashApiKey(apiKey);
    return this.getHousehold(apiKeyHash);
  }

  /**
   * Validate API key (check if household exists)
   */
  async validateApiKey(apiKey: string): Promise<boolean> {
    const household = await this.getHouseholdByApiKey(apiKey);
    return household !== null && household.status === 'active';
  }

  /**
   * Update household status
   */
  async updateHouseholdStatus(
    apiKeyHash: string,
    status: 'active' | 'suspended'
  ): Promise<void> {
    const household = await this.getHousehold(apiKeyHash);
    if (household) {
      household.status = status;
      household.lastUpdated = new Date().toISOString();
      await this.tableClient.upsertEntity('HouseholdSchedules', household as any);
    }
  }

  /**
   * Deactivate household
   */
  async deactivateHousehold(apiKeyHash: string): Promise<void> {
    await this.updateHouseholdStatus(apiKeyHash, 'suspended');
  }
}
