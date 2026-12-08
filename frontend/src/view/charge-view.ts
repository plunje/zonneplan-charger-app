import type { ChargeAmount, ChargeView } from '../services/api-client';

/** The bar and the slider of "Bijladen" in kWh, without any React in it (spec 009 data-model.md) */

const kwhNumber = new Intl.NumberFormat('nl-NL', { maximumFractionDigits: 1 });
/** The slider moves in tenths of a kWh: finer than this means nothing on a charge of several kWh */
const SLIDER_STEP_WH = 100;

/** Wh → "6 kWh" or "7,3 kWh": whole amounts without a decimal, as the stops are round (non-breaking space) */
export function kwhLabel(wh: number): string {
  return `${kwhNumber.format(wh / 1000)}\u00a0kWh`;
}

/** Where a chosen amount lies on the scale, in Wh */
export function amountWh(amount: ChargeAmount, capacityWh: number): number {
  return amount === 'full' ? capacityWh : amount;
}

/** A raw slider position as an amount: tenths of a kWh, never below what was added, and the top of the scale is full (FR-002, FR-009) */
export function snapAmount(wh: number, charge: Pick<ChargeView, 'capacityWh' | 'addedWh'>): ChargeAmount {
  const rounded = Math.round(wh / SLIDER_STEP_WH) * SLIDER_STEP_WH;
  if (rounded >= charge.capacityWh) return 'full';
  return Math.max(rounded, charge.addedWh);
}

/** Where the fill for what was added ends and where the zone up to the slider ends, as fractions of the scale */
export function barPositions(charge: Pick<ChargeView, 'capacityWh' | 'addedWh'>, sliderWh: number): { added: number; target: number } {
  return { added: Math.min(1, charge.addedWh / charge.capacityWh), target: sliderWh / charge.capacityWh };
}

/** "6 kWh" or "Vol (11,5 kWh)" */
export function amountLabel(amount: ChargeAmount, capacityWh: number): string {
  return amount === 'full' ? `Vol (${kwhLabel(capacityWh)})` : kwhLabel(amount);
}
