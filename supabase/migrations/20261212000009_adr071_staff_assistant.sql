-- ADR-071 — assistant opérationnel du back-office.
--
-- 1. `staff_assistant_messages` : chaque question et chaque réponse, avec son
--    auteur. Ajout seul : aucune modification ni suppression, même pour
--    service_role. Lecture réservée au super admin, par RPC.
-- 2. `_staff_assistant_context_v1` : le seul accès de l'assistant aux données.
--    Un résumé borné, calculé pour l'employé qui pose la question : son rôle,
--    ses droits, ses quinze dernières actions (sans le contenu des
--    modifications), et la fiche ouverte (bon de commande ou dépense) si son
--    rôle peut déjà la lire.
-- 3. `begin_staff_assistant_turn_v1` / `record_staff_assistant_answer_v1` :
--    appelées par l'EF `staff-assistant` (service_role). L'historique renvoyé
--    à l'EF est relu ici, jamais fourni par le navigateur.
-- 4. `list_staff_assistant_conversations_v1` / `get_staff_assistant_conversation_v1` :
--    lecture de l'historique, super admin seulement.

-- ─── 1. Table des échanges ──────────────────────────────────────────────────
CREATE TABLE public.staff_assistant_messages (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Ordre d'écriture : deux messages d'une même transaction ont la même date.
  seq             bigint GENERATED ALWAYS AS IDENTITY,
  conversation_id uuid NOT NULL,
  profile_id      uuid NOT NULL REFERENCES public.user_profiles(id),
  session_id      uuid NOT NULL,
  role            text NOT NULL CHECK (role IN ('user', 'assistant')),
  content         text NOT NULL CHECK (length(content) <= 8000),
  reply_to        uuid UNIQUE REFERENCES public.staff_assistant_messages(id),
  idempotency_key uuid UNIQUE,
  route           text CHECK (route IS NULL OR length(route) <= 200),
  context         jsonb,
  outcome         text CHECK (outcome IS NULL OR outcome IN ('answered', 'refused', 'failed')),
  model           text CHECK (model IS NULL OR length(model) <= 100),
  usage           jsonb,
  created_at      timestamptz NOT NULL DEFAULT now(),
  -- Une question porte sa clé ; une réponse porte la question à laquelle elle répond.
  CONSTRAINT staff_assistant_messages_shape CHECK (
    (role = 'user' AND reply_to IS NULL AND idempotency_key IS NOT NULL AND outcome IS NULL)
    OR (role = 'assistant' AND reply_to IS NOT NULL AND idempotency_key IS NULL AND outcome IS NOT NULL))
);
CREATE INDEX staff_assistant_messages_conversation_idx
  ON public.staff_assistant_messages (conversation_id, seq);
CREATE INDEX staff_assistant_messages_profile_idx
  ON public.staff_assistant_messages (profile_id, created_at DESC);

ALTER TABLE public.staff_assistant_messages ENABLE ROW LEVEL SECURITY;
-- Policy restrictive standard (session PIN). Aucune policy permissive :
-- lecture par les RPC du super admin, écriture par les RPC de l'EF.
CREATE POLICY pin_session_required ON public.staff_assistant_messages
 AS RESTRICTIVE FOR ALL TO authenticated
 USING (public.request_has_active_pin_session_v1())
 WITH CHECK (public.request_has_active_pin_session_v1());
REVOKE ALL ON public.staff_assistant_messages FROM PUBLIC, anon, authenticated;
REVOKE UPDATE, DELETE, TRUNCATE ON public.staff_assistant_messages FROM service_role;
COMMENT ON TABLE public.staff_assistant_messages IS
  'ADR-071 : questions du staff à l''assistant du back-office et réponses. Ajout seul ; '
  'écriture par l''EF staff-assistant, lecture par le super admin (RPC).';

