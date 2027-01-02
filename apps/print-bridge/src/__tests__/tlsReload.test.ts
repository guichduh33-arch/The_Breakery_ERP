import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createTlsReloader } from '../security/tlsReload.js';

let dir: string;
const files = () => ({ cert: path.join(dir, 'cert.pem'), key: path.join(dir, 'key.pem') });
function writeCertificate({ cert, key }: { cert: string; key: string }): void {
  const openssl = process.platform === 'win32' ? 'C:/Program Files/Git/usr/bin/openssl.exe' : 'openssl';
  execFileSync(openssl, ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '1', '-subj', '/CN=localhost'],
    { stdio: 'ignore', windowsHide: true });
}
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tls-reload-')); writeCertificate(files()); });
afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

it('takes a renewed certificate and keeps the current one when the new pair is unusable', () => {
  const setSecureContext = vi.fn();
  const reload = createTlsReloader({ setSecureContext }, files());
  expect(reload()).toBe('unchanged');

  // Certificat remplacé avant sa clé : la paire ne correspond pas encore.
  const next = { cert: path.join(dir, 'next.pem'), key: path.join(dir, 'next.key') };
  writeCertificate(next);
  fs.copyFileSync(next.cert, files().cert);
  expect(reload()).toBe('invalid');
  expect(setSecureContext).not.toHaveBeenCalled();

  fs.copyFileSync(next.key, files().key);
  expect(reload()).toBe('reloaded');
  expect(setSecureContext).toHaveBeenCalledTimes(1);
  expect(reload()).toBe('unchanged');
});
