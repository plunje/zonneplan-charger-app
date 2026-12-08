import { describe, expect, it } from 'vitest';
import { headerCarStatus, homeView } from '../../src/view/home-view';
import type { PlanView } from '../../src/services/api-client';
import { link, occurrence, plan } from './fixtures';

describe('headerCarStatus (data-model.md)', () => {
  it('shows nothing while loading', () => {
    expect(headerCarStatus(null, null)).toEqual({ dot: 'none', text: null, pulse: false });
    expect(headerCarStatus(plan(), null)).toEqual({ dot: 'none', text: null, pulse: false });
  });

  it('names a missing or expired link', () => {
    expect(headerCarStatus(plan(), link({ status: 'not_linked' }))).toEqual({ dot: 'grey', text: 'Niet gekoppeld', pulse: false });
    expect(headerCarStatus(plan(), link({ status: 'expired' }))).toEqual({ dot: 'red', text: 'Koppeling verlopen', pulse: false });
  });

  it('follows the car from the plan', () => {
    expect(headerCarStatus(plan({ carConnected: null }), link())).toEqual({ dot: 'grey', text: 'Laadpaal niet uitgelezen', pulse: false });
    expect(headerCarStatus(plan({ carConnected: true }), link())).toEqual({ dot: 'green', text: 'Auto aangesloten', pulse: true });
    expect(headerCarStatus(plan({ carConnected: false }), link())).toEqual({ dot: 'grey', text: 'Geen auto aangesloten', pulse: false });
  });
});

describe('homeView cards (data-model.md, HomeView)', () => {
  it('waits for both plan and link', () => {
    expect(homeView(null, link()).card).toBe('loading');
    expect(homeView(plan(), null).card).toBe('loading');
  });

  it('picks the first matching card, top to bottom', () => {
    expect(homeView(plan(), link({ status: 'not_linked' })).card).toBe('notLinked');
    expect(homeView(plan(), link({ status: 'expired' })).card).toBe('expired');
    expect(homeView(plan(), link({ selectedChargePointUuid: null })).card).toBe('noChargePoint');
    expect(homeView(plan({ autoPlanningEnabled: false }), link()).card).toBe('planningOff');
    expect(homeView(plan({ target: null }), link()).card).toBe('noTarget');
    expect(homeView(plan(), link()).card).toBe('target');
  });
});

/** The target card of a plan, failing the test when another card comes out */
function targetCard(p: PlanView) {
  const view = homeView(p, link(), NOW);
  if (view.card !== 'target') throw new Error(`expected the target card, got ${view.card}`);
  return view;
}

const weeklyTarget = plan().target!;
const NOW = new Date('2026-11-02T20:00:00Z');

