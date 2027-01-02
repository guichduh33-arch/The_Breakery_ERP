// Une imprimante thermique n'accepte qu'une connexion à la fois : deux tickets
// envoyés ensemble, ou une sonde pendant une impression, se gênent et l'un des
// deux se perd. Les travaux d'une même imprimante passent donc l'un après l'autre.
import type { PrinterTarget } from '@breakery/domain';

export class PrinterQueue {
  private readonly tails = new Map<string, Promise<unknown>>();

  isBusy(target: PrinterTarget): boolean {
    return this.tails.has(keyOf(target));
  }

  /**
   * `abandoned` est lu au moment de commencer : la caisse qui a renoncé à
   * attendre propose déjà de réimprimer, l'ancien ticket sortirait en double.
   */
  run<T>(target: PrinterTarget, job: () => Promise<T>, abandoned: () => boolean = () => false): Promise<T> {
    const key = keyOf(target);
    const previous = this.tails.get(key) ?? Promise.resolve();
    const current = previous.then(() => {
      if (abandoned()) throw new Error('request_abandoned');
      return job();
    });
    // La file continue après un échec : une imprimante sans papier ne bloque pas la suite.
    const tail = current.then(() => undefined, () => undefined).then(() => {
      if (this.tails.get(key) === tail) this.tails.delete(key);
    });
    this.tails.set(key, tail);
    return current;
  }
}

function keyOf(target: PrinterTarget): string {
  return `${target.ip_address}:${target.port}`;
}
