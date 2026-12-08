import { Lockout, clientIpFrom, MAX_FAILURES } from '../../src/middleware/lockout';

const MIN = 60_000;

describe('failed-key lockout', () => {
  it('blocks on the 10th failure within 15 minutes', () => {
    const lockout = new Lockout();
    for (let i = 0; i < MAX_FAILURES - 1; i++) lockout.recordFailure('1.1.1.1', i * MIN);
    expect(lockout.isBlocked('1.1.1.1', 9 * MIN)).toBe(false);

    lockout.recordFailure('1.1.1.1', 9 * MIN);
    expect(lockout.isBlocked('1.1.1.1', 9 * MIN)).toBe(true);
    expect(lockout.isBlocked('2.2.2.2', 9 * MIN)).toBe(false);
  });

  it('stays blocked until 15 minutes after the 10th failure', () => {
    const lockout = new Lockout();
    for (let i = 0; i < MAX_FAILURES; i++) lockout.recordFailure('1.1.1.1', 0);
    expect(lockout.isBlocked('1.1.1.1', 14 * MIN)).toBe(true);
    expect(lockout.retryAfterSeconds('1.1.1.1', 14 * MIN)).toBe(60);
    expect(lockout.isBlocked('1.1.1.1', 15 * MIN)).toBe(false);
    expect(lockout.retryAfterSeconds('1.1.1.1', 15 * MIN)).toBe(0);
  });

  it('does not count failures older than 15 minutes', () => {
    const lockout = new Lockout();
    for (let i = 0; i < 5; i++) lockout.recordFailure('1.1.1.1', 0);
    for (let i = 0; i < 5; i++) lockout.recordFailure('1.1.1.1', 16 * MIN);
    expect(lockout.isBlocked('1.1.1.1', 16 * MIN)).toBe(false);
  });
});

describe('clientIpFrom', () => {
  const headers = new Headers({ 'x-forwarded-for': '1.1.1.1, 2.2.2.2' });

  it('uses the socket address unless the proxy is trusted', () => {
    expect(clientIpFrom(headers, '10.0.0.5', false)).toBe('10.0.0.5');
  });

  it('takes the rightmost X-Forwarded-For entry behind a trusted proxy', () => {
    expect(clientIpFrom(headers, '10.0.0.5', true)).toBe('2.2.2.2');
    expect(clientIpFrom(new Headers(), '10.0.0.5', true)).toBe('10.0.0.5');
  });
});
