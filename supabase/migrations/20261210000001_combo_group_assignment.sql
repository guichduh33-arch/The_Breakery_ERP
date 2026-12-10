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
-- Seuls les combos à options partagées entre groupes changent de verdict.
--
-- Hors périmètre, inchangé : la surcharge d'une pièce reste lue sur la
-- première option trouvée (LIMIT 1), comme avant. Les combos à options
-- partagées ont aujourd'hui des surcharges nulles.
--
-- Remplacement EN PLACE de `_resolve_combo_price_v1` : helper interne
-- (préfixe `_`, EXECUTE réservé à postgres et service_role, aucun appel
-- applicatif direct). Précédent du dépôt : `_record_sale_stock_v1`. Même
-- signature, même type de retour, mêmes codes d'erreur ; les sept appelants
-- (paiement caisse, envoi comptoir, tablette, prix de ligne) ne changent pas.
-- Corps repris du `pg_get_functiondef` live (md5 identique dev/prod le
-- 2026-12-10) ; seule la boucle finale de contrôle des groupes change.

-- ---------------------------------------------------------------------------
-- Recherche d'une affectation (retour arrière borné).
-- p_pieces : produits choisis, dans l'ordre du panier (doublons permis).
-- p_pos    : rang de la prochaine pièce à affecter (1-based).
-- p_counts : pièces déjà affectées à chaque groupe, aligné sur p_group_ids.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._combo_groups_assignable_v1(
  p_pieces    uuid[],
  p_pos       int,
  p_group_ids uuid[],
  p_min       int[],
  p_max       int[],
  p_counts    int[]
)
  RETURNS boolean
  LANGUAGE plpgsql
  STABLE SECURITY DEFINER
  SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_n         int := COALESCE(array_length(p_pieces, 1), 0);
  v_g         int := COALESCE(array_length(p_group_ids, 1), 0);
  v_deficit   int := 0;
  v_i         int;
  v_next      int[];
BEGIN
  -- Élagage : les groupes encore sous leur minimum doivent pouvoir être
  -- remplis par les pièces restantes.
  FOR v_i IN 1..v_g LOOP
    v_deficit := v_deficit + GREATEST(p_min[v_i] - p_counts[v_i], 0);
  END LOOP;
  IF v_deficit > v_n - p_pos + 1 THEN
    RETURN false;
  END IF;

  IF p_pos > v_n THEN
    RETURN v_deficit = 0;
  END IF;

  FOR v_i IN 1..v_g LOOP
    IF p_counts[v_i] < p_max[v_i]
       AND EXISTS (
         SELECT 1 FROM combo_group_options cgo
          WHERE cgo.group_id = p_group_ids[v_i]
            AND cgo.component_product_id = p_pieces[p_pos])
    THEN
      v_next := p_counts;
      v_next[v_i] := v_next[v_i] + 1;
      IF public._combo_groups_assignable_v1(
           p_pieces, p_pos + 1, p_group_ids, p_min, p_max, v_next) THEN
        RETURN true;
      END IF;
    END IF;
  END LOOP;

  RETURN false;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public._combo_groups_assignable_v1(uuid[], int, uuid[], int[], int[], int[]) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public._combo_groups_assignable_v1(uuid[], int, uuid[], int[], int[], int[]) FROM anon;
REVOKE EXECUTE ON FUNCTION public._combo_groups_assignable_v1(uuid[], int, uuid[], int[], int[], int[]) FROM authenticated;
GRANT EXECUTE ON FUNCTION public._combo_groups_assignable_v1(uuid[], int, uuid[], int[], int[], int[]) TO service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

COMMENT ON FUNCTION public._combo_groups_assignable_v1(uuid[], int, uuid[], int[], int[], int[]) IS
  'Interne : vrai s''il existe une affectation de chaque pièce de combo à un groupe dont elle est une option, chaque groupe entre min_select et max_select.';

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
  v_zero            INT[];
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

  v_zero := array_fill(0, ARRAY[GREATEST(v_n, 1)]);
  IF v_n = 0 THEN
    v_zero := '{}';
  END IF;

  IF NOT public._combo_groups_assignable_v1(
           v_selected_ids, 1, v_group_ids, v_mins, v_maxs, v_zero) THEN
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
