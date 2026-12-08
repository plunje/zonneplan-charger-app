import type { Moment } from '../services/api-client';

export type SchedulePreset = 'workdays_730' | 'everyday_700' | 'weekend_900';

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
const WEEKEND = ['Saturday', 'Sunday'];

/** The "Snelle voorinstellingen" of the weekly schedule, in button order (spec 007 US4) */
export const SCHEDULE_PRESETS: { id: SchedulePreset; label: string; days: string[]; time: string }[] = [
  { id: 'workdays_730', label: 'Werkdagen 07:30', days: WEEKDAYS, time: '07:30' },
  { id: 'everyday_700', label: 'Elke dag 07:00', days: [...WEEKDAYS, ...WEEKEND], time: '07:00' },
  { id: 'weekend_900', label: 'Weekend 09:00', days: WEEKEND, time: '09:00' }
];

/** The schedule after a preset: its days get only its time, other days keep theirs (FR-018); input unchanged */
export function applyPreset(moments: Moment[], preset: SchedulePreset): Moment[] {
  const { days, time } = SCHEDULE_PRESETS.find((p) => p.id === preset)!;
  return [...moments.filter((m) => !days.includes(m.day)), ...days.map((day) => ({ day, time }))];
}
