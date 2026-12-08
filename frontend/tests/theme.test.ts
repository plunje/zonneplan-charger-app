import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyTheme, resolveTheme, toggleTheme } from '../src/theme';
import { getTheme, setTheme } from '../src/services/local-storage';

describe('theme (spec 007 US7)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    document.documentElement.classList.remove('dark');
  });

  it('follows the phone without a stored choice, and a stored choice wins', () => {
    expect(resolveTheme(null, true)).toBe('dark');
    expect(resolveTheme(null, false)).toBe('light');
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
  });

  it('stores the opposite of the current theme and applies it', () => {
    applyTheme('light');
    expect(toggleTheme()).toBe('dark');
    expect(getTheme()).toBe('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(toggleTheme()).toBe('light');
    expect(getTheme()).toBe('light');
  });

  it('falls back to the phone when storage throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(getTheme()).toBeNull();
    expect(() => setTheme('dark')).not.toThrow();
  });
});
