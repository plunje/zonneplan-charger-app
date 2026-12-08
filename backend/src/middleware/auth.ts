import { InvocationContext, HttpRequest } from '../http/types';
import { HouseholdService } from '../services/household-service';
import { PushSubscriptionInput } from '../services/device-token-service';

const parsedBodies = new WeakMap<HttpRequest, Promise<any>>();

/**
 * Parse the JSON body once per request. An HttpRequest body is a stream that can only be
 * read once, so validators and handlers must share this instead of calling req.text()/json().
 * Empty or invalid JSON yields {}.
 */
export function readJsonBody(req: HttpRequest): Promise<any> {
  let body = parsedBodies.get(req);
  if (!body) {
    body = req
      .text()
      .then((text) => (text ? JSON.parse(text) : {}))
      .catch(() => ({}));
    parsedBodies.set(req, body);
  }
  return body;
}

/**
 * Middleware: Validate X-API-Key header and API key existence
 */
export async function authMiddleware(
  context: InvocationContext,
  req: HttpRequest,
  householdService: HouseholdService
): Promise<{ valid: boolean; apiKeyHash?: string; error?: string }> {
  try {
    // Header only: a key in the URL would end up in proxy and tunnel logs (spec 004 FR-012)
    const apiKey = req.headers.get('x-api-key');
    
    if (!apiKey) {
      return {
        valid: false,
        error: 'Missing X-API-Key header'
      };
    }

    // Validate API key exists in household table
    const isValid = await householdService.validateApiKey(apiKey);
    if (!isValid) {
      return {
        valid: false,
        error: 'Invalid or inactive API key'
      };
    }

    // Hash API key for partition key
    const apiKeyHash = HouseholdService.hashApiKey(apiKey);

    context.log(`[AUTH] API key validated: ${apiKeyHash.substring(0, 8)}...`);

    return {
      valid: true,
      apiKeyHash
    };
  } catch (error: any) {
    context.error(`[AUTH] Error: ${error.message}`);
    return {
      valid: false,
      error: 'Authentication error'
    };
  }
}

/**
 * Middleware: Extract and validate deviceId from request body
 */
export async function validateDeviceId(req: HttpRequest): Promise<{ valid: boolean; deviceId?: string; error?: string }> {
  try {
    const body = await readJsonBody(req);
    const deviceId = body?.deviceId || req.query.get('deviceId');
    
    if (!deviceId) {
      return {
        valid: false,
        error: 'Missing deviceId'
      };
    }

    // Basic validation: should be non-empty string
    if (typeof deviceId !== 'string' || deviceId.trim().length === 0) {
      return {
        valid: false,
        error: 'Invalid deviceId format'
      };
    }

    return {
      valid: true,
      deviceId: deviceId.trim()
    };
  } catch {
    return {
      valid: false,
      error: 'Error validating deviceId'
    };
  }
}

const BASE64URL = /^[A-Za-z0-9_-]+={0,2}$/;

/**
 * Middleware: extract and validate the Web Push subscription from the request body
 * (spec 004 contracts/backend-api.md). `missing` tells a missing field from a malformed one.
 */
export async function validateSubscription(
  req: HttpRequest
): Promise<{ valid: boolean; subscription?: PushSubscriptionInput; error?: string; missing?: boolean }> {
  const body = await readJsonBody(req);
  const subscription = body?.subscription;
  if (!subscription || typeof subscription !== 'object') {
    return { valid: false, missing: true, error: 'Missing subscription' };
  }

  const { endpoint, keys } = subscription as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
  if (endpoint === undefined) return { valid: false, missing: true, error: 'Missing subscription.endpoint' };
  if (typeof endpoint !== 'string' || endpoint.length > 2048 || !/^https:\/\/[^\s]+$/.test(endpoint)) {
    return { valid: false, error: 'subscription.endpoint must be an https URL' };
  }

  for (const name of ['p256dh', 'auth'] as const) {
    const value = keys?.[name];
    if (value === undefined) return { valid: false, missing: true, error: `Missing subscription.keys.${name}` };
    if (typeof value !== 'string' || value.length < 1 || value.length > 200 || !BASE64URL.test(value)) {
      return { valid: false, error: `subscription.keys.${name} must be a base64url string` };
    }
  }

  return { valid: true, subscription: { endpoint, keys: { p256dh: keys!.p256dh as string, auth: keys!.auth as string } } };
}
