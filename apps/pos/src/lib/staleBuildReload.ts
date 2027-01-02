// Après une mise à jour, une caisse restée ouverte demande un fichier de
// l'ancienne version : l'écran concerné ne s'ouvre plus. Recharger la page charge
// la nouvelle version ; panier et paiement en cours sont conservés.
const KEY = 'pos:stale-build-reload-at';
const MIN_INTERVAL_MS = 60_000;

/** Un seul rechargement par minute : si le fichier manque vraiment, l'écran d'erreur reprend la main. */
export function reloadOnStaleBuild(
  reload: () => void = () => { window.location.reload(); },
  serverAnswers: () => Promise<boolean> = pageServerAnswers,
): void {
  window.addEventListener('vite:preloadError', (event) => {
    try {
      if (Date.now() - Number(sessionStorage.getItem(KEY) ?? 0) < MIN_INTERVAL_MS) return;
      sessionStorage.setItem(KEY, String(Date.now()));
    } catch {
      return; // Sans mémoire du dernier essai, mieux vaut l'écran d'erreur qu'une boucle.
    }
    event.preventDefault();
    // Serveur arrêté : recharger remplacerait la caisse par une page d'erreur du
    // navigateur. L'écran d'erreur de la caisse, lui, laisse réessayer.
    void serverAnswers().then((ok) => { if (ok) reload(); });
  });
}

async function pageServerAnswers(): Promise<boolean> {
  try {
    return (await fetch(window.location.origin, { cache: 'no-store', signal: AbortSignal.timeout(3000) })).ok;
  } catch {
    return false;
  }
}
