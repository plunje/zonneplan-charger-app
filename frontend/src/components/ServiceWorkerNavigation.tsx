import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { deepLinkPath } from '../deep-link';

/** Notification tapped while a window is open: the service worker posts the deep link, we open it in the app */
export default function ServiceWorkerNavigation() {
  const navigate = useNavigate();
  useEffect(() => {
    const listener = (event: MessageEvent) => {
      if (event.data?.type === 'navigate' && event.data.deepLink) navigate(deepLinkPath(event.data.deepLink));
    };
    navigator.serviceWorker?.addEventListener('message', listener);
    return () => navigator.serviceWorker?.removeEventListener('message', listener);
  }, [navigate]);
  return null;
}
