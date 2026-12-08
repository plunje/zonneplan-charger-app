import { InvocationContext } from '../http/types';
import { getDependencies } from '../config/dependencies';

/**
 * After an in-app change (schedule, link, adjustment) re-plan synchronously, so a connected car's
 * Zonneplan plan follows within the request (research §9, FR-015). A failure here never fails the
 * saved change: the session is marked failed and the next poll retries.
 */
export async function replanAfterChange(apiKeyHash: string, deviceId: string | undefined, context: InvocationContext): Promise<void> {
  const { chargePlanService, deviceTokenService } = getDependencies();
  try {
    const device = deviceId ? await deviceTokenService.getDeviceToken(apiKeyHash, deviceId) : null;
    await chargePlanService.replan(apiKeyHash, { type: 'householdChanged', byDeviceId: deviceId, byDeviceName: device?.deviceName });
  } catch (error: any) {
    context.warn(`[PLAN] replan after change failed: ${error?.message ?? error}`);
  }
}
