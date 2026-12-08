-- ADR-060 — Page Contrôles du propriétaire : notes « déjà expliqué » et garde SUPER_ADMIN.
-- Une note se rattache à la clé stable d'une alerte (contrôle:type:sujet), pour un jour
-- (business_day) ou de façon permanente (business_day NULL). Accès par RPC seulement.
--
-- Error map :
--   P0003 'unauthenticated'  — auth.uid() NULL.
--   P0003 'super_admin_only' — l'appelant n'est pas SUPER_ADMIN actif.
--   P0001 'key_required' / 'note_required' / 'note_too_long'.
--   P0002 'explanation_not_found'.

CREATE TABLE public.control_explanations (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  control_key  text NOT NULL CHECK (length(control_key) BETWEEN 3 AND 200),
  business_day date,
  note         text NOT NULL CHECK (length(btrim(note)) BETWEEN 1 AND 500),
  created_by   uuid NOT NULL REFERENCES public.user_profiles(id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  removed_by   uuid REFERENCES public.user_profiles(id),
  removed_at   timestamptz
);
CREATE UNIQUE INDEX control_explanations_active_uq
  ON public.control_explanations (control_key, coalesce(business_day, 'infinity'::date))
  WHERE removed_at IS NULL;
ALTER TABLE public.control_explanations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.control_explanations FROM PUBLIC, anon, authenticated;
-- Toute table publique sous RLS porte la policy RESTRICTIVE `pin_session_required`
-- (gardée par `pin_session_enforcement.test.sql`).
CREATE POLICY pin_session_required ON public.control_explanations AS RESTRICTIVE
  FOR ALL TO authenticated USING (public.request_has_active_pin_session_v1())
  WITH CHECK (public.request_has_active_pin_session_v1());
COMMENT ON TABLE public.control_explanations IS
  'ADR-060 — notes « déjà expliqué » des alertes de la page Contrôles. Lecture/écriture par RPC SUPER_ADMIN seulement.';

-- Garde commune : renvoie le user_profiles.id du SUPER_ADMIN appelant, ou lève.
CREATE FUNCTION public._controls_owner_v1() RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_uid uuid := auth.uid(); v_id uuid; v_role text;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'unauthenticated' USING ERRCODE = 'P0003'; END IF;
  SELECT id, role_code INTO v_id, v_role FROM public.user_profiles
   WHERE auth_user_id = v_uid AND deleted_at IS NULL LIMIT 1;
  IF v_role IS DISTINCT FROM 'SUPER_ADMIN' THEN
    RAISE EXCEPTION 'super_admin_only' USING ERRCODE = 'P0003';
  END IF;
  RETURN v_id;
END $$;

-- Pose (ou remplace) la note d'une clé. p_business_day NULL = permanente.
CREATE FUNCTION public.control_explanation_set_v1(p_control_key text, p_note text, p_business_day date DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_actor uuid := public._controls_owner_v1(); v_id uuid; v_note text := btrim(coalesce(p_note, ''));
BEGIN
  IF p_control_key IS NULL OR length(p_control_key) < 3 THEN RAISE EXCEPTION 'key_required' USING ERRCODE = 'P0001'; END IF;
  IF v_note = '' THEN RAISE EXCEPTION 'note_required' USING ERRCODE = 'P0001'; END IF;
  IF length(v_note) > 500 THEN RAISE EXCEPTION 'note_too_long' USING ERRCODE = 'P0001'; END IF;
  UPDATE public.control_explanations SET removed_at = now(), removed_by = v_actor
   WHERE control_key = p_control_key AND business_day IS NOT DISTINCT FROM p_business_day AND removed_at IS NULL;
  INSERT INTO public.control_explanations (control_key, business_day, note, created_by)
  VALUES (p_control_key, p_business_day, v_note, v_actor) RETURNING id INTO v_id;
  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  VALUES (v_actor, 'control.explanation_set', 'control_explanation', v_id,
          jsonb_build_object('control_key', p_control_key, 'business_day', p_business_day, 'note', v_note));
  RETURN v_id;
END $$;

CREATE FUNCTION public.control_explanation_remove_v1(p_id uuid)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_actor uuid := public._controls_owner_v1(); v_key text;
BEGIN
  UPDATE public.control_explanations SET removed_at = now(), removed_by = v_actor
   WHERE id = p_id AND removed_at IS NULL RETURNING control_key INTO v_key;
  IF v_key IS NULL THEN RAISE EXCEPTION 'explanation_not_found' USING ERRCODE = 'P0002'; END IF;
  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  VALUES (v_actor, 'control.explanation_removed', 'control_explanation', p_id, jsonb_build_object('control_key', v_key));
  RETURN true;
END $$;

-- Rattache à chaque alerte sa note active : celle du jour prime sur la permanente.
CREATE FUNCTION public._controls_attach_explanations_v1(p_findings jsonb, p_day date)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT coalesce(jsonb_agg(f || jsonb_build_object('explanation', (
    SELECT jsonb_build_object('id', e.id, 'note', e.note, 'permanent', e.business_day IS NULL,
                              'by', up.full_name, 'at', e.created_at)
      FROM public.control_explanations e LEFT JOIN public.user_profiles up ON up.id = e.created_by
     WHERE e.control_key = f->>'key' AND e.removed_at IS NULL
       AND (e.business_day IS NULL OR e.business_day = p_day)
     ORDER BY e.business_day NULLS LAST LIMIT 1))
   ORDER BY CASE f->>'sev' WHEN 'red' THEN 0 WHEN 'orange' THEN 1 ELSE 2 END, f->>'ctl',
            abs(coalesce((f->>'amount')::numeric, 0)) DESC), '[]'::jsonb)
  FROM jsonb_array_elements(coalesce(p_findings, '[]'::jsonb)) f
$$;

REVOKE ALL ON FUNCTION public._controls_owner_v1() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._controls_attach_explanations_v1(jsonb, date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.control_explanation_set_v1(text, text, date) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.control_explanation_remove_v1(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.control_explanation_set_v1(text, text, date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.control_explanation_remove_v1(uuid) TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
