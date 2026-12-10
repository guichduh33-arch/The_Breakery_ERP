-- 20261210000001_combo_group_assignment.sql
--
-- Contrôle des groupes d'un combo : chaque pièce choisie compte pour UN seul
-- groupe.
--
-- Constat du 2026-12-10 en production : le combo « Morning Delight » a quatre
-- groupes requis (min 1, max 1) qui proposent presque tous les mêmes
-- viennoiseries. L'ancien contrôle comptait, pour chaque groupe, toutes les
-- pièces du panier qui figurent parmi ses options : avec quatre viennoiseries,
-- « choice 1 » en voyait quatre et refusait (« allows at most 1 option(s),
-- got 4 »). Toute vente caisse de ce combo échouait depuis le 2026-11-13 ;
-- le chemin tablette tolérait l'erreur et facturait le prix client.
--
-- Nouvelle règle : la sélection est valide s'il existe une affectation de
-- chaque pièce à un groupe dont elle est une option, telle que chaque groupe
-- reçoive entre min_select et max_select pièces. Pour des groupes disjoints,
-- l'affectation est unique et le verdict est identique à l'ancien contrôle.
-- Seuls les combos à options partagées entre groupes changent de verdict, et
-- dans les deux sens : un panier où une même pièce « remplissait » plusieurs
-- groupes à la fois (ex. une seule viennoiserie pour un combo de quatre) était
-- accepté et devient refusé. Relevé en production le 2026-12-10 : deux combos
-- seulement partagent des options, « Morning Delight » (quatre groupes 1/1)
-- et « Morning Delight 5 » (1/3 et 1/2) ; sous leur configuration actuelle,
-- l'ancien contrôle refusait tout panier complet et n'acceptait que ces
-- paniers incomplets. Le refus nouveau est le comportement voulu.
--
-- Hors périmètre, inchangé : la surcharge d'une pièce reste lue sur la
-- première option trouvée (LIMIT 1), comme avant. Les combos à options
-- partagées ont aujourd'hui des surcharges nulles.
--
-- Remplacement EN PLACE de `_resolve_combo_price_v1` : helper interne
-- (préfixe `_`, EXECUTE réservé à postgres et service_role, aucun appel
-- applicatif direct). Précédents du dépôt : `_record_sale_stock_v1`, et cette
-- même fonction (20260730000002, 20260731000001, ADR-017). Même
-- signature, même type de retour, mêmes codes d'erreur ; les sept appelants
-- (paiement caisse, envoi comptoir, tablette, prix de ligne) ne changent pas.
-- Corps repris du `pg_get_functiondef` live (md5 identique dev/prod le
-- 2026-12-10) ; seule la boucle finale de contrôle des groupes change.

-- ---------------------------------------------------------------------------
-- Recherche d'une affectation, par programmation dynamique sur les comptes.
--
-- Un état est le vecteur des pièces déjà affectées à chaque groupe. On part
-- du vecteur nul ; chaque pièce, dans l'ordre du panier, fait passer chaque
-- état à tous ses successeurs (un groupe dont la pièce est option et qui n'a
-- pas atteint son maximum). Les états identiques sont fusionnés et ceux dont
-- le déficit des minima dépasse les pièces restantes sont écartés. La
-- sélection est valide si un état final atteint tous les minima.
--
-- Coût borné : au plus `c_max_pieces` pièces et au plus `c_max_states` états
-- par étape ; au-delà, le helper répond faux et l'appelant refuse
-- (combo_group_violation). Les combos réels comptent au plus cinq pièces
-- (relevé production du 2026-12-10) : Morning Delight, quatre groupes 1/1,
-- n'a jamais plus de seize états. Aucune récursion ; les options sont
-- chargées une seule fois.
--
-- Une version antérieure non publiée de ce helper (signature à six
-- tableaux, appliquée sur la base de dev seulement le 2026-12-10) est
-- retirée ici.
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public._combo_groups_assignable_v1(uuid[], int, uuid[], int[], int[], int[]);

