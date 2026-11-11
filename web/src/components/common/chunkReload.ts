// One automatic reload per tab session - if the fresh page still fails, show the error instead of looping.
const RELOAD_FLAG = 'app-chunk-reload';

/** A lazy page's bundle failed to download - almost always a tab opened before the last deploy
 * asking for a bundle (old hash) that no longer exists. */
export function isChunkLoadError(error: unknown): boolean {
  const message = error instanceof Error ? `${error.name} ${error.message}` : String(error);
  return /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|ChunkLoadError|Unable to preload CSS/i.test(message);
}

/** Reloads the page once to pick up the current deploy's index.html; false if it already tried. */
export function reloadOnceForNewDeploy(): boolean {
  try {
    if (sessionStorage.getItem(RELOAD_FLAG)) return false;
    sessionStorage.setItem(RELOAD_FLAG, '1');
  } catch {
    // Storage blocked - still reload; worst case the error screen shows after it.
  }
  window.location.reload();
  return true;
}

/** Called once the app renders fine, so a later deploy can auto-reload again. */
export function clearReloadFlag(): void {
  try {
    sessionStorage.removeItem(RELOAD_FLAG);
  } catch {
    // ignore
  }
}
