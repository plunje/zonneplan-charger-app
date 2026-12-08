/**
 * POST /api/zonneplan/login/start and /api/zonneplan/login/complete
 * One-time email-OTP login to the household's Zonneplan account (spec 002, US1)
 */
import { HttpRequest, HttpResponseInit, InvocationContext } from '../http/types';
import { getDependencies } from '../config/dependencies';
import { authMiddleware, readJsonBody } from '../middleware/auth';
import { handleError } from '../middleware/error-handler';
import { successResponse, errorResponse, ErrorCode } from './response';
import { zonneplanErrorResponse } from './zonneplan-errors';
import { ZonneplanLinkService } from '../services/zonneplan-link-service';
import { replanAfterChange } from './replan-after-change';

/** Ask Zonneplan to email a one-time code */
export async function zonneplanLoginStart(req: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
  try {
    const { householdService, zonneplanLinkService } = getDependencies();
    const auth = await authMiddleware(context, req, householdService);
    if (!auth.valid || !auth.apiKeyHash) {
      return { status: 401, jsonBody: errorResponse(ErrorCode.INVALID_API_KEY, auth.error || 'Invalid API key') };
    }

    const body = (await readJsonBody(req)) as { email?: unknown };
    const email = typeof body.email === 'string' ? body.email.trim() : '';
    if (!email.includes('@')) {
      return { status: 400, jsonBody: errorResponse(ErrorCode.INVALID_REQUEST, 'email is required') };
    }

    try {
      const result = await zonneplanLinkService.startLogin(auth.apiKeyHash, email);
      context.log('[ZONNEPLAN] login started');
      return { status: 200, jsonBody: successResponse(result) };
    } catch (error) {
      const mapped = zonneplanErrorResponse(error);
      if (mapped) return mapped;
      throw error;
    }
  } catch (error: any) {
    const { statusCode, body } = handleError(context, error);
    return { status: statusCode, jsonBody: body };
  }
}

/** Submit the emailed code; on success the link is stored and returned (without tokens) */
export async function zonneplanLoginComplete(req: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
  try {
    const { householdService, zonneplanLinkService, plugSessionStore } = getDependencies();
    const auth = await authMiddleware(context, req, householdService);
    if (!auth.valid || !auth.apiKeyHash) {
      return { status: 401, jsonBody: errorResponse(ErrorCode.INVALID_API_KEY, auth.error || 'Invalid API key') };
    }

    const body = (await readJsonBody(req)) as { loginId?: unknown; code?: unknown; deviceId?: unknown };
    if (typeof body.loginId !== 'string' || typeof body.code !== 'string' || typeof body.deviceId !== 'string') {
      return { status: 400, jsonBody: errorResponse(ErrorCode.MISSING_REQUIRED_FIELD, 'loginId, code and deviceId are required') };
    }

    try {
      const link = await zonneplanLinkService.completeLogin(auth.apiKeyHash, body.loginId, body.code.trim(), body.deviceId);
      context.log(`[ZONNEPLAN] linked, chargePoints=${link.chargePoints.length} vehicles=${link.vehicles.length}`);
      // Car may already be plugged in: plan right away (spec Edge Cases)
      await replanAfterChange(auth.apiKeyHash, body.deviceId, context);
      const session = await plugSessionStore.get(auth.apiKeyHash);
      return { status: 200, jsonBody: successResponse(ZonneplanLinkService.toView(link, session)) };
    } catch (error) {
      const mapped = zonneplanErrorResponse(error);
      if (mapped) return mapped;
      throw error;
    }
  } catch (error: any) {
    const { statusCode, body } = handleError(context, error);
    return { status: statusCode, jsonBody: body };
  }
}
