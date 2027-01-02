import { expect, it, vi } from 'vitest';
import { reloadOnStaleBuild } from '../staleBuildReload';

it('reloads once for a missing build file, then lets the error screen show', () => {
  sessionStorage.clear();
  const reload = vi.fn();
  reloadOnStaleBuild(reload);
  const first = new Event('vite:preloadError', { cancelable: true });
  window.dispatchEvent(first);
  expect(reload).toHaveBeenCalledTimes(1);
  expect(first.defaultPrevented).toBe(true);
  const second = new Event('vite:preloadError', { cancelable: true });
  window.dispatchEvent(second);
  expect(reload).toHaveBeenCalledTimes(1);
  expect(second.defaultPrevented).toBe(false);
});