-- ─── 2. Contexte serveur, borné ─────────────────────────────────────────────
CREATE FUNCTION public._staff_assistant_context_v1(
  p_profile uuid, p_auth uuid, p_entity_type text, p_entity_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me     jsonb;
  v_recent jsonb;
  v_entity jsonb := NULL;
  v_check  jsonb;
BEGIN
  SELECT jsonb_build_object(
           'full_name', u.full_name,
           'role', COALESCE(r.name, u.role_code),
           'is_owner', u.role_code = 'SUPER_ADMIN',
           'permissions', COALESCE((SELECT jsonb_agg(pm.code ORDER BY pm.code)
                                      FROM public.permissions pm
                                     WHERE public.has_permission(p_auth, pm.code)), '[]'::jsonb))
    INTO v_me
    FROM public.user_profiles u LEFT JOIN public.roles r ON r.code = u.role_code
   WHERE u.id = p_profile;

  -- Ses propres actions : nom, objet, date. Jamais `metadata` ni `payload`.
  SELECT COALESCE(jsonb_agg(jsonb_build_object('action', a.action, 'object', a.entity_type,
                                               'at', a.created_at) ORDER BY a.created_at DESC), '[]'::jsonb)
    INTO v_recent
    FROM (SELECT action, entity_type, created_at FROM public.audit_logs
           WHERE actor_id = p_profile ORDER BY created_at DESC LIMIT 15) a;

  IF p_entity_type = 'purchase_order' AND p_entity_id IS NOT NULL THEN
    IF NOT public.has_permission(p_auth, 'purchasing.po.read') THEN
      v_entity := jsonb_build_object('type', p_entity_type, 'available', false, 'reason', 'not_permitted');
    ELSE
      v_check := public._po_invoice_verification_v1(p_entity_id);
      SELECT jsonb_build_object(
               'type', 'purchase_order', 'available', true,
               'number', p.po_number, 'status', p.status, 'payment_terms', p.payment_terms,
               'order_date', p.order_date, 'expected_date', p.expected_date,
               'received_date', p.received_date, 'supplier', s.name,
               'total_amount', p.total_amount,
               'paid_amount', (SELECT COALESCE(sum(pp.amount), 0) FROM public.purchase_payments pp
                                WHERE pp.purchase_order_id = p.id AND pp.reversal_of_id IS NULL
                                  AND NOT EXISTS (SELECT 1 FROM public.purchase_payments r
                                                   WHERE r.reversal_of_id = pp.id)),
               'active_receipts', (SELECT count(*) FROM public.goods_receipt_notes g
                                    WHERE g.po_id = p.id AND g.cancelled_at IS NULL),
               'line_count', (SELECT count(*) FROM public.purchase_order_items i WHERE i.po_id = p.id),
               'invoice_attached', p.invoice_path IS NOT NULL,
               'invoice_check', CASE WHEN v_check IS NULL THEN NULL ELSE jsonb_build_object(
                  'exempt', v_check->'exempt', 'verified', v_check->'verified',
                  'stale', v_check->'stale',
                  'latest_status', v_check#>'{latest,status}',
                  'latest_reasons', v_check#>'{latest,reasons}',
                  'latest_message', v_check#>'{latest,message}') END)
        INTO v_entity
        FROM public.purchase_orders p LEFT JOIN public.suppliers s ON s.id = p.supplier_id
       WHERE p.id = p_entity_id AND p.deleted_at IS NULL;
      v_entity := COALESCE(v_entity, jsonb_build_object('type', p_entity_type, 'available', false,
                                                        'reason', 'not_found'));
    END IF;
  ELSIF p_entity_type = 'expense' AND p_entity_id IS NOT NULL THEN
    -- Même règle de lecture que la RLS de `expenses`.
    SELECT jsonb_build_object(
             'type', 'expense', 'available', true,
             'number', e.expense_number, 'status', e.status,
             'amount', e.amount, 'vat_amount', e.vat_amount,
             'payment_method', e.payment_method, 'expense_date', e.expense_date,
             'category', c.name, 'receipt_attached', e.receipt_url IS NOT NULL,
             'receipt_exempt', COALESCE(e.invoice_exempt, false) OR COALESCE(e.is_historical_import, false),
             'created_by_you', e.created_by = p_profile,
             'submitted_at', e.submitted_at,
             'required_steps', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
                                   'label', st->'label', 'role_codes', st->'role_codes')), '[]'::jsonb)
                                  FROM jsonb_array_elements(COALESCE(e.required_approval_steps_snapshot,
                                                                     '[]'::jsonb)) st),
             'current_step', e.current_approval_step, 'auto_approved', e.auto_approved,
             'approvals_done', (SELECT count(*) FROM public.expense_approvals a WHERE a.expense_id = e.id),
             'you_already_approved', EXISTS (SELECT 1 FROM public.expense_approvals a
                                              WHERE a.expense_id = e.id AND a.approver_user_id = p_profile),
             'rejected_reason', e.rejected_reason)
      INTO v_entity
      FROM public.expenses e LEFT JOIN public.expense_categories c ON c.id = e.category_id
     WHERE e.id = p_entity_id AND e.deleted_at IS NULL
       AND (public.has_permission(p_auth, 'expenses.read')
            OR public.has_permission(p_auth, 'expenses.manage')
            OR e.created_by = p_profile);
    -- Introuvable et interdit se confondent : l'existence d'une dépense d'autrui ne se devine pas.
    v_entity := COALESCE(v_entity, jsonb_build_object('type', p_entity_type, 'available', false,
                                                      'reason', 'not_found_or_not_permitted'));
  END IF;

  RETURN jsonb_build_object('me', v_me, 'recent_actions', v_recent, 'open_record', v_entity);
