/**
 * In-process poll loop (spec 004, research §3): runs the Zonneplan poll at every whole 5 minutes,
 * like the former CRON "0 *\/5 * * * *", never twice at once, and not while the clock is clearly wrong.
 */

export const POLL_INTERVAL_MS = 5 * 60_000;

/** Last poll outcome, shown by GET /api/health; null until the first poll after start */
export const pollState: { lastPollAt: string | null; lastPollOk: boolean | null } = {
  lastPollAt: null,
  lastPollOk: null
};

/** Milliseconds from now to the next whole interval on the wall clock (12:03:20 → 12:05:00) */
export function msUntilNextSlot(now: Date, intervalMs = POLL_INTERVAL_MS): number {
  const remainder = now.getTime() % intervalMs;
  return remainder === 0 ? intervalMs : intervalMs - remainder;
}

export interface SchedulerOptions {
  pollOnce: () => Promise<void>;
  /** Skip polls while the clock is earlier than this (Pi without RTC before NTP sync) */
  buildTime?: Date;
  intervalMs?: number;
  log?: (message: string) => void;
}

/** Run one tick: skip on a wrong clock or a poll still running, otherwise poll and record the outcome */
export function createTick({ pollOnce, buildTime, log = console.log }: SchedulerOptions): () => Promise<void> {
  let inFlight = false;
  return async () => {
    if (buildTime && Date.now() < buildTime.getTime()) {
      log('[POLL] clock earlier than build time; skipping');
      return;
    }
    if (inFlight) {
      log('[POLL] previous poll still running; skipping');
      return;
    }
    inFlight = true;
    try {
      await pollOnce();
      pollState.lastPollOk = true;
    } catch {
      // pollOnce has already logged the error
      pollState.lastPollOk = false;
    } finally {
      pollState.lastPollAt = new Date().toISOString();
      inFlight = false;
    }
  };
}

/** Start polling on the 5-minute grid; returns a function that stops it */
export function startScheduler(options: SchedulerOptions): () => void {
  const intervalMs = options.intervalMs ?? POLL_INTERVAL_MS;
  const tick = createTick(options);
  let timer: NodeJS.Timeout | undefined;
  let stopped = false;

  const arm = () => {
    timer = setTimeout(() => {
      if (stopped) return;
      void tick();
      arm();
    }, msUntilNextSlot(new Date(), intervalMs));
  };
  arm();

  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
  };
}
