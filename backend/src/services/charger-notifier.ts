import { DeviceTokenService } from './device-token-service';
import { PushSender, PlanNotificationEvent } from '../clients/push-sender';
import { Target } from '../planning/planner';
import { ChargeAmount } from '../planning/charge-amount';
import { NotifyContext } from './charge-plan-service';

export interface NotifyResult {
  deviceCount: number;
  successCount: number;
  failureCount: number;
}

/** What to tell the household; byDeviceId is the device that caused it (it already knows) */
export interface PlanNotification {
  kind: PlanNotificationEvent;
  target?: Target | null;
  /** The amount chosen, for the text (spec 009 FR-021) */
  amount?: ChargeAmount;
  byDeviceId?: string;
  byDeviceName?: string;
}

/**
 * Push a charge-plan outcome or "link expired" to every active household device (spec 002 US4).
 * The device that made an in-app change is skipped (US4 scenario 5). Devices whose subscription
 * the push service no longer knows are removed (spec 004 FR-019).
 */
export async function notifyHouseholdOfPlanEvent(
  apiKeyHash: string,
  notification: PlanNotification,
  context: NotifyContext | null,
  deps: { deviceTokenService: DeviceTokenService; pushSender: PushSender }
): Promise<NotifyResult> {
  const devices = await deps.deviceTokenService.getPushTargetsForHousehold(apiKeyHash, notification.byDeviceId);
  if (devices.length === 0) {
    return { deviceCount: 0, successCount: 0, failureCount: 0 };
  }

  const payload = PushSender.createPlanPayload(apiKeyHash, notification.kind, {
    targetLocalDateTime: notification.target?.localDateTime,
    targetSource: notification.target?.source,
    changedByName: notification.byDeviceName,
    amount: notification.amount,
    autoPlanningEnabled: context?.autoPlanningEnabled
  });
  const result = await deps.pushSender.sendToMultipleDevices(devices, payload);
  for (const deviceId of result.gone) {
    await deps.deviceTokenService.deleteDevice(apiKeyHash, deviceId);
  }
  return { deviceCount: devices.length, successCount: result.successCount, failureCount: result.failureCount };
}
