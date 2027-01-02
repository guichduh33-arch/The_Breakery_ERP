/** Un appel muet ne doit pas figer la caisse : au-delà, son résultat est inconnu. */
export async function withTimeout<T>(call: PromiseLike<T>, ms = 30_000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error('network_error'), { details: { error: 'timeout' } })), ms);
  });
  try { return await Promise.race([call, expired]); } finally { clearTimeout(timer); }
}
