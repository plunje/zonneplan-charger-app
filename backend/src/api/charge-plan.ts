/**
 * GET /api/charge-plan, POST /api/charge-plan/adjustments, DELETE /api/charge-plan/adjustments/{adjustmentId},
 * POST /api/charge-plan/reapply, PUT /api/charge-plan/amount
 * Current target and the coming week's moments; skip / undo / manual moment (spec 002 US3–US5, spec 003);
 * the session's charge amount (spec 009)
 */
import { HttpRequest, HttpResponseInit, InvocationContext } from '../http/types';
import { getDependencies } from '../config/dependencies';
import { authMiddleware, readJsonBody } from '../middleware/auth';
import { handleError } from '../middleware/error-handler';
import { successResponse, errorResponse, ErrorCode } from './response';
import { AdjustmentError } from '../services/adjustment-service';
import { ChargeAmountError } from '../services/charge-plan-service';
import { replanAfterChange } from './replan-after-change';

/** Map adjustment validation errors to 400/404/409 responses */
function adjustmentErrorResponse(error: unknown): HttpResponseInit | null {
  if (!(error instanceof AdjustmentError)) return null;
  if (error.code === 'NOT_FOUND') return { status: 404, jsonBody: errorResponse(ErrorCode.NOT_FOUND, error.message) };
  // Stale screen (spec 003 FR-015): the app reloads the plan view
  if (error.code === 'TARGET_CHANGED') return { status: 409, jsonBody: errorResponse(ErrorCode.CONFLICT, error.message) };
  return { status: 400, jsonBody: errorResponse(ErrorCode[error.code], error.message) };
}

export async function getChargePlan(req: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
  try {
    const { householdService, chargePlanService } = getDependencies();
    const auth = await authMiddleware(context, req, householdService);
    if (!auth.valid || !auth.apiKeyHash) {
      return { status: 401, jsonBody: errorResponse(ErrorCode.INVALID_API_KEY, auth.error || 'Invalid API key') };
    }

    return { status: 200, jsonBody: successResponse(await chargePlanService.planView(auth.apiKeyHash)) };
  } catch (error: any) {
    const { statusCode, body } = handleError(context, error);
    return { status: statusCode, jsonBody: body };
  }
}

/** Skip an occurrence or add an earlier one-off moment; the Zonneplan plan follows before responding (FR-027) */
export async function postAdjustment(req: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
  try {
    const { householdService, adjustmentService, weeklyScheduleService, zonneplanLinkService, deviceTokenService, chargePlanService } =
      getDependencies();
    const auth = await authMiddleware(context, req, householdService);
    if (!auth.valid || !auth.apiKeyHash) {
      return { status: 401, jsonBody: errorResponse(ErrorCode.INVALID_API_KEY, auth.error || 'Invalid API key') };
    }

    const body = (await readJsonBody(req)) as { deviceId?: unknown; kind?: unknown; localDateTime?: unknown; expectedTarget?: unknown };
    if (typeof body.deviceId !== 'string' || typeof body.kind !== 'string' || typeof body.localDateTime !== 'string') {
      return { status: 400, jsonBody: errorResponse(ErrorCode.MISSING_REQUIRED_FIELD, 'deviceId, kind and localDateTime are required') };
    }
    const expectedTarget = typeof body.expectedTarget === 'string' ? body.expectedTarget : undefined;

    const [schedule, link, device] = await Promise.all([
      weeklyScheduleService.get(auth.apiKeyHash),
      zonneplanLinkService.getLink(auth.apiKeyHash),
      deviceTokenService.getDeviceToken(auth.apiKeyHash, body.deviceId)
    ]);
    const linked = link?.status === 'linked' && !!link.chargePointUuid;

    try {
      const adjustment = await adjustmentService.create(
        auth.apiKeyHash,
        {
          kind: body.kind as 'skip' | 'one-off',
          localDateTime: body.localDateTime,
          deviceId: body.deviceId,
          deviceName: device?.deviceName,
          expectedTarget
        },
        schedule,
        { autoPlanningEnabled: schedule.autoPlanningEnabled, linked }
      );
      context.log(`[adjustment] ${body.kind} ${body.localDateTime} ${adjustment ? `id=${adjustment.id}` : '(no-op)'}`);
    } catch (error) {
      const mapped = adjustmentErrorResponse(error);
      if (mapped) return mapped;
      throw error;
    }

    await replanAfterChange(auth.apiKeyHash, body.deviceId, context);
    return { status: 200, jsonBody: successResponse(await chargePlanService.planView(auth.apiKeyHash)) };
  } catch (error: any) {
    const { statusCode, body } = handleError(context, error);
    return { status: statusCode, jsonBody: body };
  }
}

