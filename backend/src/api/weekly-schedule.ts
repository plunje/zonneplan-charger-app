/**
 * GET/PUT /api/household/weekly-schedule
 * Household weekly schedule with 0–N moments per day and the automatic-planning switch (spec 002, US2)
 */
import { HttpRequest, HttpResponseInit, InvocationContext } from '../http/types';
import { getDependencies } from '../config/dependencies';
import { authMiddleware, readJsonBody } from '../middleware/auth';
import { handleError } from '../middleware/error-handler';
import { successResponse, errorResponse, ErrorCode } from './response';
import { WeeklySchedule } from '../models/weekly-schedule';
import { WeeklyScheduleConflictError, WeeklyScheduleService } from '../services/weekly-schedule-service';
import { replanAfterChange } from './replan-after-change';

/** Response shape: the schedule plus the next scheduled moment */
function toView(schedule: WeeklySchedule) {
  return { ...schedule, nextMoment: WeeklyScheduleService.nextMoment(schedule) };
}

export async function getWeeklySchedule(req: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
  try {
    const { householdService, weeklyScheduleService } = getDependencies();
    const auth = await authMiddleware(context, req, householdService);
    if (!auth.valid || !auth.apiKeyHash) {
      return { status: 401, jsonBody: errorResponse(ErrorCode.INVALID_API_KEY, auth.error || 'Invalid API key') };
    }

    const schedule = await weeklyScheduleService.get(auth.apiKeyHash);
    return { status: 200, jsonBody: successResponse(toView(schedule)) };
  } catch (error: any) {
    const { statusCode, body } = handleError(context, error);
    return { status: statusCode, jsonBody: body };
  }
}

export async function putWeeklySchedule(req: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
  try {
    const { householdService, weeklyScheduleService, adjustmentService } = getDependencies();
    const auth = await authMiddleware(context, req, householdService);
    if (!auth.valid || !auth.apiKeyHash) {
      return { status: 401, jsonBody: errorResponse(ErrorCode.INVALID_API_KEY, auth.error || 'Invalid API key') };
    }

    const body = (await readJsonBody(req)) as {
      deviceId?: unknown;
      moments?: unknown;
      autoPlanningEnabled?: unknown;
      expectedLastModifiedAt?: unknown;
    };
    if (typeof body.deviceId !== 'string' || !body.deviceId) {
      return { status: 400, jsonBody: errorResponse(ErrorCode.MISSING_REQUIRED_FIELD, 'deviceId is required') };
    }
    if (typeof body.autoPlanningEnabled !== 'boolean') {
      return { status: 400, jsonBody: errorResponse(ErrorCode.INVALID_REQUEST, 'autoPlanningEnabled must be true or false') };
    }

    try {
      const schedule = await weeklyScheduleService.update(
        auth.apiKeyHash,
        body.deviceId,
        body.moments,
        body.autoPlanningEnabled,
        typeof body.expectedLastModifiedAt === 'string' ? body.expectedLastModifiedAt : undefined
      );
      context.log(`[schedule] moments=${schedule.moments.length} autoPlanning=${schedule.autoPlanningEnabled}`);
      await adjustmentService.deleteOrphanSkips(auth.apiKeyHash, schedule.moments);
      await replanAfterChange(auth.apiKeyHash, body.deviceId, context);
      return { status: 200, jsonBody: successResponse(toView(schedule)) };
    } catch (error: any) {
      if (error.code === 'CONFLICT') {
        const conflict = error as WeeklyScheduleConflictError;
        return {
          status: 409,
          jsonBody: { success: false, message: 'Schedule was modified on another device', data: toView(conflict.current) }
        };
      }
      if (error.code === 'INVALID_REQUEST') {
        return { status: 400, jsonBody: errorResponse(ErrorCode.INVALID_REQUEST, error.message) };
      }
      throw error;
    }
  } catch (error: any) {
    const { statusCode, body } = handleError(context, error);
    return { status: statusCode, jsonBody: body };
  }
}
