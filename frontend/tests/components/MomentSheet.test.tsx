import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import MomentSheet from '../../src/components/MomentSheet';
import type { ApiResponse, PlanView } from '../../src/services/api-client';
import { plan } from '../view/fixtures';

// Plain stub, not vi.fn (see ChargeAmountSlider.test.tsx)
const api = vi.hoisted(() => ({
  calls: [] as [string, string][],
  respond: (async () => ({ success: true })) as () => Promise<ApiResponse<PlanView>>
}));
vi.mock('../../src/services/api-client', () => ({
  createAdjustment: (kind: string, localDateTime: string) => {
    api.calls.push([kind, localDateTime]);
    return api.respond();
  }
}));

const saved = plan({ target: { localDateTime: '2026-11-03T07:30', at: '2026-11-03T06:30:00Z', source: 'one-off', adjustmentId: 'a1' } });

function renderSheet() {
  const onClose = vi.fn();
  const onSaved = vi.fn();
  render(<MomentSheet open onClose={onClose} onSaved={onSaved} />);
  return {
    onClose,
    onSaved,
    date: screen.getByLabelText('Datum') as HTMLInputElement,
    time: screen.getByLabelText('Tijdstip') as HTMLInputElement
  };
}

describe('MomentSheet (spec 007 US2)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 2, 10, 20));
    api.calls = [];
    api.respond = async () => ({ success: true, data: saved });
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('opens on tomorrow 07:30', () => {
    const { date, time } = renderSheet();
    expect(date.value).toBe('2026-11-03');
    expect(time.value).toBe('07:30');
  });

  it('fills the fields from a quick choice without sending', () => {
    const { date, time } = renderSheet();
    fireEvent.click(screen.getByRole('button', { name: '+4 uur' }));
    expect(date.value).toBe('2026-11-02');
    expect(time.value).toBe('14:00');
    expect(api.calls).toEqual([]);
  });

  it('refuses a moment less than 15 minutes ahead before sending', () => {
    const { date, time } = renderSheet();
    fireEvent.change(date, { target: { value: '2026-11-02' } });
    fireEvent.change(time, { target: { value: '10:30' } });
    fireEvent.click(screen.getByRole('button', { name: 'Opslaan' }));
    expect(screen.getByText('Kies een moment minstens 15 minuten vanaf nu.')).toBeInTheDocument();
    expect(api.calls).toEqual([]);
  });

  it('saves the manual moment and closes', async () => {
    const { onSaved, onClose } = renderSheet();
    fireEvent.click(screen.getByRole('button', { name: 'Opslaan' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(saved));
    expect(api.calls).toEqual([['one-off', '2026-11-03T07:30']]);
    expect(onClose).toHaveBeenCalled();
  });

  it('stays open with the Dutch reason when the backend refuses', async () => {
    api.respond = async () => ({ success: false, error: { code: 'TOO_SOON', message: 'too soon' } });
    const { onSaved, onClose } = renderSheet();
    fireEvent.click(screen.getByRole('button', { name: 'Opslaan' }));
    expect(await screen.findByText('Kies een moment minstens 15 minuten vanaf nu.')).toBeInTheDocument();
    expect(onSaved).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('closes without sending on Annuleren, the close button and Escape', () => {
    const { onClose } = renderSheet();
    fireEvent.click(screen.getByRole('button', { name: 'Annuleren' }));
    fireEvent.click(screen.getByRole('button', { name: 'Sluiten' }));
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(3);
    expect(api.calls).toEqual([]);
  });
});
