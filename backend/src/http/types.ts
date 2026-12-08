/**
 * Request, response and context types the API handlers are written against (spec 004, research §2).
 * They keep the names and members the handlers used from Azure Functions, so moving to a plain
 * Node server only changed import paths; src/server/app.ts adapts each Hono request to them.
 */

/** One incoming API request */
export interface HttpRequest {
  method: string;
  url: string;
  headers: Headers;
  query: URLSearchParams;
  params: Record<string, string>;
  /** Client address used for the failed-key lockout (behind a trusted proxy: from X-Forwarded-For) */
  clientIp: string;
  /** Raw body; read it through readJsonBody (middleware/auth.ts), which caches the parse */
  text(): Promise<string>;
}

/** What a handler returns: status plus a JSON body */
export interface HttpResponseInit {
  status?: number;
  jsonBody?: unknown;
  headers?: Record<string, string>;
}

/** Logging context handed to handlers and the poll job */
export interface InvocationContext {
  log(...args: unknown[]): void;
  warn(...args: unknown[]): void;
  error(...args: unknown[]): void;
}

/** Context that writes to the process's stdout/stderr (docker logs) */
export function consoleContext(): InvocationContext {
  return {
    log: (...args) => console.log(...args),
    warn: (...args) => console.warn(...args),
    error: (...args) => console.error(...args)
  };
}
