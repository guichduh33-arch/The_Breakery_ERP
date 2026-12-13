// ADR-071 — EF staff-assistant : répond aux questions opérationnelles du staff
// depuis le back-office, en indonésien, à partir du guide et du contexte calculé
// par la base (RPC service_role). La clé ANTHROPIC_API_KEY est un secret de l'EF ;
// sans elle, chaque question est enregistrée en échec et l'employé en est averti.
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import Anthropic from 'npm:@anthropic-ai/sdk@1.20.0';
import { handleCors, jsonResponse } from '../_shared/cors.ts';
import { requireSession } from '../_shared/session-auth.ts';
import { getAdminClient } from '../_shared/supabase-admin.ts';
import { checkRateLimitDurable, getClientIp } from '../_shared/rate-limit.ts';
import { rateLimitedResponse } from '../_shared/responses.ts';
import { handleStaffAssistant } from './handler.ts';
import { askAssistant, type MessagesClient } from './assistant.ts';

const apiKey = Deno.env.get('ANTHROPIC_API_KEY');
const anthropic = apiKey ? new Anthropic({ apiKey }) as unknown as MessagesClient : null;

function noStore(response: Response): Response {
  response.headers.set('Cache-Control', 'private, no-store, max-age=0');
  return response;
}

serve(async (req) => {
  try {
    return noStore(await handleStaffAssistant(req, {
      cors: handleCors,
      json: jsonResponse,
      session: requireSession,
      rateLimit: async (request, sessionId) => {
        const ip = getClientIp(request);
        const result = await checkRateLimitDurable({ functionName: 'staff-assistant',
          bucketKey: `session:${sessionId}`, ipAddress: ip, maxPerWindow: 6, windowSec: 60 });
        return result.allowed ? null : rateLimitedResponse(result.retryAfterSec);
      },
      begin: (args) => getAdminClient().rpc('begin_staff_assistant_turn_v1', args),
      ask: (input) => askAssistant(anthropic, input),
      record: (args) => getAdminClient().rpc('record_staff_assistant_answer_v1', args),
    }));
  } catch {
    return noStore(jsonResponse({ error: 'assistant_unavailable' }, 503));
  }
});
