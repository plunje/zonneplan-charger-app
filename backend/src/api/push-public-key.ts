/**
 * GET /api/push/public-key
 * The instance's VAPID public key, which a device needs to subscribe to Web Push (spec 004 US3).
 * Fetched at runtime so the image needs no build-time push configuration.
 *
 * Like register-device, it checks the configured HOUSEHOLD_API_KEY instead of an existing household:
 * the first device needs this key to subscribe before register-device can create the household.
 */
import { HttpRequest, HttpResponseInit, InvocationContext } from '../http/types';
import { getSettings } from '../config/settings';
import { getVapidPublicKey } from '../config/vapid';
import { handleError } from '../middleware/error-handler';
import { successResponse, errorResponse, ErrorCode } from './response';

export async function getPushPublicKey(req: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
  try {
    const apiKey = req.headers.get('x-api-key');
    if (!apiKey || apiKey !== getSettings().householdApiKey) {
      return { status: 401, jsonBody: errorResponse(ErrorCode.INVALID_API_KEY, 'Missing or invalid X-API-Key header') };
    }
    return { status: 200, jsonBody: successResponse({ publicKey: getVapidPublicKey() }) };
  } catch (error: any) {
    const { statusCode, body } = handleError(context, error);
    return { status: statusCode, jsonBody: body };
  }
}