CREATE OR REPLACE FUNCTION public._combo_groups_assignable_v1(
  p_combo_product_id uuid,
  p_pieces           uuid[]
)
  RETURNS boolean
  LANGUAGE plpgsql
  STABLE SECURITY DEFINER
  SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  c_max_pieces CONSTANT int := 32;
  c_max_states CONSTANT int := 2000;
  v_n          int := COALESCE(array_length(p_pieces, 1), 0);
  v_g          int;
  v_mins       int[];
  v_maxs       int[];
  v_opts       jsonb;
  v_states     text[];
  v_next       text[];
  v_state      text;
  v_counts     int[];
  v_cand       int[];
  v_deficit    int;
  v_pos        int;
  v_i          int;
  v_j          int;
BEGIN
  IF v_n > c_max_pieces THEN
    RETURN false;
  END IF;

  -- Groupes dans un ordre stable, avec leurs options.
  SELECT COALESCE(array_agg(g.min_select ORDER BY g.sort_order, g.id), '{}'),
         COALESCE(array_agg(g.max_select ORDER BY g.sort_order, g.id), '{}'),
         COALESCE(jsonb_agg(
           (SELECT COALESCE(jsonb_agg(DISTINCT o.component_product_id::text), '[]'::jsonb)
              FROM combo_group_options o WHERE o.group_id = g.id)
           ORDER BY g.sort_order, g.id), '[]'::jsonb)
    INTO v_mins, v_maxs, v_opts
    FROM combo_groups g
   WHERE g.combo_product_id = p_combo_product_id;

  v_g := COALESCE(array_length(v_mins, 1), 0);
  IF v_g = 0 THEN
    RETURN v_n = 0;
  END IF;

  v_states := ARRAY[array_to_string(array_fill(0, ARRAY[v_g]), ',')];

  FOR v_pos IN 1..v_n LOOP
    v_next := '{}';
    FOREACH v_state IN ARRAY v_states LOOP
      v_counts := string_to_array(v_state, ',')::int[];
      FOR v_i IN 1..v_g LOOP
        IF v_counts[v_i] < v_maxs[v_i]
           AND (v_opts -> (v_i - 1)) ? p_pieces[v_pos]::text
        THEN
          v_cand := v_counts;
          v_cand[v_i] := v_cand[v_i] + 1;
          v_deficit := 0;
          FOR v_j IN 1..v_g LOOP
            v_deficit := v_deficit + GREATEST(v_mins[v_j] - v_cand[v_j], 0);
          END LOOP;
          IF v_deficit <= v_n - v_pos THEN
            v_next := v_next || array_to_string(v_cand, ',');
          END IF;
        END IF;
      END LOOP;
    END LOOP;

    SELECT COALESCE(array_agg(DISTINCT s), '{}') INTO v_states FROM unnest(v_next) AS s;
    IF cardinality(v_states) = 0 OR cardinality(v_states) > c_max_states THEN
      RETURN false;
    END IF;
  END LOOP;

  -- État final : tous les minima atteints.
  FOREACH v_state IN ARRAY v_states LOOP
    v_counts := string_to_array(v_state, ',')::int[];
    v_deficit := 0;
    FOR v_j IN 1..v_g LOOP
      v_deficit := v_deficit + GREATEST(v_mins[v_j] - v_counts[v_j], 0);
    END LOOP;
    IF v_deficit = 0 THEN
      RETURN true;
    END IF;
  END LOOP;

  RETURN false;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public._combo_groups_assignable_v1(uuid, uuid[]) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public._combo_groups_assignable_v1(uuid, uuid[]) FROM anon;
REVOKE EXECUTE ON FUNCTION public._combo_groups_assignable_v1(uuid, uuid[]) FROM authenticated;
GRANT EXECUTE ON FUNCTION public._combo_groups_assignable_v1(uuid, uuid[]) TO service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

COMMENT ON FUNCTION public._combo_groups_assignable_v1(uuid, uuid[]) IS
  'Interne : vrai s''il existe une affectation de chaque pièce de combo à un groupe dont elle est une option, chaque groupe entre min_select et max_select. Coût borné (32 pièces, 2 000 états par étape).';

