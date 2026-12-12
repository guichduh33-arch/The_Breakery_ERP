// ADR-070 — EF verify-po-invoice : lit la facture déposée sur un bon, la compare
// au bon et enregistre le contrôle (correction comprise) via les RPC service_role.
// La clé ANTHROPIC_API_KEY est un secret de l'EF ; sans elle, chaque lecture
// est enregistrée en échec `service_unavailable`.
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import Anthropic from 'npm:@anthropic-ai/sdk@1.20.0';
import { handleCors, jsonResponse } from '../_shared/cors.ts';
import { requireSession } from '../_shared/session-auth.ts';
import { getAdminClient } from '../_shared/supabase-admin.ts';
import { checkRateLimitDurable, getClientIp } from '../_shared/rate-limit.ts';
import { rateLimitedResponse } from '../_shared/responses.ts';
import { handleVerifyInvoice } from './handler.ts';
import { readInvoice, type MessagesClient } from './reader.ts';

const apiKey = Deno.env.get('ANTHROPIC_API_KEY');
const anthropic = apiKey ? new Anthropic({ apiKey }) as unknown as MessagesClient : null;

function noStore(response: Response): Response {
  response.headers.set('Cache-Control', 'private, no-store, max-age=0');
  return response;
}

serve(async (req) => {
  try {
    return noStore(await handleVerifyInvoice(req, {
      cors: handleCors,
      json: jsonResponse,
      session: requireSession,
      rateLimit: async (request, sessionId) => {
        const ip = getClientIp(request);
        const result = await checkRateLimitDurable({ functionName: 'verify-po-invoice',
          bucketKey: `session:${sessionId}`, ipAddress: ip, maxPerWindow: 10, windowSec: 60 });
        return result.allowed ? null : rateLimitedResponse(result.retryAfterSec);
      },
      begin: (args) => getAdminClient().rpc('begin_po_invoice_check_v1', args),
      download: async (path) => {
        const file = await getAdminClient().storage.from('purchase-invoices').download(path);
        if (file.error || !file.data) return null;
        return new Uint8Array(await file.data.arrayBuffer());
      },
      read: (bytes, mediaType, order) => readInvoice(anthropic, bytes, mediaType, order),
      record: (args) => getAdminClient().rpc('record_po_invoice_check_v1', args),
    }));
  } catch {
    return noStore(jsonResponse({ error: 'verification_unavailable' }, 503));
  }
});
