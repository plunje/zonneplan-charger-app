import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import ChargeAmountSlider from '../../src/components/ChargeAmountSlider';
import type { ApiResponse, ChargeAmount, ChargeView, PlanView } from '../../src/services/api-client';
import { plan } from '../view/fixtures';

// A plain stub instead of vi.fn: vitest reports a rejecting vi.fn as an unhandled rejection even when it is caught
const api = vi.hoisted(() => ({
  calls: [] as [number | 'full', string][],
  respond: (async () => ({ success: true })) as () => Promise<ApiResponse<PlanView>>
}));
vi.mock('../../src/services/api-client', () => ({
  setChargeAmount: (amount: number | 'full', sessionStartedAt: string) => {
    api.calls.push([amount, sessionStartedAt]);
    return api.respond();
  }
}));

const SESSION = '2026-11-02T18:00:00Z';

function charge(overrides: Partial<ChargeView> = {}): ChargeView {
  return { capacityWh: 11500, addedWh: 0, amount: 'full', origin: 'default', ...overrides };
}

function connected(overrides: Partial<ChargeView> = {}): PlanView {
  return plan({ carConnected: true, sessionStartedAt: SESSION, planStatus: 'applied', charge: charge(overrides) });
}

function renderSlider(p = connected()) {
  const onPlan = vi.fn();
  const onReload = vi.fn();
  render(<ChargeAmountSlider plan={p} onPlan={onPlan} onReload={onReload} />);
  return { onPlan, onReload, range: screen.getByRole('slider') as HTMLInputElement };
}

/** The backend accepts and answers with the plan at the given amount */
function accepts(amount: ChargeAmount) {
  api.respond = async () => ({ success: true, data: connected({ amount, origin: 'app' }) });
}

