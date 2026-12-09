// packages/ui/src/components/RedeemPointsModal.tsx
//
// ADR-064 décision 3 — le client utilise ses points par BONS entiers
// (10 points = un bon de 30 000 IDR par défaut). Le caissier choisit un nombre
// de bons, pas un nombre de points : la saisie ne peut donc pas produire un
// nombre de points refusé par le serveur. `onConfirm` reçoit les points
// (bons × points par bon), le contrat du panier et du serveur.

import * as DialogPrimitive from '@radix-ui/react-dialog';
import { useMemo, useState, type JSX } from 'react';
import { Minus, Plus } from 'lucide-react';
import {
  DEFAULT_LOYALTY_CONFIG,
  maxRedeemableVouchers,
  pointsToValue,
  validateRedeem,
  vouchersFromPoints,
  vouchersToPoints,
  type LoyaltyConfig,
} from '@breakery/domain';
import { cn } from '../lib/cn.js';
import { Button } from '../primitives/Button.js';
import { FullScreenModal } from './FullScreenModal.js';

const SR_ONLY = 'absolute -m-px h-px w-px overflow-hidden whitespace-nowrap border-0 p-0';

export interface RedeemPointsModalProps {
  open: boolean;
  onClose: () => void;
  /** Points à racheter : toujours un multiple du bon. */
  onConfirm: (points: number) => void;
  customerBalance: number;
  itemsTotal: number;
  /** Réglages fidélité (business_config). Par défaut, les valeurs de l'ADR-064. */
  config?: LoyaltyConfig;
}

function formatIDR(amount: number): string {
  return amount.toLocaleString('id-ID') + ' IDR';
}

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;

export function RedeemPointsModal({
  open,
  onClose,
  onConfirm,
  customerBalance,
  itemsTotal,
  config = DEFAULT_LOYALTY_CONFIG,
}: RedeemPointsModalProps): JSX.Element {
  const [vouchers, setVouchers] = useState(0);

  const owned = vouchersFromPoints(customerBalance, config);
  const max = maxRedeemableVouchers(customerBalance, itemsTotal, config);
  const points = vouchersToPoints(vouchers, config);
  const value = pointsToValue(points, config);

  const errors = useMemo(
    () => validateRedeem(points, customerBalance, itemsTotal, true, config),
    [points, customerBalance, itemsTotal, config],
  );

  const isValid = vouchers > 0 && errors.length === 0;

  function handleConfirm(): void {
    if (!isValid) return;
    onConfirm(points);
  }

  function handleOpenChange(o: boolean): void {
    if (!o) {
      setVouchers(0);
      onClose();
    }
  }

  return (
    <FullScreenModal open={open} onOpenChange={handleOpenChange} accessibleTitle="Use vouchers">
      <DialogPrimitive.Title asChild>
        <span className={cn(SR_ONLY)}>Use vouchers</span>
      </DialogPrimitive.Title>
      <DialogPrimitive.Description asChild>
        <span className={cn(SR_ONLY)}>Choose how many loyalty vouchers to use on this order.</span>
      </DialogPrimitive.Description>

      <header className="h-14 px-6 flex items-center justify-between border-b border-border-subtle bg-bg-elevated">
        <div>
          <h2 className="font-serif text-xl">Use vouchers</h2>
          <p className="text-xs text-text-secondary">
            Balance: <span className="font-mono font-semibold">{customerBalance.toLocaleString('id-ID')} pts</span>
            {' · '}
            {plural(owned, 'voucher')} of {formatIDR(config.voucherValue)} ({config.pointsPerVoucher} pts each)
          </p>
        </div>
      </header>

      <div className="flex-1 flex flex-col items-center justify-center gap-6 p-6">
        <div className="flex items-center gap-6">
          <Button
            variant="secondary"
            size="lg"
            aria-label="One voucher less"
            onClick={() => setVouchers((v) => Math.max(0, v - 1))}
            disabled={vouchers === 0}
          >
            <Minus className="h-5 w-5" aria-hidden />
          </Button>
          <div className="text-center min-w-[10rem]">
            <p className="text-xs uppercase tracking-widest text-text-secondary mb-1">Vouchers</p>
            <p className="font-mono text-4xl font-bold text-text-primary" aria-live="polite" data-testid="voucher-count">
              {vouchers}
            </p>
          </div>
          <Button
            variant="secondary"
            size="lg"
            aria-label="One voucher more"
            onClick={() => setVouchers((v) => Math.min(max, v + 1))}
            disabled={vouchers >= max}
          >
            <Plus className="h-5 w-5" aria-hidden />
          </Button>
        </div>

        <p className="text-sm text-text-secondary" aria-live="polite">
          {vouchers > 0
            ? <>= <span className="font-mono">{formatIDR(value)}</span> · {points.toLocaleString('id-ID')} pts</>
            : max > 0
              ? `Up to ${plural(max, 'voucher')} on this order.`
              : owned > 0
                ? 'The order total is below one voucher.'
                : `Not enough points: a voucher needs ${config.pointsPerVoucher} pts.`}
        </p>

        {vouchers > 0 && errors.length > 0 && (
          <div className="space-y-1" role="alert">
            {errors.map((e) => (
              <p key={e.code} className="text-red text-sm text-center">
                {e.message}
              </p>
            ))}
          </div>
        )}
      </div>

      <footer className="px-6 py-4 border-t border-border-subtle bg-bg-elevated flex justify-end gap-3">
        <Button variant="secondary" size="lg" onClick={onClose}>
          Cancel
        </Button>
        <Button
          variant="primary"
          size="lg"
          onClick={handleConfirm}
          disabled={!isValid}
          aria-disabled={!isValid}
        >
          Confirm
        </Button>
      </footer>
    </FullScreenModal>
  );
}
