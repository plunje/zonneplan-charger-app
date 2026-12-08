import type { PlanOccurrence, PlanView, ZonneplanLinkView } from '../../src/services/api-client';

/** A linked household with a chosen charge point; override what a test needs */
export function link(overrides: Partial<ZonneplanLinkView> = {}): ZonneplanLinkView {
  return {
    status: 'linked',
    email: 'naam@voorbeeld.nl',
    chargePoints: [{ chargePointUuid: 'cp-1', label: 'Oprit' }],
    selectedChargePointUuid: 'cp-1',
    vehicles: [],
    selectedVehicleUuid: null,
    carConnected: false,
    lastCheckedAt: '2026-11-02T20:05:00Z',
    ...overrides
  };
}

/** A weekly occurrence on the given wall clock */
export function occurrence(localDateTime: string, overrides: Partial<PlanOccurrence> = {}): PlanOccurrence {
  return {
    localDateTime,
    at: `${localDateTime}:00Z`,
    source: 'schedule',
    skipped: false,
    isTarget: false,
    ...overrides
  };
}

/** A plan with a weekly target on Tuesday 3 Nov 07:30, car not connected */
export function plan(overrides: Partial<PlanView> = {}): PlanView {
  return {
    target: { localDateTime: '2026-11-03T07:30', at: '2026-11-03T06:30:00Z', source: 'schedule' },
    appliedTarget: null,
    charge: null,
    sessionStartedAt: null,
    carConnected: false,
    planStatus: 'none',
    zonneplanPlanEnd: null,
    changedInZonneplanApp: false,
    autoPlanningEnabled: true,
    linkStatus: 'linked',
    occurrences: [occurrence('2026-11-03T07:30', { at: '2026-11-03T06:30:00Z', isTarget: true })],
    lastCheckedAt: '2026-11-02T20:05:00Z',
    ...overrides
  };
}
