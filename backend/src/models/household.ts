import { StoredEntity } from '../clients/entity-store';

/**
 * Household entity - Groups devices by API key
 */
export interface Household extends StoredEntity {
  partitionKey: string;  // api-key-hash (MD5 of Zonneplan API key)
  rowKey: string;        // "household" (constant)
  apiKeyHash: string;    // Hashed API key for security
  createdAt: string;     // ISO timestamp
  lastUpdated: string;   // ISO timestamp
  deviceCount: number;   // Number of registered phones
  status: 'active' | 'suspended';  // Household status
}
