import '@testing-library/jest-dom/vitest';

// Newer Node versions (22.4+) ship an experimental global `localStorage` accessor that
// shadows jsdom's real Storage implementation and returns undefined without
// --localstorage-file. Vitest's jsdom environment aliases `window` to `globalThis`, so
// this shadowing affects `window.localStorage` too. Force in a working Storage instance
// from a standalone jsdom document instead, regardless of Node version.
import { JSDOM } from 'jsdom';

const freshDom = new JSDOM('', { url: 'http://localhost' });
Object.defineProperty(globalThis, 'localStorage', {
  value: freshDom.window.localStorage,
  configurable: true,
  writable: true
});
