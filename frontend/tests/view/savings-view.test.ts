import { describe, expect, it } from 'vitest';
import { previousSessionView } from '../../src/view/savings-view';
import type { SavingsView } from '../../src/services/api-client';

const nb = (text: string) => text.replace(/€ /g, '€ ').replace(/ kWh/g, ' kWh');

type LastSession = NonNullable<SavingsView['lastSession']>;

function savings(last: Partial<LastSession> | null = {}, total: Partial<SavingsView['total']> = {}): SavingsView {
  return {
    total: { since: '2026-10-01', savedCents: 8460, energyWh: 712500, sessionCount: 31, ...total },
    lastSession:
      last === null
        ? null
        : {
            chargingStart: '2026-11-02T00:00:00.000Z',
            chargingEnd: '2026-11-02T04:30:00.000Z',
            energyWh: 28400,
            actualCents: 511,
            actualAvgCentsPerKwh: 18,
            directCents: 853,
            directAvgCentsPerKwh: 30,
            savedCents: 342,
            savedPercentage: 40,
            ...last
          }
  };
}

describe('previousSessionView (spec 008 data-model.md)', () => {
  it('shows a saving in green with its percentage and the plain sentence', () => {
    const view = previousSessionView(savings());
    expect(view.tone).toBe('saved');
    expect(view.headline).toBe(nb('€ 3,42 bespaard'));
    expect(view.badge).toBe('-40%');
    expect(view.sentence).toBe(nb('Laatste beurt (ma 2 nov): 28,4 kWh voor € 5,11 i.p.v. € 8,53 bij direct laden.'));
  });

  it('shows the details: period, energy, both costs with their average', () => {
    expect(previousSessionView(savings()).details).toEqual({
      period: 'ma 2 nov · 01:00 – 05:30',
      energy: nb('28,4 kWh'),
      actual: nb('€ 5,11'),
      actualAvg: nb('€ 0,18') + '/kWh',
      direct: nb('€ 8,53'),
      directAvg: nb('€ 0,30') + '/kWh'
    });
  });

  it('shows extra cost honestly, not as a saving (FR-016)', () => {
    const view = previousSessionView(savings({ actualCents: 750, directCents: 670, savedCents: -80, savedPercentage: -12 }));
    expect(view.tone).toBe('extra');
    expect(view.headline).toBe(nb('€ 0,80 duurder dan direct laden'));
    expect(view.badge).toBe('+12%');
  });

  it('says the saving is unknown and leaves the comparison out (FR-010)', () => {
    const view = previousSessionView(savings({ directCents: null, directAvgCentsPerKwh: null, savedCents: null, savedPercentage: null }));
    expect(view.tone).toBe('unknown');
    expect(view.headline).toBe('Besparing onbekend');
    expect(view.badge).toBeNull();
    expect(view.sentence).toBe(nb('Laatste beurt (ma 2 nov): 28,4 kWh voor € 5,11.'));
    expect(view.details).toMatchObject({ direct: 'onbekend', directAvg: null });
  });

  it('copes with an unknown actual cost too', () => {
    const view = previousSessionView(
      savings({ actualCents: null, actualAvgCentsPerKwh: null, directCents: null, directAvgCentsPerKwh: null, savedCents: null, savedPercentage: null })
    );
    expect(view.sentence).toBe(nb('Laatste beurt (ma 2 nov): 28,4 kWh geladen.'));
    expect(view.details).toMatchObject({ actual: 'onbekend', actualAvg: null });
  });

  it('has no badge without a percentage, or at 0%', () => {
    expect(previousSessionView(savings({ savedPercentage: null })).badge).toBeNull();
    expect(previousSessionView(savings({ savedCents: 0, savedPercentage: 0 })).badge).toBeNull();
  });

  it('shows the empty state before any session, with the total and its start date (FR-017)', () => {
    const view = previousSessionView(savings(null, { savedCents: 0, energyWh: 0, sessionCount: 0, since: '2026-11-04' }));
    expect(view).toMatchObject({ tone: 'empty', headline: 'Nog geen laadbeurt gemeten', badge: null, details: null });
    expect(view.totalText).toBe(nb('€ 0,00'));
    expect(view.sinceText).toBe('sinds 4 nov 2026');
  });

  it('shows the total and start date, also a negative total (US2)', () => {
    expect(previousSessionView(savings()).totalText).toBe(nb('€ 84,60'));
    expect(previousSessionView(savings()).sinceText).toBe('sinds 1 okt 2026');
    expect(previousSessionView(savings({}, { savedCents: -80 })).totalText).toBe(nb('−€ 0,80'));
  });
});
