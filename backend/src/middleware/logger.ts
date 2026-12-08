import { InvocationContext, HttpRequest } from '../http/types';

/**
 * Logger middleware
 * Logs all requests and responses with structured format
 */

export interface RequestLog {
  timestamp: string;
  method: string;
  path: string;
  statusCode?: number;
  duration: number;  // ms
  apiKeyHash?: string;
  deviceId?: string;
  error?: string;
}

/**
 * Log incoming request
 */
export function logRequest(
  context: InvocationContext,
  req: HttpRequest,
  apiKeyHash?: string,
  deviceId?: string
): void {
  const logEntry = {
    timestamp: new Date().toISOString(),
    method: req.method,
    path: req.url,
    apiKeyHash: apiKeyHash ? apiKeyHash.substring(0, 8) + '...' : 'N/A',
    deviceId: deviceId ? deviceId.substring(0, 8) + '...' : 'N/A'
  };

  context.log(`[REQUEST] ${logEntry.method} ${logEntry.path} | API: ${logEntry.apiKeyHash} | Device: ${logEntry.deviceId}`);
}

/**
 * Log response
 */
export function logResponse(
  context: InvocationContext,
  method: string,
  path: string,
  statusCode: number,
  duration: number,
  error?: string
): void {
  const logEntry = {
    timestamp: new Date().toISOString(),
    method,
    path,
    statusCode,
    duration,
    error
  };

  const level = statusCode >= 400 ? 'WARN' : 'INFO';
  context.log(
    `[${level}] ${method} ${path} => ${statusCode} (${duration}ms)${error ? ` | Error: ${error}` : ''}`
  );
}

/**
 * Create timer for measuring request duration
 */
export function startTimer(): () => number {
  const startTime = Date.now();
  return () => Date.now() - startTime;
}
