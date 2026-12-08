import type { SavingsView } from '../services/api-client';
import { formatEuro, formatEuroPerKwh, formatKwh, formatLongDate, formatShortDay, formatTimeRange } from '../format';

/** Which look the "Vorig laadmoment" block gets: green only for a real saving (FR-016) */
export type SavingsTone = 'saved' | 'extra' | 'unknown' | 'empty';

export interface PreviousSessionView {
  tone: SavingsTone;
  /** "€ 84,60" */
  totalText: string;
  /** "sinds 1 okt 2026" */
  sinceText: string;
  headline: string;
  /** "-40%" for a saving, "+12%" for extra cost; null when there is no percentage */
  badge: string | null;
  sentence: string;
  details: {
    period: string;
    energy: string;
    actual: string;
    actualAvg: string | null;
    direct: string;
    directAvg: string | null;
  } | null;
}

const UNKNOWN = 'onbekend';

/**
 * Texts of the "Vorig laadmoment" block and its header total (spec 008 FR-013–FR-019, data-model.md). Only what
 * was measured or calculated is said; the design's phrases about off-peak hours are left out (FR-018).
 */
export function previousSessionView(view: SavingsView): PreviousSessionView {
  const totalText = formatEuro(view.total.savedCents);
  const sinceText = `sinds ${formatLongDate(view.total.since)}`;
  const last = view.lastSession;

  if (!last) {
    return {
      tone: 'empty',
      totalText,
      sinceText,
      headline: 'Nog geen laadbeurt gemeten',
      badge: null,
      sentence: 'Na de eerste laadbeurt zie je hier wat die heeft bespaard ten opzichte van direct laden.',
      details: null
    };
  }

  const saved = last.savedCents;
  const pct = last.savedPercentage;
  const tone: SavingsTone = saved === null ? 'unknown' : saved < 0 ? 'extra' : 'saved';
  const headline =
    saved === null ? 'Besparing onbekend' : saved < 0 ? `${formatEuro(-saved)} duurder dan direct laden` : `${formatEuro(saved)} bespaard`;
  const badge = pct === null || pct === 0 ? null : pct > 0 ? `-${pct}%` : `+${-pct}%`;

  const day = formatShortDay(last.chargingStart);
  const energy = formatKwh(last.energyWh);
  const actual = last.actualCents === null ? null : formatEuro(last.actualCents);
  const direct = last.directCents === null ? null : formatEuro(last.directCents);
  const sentence =
    actual === null
      ? `Laatste beurt (${day}): ${energy} geladen.`
      : direct === null
        ? `Laatste beurt (${day}): ${energy} voor ${actual}.`
        : `Laatste beurt (${day}): ${energy} voor ${actual} i.p.v. ${direct} bij direct laden.`;

  return {
    tone,
    totalText,
    sinceText,
    headline,
    badge,
    sentence,
    details: {
      period: `${day} · ${formatTimeRange(last.chargingStart, last.chargingEnd)}`,
      energy,
      actual: actual ?? UNKNOWN,
      actualAvg: last.actualAvgCentsPerKwh === null ? null : formatEuroPerKwh(last.actualAvgCentsPerKwh),
      direct: direct ?? UNKNOWN,
      directAvg: last.directAvgCentsPerKwh === null ? null : formatEuroPerKwh(last.directAvgCentsPerKwh)
    }
  };
}
