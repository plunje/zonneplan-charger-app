/**
 * DELETE /api/device/{deviceId}
 * Unregisters a device from receiving notifications
 */
import { HttpRequest, HttpResponseInit, InvocationContext } from '../http/types';
import { getDependencies } from '../config/dependencies';
import { authMiddleware } from '../middleware/auth';
import { handleError } from '../middleware/error-handler';
import { successResponse, errorResponse, ErrorCode } from './response';

export async function deleteDevice(req: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
  try {
    const { householdService, deviceTokenService } = getDependencies();

    const auth = await authMiddleware(context, req, householdService);
    if (!auth.valid || !auth.apiKeyHash) {
      return { status: 401, jsonBody: errorResponse(ErrorCode.INVALID_API_KEY, auth.error || 'Invalid API key') };
    }

    const deviceId = req.params.deviceId;
    if (!deviceId) {
      return { status: 400, jsonBody: errorResponse(ErrorCode.MISSING_REQUIRED_FIELD, 'deviceId path parameter is required') };
    }

    await deviceTokenService.deleteDevice(auth.apiKeyHash, deviceId);

    context.log(`[delete-device] device=${deviceId} household=${auth.apiKeyHash.substring(0, 8)}...`);

    return {
      status: 200,
      jsonBody: successResponse({ deviceId, deletedAt: new Date().toISOString() })
    };
  } catch (error: any) {
    const { statusCode, body } = handleError(context, error);
    return { status: statusCode, jsonBody: body };
  }
}