describe('ChargeAmountSlider (spec 009 US1)', () => {
  beforeEach(() => {
    api.calls = [];
    accepts(6300);
  });
  afterEach(cleanup);

  it('runs from 0 to the capacity and starts on full', () => {
    const { range } = renderSlider();
    expect(range.min).toBe('0');
    expect(range.max).toBe('11500');
    expect(range.value).toBe('11500');
    expect(screen.getByText('Vol (11,5 kWh)')).toBeInTheDocument();
  });

  it('shows the value while dragging, to a tenth of a kWh, and sends nothing', () => {
    const { range } = renderSlider();
    fireEvent.input(range, { target: { value: '6340' } });
    expect(screen.getByText('6,3 kWh')).toBeInTheDocument();
    expect(range.value).toBe('6300');
    expect(api.calls).toEqual([]);
  });

  it('sends once on release, with the amount and the session', async () => {
    const { range, onPlan } = renderSlider();
    fireEvent.input(range, { target: { value: '6340' } });
    fireEvent.change(range, { target: { value: '6340' } });
    await waitFor(() => expect(onPlan).toHaveBeenCalled());
    expect(api.calls).toEqual([[6300, SESSION]]);
  });

  it('offers 0 while nothing was added, which says there is no plan', async () => {
    accepts(0);
    const { range, onPlan } = renderSlider();
    fireEvent.input(range, { target: { value: '30' } });
    expect(screen.getByText('geen laadplan')).toBeInTheDocument();
    fireEvent.change(range, { target: { value: '30' } });
    await waitFor(() => expect(onPlan).toHaveBeenCalled());
    expect(api.calls).toEqual([[0, SESSION]]);
  });

  it('goes back exactly to what was added, which says nothing more is charged, and no lower (FR-009)', async () => {
    accepts(6287);
    const { range, onPlan } = renderSlider(connected({ addedWh: 6287 }));
    fireEvent.input(range, { target: { value: '0' } });
    expect(range.value).toBe('6287');
    expect(screen.getByText('niets meer bijladen')).toBeInTheDocument();
    fireEvent.change(range, { target: { value: '0' } });
    await waitFor(() => expect(onPlan).toHaveBeenCalled());
    expect(api.calls).toEqual([[6287, SESSION]]);
  });

  it('arrow keys move half a kWh, Home goes to what was added and End to full', async () => {
    accepts(11000);
    const { range } = renderSlider(connected({ addedWh: 4800 }));
    fireEvent.keyDown(range, { key: 'ArrowLeft' });
    await waitFor(() => expect(api.calls).toEqual([[11000, SESSION]]));
    expect(range.value).toBe('11000');

    fireEvent.keyDown(range, { key: 'Home' });
    expect(range.value).toBe('4800');
    fireEvent.keyDown(range, { key: 'ArrowLeft' });
    expect(range.value).toBe('4800');
    fireEvent.keyDown(range, { key: 'End' });
    expect(range.value).toBe('11500');
    fireEvent.keyDown(range, { key: 'ArrowRight' });
    expect(range.value).toBe('11500');
  });

  it('other keys are left to the browser', () => {
    const { range } = renderSlider();
    fireEvent.keyDown(range, { key: 'Tab' });
    expect(api.calls).toEqual([]);
  });

  it('cannot be moved when the whole battery has been added', () => {
    const { range } = renderSlider(connected({ addedWh: 11500 }));
    expect(range).toBeDisabled();
  });

  it('shows what was added and draws the fill and the zone on the same scale', () => {
    renderSlider(connected({ addedWh: 3000, amount: 8000, origin: 'app' }));
    expect(screen.getByText('3,0 kWh')).toBeInTheDocument();
    const fraction = (id: string) => (screen.getByTestId(id) as HTMLElement).style.width;
    expect(fraction('charge-fill')).toContain(`${3000 / 11500}`);
    expect(fraction('charge-zone')).toContain(`${8000 / 11500}`);
  });

  it('draws no fill while nothing was added', () => {
    renderSlider();
    expect((screen.getByTestId('charge-fill') as HTMLElement).style.width).toBe('0px');
  });

  it('says it is about what is added, and has no labels under the slider (FR-004)', () => {
    renderSlider();
    expect(screen.getByText(/niet de stand van de accu/)).toBeInTheDocument();
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });

  it('says so and returns to the amount in effect when there is no connection', async () => {
    api.respond = async () => {
      throw new TypeError('Failed to fetch');
    };
    const { range } = renderSlider();
    fireEvent.input(range, { target: { value: '4000' } });
    fireEvent.change(range, { target: { value: '4000' } });
    expect(await screen.findByText('Niet opgeslagen, geen verbinding.')).toBeInTheDocument();
    expect(screen.getByText('Vol (11,5 kWh)')).toBeInTheDocument();
  });

  it('reloads the plan and shows why when the choice was refused', async () => {
    api.respond = async () => ({ success: false, error: { code: 'CONFLICT', message: 'De auto is niet meer aangesloten.' } });
    const { range, onReload } = renderSlider();
    fireEvent.change(range, { target: { value: '4000' } });
    await waitFor(() => expect(onReload).toHaveBeenCalled());
    expect(screen.getByText('De auto is niet meer aangesloten.')).toBeInTheDocument();
  });

  it('renders nothing without charge data', () => {
    const { container } = render(<ChargeAmountSlider plan={plan({ carConnected: true })} onPlan={vi.fn()} onReload={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows an adopted Zonneplan-app amount exactly, with the thumb on it (FR-019)', () => {
    const { range } = renderSlider(connected({ amount: 7317, origin: 'zonneplan', addedWh: 1000 }));
    expect(screen.getByText(/7,3 kWh/)).toBeInTheDocument();
    expect(screen.getByText('(Zonneplan-app)')).toBeInTheDocument();
    expect(range.value).toBe('7317');
  });

  it('the fill runs past the slider without a warning when more was added (solar, overshoot)', () => {
    renderSlider(connected({ amount: 6000, origin: 'app', addedWh: 7000 }));
    expect(screen.queryByRole('alert')).toBeNull();
    const width = (id: string) => (screen.getByTestId(id) as HTMLElement).style.width;
    expect(width('charge-fill')).toContain(`${7000 / 11500}`);
    expect(width('charge-zone')).toContain(`${6000 / 11500}`);
  });

  it('stops the fill at the end of the scale and shows the real amount', () => {
    renderSlider(connected({ addedWh: 12300 }));
    expect(screen.getByText('12,3 kWh')).toBeInTheDocument();
    expect((screen.getByTestId('charge-fill') as HTMLElement).style.width).toContain('1 *');
  });
});