/** Undo a skip or remove a one-off moment (FR-025) */
export async function deleteAdjustment(req: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
  try {
    const { householdService, adjustmentService, chargePlanService } = getDependencies();
    const auth = await authMiddleware(context, req, householdService);
    if (!auth.valid || !auth.apiKeyHash) {
      return { status: 401, jsonBody: errorResponse(ErrorCode.INVALID_API_KEY, auth.error || 'Invalid API key') };
    }

    const adjustmentId = req.params.adjustmentId;
    const body = (await readJsonBody(req)) as { deviceId?: unknown };
    const deviceId = typeof body.deviceId === 'string' ? body.deviceId : req.query.get('deviceId') ?? undefined;

    try {
      await adjustmentService.delete(auth.apiKeyHash, adjustmentId);
      context.log(`[adjustment] deleted id=${adjustmentId}`);
    } catch (error) {
      const mapped = adjustmentErrorResponse(error);
      if (mapped) return mapped;
      throw error;
    }

    await replanAfterChange(auth.apiKeyHash, deviceId, context);
    return { status: 200, jsonBody: successResponse(await chargePlanService.planView(auth.apiKeyHash)) };
  } catch (error: any) {
    const { statusCode, body } = handleError(context, error);
    return { status: statusCode, jsonBody: body };
  }
}

/** "Opnieuw instellen": set the current target at Zonneplan again, e.g. after it was removed there (spec 003 FR-022) */
export async function postReapply(req: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
  try {
    const { householdService, deviceTokenService, chargePlanService } = getDependencies();
    const auth = await authMiddleware(context, req, householdService);
    if (!auth.valid || !auth.apiKeyHash) {
      return { status: 401, jsonBody: errorResponse(ErrorCode.INVALID_API_KEY, auth.error || 'Invalid API key') };
    }

    const body = (await readJsonBody(req)) as { deviceId?: unknown };
    const deviceId = typeof body.deviceId === 'string' ? body.deviceId : undefined;
    const device = deviceId ? await deviceTokenService.getDeviceToken(auth.apiKeyHash, deviceId) : null;

    // Synchronous like the adjustments, so the response shows Zonneplan's answer; a failure lands in planStatus
    await chargePlanService.replan(auth.apiKeyHash, { type: 'reapply', byDeviceId: deviceId, byDeviceName: device?.deviceName });
    context.log(`[adjustment] reapply by ${device?.deviceName ?? deviceId ?? '-'}`);
    return { status: 200, jsonBody: successResponse(await chargePlanService.planView(auth.apiKeyHash)) };
  } catch (error: any) {
    const { statusCode, body } = handleError(context, error);
    return { status: statusCode, jsonBody: body };
  }
}

/** The slider: store the session's charge amount now; Zonneplan follows after the settle pause (spec 009) */
export async function putChargeAmount(req: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
  try {
    const { householdService, deviceTokenService, chargePlanService } = getDependencies();
    const auth = await authMiddleware(context, req, householdService);
    if (!auth.valid || !auth.apiKeyHash) {
      return { status: 401, jsonBody: errorResponse(ErrorCode.INVALID_API_KEY, auth.error || 'Invalid API key') };
    }

    const body = (await readJsonBody(req)) as { deviceId?: unknown; amountWh?: unknown; sessionStartedAt?: unknown };
    const amount = body.amountWh;
    if (typeof body.deviceId !== 'string' || (typeof amount !== 'number' && amount !== 'full') || typeof body.sessionStartedAt !== 'string') {
      return { status: 400, jsonBody: errorResponse(ErrorCode.MISSING_REQUIRED_FIELD, 'deviceId, amountWh and sessionStartedAt are required') };
    }
    const device = await deviceTokenService.getDeviceToken(auth.apiKeyHash, body.deviceId);

    try {
      await chargePlanService.setAmount(auth.apiKeyHash, {
        amount,
        sessionStartedAt: body.sessionStartedAt,
        byDeviceId: body.deviceId,
        byDeviceName: device?.deviceName
      });
    } catch (error) {
      if (!(error instanceof ChargeAmountError)) throw error;
      const status = error.code === 'CONFLICT' ? 409 : 400;
      return { status, jsonBody: errorResponse(ErrorCode[error.code], error.message) };
    }
    return { status: 200, jsonBody: successResponse(await chargePlanService.planView(auth.apiKeyHash)) };
  } catch (error: any) {
    const { statusCode, body } = handleError(context, error);
    return { status: statusCode, jsonBody: body };
  }
}
