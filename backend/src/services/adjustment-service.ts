import { randomUUID } from 'node:crypto';
import { EntityStore } from '../clients/entity-store';
import {
  Adjustment,
  AdjustmentRow,
  ADJUSTMENT_ROW_PREFIX,
  fromAdjustmentRow,
  toAdjustmentRow,
  toPlannerAdjustment
} from '../models/adjustment';
import { computeTarget, listOccurrences, Moment, PlannerAdjustment, PlanningOptions, HORIZON_DAYS, MIN_LEAD_MINUTES } from '../planning/planner';
import { isLocalDateTime, LocalDateTime, resolveLocal } from '../planning/local-time';

const TABLE = 'HouseholdSchedules';
const MINUTE_MS = 60 * 1000;

export type AdjustmentErrorCode =
  | 'INVALID_REQUEST'
  | 'NOT_AN_OCCURRENCE'
  | 'TOO_SOON'
  | 'OUT_OF_RANGE'
  | 'NOT_FOUND'
  | 'TARGET_CHANGED';

/** Validation failures of skip / one-off requests (contracts/backend-api.md error codes) */
export class AdjustmentError extends Error {
  constructor(public readonly code: AdjustmentErrorCode, message: string) {
    super(message);
    this.name = 'AdjustmentError';
  }
}

export interface AdjustmentRequest {
  kind: 'skip' | 'one-off';
  localDateTime: LocalDateTime;
  deviceId: string;
  deviceName?: string | null;
  /** Skip only: the target the screen showed; rejected with TARGET_CHANGED when it moved meanwhile (spec 003 FR-015) */
  expectedTarget?: LocalDateTime;
}

/** Skips and the manual moment (spec 002 US5, spec 003): validation, storage, lazy expiry */
export class AdjustmentService {
  constructor(private tableClient: EntityStore) {}

  /** All stored adjustments, expired ones included */
  async list(apiKeyHash: string): Promise<Adjustment[]> {
    const rows = await this.tableClient.queryByPartitionKey<AdjustmentRow>(TABLE, apiKeyHash, { rowKeyPrefix: ADJUSTMENT_ROW_PREFIX });
    return rows.map(fromAdjustmentRow);
  }

  /** Adjustments still in effect, in planner form (expired ones are ignored, FR-026) */
  async listActive(apiKeyHash: string, now: Date): Promise<PlannerAdjustment[]> {
    return (await this.list(apiKeyHash)).filter((a) => !isExpired(a, now)).map(toPlannerAdjustment);
  }

  /**
   * Skip an upcoming scheduled occurrence, or set the manual moment (any time ≥ 15 min ahead, spec 003
   * FR-008), replacing the previous one. Returns the new or already existing adjustment.
   */
  async create(
    apiKeyHash: string,
    request: AdjustmentRequest,
    schedule: { moments: Moment[] },
    options: PlanningOptions,
    now = new Date()
  ): Promise<Adjustment | null> {
    if (request.kind !== 'skip' && request.kind !== 'one-off') {
      throw new AdjustmentError('INVALID_REQUEST', 'kind must be "skip" or "one-off"');
    }
    if (!isLocalDateTime(request.localDateTime)) {
      throw new AdjustmentError('INVALID_REQUEST', 'localDateTime must be "YYYY-MM-DDTHH:mm"');
    }

    await this.cleanupExpired(apiKeyHash, now);
    const existing = await this.list(apiKeyHash);
    const active = existing.map(toPlannerAdjustment);

    const at = resolveLocal(request.localDateTime).getTime();
    if (at < now.getTime() + MIN_LEAD_MINUTES * MINUTE_MS) {
      throw new AdjustmentError('TOO_SOON', `Moments less than ${MIN_LEAD_MINUTES} minutes away cannot be planned`);
    }
    if (request.kind === 'skip' && at > now.getTime() + HORIZON_DAYS * 24 * 60 * MINUTE_MS) {
      throw new AdjustmentError('OUT_OF_RANGE', `Only the next ${HORIZON_DAYS} days can be skipped`);
    }

    if (request.kind === 'skip' && request.expectedTarget !== undefined) {
      const target = computeTarget(schedule.moments, active, options, now);
      if (target?.localDateTime !== request.expectedTarget) {
        throw new AdjustmentError('TARGET_CHANGED', 'The charge plan changed since it was shown');
      }
    }

    const duplicate = existing.find((a) => a.kind === request.kind && a.localDateTime === request.localDateTime);
    if (duplicate) return duplicate;

    if (request.kind === 'skip') {
      // Checked against the weekly schedule alone: a manual moment doesn't make an occurrence unskippable
      const scheduled = listOccurrences(schedule.moments, [], now).find((o) => o.localDateTime === request.localDateTime);
      if (!scheduled) throw new AdjustmentError('NOT_AN_OCCURRENCE', 'Not an upcoming moment of the weekly schedule');
    }

    const adjustment: Adjustment = {
      id: randomUUID(),
      kind: request.kind,
      localDateTime: request.localDateTime,
      createdByDevice: request.deviceId,
      createdByName: request.deviceName ?? null,
      origin: 'app',
      createdAt: now.toISOString()
    };
    await this.tableClient.upsertEntity(TABLE, toAdjustmentRow(apiKeyHash, adjustment), 'Replace');
    if (adjustment.kind === 'one-off') await this.deleteOlderOneOffs(apiKeyHash, adjustment);
    return adjustment;
  }

