import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import DeviceCard from '../../src/components/settings/DeviceCard';

// Plain stubs, not vi.fn (see ChargeAmountSlider.test.tsx); storage is a simple in-memory object
const fake = vi.hoisted(() => ({
  store: { key: 'old-key', name: 'Oude naam' } as { key: string | null; name: string | null },
  registrations: [] as { key: string | null; name: string | null }[],
  result: { ok: true } as { ok: boolean; error?: string; code?: string; data?: unknown }
}));
vi.mock('../../src/services/local-storage', () => ({
  getApiKey: () => fake.store.key,
  setApiKey: (key: string) => (fake.store.key = key),
  getDeviceName: () => fake.store.name,
  setDeviceName: (name: string) => (fake.store.name = name),
  setCachedWeeklySchedule: () => {}
}));
vi.mock('../../src/services/push-registration', () => ({
  enablePushOnThisDevice: async () => {
    fake.registrations.push({ ...fake.store });
    return fake.result.ok ? { ok: true, data: { weeklySchedule: { moments: [], autoPlanningEnabled: true } } } : fake.result;
  }
}));

function fill(name: string, key: string) {
  fireEvent.change(screen.getByLabelText('Naam van dit toestel'), { target: { value: name } });
  fireEvent.change(screen.getByLabelText('Huishoudsleutel'), { target: { value: key } });
  fireEvent.click(screen.getByRole('button', { name: 'Instellingen opslaan' }));
}

describe('DeviceCard key and name save (spec 007 FR-022, research §11)', () => {
  beforeEach(() => {
    fake.store = { key: 'old-key', name: 'Oude naam' };
    fake.registrations = [];
    fake.result = { ok: true };
  });
  afterEach(cleanup);

  it('hides the key until Toon is tapped', () => {
    render(<DeviceCard />);
    const field = screen.getByLabelText('Huishoudsleutel') as HTMLInputElement;
    expect(field.type).toBe('password');
    fireEvent.click(screen.getByRole('button', { name: 'Toon' }));
    expect(field.type).toBe('text');
  });

  it('stores both and registers once with the new values', async () => {
    render(<DeviceCard />);
    fill('Telefoon van Sanne', 'new-key');
    expect(await screen.findByText('Instellingen succesvol bijgewerkt!')).toBeInTheDocument();
    expect(fake.registrations).toEqual([{ key: 'new-key', name: 'Telefoon van Sanne' }]);
    expect(fake.store).toEqual({ key: 'new-key', name: 'Telefoon van Sanne' });
  });

  it('restores the old key and name when the key is refused, without a second attempt', async () => {
    fake.result = { ok: false, error: 'Deze huishoudsleutel wordt niet geaccepteerd.', code: 'INVALID_API_KEY' };
    render(<DeviceCard />);
    fill('Telefoon van Sanne', 'wrong-key');
    expect(await screen.findByText('Deze huishoudsleutel wordt niet geaccepteerd.')).toBeInTheDocument();
    await waitFor(() => expect(fake.store).toEqual({ key: 'old-key', name: 'Oude naam' }));
    expect(fake.registrations).toHaveLength(1);
  });

  it('refuses an empty name or key without registering', () => {
    render(<DeviceCard />);
    fill('', 'new-key');
    expect(screen.getByText('Vul een naam en de huishoudsleutel in.')).toBeInTheDocument();
    fill('Telefoon van Sanne', '  ');
    expect(fake.registrations).toEqual([]);
  });
});