END $function$;

-- ─── 3. Tour de conversation (EF, service_role) ─────────────────────────────
CREATE FUNCTION public.begin_staff_assistant_turn_v1(
  p_session_id uuid, p_conversation_id uuid, p_idempotency_key uuid, p_question text,
  p_route text, p_client_context jsonb, p_entity_type text, p_entity_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_q       text := btrim(COALESCE(p_question, ''));
  v_profile uuid;
  v_auth    uuid;
  v_prior   public.staff_assistant_messages%ROWTYPE;
  v_answer  public.staff_assistant_messages%ROWTYPE;
  v_owner   uuid;
  v_ctx     jsonb;
  v_id      uuid;
  v_history jsonb;
BEGIN
  IF p_session_id IS NULL OR p_conversation_id IS NULL OR p_idempotency_key IS NULL
     OR (p_route IS NOT NULL AND length(p_route) > 200)
     OR (p_client_context IS NOT NULL AND (jsonb_typeof(p_client_context) <> 'object'
                                           OR length(p_client_context::text) > 4000))
     OR (p_entity_type IS NOT NULL AND p_entity_type NOT IN ('purchase_order', 'expense')) THEN
    RAISE EXCEPTION 'invalid_request' USING ERRCODE = '22023';
  END IF;
  IF length(v_q) = 0 OR length(v_q) > 1000 THEN
    RAISE EXCEPTION 'question_invalid' USING ERRCODE = '22023';
  END IF;

  SELECT u.id, u.auth_user_id INTO v_profile, v_auth
    FROM public.user_sessions s JOIN public.user_profiles u ON u.id = s.user_id
   WHERE s.id = p_session_id AND u.deleted_at IS NULL AND u.is_active;
  IF v_auth IS NULL OR NOT public.is_pin_session_active_v1(p_session_id, v_auth) THEN
    RAISE EXCEPTION 'session_expired' USING ERRCODE = 'PT401';
  END IF;

  SELECT * INTO v_prior FROM public.staff_assistant_messages WHERE idempotency_key = p_idempotency_key;
  IF FOUND THEN
    IF v_prior.profile_id IS DISTINCT FROM v_profile
       OR v_prior.conversation_id IS DISTINCT FROM p_conversation_id
       OR v_prior.content IS DISTINCT FROM v_q THEN
      RAISE EXCEPTION 'assistant_key_conflict' USING ERRCODE = '22023';
    END IF;
    SELECT * INTO v_answer FROM public.staff_assistant_messages WHERE reply_to = v_prior.id;
    IF FOUND THEN
      RETURN jsonb_build_object('replay', true, 'message_id', v_prior.id,
                                'answer', v_answer.content, 'outcome', v_answer.outcome);
    END IF;
    -- Question enregistrée sans réponse. Récente, un autre appel la traite
    -- peut-être encore (même clé envoyée deux fois) : pas de second appel au
    -- modèle. Au-delà du délai d'un appel (60 s), la réponse est perdue : on
    -- reprend avec le contexte figé alors.
    IF v_prior.created_at > now() - interval '90 seconds' THEN
      RAISE EXCEPTION 'assistant_busy' USING ERRCODE = 'P0001';
    END IF;
    v_id := v_prior.id;
    v_ctx := v_prior.context;
  ELSE
    SELECT profile_id INTO v_owner FROM public.staff_assistant_messages
     WHERE conversation_id = p_conversation_id LIMIT 1;
    IF FOUND AND v_owner IS DISTINCT FROM v_profile THEN
      RAISE EXCEPTION 'conversation_not_found' USING ERRCODE = 'P0002';
    END IF;
    IF (SELECT count(*) FROM public.staff_assistant_messages
         WHERE conversation_id = p_conversation_id AND role = 'user') >= 20 THEN
      RAISE EXCEPTION 'conversation_too_long' USING ERRCODE = 'P0001';
    END IF;
    IF (SELECT count(*) FROM public.staff_assistant_messages
         WHERE profile_id = v_profile AND role = 'user'
           AND created_at > now() - interval '24 hours') >= 100 THEN
      RAISE EXCEPTION 'daily_limit_reached' USING ERRCODE = 'P0001';
    END IF;

    v_ctx := jsonb_build_object(
      'client', COALESCE(p_client_context, '{}'::jsonb),
      'server', public._staff_assistant_context_v1(v_profile, v_auth, p_entity_type, p_entity_id));
    BEGIN
      INSERT INTO public.staff_assistant_messages
        (conversation_id, profile_id, session_id, role, content, idempotency_key, route, context)
      VALUES (p_conversation_id, v_profile, p_session_id, 'user', v_q, p_idempotency_key, p_route, v_ctx)
      RETURNING id INTO v_id;
    EXCEPTION WHEN unique_violation THEN
      -- Même clé envoyée deux fois en parallèle : la seconde attend de rejouer.
      RAISE EXCEPTION 'assistant_busy' USING ERRCODE = 'P0001';
    END;
  END IF;

  -- Tours précédents ayant reçu une réponse, du plus ancien au plus récent (dix au plus).
  SELECT COALESCE(jsonb_agg(jsonb_build_object('question', t.q, 'answer', t.a) ORDER BY t.seq), '[]'::jsonb)
    INTO v_history
    FROM (SELECT q.content AS q, a.content AS a, q.seq
            FROM public.staff_assistant_messages q
            JOIN public.staff_assistant_messages a ON a.reply_to = q.id
           WHERE q.conversation_id = p_conversation_id AND q.role = 'user' AND q.id <> v_id
             AND a.outcome IN ('answered', 'refused')
           ORDER BY q.seq DESC LIMIT 10) t;

  RETURN jsonb_build_object('replay', false, 'message_id', v_id, 'context', v_ctx,
                            'history', v_history);
END $function$;

CREATE FUNCTION public.record_staff_assistant_answer_v1(
  p_session_id uuid, p_message_id uuid, p_content text, p_outcome text, p_model text, p_usage jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  q        public.staff_assistant_messages%ROWTYPE;
  v_answer public.staff_assistant_messages%ROWTYPE;
BEGIN
  IF p_session_id IS NULL OR p_message_id IS NULL OR p_content IS NULL
     OR length(p_content) > 8000 OR p_outcome IS NULL
     OR p_outcome NOT IN ('answered', 'refused', 'failed')
     OR (p_usage IS NOT NULL AND jsonb_typeof(p_usage) <> 'object') THEN
    RAISE EXCEPTION 'invalid_request' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO q FROM public.staff_assistant_messages
   WHERE id = p_message_id AND role = 'user' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'message_not_found' USING ERRCODE = 'P0002'; END IF;
  -- La réponse revient à l'auteur de la question, même après une reconnexion.
  IF NOT EXISTS (SELECT 1 FROM public.user_sessions s
                  WHERE s.id = p_session_id AND s.user_id = q.profile_id) THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_answer FROM public.staff_assistant_messages WHERE reply_to = q.id;
  IF FOUND THEN
    RETURN jsonb_build_object('ok', true, 'replay', true, 'answer', v_answer.content,
                              'outcome', v_answer.outcome);
  END IF;
  INSERT INTO public.staff_assistant_messages
    (conversation_id, profile_id, session_id, role, content, reply_to, outcome, model, usage)
  VALUES (q.conversation_id, q.profile_id, p_session_id, 'assistant', p_content, q.id,
          p_outcome, left(p_model, 100), p_usage);
  RETURN jsonb_build_object('ok', true, 'replay', false, 'answer', p_content, 'outcome', p_outcome);
END $function$;

-- ─── 4. Historique, super admin seulement ───────────────────────────────────
CREATE FUNCTION public._staff_assistant_owner_gate_v1()
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT public.request_has_active_pin_session_v1()
     OR NOT public.is_business_owner_v1() THEN
    RAISE EXCEPTION 'super_admin_only' USING ERRCODE = '42501';
  END IF;
END $function$;

CREATE FUNCTION public.list_staff_assistant_conversations_v1(
  p_limit integer DEFAULT 50, p_before timestamptz DEFAULT NULL)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_limit integer := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 100);
BEGIN
  PERFORM public._staff_assistant_owner_gate_v1();
  RETURN COALESCE((
    SELECT jsonb_agg(row_to_json(c)::jsonb ORDER BY c.last_at DESC)
      FROM (SELECT m.conversation_id,
                   u.full_name AS author, u.role_code AS author_role,
                   min(m.created_at) AS started_at, max(m.created_at) AS last_at,
                   count(*) FILTER (WHERE m.role = 'user') AS questions,
                   count(*) FILTER (WHERE m.outcome = 'refused') AS refused,
                   count(*) FILTER (WHERE m.outcome = 'failed') AS failed,
                   left((array_agg(m.content ORDER BY m.seq) FILTER (WHERE m.role = 'user'))[1], 200)
                     AS first_question
              FROM public.staff_assistant_messages m
              JOIN public.user_profiles u ON u.id = m.profile_id
             GROUP BY m.conversation_id, u.full_name, u.role_code
            HAVING p_before IS NULL OR max(m.created_at) < p_before
             ORDER BY max(m.created_at) DESC
             LIMIT v_limit) c), '[]'::jsonb);
END $function$;

CREATE FUNCTION public.get_staff_assistant_conversation_v1(p_conversation_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  PERFORM public._staff_assistant_owner_gate_v1();
  IF p_conversation_id IS NULL THEN
    RAISE EXCEPTION 'invalid_request' USING ERRCODE = '22023';
  END IF;
  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
             'id', m.id, 'role', m.role, 'content', m.content, 'outcome', m.outcome,
             'route', m.route, 'context', m.context, 'created_at', m.created_at,
             'author', u.full_name) ORDER BY m.seq)
      FROM public.staff_assistant_messages m
      JOIN public.user_profiles u ON u.id = m.profile_id
     WHERE m.conversation_id = p_conversation_id), '[]'::jsonb);
END $function$;

-- ─── 5. Droits ───────────────────────────────────────────────────────────────
REVOKE ALL ON FUNCTION public._staff_assistant_context_v1(uuid, uuid, text, uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public._staff_assistant_owner_gate_v1() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.begin_staff_assistant_turn_v1(uuid, uuid, uuid, text, text, jsonb, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.begin_staff_assistant_turn_v1(uuid, uuid, uuid, text, text, jsonb, text, uuid) TO service_role;
REVOKE ALL ON FUNCTION public.record_staff_assistant_answer_v1(uuid, uuid, text, text, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_staff_assistant_answer_v1(uuid, uuid, text, text, text, jsonb) TO service_role;
REVOKE ALL ON FUNCTION public.list_staff_assistant_conversations_v1(integer, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_staff_assistant_conversations_v1(integer, timestamptz) TO authenticated;
REVOKE ALL ON FUNCTION public.get_staff_assistant_conversation_v1(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_staff_assistant_conversation_v1(uuid) TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
