import { HttpResponseInit } from '../http/types';
import { ZonneplanError } from '../clients/zonneplan-client';
import { LinkError } from '../services/zonneplan-link-service';
import { errorResponse, ErrorCode } from './response';

/** Map link/Zonneplan errors to HTTP responses (contracts/backend-api.md); null = not ours, rethrow */
export function zonneplanErrorResponse(error: unknown): HttpResponseInit | null {
  if (error instanceof LinkError) {
    if (error.code === 'LOGIN_EXPIRED') {
      return { status: 404, jsonBody: errorResponse(ErrorCode.LOGIN_EXPIRED, 'Login attempt expired, request a new code') };
    }
    if (error.code === 'NOT_LINKED') {
      return { status: 404, jsonBody: errorResponse(ErrorCode.NOT_FOUND, 'Zonneplan is not linked') };
    }
    return { status: 400, jsonBody: errorResponse(ErrorCode.INVALID_REQUEST, error.message) };
  }
  if (error instanceof ZonneplanError) {
    if (error.code === 'INVALID_CODE') {
      return { status: 400, jsonBody: errorResponse(ErrorCode.INVALID_CODE, 'Code is wrong or expired') };
    }
    return { status: 502, jsonBody: errorResponse(ErrorCode.ZONNEPLAN_UNAVAILABLE, `Zonneplan: ${error.message}`) };
  }
  return null;
}
