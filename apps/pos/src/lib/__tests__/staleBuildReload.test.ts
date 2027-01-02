import { expect, it, vi } from 'vitest';
import { reloadOnStaleBuild } from '../staleBuildReload';

function missingFile(): Event {
  const event = new Event('vite:preloadError', { cancelable: true });
  window.dispatchEvent(event);
  return event;
}

it('reloads once, and only when the page server answers', async () => {
  sessionStorage.clear();
  const reload = vi.fn();
  const serverAnswers = vi.fn<() => Promise<boolean>>().mockResolvedValueOnce(false).mockResolvedValue(true);
  reloadOnStaleBuild(reload, serverAnswers);

  expect(missingFile().defaultPrevented).toBe(true);
  await Promise.resolve();
  expect(reload).not.toHaveBeenCalled();

  sessionStorage.clear();
  missingFile();
  await vi.waitFor(() => { expect(reload).toHaveBeenCalledTimes(1); });

  // Deuxième échec dans la minute : l'écran d'erreur reprend la main.
  expect(missingFile().defaultPrevented).toBe(false);
  expect(reload).toHaveBeenCalledTimes(1);
});
