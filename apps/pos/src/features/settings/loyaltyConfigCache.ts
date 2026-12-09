// apps/pos/src/features/settings/loyaltyConfigCache.ts
//
// ADR-064 — accès hors React aux réglages fidélité (store du panier, diffusion
// vers l'écran client, reçu). Lit le cache de useLoyaltyConfig ; tant qu'il est
// vide, les valeurs de l'ADR. Module sans Supabase : le store peut l'importer.

import type { QueryClient } from '@tanstack/react-query';
import { DEFAULT_LOYALTY_CONFIG, type LoyaltyConfig } from '@breakery/domain';
import { queryClient } from '@/lib/queryClient';

export const LOYALTY_CONFIG_KEY = ['business-config', 'loyalty-config'] as const;

export function readLoyaltyConfig(client: QueryClient = queryClient): LoyaltyConfig {
  return client.getQueryData<LoyaltyConfig>(LOYALTY_CONFIG_KEY) ?? DEFAULT_LOYALTY_CONFIG;
}
