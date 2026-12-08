/**
 * Failed-key lockout per client IP (spec 004 FR-013, research §9): after 10 wrong or missing household
 * keys within 15 minutes, keyed requests from that IP are refused until 15 minutes after the 10th failure.
 * In memory: one process per instance, and a restart clearing it is acceptable.
 */
export const MAX_FAILURES = 10;
export const WINDOW_MS = 15 * 60_000;
export const BLOCK_MS = 15 * 60_000;

export class Lockout {
  private failures = new Map<string, number[]>();

  /** Failure times still inside the window; drops the IP once none are left */
  private recent(ip: string, now: number): number[] {
    const times = (this.failures.get(ip) ?? []).filter((t) => now - t < Math.max(WINDOW_MS, BLOCK_MS));
    if (times.length) this.failures.set(ip, times);
    else this.failures.delete(ip);
    return times;
  }

  /** Moment the block ends, or null when the IP is not blocked */
  private blockedUntil(ip: string, now: number): number | null {
    const times = this.recent(ip, now);
    for (let i = MAX_FAILURES - 1; i < times.length; i++) {
      // The i-th failure is the 10th within the window counted back from it
      if (times[i] - times[i - (MAX_FAILURES - 1)] < WINDOW_MS && now < times[i] + BLOCK_MS) {
        return times[i] + BLOCK_MS;
      }
    }
    return null;
  }

  isBlocked(ip: string, now = Date.now()): boolean {
    return this.blockedUntil(ip, now) !== null;
  }

  /** Seconds until the IP may try again (for Retry-After); 0 when not blocked */
  retryAfterSeconds(ip: string, now = Date.now()): number {
    const until = this.blockedUntil(ip, now);
    return until === null ? 0 : Math.ceil((until - now) / 1000);
  }

  recordFailure(ip: string, now = Date.now()): void {
    this.failures.set(ip, [...this.recent(ip, now), now]);
  }
}

/**
 * Client address for the lockout. Behind our own proxy or tunnel (trustProxy) it is the rightmost
 * X-Forwarded-For entry, the one that proxy appended itself, so a client cannot spoof it.
 */
export function clientIpFrom(headers: Headers, socketIp: string, trustProxy: boolean): string {
  if (!trustProxy) return socketIp;
  const forwarded = headers.get('x-forwarded-for');
  const last = forwarded?.split(',').map((part) => part.trim()).filter(Boolean).pop();
  return last || socketIp;
}
