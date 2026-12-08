import { HttpRequest } from '../../src/http/types';
import { readJsonBody, validateDeviceId, validateSubscription } from '../../src/middleware/auth';

function postRequest(body: string): HttpRequest {
  let consumed = false;
  return {
    method: 'POST',
    url: 'http://localhost/api/register-device',
    headers: new Headers({ 'content-type': 'application/json' }),
    query: new URLSearchParams(),
    params: {},
    clientIp: '127.0.0.1',
    // Like a real request stream, the body can only be read once
    text: async () => {
      if (consumed) throw new TypeError('Body already used');
      consumed = true;
      return body;
    }
  };
}

describe('request body parsing (body stream can only be read once)', () => {
  it('lets register-device validate deviceId, then the subscription, then read the rest of the same body', async () => {
    const subscription = { endpoint: 'https://push.example/abc', keys: { p256dh: 'BPx_y-1', auth: 'k8J' } };
    const req = postRequest(JSON.stringify({ deviceId: 'phone-1', subscription, deviceName: 'Phone' }));

    expect(await validateDeviceId(req)).toEqual({ valid: true, deviceId: 'phone-1' });
    expect(await validateSubscription(req)).toEqual({ valid: true, subscription });
    expect((await readJsonBody(req)).deviceName).toBe('Phone');
  });

  it('treats an empty or invalid body as {}', async () => {
    expect(await readJsonBody(postRequest(''))).toEqual({});
    expect(await readJsonBody(postRequest('not json'))).toEqual({});
  });
});
