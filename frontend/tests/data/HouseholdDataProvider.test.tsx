import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { HouseholdDataProvider, useHouseholdData } from '../../src/data/HouseholdDataProvider';
import type { ApiResponse, PlanView } from '../../src/services/api-client';
import { link, plan } from '../view/fixtures';

const api = vi.hoisted(() => ({
  planCalls: 0,
  respond: (async () => ({ success: true })) as () => Promise<ApiResponse<PlanView>>
}));
vi.mock('../../src/services/api-client', () => ({
  getChargePlan: () => {
    api.planCalls += 1;
    return api.respond();
  },
  getZonneplanLink: async () => ({ success: true, data: link() }),
  getSavings: async () => ({ success: false })
}));

const MINUTE = 60_000;

/** Shows the added amount, so a refresh is visible */
function Shown() {
  const { plan: current } = useHouseholdData();
  return <div data-testid="added">{current?.charge?.addedWh ?? 'none'}</div>;
}

const withAdded = (addedWh: number, carConnected = true): ApiResponse<PlanView> => ({
  success: true,
  data: plan({ carConnected, sessionStartedAt: '2026-11-02T18:00:00Z', charge: { capacityWh: 11500, addedWh, amount: 'full', origin: 'default' } })
});

async function mount() {
  render(
    <HouseholdDataProvider>
      <Shown />
    </HouseholdDataProvider>
  );
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
}

async function passMinute() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(MINUTE);
  });
}

describe('HouseholdDataProvider: refresh while plugged in (spec 009 FR-007)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    api.planCalls = 0;
    api.respond = async () => withAdded(1000);
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('refreshes the plan every minute while the car is plugged in', async () => {
    await mount();
    expect(screen.getByTestId('added').textContent).toBe('1000');
    api.respond = async () => withAdded(1300);
    await passMinute();
    expect(screen.getByTestId('added').textContent).toBe('1300');
    expect(api.planCalls).toBe(2);
  });

  it('does not refresh when no car is plugged in', async () => {
    api.respond = async () => ({ success: true, data: plan() });
    await mount();
    await passMinute();
    expect(api.planCalls).toBe(1);
  });

  it('does not refresh while the page is hidden', async () => {
    await mount();
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    await passMinute();
    expect(api.planCalls).toBe(1);
    visibility.mockRestore();
  });

  it('keeps what it has when a refresh fails', async () => {
    await mount();
    api.respond = async () => {
      throw new TypeError('Failed to fetch');
    };
    await passMinute();
    expect(screen.getByTestId('added').textContent).toBe('1000');
  });

  it('stops when the car is unplugged', async () => {
    await mount();
    api.respond = async () => ({ success: true, data: plan() });
    await passMinute();
    const calls = api.planCalls;
    await passMinute();
    expect(api.planCalls).toBe(calls);
  });
});
