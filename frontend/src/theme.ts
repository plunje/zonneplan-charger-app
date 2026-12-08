import { useEffect, useState } from 'react';
import { getTheme, setTheme } from './services/local-storage';

export type Theme = 'light' | 'dark';

const DARK_QUERY = '(prefers-color-scheme: dark)';

/** A stored choice wins; without one the phone's setting decides (spec 007 US7, research §10) */
export function resolveTheme(stored: Theme | null, prefersDark: boolean): Theme {
  return stored ?? (prefersDark ? 'dark' : 'light');
}

/** Whether the phone is set to dark */
function prefersDark(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia(DARK_QUERY).matches;
}

/** Switch Tailwind's class-based dark variant on <html> */
export function applyTheme(theme: Theme): void {
  document.documentElement.classList.toggle('dark', theme === 'dark');
}

/** Store and apply the opposite of the theme now shown; returns the new theme */
export function toggleTheme(): Theme {
  const next: Theme = document.documentElement.classList.contains('dark') ? 'light' : 'dark';
  setTheme(next);
  applyTheme(next);
  return next;
}

/** The theme now shown, following phone changes while nothing is stored on this device */
export function useTheme(): { theme: Theme; toggle: () => void } {
  const [theme, setThemeState] = useState<Theme>(() => resolveTheme(getTheme(), prefersDark()));

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const media = window.matchMedia(DARK_QUERY);
    const onChange = () => {
      if (getTheme() === null) setThemeState(resolveTheme(null, media.matches));
    };
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);

  return { theme, toggle: () => setThemeState(toggleTheme()) };
}
