// Caisse et tablette : options d'un produit encore en chargement ou en échec.
// Sans cet écran, toucher un produit ne faisait rien et ne disait rien.
import { Button, FullScreenModal } from '@breakery/ui';

interface ProductOptionsFallbackProps {
  productName: string;
  isError: boolean;
  onRetry: () => void;
  onClose: () => void;
}

export function ProductOptionsFallback({ productName, isError, onRetry, onClose }: ProductOptionsFallbackProps) {
  return (
    <FullScreenModal open onOpenChange={(open) => { if (!open) onClose(); }} accessibleTitle={`Options for ${productName}`}>
      <div className="m-auto w-full max-w-lg space-y-6 p-6">
        <h2 className="text-xl font-semibold">{productName}</h2>
        {isError ? (
          <div role="alert" className="space-y-4">
            <p>Unable to load product options. Check your connection and retry.</p>
            <Button className="min-h-12" onClick={onRetry}>Retry</Button>
          </div>
        ) : <p role="status">Loading product options…</p>}
        <Button className="min-h-12" variant="secondary" onClick={onClose}>Cancel</Button>
      </div>
    </FullScreenModal>
  );
}
