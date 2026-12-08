import { EntityStore } from '../clients/entity-store';
import { Schedule, ScheduleDay, ScheduleTime, SCHEDULE_DAYS, parseScheduleJson } from '../models/schedule';
import {
  WeeklySchedule,
  WeeklyScheduleRow,
  WEEKLY_SCHEDULE_ROW_KEY,
  fromWeeklyScheduleRow,
  normalizeMoments,
  toWeeklyScheduleRow,
  validateMoments
} from '../models/weekly-schedule';
import { Moment, listOccurrences } from '../planning/planner';
import { LocalDateTime } from '../planning/local-time';
import defaultScheduleJson from '../config/default-schedule.json';

const TABLE = 'HouseholdSchedules';

export interface WeeklyScheduleConflictError extends Error {
  code: 'CONFLICT';
  current: WeeklySchedule;
}

export interface WeeklyScheduleValidationError extends Error {
  code: 'INVALID_REQUEST';
}

/** Spec 001 day→time|skip map → moments (one per day with a time) */
function momentsFromV1(schedule: Record<ScheduleDay, ScheduleTime>): Moment[] {
  return SCHEDULE_DAYS.filter((day) => schedule[day] && schedule[day] !== 'skip').map((day) => ({ day, time: schedule[day] }));
}

/** Household weekly schedule: get-or-migrate from spec 001 (FR-009), updates with 409 on concurrent edits */
export class WeeklyScheduleService {
  constructor(private tableClient: EntityStore) {}

  /** The schedule; on first use converted from spec 001's schedule (or its defaults) and saved */
  async get(apiKeyHash: string, now = new Date()): Promise<WeeklySchedule> {
    const row = await this.tableClient.getEntity<WeeklyScheduleRow>(TABLE, apiKeyHash, WEEKLY_SCHEDULE_ROW_KEY);
    if (row) return fromWeeklyScheduleRow(row);

    const v1 = await this.tableClient.getEntity<Schedule>(TABLE, apiKeyHash, 'schedule');
    const source = v1 ? parseScheduleJson(v1.scheduleJson) : (defaultScheduleJson as Record<ScheduleDay, ScheduleTime>);
    const migrated: WeeklySchedule = {
      moments: normalizeMoments(momentsFromV1(source)),
      autoPlanningEnabled: true,
      lastModifiedBy: 'migration',
      lastModifiedAt: now.toISOString()
    };
    await this.tableClient.upsertEntity(TABLE, toWeeklyScheduleRow(apiKeyHash, migrated), 'Replace');
    return migrated;
  }

  /** Replace the schedule; stale expectedLastModifiedAt → CONFLICT carrying the current version */
  async update(
    apiKeyHash: string,
    deviceId: string,
    moments: unknown,
    autoPlanningEnabled: boolean,
    expectedLastModifiedAt?: string,
    now = new Date()
  ): Promise<WeeklySchedule> {
    const invalid = validateMoments(moments);
    if (invalid) {
      const error = new Error(invalid) as WeeklyScheduleValidationError;
      error.code = 'INVALID_REQUEST';
      throw error;
    }

    if (expectedLastModifiedAt) {
      const current = await this.get(apiKeyHash, now);
      if (current.lastModifiedAt !== expectedLastModifiedAt) {
        const conflict = new Error('Schedule was modified on another device') as WeeklyScheduleConflictError;
        conflict.code = 'CONFLICT';
        conflict.current = current;
        throw conflict;
      }
    }

    const updated: WeeklySchedule = {
      moments: normalizeMoments(moments as Moment[]),
      autoPlanningEnabled,
      lastModifiedBy: deviceId,
      lastModifiedAt: now.toISOString()
    };
    await this.tableClient.upsertEntity(TABLE, toWeeklyScheduleRow(apiKeyHash, updated), 'Replace');
    return updated;
  }

  /** First upcoming scheduled occurrence, ignoring adjustments (shown as "volgende moment") */
  static nextMoment(schedule: WeeklySchedule, now = new Date()): { localDateTime: LocalDateTime; at: string } | null {
    const next = listOccurrences(schedule.moments, [], now)[0];
    return next ? { localDateTime: next.localDateTime, at: next.at.toISOString() } : null;
  }
}
