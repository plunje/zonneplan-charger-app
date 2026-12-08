/**
 * API response envelope
 */
export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: {
    code: string;
    message: string;
  };
  timestamp: string;
}

/**
 * Create success response
 */
export function successResponse<T>(data: T): ApiResponse<T> {
  return {
    success: true,
    data,
    timestamp: new Date().toISOString()
  };
}

/**
 * Create error response
 */
export function errorResponse(
  code: string,
  message: string
): ApiResponse<never> {
  return {
    success: false,
    error: {
      code,
      message
    },
    timestamp: new Date().toISOString()
  };
}

/**
 * Common error codes
 */
export const ErrorCode = {
  INVALID_API_KEY: 'INVALID_API_KEY',
  MISSING_REQUIRED_FIELD: 'MISSING_REQUIRED_FIELD',
  INVALID_REQUEST: 'INVALID_REQUEST',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
  UNAUTHORIZED: 'UNAUTHORIZED',
  FORBIDDEN: 'FORBIDDEN',
  METHOD_NOT_ALLOWED: 'METHOD_NOT_ALLOWED',
  BAD_REQUEST: 'BAD_REQUEST',
  // Failed-key lockout (spec 004, FR-013)
  TOO_MANY_ATTEMPTS: 'TOO_MANY_ATTEMPTS',
  // Zonneplan link (spec 002, US1)
  INVALID_CODE: 'INVALID_CODE',
  LOGIN_EXPIRED: 'LOGIN_EXPIRED',
  ZONNEPLAN_UNAVAILABLE: 'ZONNEPLAN_UNAVAILABLE',
  // Charge plan adjustments (spec 002, US5)
  NOT_AN_OCCURRENCE: 'NOT_AN_OCCURRENCE',
  TOO_SOON: 'TOO_SOON',
  OUT_OF_RANGE: 'OUT_OF_RANGE'
} as const;
