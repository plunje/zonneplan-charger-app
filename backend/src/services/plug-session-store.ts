import { EntityStore } from '../clients/entity-store';
import { PlugSession, PlugSessionRow, PLUG_SESSION_ROW_KEY, fromPlugSessionRow, toPlugSessionRow } from '../models/plug-session';

/** Load/save the single PlugSession row of a household (ChargerStatus table) */
export class PlugSessionStore {
  constructor(private tableClient: EntityStore) {}

  async get(apiKeyHash: string): Promise<PlugSession> {
    const row = await this.tableClient.getEntity<PlugSessionRow>('ChargerStatus', apiKeyHash, PLUG_SESSION_ROW_KEY);
    return fromPlugSessionRow(row);
  }

  async save(apiKeyHash: string, session: PlugSession): Promise<void> {
    await this.tableClient.upsertEntity('ChargerStatus', toPlugSessionRow(apiKeyHash, session), 'Replace');
  }
}