describe('homeView target card', () => {
  it('shows the moment and the source', () => {
    const view = targetCard(plan());
    expect(view.when).toBe('di 3 nov 07:30');
    expect(view.source).toBe('Bron: weekschema');
    expect(targetCard(plan({ target: { ...weeklyTarget, source: 'one-off', origin: 'app', adjustmentId: 'a1' } })).source).toBe(
      'Bron: handmatig gekozen'
    );
    expect(targetCard(plan({ target: { ...weeklyTarget, source: 'one-off', origin: 'zonneplan', adjustmentId: 'a1' } })).source).toBe(
      'Bron: Zonneplan-app'
    );
  });

  it.each<[string, Partial<PlanView>, string, string]>([
    ['not read yet', { carConnected: null }, 'unknown', 'Laadpaal nog niet uitgelezen…'],
    ['not connected', { carConnected: false }, 'waiting', 'Wordt ingesteld zodra de auto is aangesloten'],
    ['connected, pending', { carConnected: true, planStatus: 'pending' }, 'pending', 'Wordt ingesteld in Zonneplan…'],
    ['connected, applied', { carConnected: true, planStatus: 'applied' }, 'applied', 'Ingesteld in Zonneplan'],
    ['connected, failed', { carConnected: true, planStatus: 'failed' }, 'failed', 'Instellen mislukt; nieuwe poging volgt (elke 5 min)'],
    ['connected, cleared', { carConnected: true, planStatus: 'cleared' }, 'none', 'Geen actief laadplan in Zonneplan'],
    ['connected, none', { carConnected: true, planStatus: 'none' }, 'none', 'Geen actief laadplan in Zonneplan'],
    ['at 0, removing', { carConnected: true, planStatus: 'pending', charge: { capacityWh: 11500, addedWh: 0, amount: 0, origin: 'app' } }, 'pending', 'Laadplan wordt verwijderd uit Zonneplan…'],
    ['at 0, removed', { carConnected: true, planStatus: 'none', charge: { capacityWh: 11500, addedWh: 0, amount: 0, origin: 'app' } }, 'none', 'Geen laadplan: niets bijladen']
  ])('status when %s', (_name, overrides, kind, text) => {
    expect(targetCard(plan(overrides)).status).toEqual({ kind, text });
  });

  it('says a Zonneplan-app moment is already at Zonneplan while the car is away', () => {
    const p = plan({ target: { ...weeklyTarget, source: 'one-off', origin: 'zonneplan', adjustmentId: 'a1' } });
    expect(targetCard(p).status).toEqual({ kind: 'atZonneplan', text: 'Staat al in Zonneplan (auto niet aangesloten)' });
  });

  it('offers skip for a weekly target and remove for a manual one', () => {
    expect(targetCard(plan()).primary).toEqual({ kind: 'skip', localDateTime: '2026-11-03T07:30' });
    const manual = plan({ target: { ...weeklyTarget, source: 'one-off', origin: 'app', adjustmentId: 'a1' } });
    expect(targetCard(manual).primary).toEqual({ kind: 'remove', adjustmentId: 'a1' });
    const withoutId = plan({ target: { ...weeklyTarget, source: 'one-off', origin: 'app' } });
    expect(targetCard(withoutId).primary).toBeNull();
  });

  it('lists skipped moments before a weekly target, each with its adjustment', () => {
    const p = plan({
      target: { localDateTime: '2026-11-04T07:30', at: '2026-11-04T06:30:00Z', source: 'schedule' },
      occurrences: [
        occurrence('2026-11-03T07:30', { at: '2026-11-03T06:30:00Z', skipped: true, adjustmentId: 's1' }),
        occurrence('2026-11-03T18:00', { at: '2026-11-03T17:00:00Z', skipped: true }),
        occurrence('2026-11-04T07:30', { at: '2026-11-04T06:30:00Z', isTarget: true }),
        occurrence('2026-11-05T07:30', { at: '2026-11-05T06:30:00Z', skipped: true, adjustmentId: 's2' })
      ]
    });
    expect(targetCard(p).skipped).toEqual([{ localDateTime: '2026-11-03T07:30', label: 'di 3 nov 07:30', adjustmentId: 's1' }]);
    const manual = { ...p, target: { ...p.target!, source: 'one-off' as const, adjustmentId: 'a1' } };
    expect(targetCard(manual).skipped).toEqual([]);
  });

  it('shows the slider only during a plug-in session', () => {
    const charge = { capacityWh: 11500, addedWh: 0, amount: 'full' as const, origin: 'default' as const };
    expect(targetCard(plan({ carConnected: true, sessionStartedAt: '2026-11-02T18:00:00Z', charge })).slider).toBe(true);
    expect(targetCard(plan({ carConnected: true, sessionStartedAt: '2026-11-02T18:00:00Z', charge: null })).slider).toBe(false);
    expect(targetCard(plan({ carConnected: false, sessionStartedAt: null, charge: null })).slider).toBe(false);
  });

  it('says why there is no slider when the capacity is unknown (spec 009)', () => {
    expect(targetCard(plan({ carConnected: true, sessionStartedAt: '2026-11-02T18:00:00Z', charge: null })).chargeUnavailable).toBe(true);
    expect(targetCard(plan({ carConnected: false, sessionStartedAt: null, charge: null })).chargeUnavailable).toBe(false);
  });

  it.each<[string, number | 'full', number]>([
    ['the chosen amount', 4000, 4100],
    ['full', 'full', 11500]
  ])('says %s has been added when the plan is gone (FR-020)', (_label, amount, addedWh) => {
    const charge = { capacityWh: 11500, addedWh, amount, origin: 'app' as const };
    expect(targetCard(plan({ carConnected: true, planStatus: 'none', charge })).status).toEqual({ kind: 'none', text: 'Gewenste hoeveelheid is bijgeladen' });
    expect(targetCard(plan({ carConnected: true, planStatus: 'cleared', charge })).status).toEqual({ kind: 'none', text: 'Gewenste hoeveelheid is bijgeladen' });
  });

  it('does not claim the amount was added while there is still room (FR-020)', () => {
    const charge = { capacityWh: 11500, addedWh: 2000, amount: 4000, origin: 'app' as const };
    expect(targetCard(plan({ carConnected: true, planStatus: 'cleared', charge })).status.text).toBe('Geen actief laadplan in Zonneplan');
  });
});
