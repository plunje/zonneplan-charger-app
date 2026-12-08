import type { PlanView, ZonneplanLinkView } from '../services/api-client';
import { formatLocalDateTime } from '../format';
import { amountWh } from './charge-view';

/** What the header says about the link and the car (spec 007 data-model.md, HeaderCarStatus) */
export interface HeaderCarStatus {
  dot: 'none' | 'grey' | 'green' | 'red';
  text: string | null;
  pulse: boolean;
}

/** Header status line from the shared plan and link; nothing until both are loaded */
export function headerCarStatus(plan: PlanView | null, link: ZonneplanLinkView | null): HeaderCarStatus {
  if (!plan || !link) return { dot: 'none', text: null, pulse: false };
  if (link.status === 'not_linked') return { dot: 'grey', text: 'Niet gekoppeld', pulse: false };
  if (link.status === 'expired') return { dot: 'red', text: 'Koppeling verlopen', pulse: false };
  if (plan.carConnected === null) return { dot: 'grey', text: 'Laadpaal niet uitgelezen', pulse: false };
  if (plan.carConnected) return { dot: 'green', text: 'Auto aangesloten', pulse: true };
  return { dot: 'grey', text: 'Geen auto aangesloten', pulse: false };
}

export type StatusKind = 'unknown' | 'atZonneplan' | 'waiting' | 'pending' | 'applied' | 'failed' | 'none';

/** The target card's content; actions refer to the moment that was shown (spec 003 FR-015) */
export interface TargetCard {
  card: 'target';
  when: string;
  source: string;
  status: { kind: StatusKind; text: string };
  primary: { kind: 'skip'; localDateTime: string } | { kind: 'remove'; adjustmentId: string } | null;
  skipped: { localDateTime: string; label: string; adjustmentId: string }[];
  slider: boolean;
  /** Plugged in, but Zonneplan does not know the battery: no amount can be chosen (spec 009) */
  chargeUnavailable: boolean;
}

export type HomeView =
  | { card: 'loading' }
  | { card: 'notLinked' }
  | { card: 'expired' }
  | { card: 'noChargePoint' }
  | { card: 'planningOff' }
  | { card: 'noTarget' }
  | TargetCard;

/** Where the target comes from (spec 003 FR-001) */
function sourceLabel(target: NonNullable<PlanView['target']>): string {
  if (target.source === 'schedule') return 'Bron: weekschema';
  return target.origin === 'zonneplan' ? 'Bron: Zonneplan-app' : 'Bron: handmatig gekozen';
}

/** Whether the target is already at Zonneplan or follows at plug-in (spec 003 FR-002, FR-022) */
function targetStatus(plan: PlanView): TargetCard['status'] {
  if (plan.carConnected === null) return { kind: 'unknown', text: 'Laadpaal nog niet uitgelezen…' };
  if (!plan.carConnected) {
    return plan.target?.origin === 'zonneplan'
      ? { kind: 'atZonneplan', text: 'Staat al in Zonneplan (auto niet aangesloten)' }
      : { kind: 'waiting', text: 'Wordt ingesteld zodra de auto is aangesloten' };
  }
  // 0 on the slider: no plan in this session, on purpose
  if (plan.charge?.amount === 0 && plan.planStatus === 'pending') return { kind: 'pending', text: 'Laadplan wordt verwijderd uit Zonneplan…' };
  if (plan.charge?.amount === 0 && plan.planStatus === 'none') return { kind: 'none', text: 'Geen laadplan: niets bijladen' };
  switch (plan.planStatus) {
    case 'pending':
      return { kind: 'pending', text: 'Wordt ingesteld in Zonneplan…' };
    case 'applied':
      return { kind: 'applied', text: 'Ingesteld in Zonneplan' };
    case 'failed':
      return { kind: 'failed', text: 'Instellen mislukt; nieuwe poging volgt (elke 5 min)' };
    default:
      // Plugged in without a plan is normal here: finished, or removed at Zonneplan; never a warning (spec 009 FR-020)
      return { kind: 'none', text: amountReached(plan) ? 'Gewenste hoeveelheid is bijgeladen' : 'Geen actief laadplan in Zonneplan' };
  }
}

/** Has the session added what was asked for? */
function amountReached(plan: PlanView): boolean {
  const charge = plan.charge;
  return !!charge && charge.amount !== 0 && charge.addedWh >= amountWh(charge.amount, charge.capacityWh);
}

/** Which home card to show and what it holds, first match wins (spec 007 data-model.md, HomeView) */
export function homeView(plan: PlanView | null, link: ZonneplanLinkView | null, now: Date = new Date()): HomeView {
  if (!plan || !link) return { card: 'loading' };
  if (link.status === 'not_linked') return { card: 'notLinked' };
  if (link.status === 'expired') return { card: 'expired' };
  if (!link.selectedChargePointUuid) return { card: 'noChargePoint' };
  if (!plan.autoPlanningEnabled) return { card: 'planningOff' };
  const target = plan.target;
  if (!target) return { card: 'noTarget' };

  const weekly = target.source === 'schedule';
  // `at` is ISO UTC, so string order is time order
  const skipped = weekly
    ? plan.occurrences
        .filter((o) => o.skipped && o.adjustmentId && o.at < target.at)
        .map((o) => ({ localDateTime: o.localDateTime, label: formatLocalDateTime(o.localDateTime, now), adjustmentId: o.adjustmentId! }))
    : [];

  return {
    card: 'target',
    when: formatLocalDateTime(target.localDateTime, now),
    source: sourceLabel(target),
    status: targetStatus(plan),
    primary: weekly
      ? { kind: 'skip', localDateTime: target.localDateTime }
      : target.adjustmentId
        ? { kind: 'remove', adjustmentId: target.adjustmentId }
        : null,
    skipped,
    slider: plan.carConnected === true && plan.charge !== null,
    chargeUnavailable: plan.carConnected === true && plan.charge === null && plan.sessionStartedAt !== null
  };
}
