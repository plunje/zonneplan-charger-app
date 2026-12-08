import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import SavingsCard from '../../src/components/settings/SavingsCard';
import type { SavingsView } from '../../src/services/api-client';

// Plain stubs, not vi.fn (see ChargeAmountSlider.test.tsx)
const fake = vi.hoisted(() => ({
  calls: 0,
  release: null as null | (() => void),
  result: null as unknown
}));
vi.mock('../../src/services/api-client', () => ({
  resetSavings: () => {
    fake.calls += 1;
    return new Promise((resolve, reject) => {
      fake.release = () => (fake.result instanceof Error ? reject(fake.result) : resolve(fake.result));
    });
  }
}));

const before: SavingsView = { total: { since: '2026-10-01', savedCents: 8460, energyWh: 712500, sessionCount: 31 }, lastSession: null };
const after: SavingsView = { total: { since: '2026-11-04', savedCents: 0, energyWh: 0, sessionCount: 0 }, lastSession: null };

/** Render with a parent that keeps what onReset hands back, like SettingsPage does through the provider */
function renderCard() {
  let current = before;
  const resets: SavingsView[] = [];
  const view = render(<SavingsCard savings={current} onReset={(s) => resets.push((current = s))} />);
  return { resets, rerender: () => view.rerender(<SavingsCard savings={current} onReset={(s) => resets.push((current = s))} />) };
}

describe('SavingsCard (spec 008 US3)', () => {
  beforeEach(() => {
    fake.calls = 0;
    fake.release = null;
    fake.result = { success: true, data: after };
  });
  afterEach(cleanup);

  it('shows the total, its energy and the start date', () => {
    renderCard();
    expect(screen.getByText('€ 84,60')).toBeInTheDocument();
    expect(screen.getByText('712,5 kWh')).toBeInTheDocument();
    expect(screen.getByText('1 okt 2026')).toBeInTheDocument();
  });

  it('asks for confirmation; cancelling changes nothing', () => {
    renderCard();
    fireEvent.click(screen.getByRole('button', { name: 'Totaal teller resetten' }));
    expect(screen.getByText(/Weet je zeker dat je de teller wilt resetten naar € 0,00 vanaf vandaag\?/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Annuleren' }));
    expect(fake.calls).toBe(0);
    expect(screen.getByRole('button', { name: 'Totaal teller resetten' })).toBeInTheDocument();
  });

  it('resets once on confirm, also on a double tap, and shows € 0,00 from today', async () => {
    const { resets, rerender } = renderCard();
    fireEvent.click(screen.getByRole('button', { name: 'Totaal teller resetten' }));
    const confirm = screen.getByRole('button', { name: 'Ja, reset teller' });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    expect(fake.calls).toBe(1);

    fake.release!();
    await waitFor(() => expect(resets).toEqual([after]));
    rerender();
    expect(screen.getByRole('status')).toHaveTextContent('Teller gereset naar € 0,00 vanaf vandaag.');
    expect(screen.getByText('€ 0,00')).toBeInTheDocument();
    expect(screen.getByText('4 nov 2026')).toBeInTheDocument();
  });

  it('keeps the old total and says so when the reset fails', async () => {
    fake.result = new Error('offline');
    const { resets } = renderCard();
    fireEvent.click(screen.getByRole('button', { name: 'Totaal teller resetten' }));
    fireEvent.click(screen.getByRole('button', { name: 'Ja, reset teller' }));
    fake.release!();
    expect(await screen.findByRole('alert')).toHaveTextContent('Resetten mislukt. Ben je online?');
    expect(resets).toEqual([]);
    expect(screen.getByText('€ 84,60')).toBeInTheDocument();
  });
});
