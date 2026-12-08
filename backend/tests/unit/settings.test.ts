import { loadSettings } from '../../src/config/settings';

const KEY = 'k'.repeat(64);

describe('loadSettings', () => {
  it('applies the defaults', () => {
    const { settings, errors, warnings } = loadSettings({ HOUSEHOLD_API_KEY: KEY, PUBLIC_URL: 'https://laden.example.nl/' });
    expect(errors).toEqual([]);
    expect(warnings).toEqual([]);
    expect(settings).toMatchObject({
      householdApiKey: KEY,
      publicUrl: 'https://laden.example.nl',
      dataDir: '/data',
      port: 8080,
      trustProxy: false,
      pollingEnabled: true,
      publicDir: '/app/public'
    });
    expect(settings.buildTime).toBeUndefined();
  });

  it('refuses a missing or short household key', () => {
    expect(loadSettings({}).errors[0]).toContain('HOUSEHOLD_API_KEY is missing');
    expect(loadSettings({ HOUSEHOLD_API_KEY: 'short' }).errors[0]).toContain('is 5 characters; at least 32 are required');
  });

  it('warns, but does not fail, without PUBLIC_URL', () => {
    const { errors, warnings } = loadSettings({ HOUSEHOLD_API_KEY: KEY });
    expect(errors).toEqual([]);
    expect(warnings[0]).toContain('PUBLIC_URL is not set');
  });

  it('accepts https and localhost URLs, and refuses plain http elsewhere', () => {
    expect(loadSettings({ HOUSEHOLD_API_KEY: KEY, PUBLIC_URL: 'http://localhost:8080' }).errors).toEqual([]);
    expect(loadSettings({ HOUSEHOLD_API_KEY: KEY, PUBLIC_URL: 'http://192.168.1.10:8080' }).errors[0]).toContain('PUBLIC_URL must start with https://');
  });

  it('requires both VAPID keys or neither', () => {
    expect(loadSettings({ HOUSEHOLD_API_KEY: KEY, VAPID_PUBLIC_KEY: 'pub' }).errors[0]).toContain('Set both VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY');
    expect(loadSettings({ HOUSEHOLD_API_KEY: KEY, VAPID_PUBLIC_KEY: 'pub', VAPID_PRIVATE_KEY: 'priv' }).errors).toEqual([]);
  });

  it('parses port, proxy trust and build time, and reports bad values', () => {
    const { settings } = loadSettings({ HOUSEHOLD_API_KEY: KEY, PORT: '3000', TRUST_PROXY: 'true', BUILD_TIME: '2026-10-25T12:00:00Z' });
    expect(settings.port).toBe(3000);
    expect(settings.trustProxy).toBe(true);
    expect(settings.buildTime?.toISOString()).toBe('2026-10-25T12:00:00.000Z');

    expect(loadSettings({ HOUSEHOLD_API_KEY: KEY, PORT: 'abc' }).errors[0]).toContain('PORT must be a number');
    expect(loadSettings({ HOUSEHOLD_API_KEY: KEY, TRUST_PROXY: 'yes' }).errors[0]).toContain('TRUST_PROXY must be true or false');
  });

  it('turns polling off only when asked, and reports bad values', () => {
    expect(loadSettings({ HOUSEHOLD_API_KEY: KEY, POLLING_ENABLED: 'false' }).settings.pollingEnabled).toBe(false);
    expect(loadSettings({ HOUSEHOLD_API_KEY: KEY, POLLING_ENABLED: '0' }).settings.pollingEnabled).toBe(false);
    expect(loadSettings({ HOUSEHOLD_API_KEY: KEY, POLLING_ENABLED: 'TRUE' }).settings.pollingEnabled).toBe(true);
    expect(loadSettings({ HOUSEHOLD_API_KEY: KEY, POLLING_ENABLED: 'off' }).errors[0]).toContain('POLLING_ENABLED must be true or false');
  });
});
