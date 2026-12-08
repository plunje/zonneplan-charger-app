import { StoredEntity } from '../clients/entity-store';
import { Moment } from '../planning/planner';
import { SCHEDULE_DAYS } from './schedule';

export const WEEKLY_SCHEDULE_ROW_KEY = 'weekly-schedule';
/** Sanity cap; a real household needs a handful */
export const MAX_MOMENTS = 50;

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Household-wide weekly schedule: 0–N moments per day plus the automatic-planning switch (FR-005, FR-008) */
export interface WeeklySchedule {
  moments: Moment[];
  autoPlanningEnabled: boolean;
  lastModifiedBy: string;
  lastModifiedAt: string;
}

/** Table row (HouseholdSchedules, rowKey "weekly-schedule"); moments stored as JSON */
export interface WeeklyScheduleRow extends StoredEntity {
  momentsJson: string;
  autoPlanningEnabled: boolean;
  lastModifiedBy: string;
  lastModifiedAt: string;
}

/** Why a moments list is invalid, or null when it is fine */
export function validateMoments(value: unknown): string | null {
  if (!Array.isArray(value)) return 'moments must be an array';
  if (value.length > MAX_MOMENTS) return `at most ${MAX_MOMENTS} moments`;
  for (const moment of value) {
    if (!moment || typeof moment !== 'object') return 'each moment must be {day, time}';
    if (!SCHEDULE_DAYS.includes(moment.day)) return `invalid day: ${String(moment.day)}`;
    if (typeof moment.time !== 'string' || !TIME.test(moment.time)) return `invalid time: ${String(moment.time)} (use HH:mm)`;
  }
  return null;
}

/** Drop duplicates and sort by weekday (Monday first) then time (FR-006) */
export function normalizeMoments(moments: Moment[]): Moment[] {
  const unique = new Map<string, Moment>();
  for (const { day, time } of moments) unique.set(`${day} ${time}`, { day, time });
  return [...unique.values()].sort(
    (a, b) => SCHEDULE_DAYS.indexOf(a.day) - SCHEDULE_DAYS.indexOf(b.day) || a.time.localeCompare(b.time)
  );
}

export function toWeeklyScheduleRow(apiKeyHash: string, schedule: WeeklySchedule): WeeklyScheduleRow {
  return {
    partitionKey: apiKeyHash,
    rowKey: WEEKLY_SCHEDULE_ROW_KEY,
    momentsJson: JSON.stringify(schedule.moments),
    autoPlanningEnabled: schedule.autoPlanningEnabled,
    lastModifiedBy: schedule.lastModifiedBy,
    lastModifiedAt: schedule.lastModifiedAt
  };
}

export function fromWeeklyScheduleRow(row: WeeklyScheduleRow): WeeklySchedule {
  return {
    moments: JSON.parse(row.momentsJson || '[]'),
    autoPlanningEnabled: row.autoPlanningEnabled !== false,
    lastModifiedBy: row.lastModifiedBy,
    lastModifiedAt: row.lastModifiedAt
  };
}
