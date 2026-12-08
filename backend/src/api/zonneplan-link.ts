/**
 * GET/DELETE /api/zonneplan/link and PUT /api/zonneplan/link/settings
 * Link status, charger/vehicle choice and unlink (spec 002, US1). Tokens are never returned.
 */
import { HttpRequest, HttpResponseInit, InvocationContext } from '../http/types';
import { getDependencies } from '../config/dependencies';
import { authMiddleware, readJsonBody } from '../middleware/auth';
import { handleError } from '../middleware/error-handler';
import { successResponse, errorResponse, ErrorCode } from './response';
import { zonneplanErrorResponse } from './zonneplan-errors';
import { ZonneplanLinkService } from '../services/zonneplan-link-service';
import { replanAfterChange } from './replan-after-change';

/** Current link status plus the last charger observation */
export async function getZonneplanLink(req: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
  try {
    const { householdService, zonneplanLinkService, plugSessionStore } = getDependencies();
    const auth = await authMiddleware(context, req, householdService);
    if (!auth.valid || !auth.apiKeyHash) {
      return { status: 401, jsonBody: errorResponse(ErrorCode.INVALID_API_KEY, auth.error || 'Invalid API key') };
    }

    const [link, session] = await Promise.all([
      zonneplanLinkService.getLink(auth.apiKeyHash),
      plugSessionStore.get(auth.apiKeyHash)
    ]);
    return { status: 200, jsonBody: successResponse(ZonneplanLinkService.toView(link, session)) };
  } catch (error: any) {
    const { statusCode, body } = handleError(context, error);
    return { status: statusCode, jsonBody: body };
  }
}

/** Choose the charger and (optional) vehicle when the account has more than one (FR-004) */
export async function putZonneplanLinkSettings(req: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
  try {
    const { householdService, zonneplanLinkService, plugSessionStore } = getDependencies();
    const auth = await authMiddleware(context, req, householdService);
    if (!auth.valid || !auth.apiKeyHash) {
      return { status: 401, jsonBody: errorResponse(ErrorCode.INVALID_API_KEY, auth.error || 'Invalid API key') };
    }

    const body = (await readJsonBody(req)) as { deviceId?: unknown; chargePointUuid?: unknown; vehicleUuid?: unknown };
    const chargePointUuid = typeof body.chargePointUuid === 'string' ? body.chargePointUuid : null;
    const vehicleUuid = typeof body.vehicleUuid === 'string' ? body.vehicleUuid : null;

    try {
      const link = await zonneplanLinkService.updateSettings(auth.apiKeyHash, chargePointUuid, vehicleUuid);
      await replanAfterChange(auth.apiKeyHash, typeof body.deviceId === 'string' ? body.deviceId : undefined, context);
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

/** Unlink: forget tokens and settings (FR-003) */
export async function deleteZonneplanLink(req: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
  try {
    const { householdService, zonneplanLinkService } = getDependencies();
    const auth = await authMiddleware(context, req, householdService);
    if (!auth.valid || !auth.apiKeyHash) {
      return { status: 401, jsonBody: errorResponse(ErrorCode.INVALID_API_KEY, auth.error || 'Invalid API key') };
    }

    await zonneplanLinkService.unlink(auth.apiKeyHash);
    context.log('[ZONNEPLAN] unlinked');
    return { status: 200, jsonBody: successResponse(ZonneplanLinkService.toView(null, null)) };
  } catch (error: any) {
    const { statusCode, body } = handleError(context, error);
    return { status: statusCode, jsonBody: body };
  }
}
