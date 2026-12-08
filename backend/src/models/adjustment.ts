import { StoredEntity } from '../clients/entity-store';
import { LocalDateTime } from '../planning/local-time';
import { PlannerAdjustment } from '../planning/planner';

/** Adjustments are one row each (rowKey "adjustment:<uuid>"), so simultaneous edits never overwrite each other */
export const ADJUSTMENT_ROW_PREFIX = 'adjustment:';

export type AdjustmentOrigin = 'app' | 'zonneplan';

/** Household-wide deviation from the weekly schedule; expires once its moment has passed (FR-026) */
export interface Adjustment {
  id: string;
  kind: 'skip' | 'one-off';
  localDateTime: LocalDateTime;
  createdByDevice: string;
  createdByName: string | null;
  /** Manual moment entered in this app, or adopted from a Zonneplan-app plan (spec 003 FR-018) */
  origin: AdjustmentOrigin;
  createdAt: string;
}

export interface AdjustmentRow extends StoredEntity {
  kind: 'skip' | 'one-off';
  localDateTime: string;
  createdByDevice: string;
  createdByName?: string;
  /** Missing = 'app' (rows written before spec 003) */
  origin?: AdjustmentOrigin;
  createdAt: string;
}

export function toAdjustmentRow(apiKeyHash: string, adjustment: Adjustment): AdjustmentRow {
  const row: AdjustmentRow = {
    partitionKey: apiKeyHash,
    rowKey: ADJUSTMENT_ROW_PREFIX + adjustment.id,
    kind: adjustment.kind,
    localDateTime: adjustment.localDateTime,
    createdByDevice: adjustment.createdByDevice,
    createdAt: adjustment.createdAt
  };
  if (adjustment.createdByName) row.createdByName = adjustment.createdByName;
  if (adjustment.origin !== 'app') row.origin = adjustment.origin;
  return row;
}

export function fromAdjustmentRow(row: AdjustmentRow): Adjustment {
  return {
    id: row.rowKey.slice(ADJUSTMENT_ROW_PREFIX.length),
    kind: row.kind,
    localDateTime: row.localDateTime,
    createdByDevice: row.createdByDevice,
    createdByName: row.createdByName ?? null,
    origin: row.origin ?? 'app',
    createdAt: row.createdAt
  };
}

/** What the planner needs from an adjustment */
export function toPlannerAdjustment(adjustment: Adjustment): PlannerAdjustment {
  const { id, kind, localDateTime, origin } = adjustment;
  return kind === 'one-off' ? { id, kind, localDateTime, origin } : { id, kind, localDateTime };
}
