// Le certificat du hub est renouvelé sur disque. Sans relecture, le service garde
// l'ancien jusqu'à son redémarrage et les appareils cessent de se connecter le
// jour de l'expiration.
import fs from 'node:fs';
import tls from 'node:tls';

const CHECK_INTERVAL_MS = 60_000;

export interface TlsFiles { cert: string; key: string }
type TlsServer = Pick<tls.Server, 'setSecureContext'>;

export function readTls(files: TlsFiles): { cert: Buffer; key: Buffer; minVersion: 'TLSv1.2' } {
  return { cert: fs.readFileSync(files.cert), key: fs.readFileSync(files.key), minVersion: 'TLSv1.2' };
}

/** Rend une fonction qui recharge le certificat s'il a changé et s'il est utilisable. */
export function createTlsReloader(server: TlsServer, files: TlsFiles): () => 'unchanged' | 'reloaded' | 'invalid' {
  let loaded = readTls(files);
  return () => {
    try {
      const next = readTls(files);
      if (next.cert.equals(loaded.cert) && next.key.equals(loaded.key)) return 'unchanged';
      // Refuse un fichier à moitié écrit ou une clé d'un autre certificat : le
      // hub garde alors celui qui fonctionne et réessaie au passage suivant.
      tls.createSecureContext(next);
      server.setSecureContext(next);
      loaded = next;
      return 'reloaded';
    } catch {
      return 'invalid';
    }
  };
}

export function watchTls(server: TlsServer, files: TlsFiles, intervalMs = CHECK_INTERVAL_MS): NodeJS.Timeout {
  const reload = createTlsReloader(server, files);
  let last = 'unchanged';
  const timer = setInterval(() => {
    const result = reload();
    /* eslint-disable no-console */
    if (result === 'reloaded') console.log('[print-bridge] TLS certificate reloaded');
    if (result === 'invalid' && last !== 'invalid') console.error('[print-bridge] new TLS certificate unusable — keeping the current one');
    /* eslint-enable no-console */
    last = result;
  }, intervalMs);
  timer.unref();
  return timer;
}
