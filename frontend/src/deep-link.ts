/** A push deep link ("/plan", or a full URL on this origin) as an in-app path; another origin falls back to "/" */
export function deepLinkPath(deepLink: string | undefined): string {
  if (!deepLink) return '/';
  try {
    const url = new URL(deepLink, window.location.origin);
    return url.origin === window.location.origin ? `${url.pathname}${url.search}${url.hash}` : '/';
  } catch {
    return '/';
  }
}
