/**
 * POST /api/register-device
 * Registers a device with its Web Push subscription to receive notifications
 *
 * Unlike the other endpoints, this one cannot use authMiddleware's "household already
 * exists" check — it's the bootstrap endpoint that CREATES the household on first
 * contact, so no row exists yet for a brand-new household. Instead it validates the
 * presented key directly against the single backend-configured HOUSEHOLD_API_KEY
 * (this is a single-household personal deployment; see docs/environment-variables.md).
 */
import { HttpRequest, HttpResponseInit, InvocationContext } from '../http/types';
import { getDependencies } from '../config/dependencies';
import { validateDeviceId, validateSubscription, readJsonBody } from '../middleware/auth';
import { HouseholdService } from '../services/household-service';
import { getSettings } from '../config/settings';
import { handleError } from '../middleware/error-handler';
import { successResponse, errorResponse, ErrorCode } from './response';

export async function registerDevice(req: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
  try {
    const { householdService, deviceTokenService, weeklyScheduleService } = getDependencies();

    const apiKey = req.headers.get('x-api-key');
    const configuredKey = getSettings().householdApiKey;
    if (!apiKey || apiKey !== configuredKey) {
      return { status: 401, jsonBody: errorResponse(ErrorCode.INVALID_API_KEY, 'Missing or invalid X-API-Key header') };
    }
    const apiKeyHash = HouseholdService.hashApiKey(apiKey);

    const deviceIdCheck = await validateDeviceId(req);
    if (!deviceIdCheck.valid || !deviceIdCheck.deviceId) {
      return { status: 400, jsonBody: errorResponse(ErrorCode.MISSING_REQUIRED_FIELD, deviceIdCheck.error || 'Missing deviceId') };
    }

    const subscriptionCheck = await validateSubscription(req);
    if (!subscriptionCheck.valid || !subscriptionCheck.subscription) {
      const code = subscriptionCheck.missing ? ErrorCode.MISSING_REQUIRED_FIELD : ErrorCode.INVALID_REQUEST;
      return { status: 400, jsonBody: errorResponse(code, subscriptionCheck.error || 'Invalid subscription') };
    }

    const body = (await readJsonBody(req)) as {
      deviceName?: string;
      deviceOS?: 'web' | 'android' | 'ios';
    };

    if (!body.deviceName || !body.deviceName.trim()) {
      return { status: 400, jsonBody: errorResponse(ErrorCode.MISSING_REQUIRED_FIELD, 'deviceName is required') };
    }

    const household = await householdService.registerDevice(apiKey, deviceIdCheck.deviceId);
    const deviceToken = await deviceTokenService.registerDeviceToken(
      apiKeyHash,
      deviceIdCheck.deviceId,
      subscriptionCheck.subscription,
      body.deviceName.trim(),
      body.deviceOS || 'web'
    );
    const { moments, autoPlanningEnabled } = await weeklyScheduleService.get(apiKeyHash);

    context.log(`[register-device] device=${deviceToken.deviceId} household=${household.partitionKey.substring(0, 8)}...`);

    return {
      status: 200,
      jsonBody: successResponse({
        deviceId: deviceToken.deviceId,
        registeredAt: deviceToken.registeredAt,
        householdStatus: household.status,
        weeklySchedule: { moments, autoPlanningEnabled }
      })
    };
  } catch (error: any) {
    const { statusCode, body } = handleError(context, error);
    return { status: statusCode, jsonBody: body };
  }
}
