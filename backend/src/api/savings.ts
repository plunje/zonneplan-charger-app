/**
 * GET /api/savings and POST /api/savings/reset
 * What the last charge session saved and the household's running total, and resetting that total (spec 008).
 */
import { HttpRequest, HttpResponseInit, InvocationContext } from '../http/types';
import { getDependencies } from '../config/dependencies';
import { authMiddleware, readJsonBody } from '../middleware/auth';
import { handleError } from '../middleware/error-handler';
import { successResponse, errorResponse, ErrorCode } from './response';

/** The last session and the total; creates the total with today as start date on first use */
export async function getSavings(req: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
  try {
    const { householdService, savingsService } = getDependencies();
    const auth = await authMiddleware(context, req, householdService);
    if (!auth.valid || !auth.apiKeyHash) {
      return { status: 401, jsonBody: errorResponse(ErrorCode.INVALID_API_KEY, auth.error || 'Invalid API key') };
    }
    return { status: 200, jsonBody: successResponse(await savingsService.view(auth.apiKeyHash)) };
  } catch (error: any) {
    const { statusCode, body } = handleError(context, error);
    return { status: statusCode, jsonBody: body };
  }
}

/** "Totaal teller resetten": the total starts again at zero from today, for the whole household (FR-022) */
export async function postSavingsReset(req: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
  try {
    const { householdService, deviceTokenService, savingsService } = getDependencies();
    const auth = await authMiddleware(context, req, householdService);
    if (!auth.valid || !auth.apiKeyHash) {
      return { status: 401, jsonBody: errorResponse(ErrorCode.INVALID_API_KEY, auth.error || 'Invalid API key') };
    }

    const body = (await readJsonBody(req)) as { deviceId?: unknown };
    if (typeof body.deviceId !== 'string' || !body.deviceId) {
      return { status: 400, jsonBody: errorResponse(ErrorCode.MISSING_REQUIRED_FIELD, 'deviceId is required') };
    }
    const device = await deviceTokenService.getDeviceToken(auth.apiKeyHash, body.deviceId);
    return { status: 200, jsonBody: successResponse(await savingsService.reset(auth.apiKeyHash, device?.deviceName ?? body.deviceId)) };
  } catch (error: any) {
    const { statusCode, body } = handleError(context, error);
    return { status: statusCode, jsonBody: body };
  }
}
