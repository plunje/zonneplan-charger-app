import { StoredEntity } from '../clients/entity-store';

export type ScheduleDay = 'Monday' | 'Tuesday' | 'Wednesday' | 'Thursday' | 'Friday' | 'Saturday' | 'Sunday';

/** HH:MM (24-hour) or 'skip' for no planned usage that day */
export type ScheduleTime = string;

/**
 * Schedule entity - household-wide weekly car usage schedule
 * Stored in the same table as Household (HouseholdSchedules), rowKey "schedule"
 */
export interface Schedule extends StoredEntity {
  partitionKey: string;      // api-key-hash
  rowKey: string;            // "schedule" (constant)
  scheduleJson: string;      // JSON-stringified Record<ScheduleDay, ScheduleTime> (Table Storage has no native map type)
  lastModifiedBy: string;    // device-id of the device that last edited
  lastModifiedAt: string;    // ISO timestamp
}

export const SCHEDULE_DAYS: ScheduleDay[] = [
  'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'
];

export function parseScheduleJson(scheduleJson: string): Record<ScheduleDay, ScheduleTime> {
  return JSON.parse(scheduleJson);
}