  /**
   * Store a plan made in the Zonneplan app as the manual moment (spec 003 FR-018), replacing the previous
   * one. No 15-minute check: Zonneplan already holds this plan, and the planner passes over a moment that near.
   */
  async adoptFromZonneplan(apiKeyHash: string, localDateTime: LocalDateTime, now = new Date()): Promise<Adjustment> {
    await this.cleanupExpired(apiKeyHash, now);
    const adjustment: Adjustment = {
      id: randomUUID(),
      kind: 'one-off',
      localDateTime,
      createdByDevice: 'zonneplan',
      createdByName: 'Zonneplan-app',
      origin: 'zonneplan',
      createdAt: now.toISOString()
    };
    await this.tableClient.upsertEntity(TABLE, toAdjustmentRow(apiKeyHash, adjustment), 'Replace');
    await this.deleteOlderOneOffs(apiKeyHash, adjustment);
    return adjustment;
  }

  /**
   * At most one manual moment (spec 003 FR-010): delete one-offs created before `kept`. A row saved
   * concurrently by another device with a newer createdAt survives, so the last one saved wins.
   */
  private async deleteOlderOneOffs(apiKeyHash: string, kept: Adjustment): Promise<void> {
    const older = (await this.list(apiKeyHash)).filter((a) => a.kind === 'one-off' && a.id !== kept.id && a.createdAt < kept.createdAt);
    for (const adjustment of older) {
      await this.tableClient.deleteEntity(TABLE, apiKeyHash, ADJUSTMENT_ROW_PREFIX + adjustment.id);
    }
  }

  /** Undo a skip or remove a one-off (FR-025) */
  async delete(apiKeyHash: string, id: string, now = new Date()): Promise<void> {
    const row = await this.tableClient.getEntity<AdjustmentRow>(TABLE, apiKeyHash, ADJUSTMENT_ROW_PREFIX + id);
    if (!row || isExpired(fromAdjustmentRow(row), now)) {
      throw new AdjustmentError('NOT_FOUND', 'Adjustment not found or already expired');
    }
    await this.tableClient.deleteEntity(TABLE, apiKeyHash, ADJUSTMENT_ROW_PREFIX + id);
    await this.cleanupExpired(apiKeyHash, now);
  }

  /** After a schedule edit: delete skips that no longer match a scheduled occurrence (US6 scenario 5) */
  async deleteOrphanSkips(apiKeyHash: string, moments: Moment[], now = new Date()): Promise<number> {
    const scheduled = new Set(listOccurrences(moments, [], now).map((o) => o.localDateTime));
    const orphans = (await this.list(apiKeyHash)).filter((a) => a.kind === 'skip' && !scheduled.has(a.localDateTime));
    for (const adjustment of orphans) {
      await this.tableClient.deleteEntity(TABLE, apiKeyHash, ADJUSTMENT_ROW_PREFIX + adjustment.id);
    }
    return orphans.length;
  }

  /** Delete adjustments whose moment has passed (lazy expiry, data-model.md) */
  async cleanupExpired(apiKeyHash: string, now = new Date()): Promise<number> {
    const expired = (await this.list(apiKeyHash)).filter((a) => isExpired(a, now));
    for (const adjustment of expired) {
      await this.tableClient.deleteEntity(TABLE, apiKeyHash, ADJUSTMENT_ROW_PREFIX + adjustment.id);
    }
    return expired.length;
  }
}

/** An adjustment expires once its moment has passed */
function isExpired(adjustment: Adjustment, now: Date): boolean {
  return resolveLocal(adjustment.localDateTime).getTime() < now.getTime();
}
