// Après une mise à jour, une caisse restée ouverte demande un fichier de
// l'ancienne version : l'écran concerné ne s'ouvre plus. Recharger la page charge
// la nouvelle version ; panier et paiement en cours sont conservés.
const KEY = 'pos:stale-build-reload-at';
const MIN_INTERVAL_MS = 60_000;

/** Un seul rechargement par minute : si le fichier manque vraiment, l'écran d'erreur reprend la main. */
export function reloadOnStaleBuild(reload: () => void = () => { window.location.reload(); }): void {
  window.addEventListener('vite:preloadError', (event) => {
    try {
      // Hors réseau, recharger perdrait l'écran au lieu de le réparer.
      if (!navigator.onLine || Date.now() - Number(sessionStorage.getItem(KEY) ?? 0) < MIN_INTERVAL_MS) return;
      sessionStorage.setItem(KEY, String(Date.now()));
    } catch {
      return; // Sans mémoire du dernier essai, mieux vaut l'écran d'erreur qu'une boucle.
    }
    event.preventDefault();
    reload();
  });
}
