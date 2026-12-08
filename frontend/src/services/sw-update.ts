/**
 * Ask the browser for a new service worker whenever the app comes back into view. An installed app resumed from the
 * background never navigates, so the browser would not look by itself; registerSW reloads once the new one takes
 * over. A failed check (offline) is ignored. Returns a function that stops the checks.
 */
export function checkForUpdatesOnVisible(registration: ServiceWorkerRegistration): () => void {
  const onVisible = () => {
    if (document.visibilityState === 'visible') registration.update().catch(() => undefined);
  };
  document.addEventListener('visibilitychange', onVisible);
  return () => document.removeEventListener('visibilitychange', onVisible);
}
