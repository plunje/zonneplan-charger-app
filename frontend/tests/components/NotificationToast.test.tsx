import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import NotificationToast from '../../src/components/NotificationToast';

vi.mock('../../src/services/push-registration', async (original) => ({
  ...(await original<typeof import('../../src/services/push-registration')>()),
  isPushSupported: () => true
}));

const PUSH = { type: 'push', title: 'Laadplan ingesteld', body: 'Auto laadt 100% bij', deepLink: '/' };

let worker: EventTarget;

/** The service worker posts a message to this window */
function post(data: object) {
  act(() => {
    worker.dispatchEvent(new MessageEvent('message', { data }));
  });
}

function setVisibility(state: DocumentVisibilityState) {
  Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
}

describe('NotificationToast', () => {
  beforeEach(() => {
    worker = new EventTarget();
    Object.defineProperty(navigator, 'serviceWorker', { value: worker, configurable: true });
    setVisibility('visible');
    render(
      <MemoryRouter>
        <NotificationToast />
      </MemoryRouter>
    );
  });
  afterEach(cleanup);

  it('shows a push that arrives while the app is on screen', () => {
    post(PUSH);
    expect(screen.getByText('Laadplan ingesteld')).toBeInTheDocument();
  });

  it('shows no toast for a push that arrives while the app is in the background', () => {
    setVisibility('hidden');
    post(PUSH);
    expect(screen.queryByText('Laadplan ingesteld')).toBeNull();
  });

  it('closes the toast when its notification is tapped', () => {
    post(PUSH);
    post({ type: 'navigate', deepLink: 'http://localhost/' });
    expect(screen.queryByText('Laadplan ingesteld')).toBeNull();
  });
});
