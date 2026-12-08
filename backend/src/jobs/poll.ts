import { InvocationContext } from '../http/types';
import { getDependencies } from '../config/dependencies';
import { getSettings } from '../config/settings';
import { HouseholdService } from '../services/household-service';
import { ZonneplanError, selectVehicle } from '../clients/zonneplan-client';
import { logResponse, startTimer } from '../middleware/logger';

/**
 * One poll: read the household's charger at Zonneplan and hand the observation to the charge planner,
 * which sets the plan on plug-in (spec 002, US3), then to the savings meter (spec 008). Skips quietly while no Zonneplan account is linked.
 * Run every 5 minutes by server/scheduler.ts; unexpected errors are logged and rethrown so the
 * health check can report the failed poll.
 */
export async function pollOnce(context: InvocationContext): Promise<void> {
  const timer = startTimer();

  try {
    const { householdService, zonneplanLinkService, zonneplanClient, chargePlanService, savingsService } = getDependencies();
    const apiKeyHash = HouseholdService.hashApiKey(getSettings().householdApiKey);

    if (!(await householdService.getHousehold(apiKeyHash))) {
      context.log('[POLL] No household registered yet; skipping poll cycle');
      logResponse(context, 'TIMER', '/polling-trigger', 200, timer());
      return;
    }

    const link = await zonneplanLinkService.getLink(apiKeyHash);
    if (!link || link.status !== 'linked' || !link.connectionUuid || !link.chargePointUuid) {
      context.log(`[POLL] Zonneplan ${link ? `link ${link.status}, charger chosen=${!!link.chargePointUuid}` : 'not linked'}; skipping`);
      logResponse(context, 'TIMER', '/polling-trigger', 200, timer());
      return;
    }
    const chargePoint = { connectionUuid: link.connectionUuid, chargePointUuid: link.chargePointUuid };

    let observation;
    try {
      observation = await zonneplanLinkService.withAccessToken(apiKeyHash, (token) => zonneplanClient.getChargePoint(token, chargePoint));
    } catch (error) {
      if (error instanceof ZonneplanError && error.code === 'RATE_LIMITED') {
        context.warn(`[POLL] Zonneplan rate limit, retry after ${error.retryAfterSeconds ?? '?'}s; skipping`);
        logResponse(context, 'TIMER', '/polling-trigger', 200, timer());
        return;
      }
      if (error instanceof ZonneplanError && error.code === 'AUTH_EXPIRED') {
        await zonneplanLinkService.markExpired(apiKeyHash);
        context.warn('[POLL] Zonneplan login no longer valid; link marked expired');
        logResponse(context, 'TIMER', '/polling-trigger', 200, timer());
        return;
      }
      throw error;
    }

    const session = await chargePlanService.replan(apiKeyHash, {
      type: 'observed',
      carState: observation.carState,
      rawState: observation.rawState,
      activePlanEnd: observation.activePlanEnd,
      activePlanPercentage: observation.activePlanPercentage,
      pluggedInAt: observation.pluggedInAt,
      energyDeliveredWh: observation.energyDeliveredWh,
      capacityWh: selectVehicle(observation.vehicles, link.vehicleUuid)?.batteryCapacityWh ?? null
    });
    context.log(`[POLL] state=${observation.rawState} pluggedInAt=${observation.pluggedInAt ?? '-'} class=${observation.carState} connected=${session.connected} plan=${session.planStatus}`);

    // Savings follow the session just saved (spec 008); observe() logs its own errors and never throws
    await savingsService.observe(apiKeyHash, observation, session, { connectionUuid: link.connectionUuid, vehicleUuid: link.vehicleUuid });

    logResponse(context, 'TIMER', '/polling-trigger', 200, timer());
  } catch (error: any) {
    context.error(`[POLL] Error: ${error.message}`);
    logResponse(context, 'TIMER', '/polling-trigger', 500, timer(), error.message);
    throw error;
  }
}
