-- Réception d'un bon de commande quand le stock reste sous zéro.
--
-- La vente peut faire passer le stock sous zéro. La réception appelait la
-- primitive de mouvement sans `p_allow_negative` : quand la quantité reçue ne
-- suffisait pas à ramener le stock à zéro, l'entrée était refusée avec
-- `insufficient_stock`. Une réception fait toujours monter le stock ; elle ne
-- doit pas être refusée pour un déficit déjà présent. Les sorties gardent leur
-- contrôle : la primitive n'est pas modifiée.
--
-- Coût moyen : inchangé. Sur un stock nul ou négatif, le déclencheur reprend le
-- coût de la réception (ADR-042).
--
-- Méthode : la nouvelle version part du corps live (`pg_get_functiondef`), dont
-- l'empreinte md5 est contrôlée d'abord ; dev et prod portaient la même le
-- 2026-12-31. Chaque remplacement doit s'appliquer exactement une fois, sinon
-- la migration échoue.
--
--   receive_purchase_order_v9 -> receive_purchase_order_v10

ALTER DEFAULT PRIVILEGES FOR ROLE postgres REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

DO $bump$
DECLARE
  v_def text := pg_get_functiondef('public.receive_purchase_order_v9(uuid, jsonb, uuid)'::regprocedure);
  v_pairs text[][] := ARRAY[
    ['public.receive_purchase_order_v9(', 'public.receive_purchase_order_v10('],
    [$q$'rpc_version',        'v9'$q$, $q$'rpc_version',        'v10'$q$],
    [$q$p_to_section_id   := NULL,$q$,
     $q$p_to_section_id   := NULL,
      -- Une entrée n'est jamais refusée pour un déficit déjà présent.
      p_allow_negative  := true,$q$]
  ];
  i int;
BEGIN
  IF md5(v_def) <> 'fc805bbd292d99854cdfb1edec4d49e0' THEN
    RAISE EXCEPTION 'definition_drift: receive_purchase_order_v9';
  END IF;
  FOR i IN 1 .. array_length(v_pairs, 1) LOOP
    IF (length(v_def) - length(replace(v_def, v_pairs[i][1], ''))) / length(v_pairs[i][1]) <> 1 THEN
      RAISE EXCEPTION 'replacement_not_unique: %', v_pairs[i][1];
    END IF;
    v_def := replace(v_def, v_pairs[i][1], v_pairs[i][2]);
  END LOOP;
  IF left(v_def, 26) <> 'CREATE OR REPLACE FUNCTION' THEN
    RAISE EXCEPTION 'unexpected_header: receive_purchase_order_v9';
  END IF;
  EXECUTE 'CREATE FUNCTION' || substr(v_def, 27);
END $bump$;

REVOKE EXECUTE ON FUNCTION public.receive_purchase_order_v10(uuid, jsonb, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.receive_purchase_order_v10(uuid, jsonb, uuid) TO authenticated, service_role;

-- Retrait de l'ancienne version : les appelants passent à la nouvelle.
DROP FUNCTION public.receive_purchase_order_v9(uuid, jsonb, uuid);
