const KEYS = {
  apiKey: 'charger.apiKey',
  deviceId: 'charger.deviceId',
  deviceName: 'charger.deviceName',
  weeklySchedule: 'charger.weeklySchedule',
  theme: 'charger.theme'
} as const;

/** The theme chosen on this device, or null to follow the phone; null too when storage is unavailable (spec 007) */
export function getTheme(): 'light' | 'dark' | null {
  try {
    const value = localStorage.getItem(KEYS.theme);
    return value === 'light' || value === 'dark' ? value : null;
  } catch {
    return null;
  }
}

/** Keep the chosen theme on this device; silently skipped when storage is unavailable */
export function setTheme(theme: 'light' | 'dark'): void {
  try {
    localStorage.setItem(KEYS.theme, theme);
  } catch {
    // Without storage the app follows the phone again on the next start
  }
}

function uuid(): string {
  return crypto.randomUUID();
}

export function getApiKey(): string | null {
  return localStorage.getItem(KEYS.apiKey);
}

export function setApiKey(apiKey: string): void {
  localStorage.setItem(KEYS.apiKey, apiKey);
}

export function getDeviceId(): string {
  let id = localStorage.getItem(KEYS.deviceId);
  if (!id) {
    id = uuid();
    localStorage.setItem(KEYS.deviceId, id);
  }
  return id;
}

export function getDeviceName(): string | null {
  return localStorage.getItem(KEYS.deviceName);
}

export function setDeviceName(name: string): void {
  localStorage.setItem(KEYS.deviceName, name);
}

export function isSetupComplete(): boolean {
  return Boolean(getApiKey() && getDeviceName());
}

export interface CachedWeeklySchedule {
  moments: { day: string; time: string }[];
  autoPlanningEnabled: boolean;
  lastModifiedAt?: string;
}

/** Last known weekly schedule, so the schedule page renders instantly and offline */
export function getCachedWeeklySchedule(): CachedWeeklySchedule | null {
  const raw = localStorage.getItem(KEYS.weeklySchedule);
  return raw ? JSON.parse(raw) : null;
}

export function setCachedWeeklySchedule(schedule: CachedWeeklySchedule): void {
  localStorage.setItem(KEYS.weeklySchedule, JSON.stringify(schedule));
}
