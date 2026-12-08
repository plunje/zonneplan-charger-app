import { describe, expect, it } from 'vitest';
import { occurrenceRow, planSummary } from '../../src/view/plan-view';
import { occurrence, plan } from './fixtures';

const NOW = new Date('2026-11-02T20:00:00Z');

describe('occurrenceRow (data-model.md, OccurrenceRow)', () => {
  it('weekly moment: weekday below, Sla over', () => {
    expect(occurrenceRow(occurrence('2026-11-04T07:30'), NOW)).toEqual({
      kind: 'weekly',
      label: 'wo 4 nov 07:30',
      tags: [],
      subLine: 'Woensdag',
      action: 'skip'
    });
  });

  it('weekly target: "← doel", Sla dit moment over', () => {
    expect(occurrenceRow(occurrence('2026-11-03T07:30', { isTarget: true }), NOW)).toMatchObject({
      kind: 'target',
      tags: ['← doel'],
      action: 'skipTarget'
    });
  });

  it('skipped: Eenmalig overgeslagen, Ongedaan maken; skipped wins over overridden', () => {
    const row = { kind: 'skipped', subLine: 'Eenmalig overgeslagen', action: 'undo' };
    expect(occurrenceRow(occurrence('2026-11-03T07:30', { skipped: true, adjustmentId: 's1' }), NOW)).toMatchObject(row);
    expect(occurrenceRow(occurrence('2026-11-03T07:30', { skipped: true, overridden: true, adjustmentId: 's1' }), NOW)).toMatchObject(row);
  });

  it('overridden by the manual moment: no action', () => {
    expect(occurrenceRow(occurrence('2026-11-03T07:30', { overridden: true }), NOW)).toMatchObject({
      kind: 'overridden',
      subLine: 'vervalt (handmatig moment)',
      action: null
    });
  });

  it('manual moment: tagged by origin, "← doel" when it is the target, Verwijder', () => {
    expect(occurrenceRow(occurrence('2026-11-05T18:00', { source: 'one-off', origin: 'app', adjustmentId: 'a1', isTarget: true }), NOW)).toEqual({
      kind: 'manual',
      label: 'do 5 nov 18:00',
      tags: ['← doel', '(handmatig)'],
      subLine: 'Donderdag',
      action: 'remove'
    });
    expect(occurrenceRow(occurrence('2026-11-05T18:00', { source: 'one-off', origin: 'zonneplan', adjustmentId: 'a1' }), NOW).tags).toEqual([
      '(Zonneplan-app)'
    ]);
  });
});

describe('planSummary (data-model.md, PlanSummary)', () => {
  it('says what Zonneplan does while the car is connected and the plan is set', () => {
    const p = plan({ carConnected: true, appliedTarget: '2026-11-03T07:30', charge: { capacityWh: 11500, addedWh: 0, amount: 6000, origin: 'app' }, planStatus: 'applied' });
    expect(planSummary(p, NOW).sentence).toBe('Auto laadt 6 kWh bij vóór di 3 nov 07:30');
  });

  it('says what happens at plug-in otherwise, always tot vol, with the source', () => {
    expect(planSummary(plan(), NOW).sentence).toBe('Bij aansluiten: tot vol bijladen vóór di 3 nov 07:30 (het weekschema)');
    const manual = plan({ target: { ...plan().target!, source: 'one-off', origin: 'app', adjustmentId: 'a1' } });
    expect(planSummary(manual, NOW).sentence).toBe('Bij aansluiten: tot vol bijladen vóór di 3 nov 07:30 (handmatige keuze)');
    const adopted = plan({ target: { ...plan().target!, source: 'one-off', origin: 'zonneplan', adjustmentId: 'a1' } });
    expect(planSummary(adopted, NOW).sentence).toBe('Bij aansluiten: tot vol bijladen vóór di 3 nov 07:30 (de Zonneplan-app)');
  });

  it('says 0 means no plan in this session', () => {
    expect(planSummary(plan({ carConnected: true, charge: { capacityWh: 11500, addedWh: 0, amount: 0, origin: 'app' }, planStatus: 'none' }), NOW).sentence).toBe(
      'Geen laadplan: niets bijladen voor deze laadsessie. Zonneplan beslist zelf.'
    );
  });

  it('says when there is no moment', () => {
    expect(planSummary(plan({ target: null }), NOW).sentence).toBe('Geen moment in de komende 7 dagen; Zonneplan beslist zelf.');
  });

  it('names the car and the last check', () => {
    expect(planSummary(plan({ carConnected: true }), NOW).carLine).toBe('Auto aangesloten');
    expect(planSummary(plan({ carConnected: false }), NOW).carLine).toBe('Auto niet aangesloten');
    expect(planSummary(plan({ carConnected: null }), NOW).carLine).toBe('Laadpaal nog niet uitgelezen');
    expect(planSummary(plan({ lastCheckedAt: '2026-11-02T20:05:00Z' }), NOW).checkedAt).toBe('21:05');
    expect(planSummary(plan({ lastCheckedAt: null }), NOW).checkedAt).toBeNull();
  });

  it('warns for a failed plan and a change in the Zonneplan app, not for a plan Zonneplan cleared', () => {
    expect(planSummary(plan(), NOW).warnings).toEqual([]);
    expect(planSummary(plan({ planStatus: 'failed' }), NOW).warnings.map((w) => w.kind)).toEqual(['failed']);
    expect(planSummary(plan({ carConnected: true, planStatus: 'cleared' }), NOW).warnings).toEqual([]);
    expect(planSummary(plan({ carConnected: false, planStatus: 'cleared' }), NOW).warnings).toEqual([]);
    const changed = planSummary(plan({ changedInZonneplanApp: true, zonneplanPlanEnd: '2026-11-04T08:00' }), NOW).warnings;
    expect(changed).toEqual([
      { kind: 'changedInApp', text: 'In de Zonneplan-app is het plan aangepast naar wo 4 nov 08:00. De app respecteert dit en overschrijft het niet.' }
    ]);
  });
});