-- ---------------------------------------------------------------------------
-- _resolve_combo_price_v1 : corps live, boucle finale remplacée.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._resolve_combo_price_v1(p_combo_product_id uuid, p_components jsonb)
 RETURNS numeric
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_base            NUMERIC(12,2);
  v_comp            JSONB;
  v_comp_product_id UUID;
  v_comp_cat        UUID;
  v_surcharge       NUMERIC(12,2);
  v_total           NUMERIC(12,2);
  v_selected_ids    UUID[] := '{}';
  v_group           RECORD;
  v_count           INT;
  v_mod             JSONB;
  v_mod_adj         NUMERIC(12,2);
  v_group_ids       UUID[];
  v_group_names     TEXT[];
  v_mins            INT[];
  v_maxs            INT[];
  v_n               INT;
  v_i               INT;
BEGIN
  SELECT combo_base_price INTO v_base
    FROM products
    WHERE id = p_combo_product_id AND product_type = 'combo' AND deleted_at IS NULL;
  IF v_base IS NULL THEN
    RAISE EXCEPTION 'Combo not found: %', p_combo_product_id USING ERRCODE = 'P0002';
  END IF;
  v_total := COALESCE(v_base, 0);

  FOR v_comp IN SELECT * FROM jsonb_array_elements(COALESCE(p_components, '[]'::jsonb)) LOOP
    v_comp_product_id := NULLIF(v_comp->>'product_id', '')::UUID;

    SELECT cgo.surcharge INTO v_surcharge
      FROM combo_group_options cgo
      JOIN combo_groups cg ON cg.id = cgo.group_id
      WHERE cg.combo_product_id = p_combo_product_id
        AND cgo.component_product_id = v_comp_product_id
      LIMIT 1;

    IF v_surcharge IS NULL THEN
      RAISE EXCEPTION 'combo_invalid_component: product % is not a valid option for combo %',
        v_comp_product_id, p_combo_product_id USING ERRCODE = 'check_violation';
    END IF;

    v_total := v_total + v_surcharge;
    v_selected_ids := v_selected_ids || v_comp_product_id;

    SELECT category_id INTO v_comp_cat FROM products WHERE id = v_comp_product_id;

    -- ADR-017 : ajustements des modificateurs retenus SUR CE COMPOSANT.
    -- Absente, la cle laisse le prix strictement inchange (retro-compatibilite).
    IF jsonb_typeof(v_comp->'modifiers') = 'array' THEN
      FOR v_mod IN SELECT * FROM jsonb_array_elements(v_comp->'modifiers') LOOP
        v_mod_adj := NULL;

        SELECT pm.price_adjustment INTO v_mod_adj
          FROM product_modifiers pm
          WHERE pm.product_id   = v_comp_product_id
            AND pm.group_name   = v_mod->>'group_name'
            AND pm.option_label = v_mod->>'option_label'
            AND pm.is_active    = true
            AND pm.deleted_at   IS NULL
          LIMIT 1;

        IF v_mod_adj IS NULL THEN
          SELECT pm.price_adjustment INTO v_mod_adj
            FROM product_modifiers pm
            WHERE pm.category_id  = v_comp_cat
              AND pm.group_name   = v_mod->>'group_name'
              AND pm.option_label = v_mod->>'option_label'
              AND pm.is_active    = true
              AND pm.deleted_at   IS NULL
            LIMIT 1;
        END IF;

        IF v_mod_adj IS NULL THEN
          RAISE EXCEPTION 'combo_component_modifier_unknown: % / % is not an active modifier of component %',
            v_mod->>'group_name', v_mod->>'option_label', v_comp_product_id
            USING ERRCODE = 'check_violation';
        END IF;

        v_total := v_total + v_mod_adj;
      END LOOP;
    END IF;

    -- ADR-017 decision 2 (activee le 2026-07-31) : chaque groupe requis du
    -- composant doit porter une reponse. Miroir de mergeGroups : le scope
    -- produit prime, le scope categorie n'est exige que pour les noms de
    -- groupe qu'aucun groupe produit actif ne recouvre.
    FOR v_group IN
      SELECT g.group_name FROM (
        SELECT DISTINCT pm.group_name
          FROM product_modifiers pm
         WHERE pm.product_id     = v_comp_product_id
           AND pm.group_required = true
           AND pm.is_active      = true
           AND pm.deleted_at     IS NULL
        UNION
        SELECT DISTINCT pm.group_name
          FROM product_modifiers pm
         WHERE pm.category_id    = v_comp_cat
           AND pm.product_id     IS NULL
           AND pm.group_required = true
           AND pm.is_active      = true
           AND pm.deleted_at     IS NULL
           AND NOT EXISTS (
             SELECT 1 FROM product_modifiers pp
              WHERE pp.product_id = v_comp_product_id
                AND pp.group_name = pm.group_name
                AND pp.is_active  = true
                AND pp.deleted_at IS NULL)
      ) g
    LOOP
      IF NOT EXISTS (
        SELECT 1
          FROM jsonb_array_elements(COALESCE(v_comp->'modifiers', '[]'::jsonb)) m
         WHERE m->>'group_name' = v_group.group_name
      ) THEN
        RAISE EXCEPTION 'combo_component_required_modifier_missing: group "%" of component % requires an answer',
          v_group.group_name, v_comp_product_id USING ERRCODE = 'check_violation';
      END IF;
    END LOOP;
  END LOOP;

  -- 2026-12-10 : chaque pièce compte pour UN seul groupe. La sélection est
  -- valide s'il existe une affectation des pièces aux groupes (pièce option du
  -- groupe, chaque groupe entre min_select et max_select).
  SELECT COALESCE(array_agg(id ORDER BY sort_order, id), '{}'),
         COALESCE(array_agg(name ORDER BY sort_order, id), '{}'),
         COALESCE(array_agg(min_select ORDER BY sort_order, id), '{}'),
         COALESCE(array_agg(max_select ORDER BY sort_order, id), '{}')
    INTO v_group_ids, v_group_names, v_mins, v_maxs
    FROM combo_groups
   WHERE combo_product_id = p_combo_product_id;

  v_n := COALESCE(array_length(v_group_ids, 1), 0);

  -- Borne : plus de pièces que la somme des maxima ne peut jamais passer ;
  -- refus immédiat, sans exploration.
  IF COALESCE(array_length(v_selected_ids, 1), 0)
       > (SELECT COALESCE(sum(m), 0) FROM unnest(v_maxs) AS m) THEN
    RAISE EXCEPTION 'combo_group_violation: % option(s) selected, the combo groups allow at most %',
      COALESCE(array_length(v_selected_ids, 1), 0),
      (SELECT COALESCE(sum(m), 0) FROM unnest(v_maxs) AS m)
      USING ERRCODE = 'check_violation';
  END IF;

  IF NOT public._combo_groups_assignable_v1(p_combo_product_id, v_selected_ids) THEN
    -- Message : un groupe qu'aucune pièce ne peut servir est nommé, comme
    -- avant ; sinon le refus porte sur la sélection entière.
    FOR v_i IN 1..v_n LOOP
      SELECT count(*) INTO v_count
        FROM unnest(v_selected_ids) AS sel(product_id)
       WHERE EXISTS (
         SELECT 1 FROM combo_group_options cgo
          WHERE cgo.group_id = v_group_ids[v_i]
            AND cgo.component_product_id = sel.product_id);
      IF v_count < v_mins[v_i] THEN
        RAISE EXCEPTION 'combo_group_violation: group "%" requires at least % option(s), got %',
          v_group_names[v_i], v_mins[v_i], v_count USING ERRCODE = 'check_violation';
      END IF;
    END LOOP;
    RAISE EXCEPTION 'combo_group_violation: the selected options cannot fill the combo groups within their limits'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN v_total;
END;
$function$;

-- Droits réaffirmés (CREATE OR REPLACE les conserve ; trio du dépôt).
REVOKE EXECUTE ON FUNCTION public._resolve_combo_price_v1(uuid, jsonb) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public._resolve_combo_price_v1(uuid, jsonb) FROM anon;
REVOKE EXECUTE ON FUNCTION public._resolve_combo_price_v1(uuid, jsonb) FROM authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
