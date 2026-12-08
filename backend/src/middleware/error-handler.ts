import { InvocationContext } from '../http/types';
import { errorResponse, ErrorCode } from '../api/response';

/**
 * Error handler middleware
 * Standardizes error responses across all endpoints
 */
export interface AppError extends Error {
  code?: string;
  statusCode?: number;
}

/**
 * Handle and format errors
 */
export function handleError(
  context: InvocationContext,
  error: any
): {
  statusCode: number;
  body: any;
} {
  let statusCode = 500;
  let errorCode: string = ErrorCode.INTERNAL_ERROR;
  let message = 'An internal error occurred';

  // Custom app errors
  if (error instanceof Error) {
    message = error.message;
    
    // Check for specific error codes
    if ((error as AppError).code) {
      errorCode = (error as AppError).code as string;
      
      // Map error codes to HTTP status
      switch (errorCode) {
        case ErrorCode.INVALID_API_KEY:
        case ErrorCode.UNAUTHORIZED:
          statusCode = 401;
          break;
        case ErrorCode.FORBIDDEN:
          statusCode = 403;
          break;
        case ErrorCode.NOT_FOUND:
          statusCode = 404;
          break;
        case ErrorCode.CONFLICT:
          statusCode = 409;
          break;
        case ErrorCode.MISSING_REQUIRED_FIELD:
        case ErrorCode.INVALID_REQUEST:
        case ErrorCode.BAD_REQUEST:
          statusCode = 400;
          break;
        default:
          statusCode = 500;
      }
    }

    // Check for HTTP status code
    if ((error as AppError).statusCode) {
      statusCode = (error as AppError).statusCode!;
    }
  }

  // Log error
  context.error(`[ERROR] ${errorCode}: ${message}`);

  return {
    statusCode,
    body: errorResponse(errorCode, message)
  };
}

/**
 * Create application error
 */
export function createAppError(
  code: string,
  message: string,
  statusCode: number = 500
): AppError {
  const error = new Error(message) as AppError;
  error.code = code;
  error.statusCode = statusCode;
  return error;
}
