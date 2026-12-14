-- ADR-072 — Code Wi-Fi client imprimé sur le ticket de caisse.
--
-- Réserve de codes du portail Wi-Fi clients, créés par lots dans le contrôleur
-- Omada et importés par un script local (scripts/release/wifi-vouchers.mjs).
-- Une vente payée réserve un code au moment d'imprimer son ticket ; une
-- réimpression rend le même code. Réserve vide : la RPC rend NULL et le ticket
-- s'imprime sans ligne Wi-Fi.
--
-- La table reste privée : aucun droit direct pour anon ni authenticated, RLS
-- active avec la seule policy PIN restrictive standard. Import réservé à
-- service_role, réservation par la RPC SECURITY DEFINER gardée par
-- `payments.process`.

CREATE TABLE public.wifi_vouchers (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code text NOT NULL UNIQUE CHECK (code ~ '^[A-Za-z0-9]{4,16}$'),
  ssid text NOT NULL CHECK (char_length(ssid) BETWEEN 1 AND 32),
  batch_label text NOT NULL CHECK (char_length(batch_label) BETWEEN 1 AND 64),
  valid_until timestamptz NOT NULL,
  imported_at timestamptz NOT NULL DEFAULT now(),
  order_id uuid UNIQUE REFERENCES public.orders(id) ON DELETE RESTRICT,
  claimed_at timestamptz,
  CONSTRAINT wifi_vouchers_claim_pair CHECK ((order_id IS NULL) = (claimed_at IS NULL))
);

COMMENT ON TABLE public.wifi_vouchers IS
  'ADR-072 — codes du portail Wi-Fi clients. Un code réservé par une vente payée reste lié à elle.';

CREATE INDEX wifi_vouchers_available_idx
  ON public.wifi_vouchers (valid_until, id)
  WHERE order_id IS NULL;

ALTER TABLE public.wifi_vouchers ENABLE ROW LEVEL SECURITY;
-- Policy restrictive standard (session PIN). Aucune policy permissive :
-- accès par les seules RPC SECURITY DEFINER ci-dessous.
CREATE POLICY pin_session_required ON public.wifi_vouchers
  AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.request_has_active_pin_session_v1()))
  WITH CHECK ((SELECT public.request_has_active_pin_session_v1()));
REVOKE ALL ON TABLE public.wifi_vouchers FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.wifi_vouchers TO service_role;

-- Import d'un lot : ajoute les codes absents, ignore les doublons (un lot
-- relu deux fois n'ajoute rien). Rend le nombre de codes ajoutés.
CREATE FUNCTION public.import_wifi_vouchers_v1(
  p_batch_label text,
  p_ssid text,
  p_valid_until timestamptz,
  p_codes text[]
) RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_count integer;
BEGIN
  IF p_batch_label IS NULL OR p_ssid IS NULL OR p_valid_until IS NULL OR p_codes IS NULL THEN
    RAISE EXCEPTION 'wifi_batch_required' USING ERRCODE = '22023';
  END IF;
  IF p_valid_until <= now() THEN
    RAISE EXCEPTION 'wifi_batch_expired' USING ERRCODE = '22023';
  END IF;
  IF cardinality(p_codes) > 2000 THEN
    RAISE EXCEPTION 'wifi_batch_too_large' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.wifi_vouchers (code, ssid, batch_label, valid_until)
  SELECT DISTINCT c, p_ssid, p_batch_label, p_valid_until
  FROM unnest(p_codes) AS c
  ON CONFLICT (code) DO NOTHING;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$function$;

COMMENT ON FUNCTION public.import_wifi_vouchers_v1(text, text, timestamptz, text[]) IS
  'ADR-072 — import d''un lot de codes Wi-Fi par le script local (service_role seulement).';

-- Réservation d'un code pour une vente payée. Idempotente par vente : une
-- réimpression rend le même code. Rend NULL si la vente n'est pas payée ou si
-- la réserve n'a plus de code valable au moins 15 minutes.
CREATE FUNCTION public.claim_wifi_voucher_v1(p_order_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_status public.order_status;
  v_row public.wifi_vouchers%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_permission(auth.uid(), 'payments.process') THEN
    RAISE EXCEPTION 'permission_denied: payments.process' USING ERRCODE = 'P0003';
  END IF;
  IF p_order_id IS NULL THEN
    RAISE EXCEPTION 'order_required' USING ERRCODE = '22023';
  END IF;

  SELECT status INTO v_status FROM public.orders WHERE id = p_order_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_row FROM public.wifi_vouchers WHERE order_id = p_order_id;
  IF FOUND THEN
    RETURN jsonb_build_object('code', v_row.code, 'ssid', v_row.ssid, 'valid_until', v_row.valid_until);
  END IF;

  IF v_status <> 'paid' THEN
    RETURN NULL;
  END IF;

  BEGIN
    UPDATE public.wifi_vouchers w
       SET order_id = p_order_id, claimed_at = now()
     WHERE w.id = (
       SELECT a.id FROM public.wifi_vouchers a
        WHERE a.order_id IS NULL
          AND a.valid_until > now() + interval '15 minutes'
        ORDER BY a.valid_until, a.id
        LIMIT 1
        FOR UPDATE SKIP LOCKED
     )
    RETURNING * INTO v_row;
  EXCEPTION WHEN unique_violation THEN
    -- Deux impressions simultanées de la même vente : la première a gagné.
    SELECT * INTO v_row FROM public.wifi_vouchers WHERE order_id = p_order_id;
  END;

  IF v_row.id IS NULL THEN
    RETURN NULL;
  END IF;
  RETURN jsonb_build_object('code', v_row.code, 'ssid', v_row.ssid, 'valid_until', v_row.valid_until);
END;
$function$;

COMMENT ON FUNCTION public.claim_wifi_voucher_v1(uuid) IS
  'ADR-072 — réserve un code Wi-Fi pour une vente payée ; rend le même code à la réimpression, NULL si réserve vide.';

REVOKE ALL ON FUNCTION public.import_wifi_vouchers_v1(text, text, timestamptz, text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.import_wifi_vouchers_v1(text, text, timestamptz, text[]) TO service_role;

REVOKE ALL ON FUNCTION public.claim_wifi_voucher_v1(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_wifi_voucher_v1(uuid) TO authenticated;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
