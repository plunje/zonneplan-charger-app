import type { PlanOccurrence, PlanView } from '../services/api-client';
import { dayName, formatClockTime, formatLocalDateTime } from '../format';
import { kwhLabel } from './charge-view';

/** One row of "Komende momenten" (spec 007 data-model.md, OccurrenceRow) */
export interface OccurrenceRowView {
  kind: 'skipped' | 'overridden' | 'manual' | 'target' | 'weekly';
  label: string;
  tags: string[];
  subLine: string;
  action: 'skip' | 'skipTarget' | 'undo' | 'remove' | null;
}

/** Style, labels and the one action of a plan-page row, first match wins */
export function occurrenceRow(o: PlanOccurrence, now: Date = new Date()): OccurrenceRowView {
  const label = formatLocalDateTime(o.localDateTime, now);
  const weekday = dayName(o.localDateTime);
  if (o.skipped) return { kind: 'skipped', label, tags: [], subLine: 'Eenmalig overgeslagen', action: 'undo' };
  if (o.overridden) return { kind: 'overridden', label, tags: [], subLine: 'vervalt (handmatig moment)', action: null };
  if (o.source === 'one-off') {
    const origin = o.origin === 'zonneplan' ? '(Zonneplan-app)' : '(handmatig)';
    return { kind: 'manual', label, tags: o.isTarget ? ['← doel', origin] : [origin], subLine: weekday, action: 'remove' };
  }
  if (o.isTarget) return { kind: 'target', label, tags: ['← doel'], subLine: weekday, action: 'skipTarget' };
  return { kind: 'weekly', label, tags: [], subLine: weekday, action: 'skip' };
}

export interface PlanSummaryView {
  sentence: string;
  carLine: string;
  checkedAt: string | null;
  warnings: { kind: 'failed' | 'changedInApp'; text: string }[];
}

/** Where the target comes from, as said in the summary sentence */
function sourcePhrase(target: NonNullable<PlanView['target']>): string {
  if (target.source === 'schedule') return 'het weekschema';
  return target.origin === 'zonneplan' ? 'de Zonneplan-app' : 'handmatige keuze';
}

/**
 * The "Huidig laadplan" card (spec 007 data-model.md, PlanSummary). Without a connected car the sentence says
 * "tot vol", because every new plug-in session starts there (spec 009 FR-003).
 */
export function planSummary(plan: PlanView, now: Date = new Date()): PlanSummaryView {
  const active = plan.carConnected && plan.appliedTarget;
  const amount = plan.charge?.amount ?? 'full';
  const sentence = active
    ? `Auto laadt ${amount === 'full' ? 'tot vol' : `${kwhLabel(amount)} bij`} vóór ${formatLocalDateTime(plan.appliedTarget!, now)}`
    : plan.carConnected && amount === 0
      ? 'Geen laadplan: niets bijladen voor deze laadsessie. Zonneplan beslist zelf.'
      : plan.target
      ? `Bij aansluiten: tot vol bijladen vóór ${formatLocalDateTime(plan.target.localDateTime, now)} (${sourcePhrase(plan.target)})`
      : 'Geen moment in de komende 7 dagen; Zonneplan beslist zelf.';

  const warnings: PlanSummaryView['warnings'] = [];
  if (plan.planStatus === 'failed') {
    warnings.push({ kind: 'failed', text: 'We proberen het elke 5 minuten opnieuw zolang de auto is aangesloten.' });
  }
  if (plan.changedInZonneplanApp && plan.zonneplanPlanEnd) {
    warnings.push({
      kind: 'changedInApp',
      text: `In de Zonneplan-app is het plan aangepast naar ${formatLocalDateTime(plan.zonneplanPlanEnd, now)}. De app respecteert dit en overschrijft het niet.`
    });
  }

  return {
    sentence,
    carLine: plan.carConnected === null ? 'Laadpaal nog niet uitgelezen' : plan.carConnected ? 'Auto aangesloten' : 'Auto niet aangesloten',
    checkedAt: plan.lastCheckedAt ? formatClockTime(plan.lastCheckedAt) : null,
    warnings
  };
}
