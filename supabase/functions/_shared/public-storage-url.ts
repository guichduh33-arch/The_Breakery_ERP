/**
 * SDK signs with the private gateway URL. For self-hosted instances, expose
 * the same signed path/token at the configured public gateway origin.
 * Never derive the public origin from request headers.
 */
export function publicStorageSignedUrl(
  signedUrl: string,
  internalUrl: string | undefined,
  publicUrl: string | undefined,
): string {
  if (!publicUrl || publicUrl === internalUrl) return signedUrl;
  if (!internalUrl) throw new Error('Internal storage endpoint unavailable');
  const external = new URL(publicUrl);
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(external.hostname);
  if ((external.protocol !== 'https:' && !(loopback && external.protocol === 'http:')) ||
      external.username || external.password || external.pathname !== '/' || external.search || external.hash) {
    throw new Error('Invalid public storage endpoint');
  }
  const signed = new URL(signedUrl);
  if (signed.origin !== new URL(internalUrl).origin && signed.origin !== external.origin) {
    throw new Error('Unexpected signed storage origin');
  }
  if (!signed.pathname.startsWith('/storage/v1/object/sign/') || !signed.searchParams.has('token')) {
    throw new Error('Invalid signed storage path');
  }
  return external.origin + signed.pathname + signed.search;
}
