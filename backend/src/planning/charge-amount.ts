/**
 * What a plug-in session adds, in Wh (spec 009), and what to ask of Zonneplan for it. Zonneplan counts a plan from the
 * moment it is sent, so a plan only ever asks for what is still missing (research §1, §2). Pure helpers, shared by the
 * reducer, adoption and the service.
 */

/** An amount in Wh, 0 for no plan in this session, or 'full' (up to the battery capacity) */
export type ChargeAmount = number | 'full';

/** What to send to Zonneplan: a plan for the remainder, or nothing because the chosen amount has been reached */
export type PlanRequest = { kind: 'send'; percentage: number; sentWh: number | null } | { kind: 'nothingLeft' };

/**
 * A choice from the slider as the session's amount; null when it is not on the scale. Below what was added it counts
 * as what was added: nothing more is charged, also from a screen that is a poll behind (FR-009, FR-010, research §16).
 */
export function chosenAmount(amount: ChargeAmount, addedWh: number, capacityWh: number): ChargeAmount | null {
  if (amount === 'full') return 'full';
  const wh = Math.round(amount);
  if (!Number.isFinite(wh) || wh < 0 || wh > capacityWh) return null;
  return wh === capacityWh ? 'full' : Math.max(wh, addedWh);
}

/** The Wh a chosen amount stands for */
export function amountToWh(amount: ChargeAmount, capacityWh: number): number {
  return amount === 'full' ? capacityWh : amount;
}

/** The energy of a plan Zonneplan reports as a share of the battery */
export function percentageToWh(percentage: number, capacityWh: number): number {
  return (percentage / 100) * capacityWh;
}

/**
 * What to ask of Zonneplan: the remainder as a share of the battery, rounded up to the tenth of a percent Zonneplan takes.
 * Below 1% (the smallest amount seen to work, research §1) nothing is left. Without a capacity only 100% is possible.
 */
export function planRequest(amount: ChargeAmount, addedWh: number, capacityWh: number | null): PlanRequest {
  if (capacityWh === null) return { kind: 'send', percentage: 100, sentWh: null };
  const remainingWh = amountToWh(amount, capacityWh) - addedWh;
  if (remainingWh * 100 < capacityWh) return { kind: 'nothingLeft' };
  // toFixed takes off floating-point dust, so an exact 1% does not round up to 1.1%
  const tenths = Math.ceil(Number(((remainingWh / capacityWh) * 1000).toFixed(6)));
  return { kind: 'send', percentage: Math.min(100, tenths / 10), sentWh: remainingWh };
}

/** A plan from the Zonneplan app as a chosen amount: on top of what was added; at or within 1% below the capacity it is full */
export function adoptedAmount(planWh: number, addedWh: number, capacityWh: number): ChargeAmount {
  const totalWh = addedWh + planWh;
  return (capacityWh - totalWh) * 100 <= capacityWh ? 'full' : Math.round(totalWh);
}
