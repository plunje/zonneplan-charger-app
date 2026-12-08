/**
 * POST /api/test-notification
 * Sends a sample "laadplan ingesteld" notification (for the current target, or "geen laadplan")
 * to every household device, so the push → PWA → plan page chain can be tested without plugging in.
 */
import { HttpRequest, HttpResponseInit, InvocationContext } from '../http/types';
import { getDependencies } from '../config/dependencies';
import { authMiddleware } from '../middleware/auth';
import { handleError } from '../middleware/error-handler';
import { PushSender } from '../clients/push-sender';
import { notifyHouseholdOfPlanEvent } from '../services/charger-notifier';
import { successResponse, errorResponse, ErrorCode } from './response';
import { resolveLocal } from '../planning/local-time';

export async function testNotification(req: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
  try {
    const { householdService, deviceTokenService, chargePlanService } = getDependencies();

    const auth = await authMiddleware(context, req, householdService);
    if (!auth.valid || !auth.apiKeyHash) {
      return { status: 401, jsonBody: errorResponse(ErrorCode.INVALID_API_KEY, auth.error || 'Invalid API key') };
    }

    const plan = await chargePlanService.planView(auth.apiKeyHash);
    const target = plan.target
      ? { localDateTime: plan.target.localDateTime, at: resolveLocal(plan.target.localDateTime), source: plan.target.source }
      : null;
    const kind = target ? 'plan_set' : 'no_target';

    const result = await notifyHouseholdOfPlanEvent(
      auth.apiKeyHash,
      { kind, target },
      { autoPlanningEnabled: plan.autoPlanningEnabled },
      { deviceTokenService, pushSender: new PushSender() }
    );

    context.log(`[test-notification] event=${kind} sent=${result.successCount}/${result.deviceCount}`);

    return { status: 200, jsonBody: successResponse({ event: kind, ...result }) };
  } catch (error: any) {
    const { statusCode, body } = handleError(context, error);
    return { status: statusCode, jsonBody: body };
  }
}
