-- ADR-077 : commande saisie au back-office par le super admin, payée hors caisse.
--
-- Avant : une vente non B2B exigeait une session de caisse
-- (orders_session_id_required_for_pos). Le back-office ne savait créer que des
-- commandes B2B.
--
-- 1. orders.created_via accepte 'backoffice' ; une telle commande n'a pas de
--    session (contrainte élargie à ce seul cas).
-- 2. create_backoffice_order_v1 : réservée au super admin (is_business_owner_v1).
--    Produits simples au prix catalogue résolu serveur (famille
--    _resolve_line_price_v2), PB1 par _pb1_split_v1, stock déduit comme en caisse
--    (famille _record_sale_stock_v2, ou recette). Deux issues :
--    - payée : paiements sans session (breakery.payment_origin = 'backoffice'),
--      puis passage à `paid` ; la JE de vente du trigger crédite 4100 et 2110
--      comme une vente de caisse ;
--    - non payée (ardoise) : client obligatoire, outstanding_at posé, même
--      écriture qu'une ardoise de caisse (_post_pos_outstanding_v3 : DR 1131 /
--      CR 4100 + 2110) ; elle se règle ensuite au back-office ou par retenue
--      sur salaire (ADR-066).
-- 3. create_sale_journal_entry : copie du corps live (md5
--    c5bc3a7fadbc515cea0eb179f5e73c7c, identique en dev et en prod le 2026-12-22).
--    Seul changement : les espèces d'une commande 'backoffice' débitent le coffre
--    non déposé (CASH_WALLET_UNDEPOSITED), comme un règlement d'ardoise saisi au
--    back-office, et non le compte des tiroirs ; l'annulation les recrédite au
--    même compte.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

ALTER TABLE public.orders DROP CONSTRAINT orders_created_via_check;
ALTER TABLE public.orders ADD CONSTRAINT orders_created_via_check
  CHECK (created_via = ANY (ARRAY['pos'::text, 'tablet'::text, 'import'::text, 'backoffice'::text]));

ALTER TABLE public.orders DROP CONSTRAINT orders_session_id_required_for_pos;
ALTER TABLE public.orders ADD CONSTRAINT orders_session_id_required_for_pos
  CHECK ((session_id IS NOT NULL) OR (order_type = 'b2b'::order_type) OR (created_via = 'tablet'::text)
    OR (is_held = true) OR (is_historical_import = true) OR (financial_import_document_id IS NOT NULL)
    OR (created_via = 'backoffice'::text AND session_id IS NULL));

CREATE OR REPLACE FUNCTION public.create_sale_journal_entry()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_je_date date;
  v_rate      NUMERIC;
  v_vat       DECIMAL(14,2);
  v_net       DECIMAL(14,2);
  v_je_id     UUID;
  v_existing  UUID;
  v_entry_no  TEXT;
  v_sales_id  UUID;
  v_pb1_id    UUID;
  v_pay       RECORD;
  v_acc_id    UUID;
BEGIN
  v_je_date:=CASE WHEN NEW.outstanding_at IS NOT NULL AND NEW.status='voided' THEN current_date ELSE NEW.created_at::date END;
  IF NEW.financial_import_document_id IS NOT NULL THEN RETURN NEW; END IF;
  IF NEW.is_historical_import THEN
    RETURN NEW;
  END IF;

  IF NEW.status NOT IN ('paid', 'voided') THEN
    RETURN NEW;
  END IF;

  -- B2B guard: revenue for B2B orders is carried by the 'b2b_order' JE
  -- (DR 1132 / CR 4131) emitted by create_b2b_order at creation time, and
  -- reversed/adjusted by cancel_b2b_order's own books. record_b2b_payment
  -- flips status to 'paid' WITHOUT any order_payments row, which would
  -- otherwise trip the no-payments fallback below and double the revenue.
  -- This trigger must not emit or block anything for a B2B order.
  IF NEW.order_type = 'b2b'
     OR EXISTS (SELECT 1 FROM journal_entries
                  WHERE reference_type = 'b2b_order' AND reference_id = NEW.id) THEN
    RETURN NEW;
  END IF;

  -- Une vente différée a déjà sa JE ; son règlement éteint la créance.
  IF NEW.outstanding_at IS NOT NULL AND NEW.status = 'paid' THEN RETURN NEW; END IF;
  PERFORM check_fiscal_period_open(v_je_date);

  v_rate     := current_pb1_rate();
  v_sales_id := resolve_mapping_account('SALE_POS_REVENUE');
  v_pb1_id   := resolve_mapping_account('SALE_PB1_TAX');

  IF NEW.status = 'paid' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'paid') THEN
    SELECT id INTO v_existing FROM journal_entries
      WHERE reference_type = 'sale' AND reference_id = NEW.id
      LIMIT 1;
    IF v_existing IS NOT NULL THEN
      RETURN NEW;
    END IF;

    v_vat := COALESCE(NEW.tax_amount, 0);
    v_net := NEW.total - v_vat;

    v_entry_no := next_journal_entry_number(v_je_date);

    INSERT INTO journal_entries (
      entry_number, entry_date, description, reference_type, reference_id,
      status, total_debit, total_credit, created_by
    ) VALUES (
      v_entry_no, v_je_date,
      'Sale ' || NEW.order_number, 'sale', NEW.id,
      'posted', NEW.total, NEW.total, NEW.served_by
    ) RETURNING id INTO v_je_id;

    INSERT INTO journal_entry_lines (journal_entry_id, account_id, debit, credit, description) VALUES
      (v_je_id, v_sales_id, 0, v_net, 'Sales revenue (net of PB1)');

    IF v_vat > 0 THEN
      INSERT INTO journal_entry_lines (journal_entry_id, account_id, debit, credit, description) VALUES
        (v_je_id, v_pb1_id, 0, v_vat, 'PB1 payable (rate=' || (v_rate * 100)::TEXT || '%)');
    END IF;

    FOR v_pay IN
      SELECT method::TEXT AS method, amount
        FROM order_payments
        WHERE order_id = NEW.id
        ORDER BY paid_at ASC
    LOOP
      -- ADR-077 : espèces reçues hors caisse = coffre non déposé, jamais un tiroir.
      v_acc_id := CASE WHEN NEW.created_via = 'backoffice' AND v_pay.method = 'cash'
        THEN resolve_mapping_account('CASH_WALLET_UNDEPOSITED')
        ELSE resolve_mapping_account(_sale_payment_mapping_key_v1(v_pay.method)) END;

      INSERT INTO journal_entry_lines (journal_entry_id, account_id, debit, credit, description)
        VALUES (v_je_id, v_acc_id, v_pay.amount, 0,
          'Payment receipt (' || v_pay.method || ')');
    END LOOP;

    IF NOT EXISTS (SELECT 1 FROM order_payments WHERE order_id = NEW.id) THEN
      v_acc_id := resolve_mapping_account('SALE_PAYMENT_CASH');
      INSERT INTO journal_entry_lines (journal_entry_id, account_id, debit, credit, description)
        VALUES (v_je_id, v_acc_id, NEW.total, 0,
          'Payment receipt (no order_payments rows — fallback to cash)');
      INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, metadata)
        VALUES (NEW.served_by, 'je.payment_fallback_cash', 'orders', NEW.id,
                jsonb_build_object('order_number', NEW.order_number, 'total', NEW.total,
                                   'direction', 'sale'));
    END IF;

  ELSIF NEW.status = 'voided' AND OLD.status IN ('paid', 'completed') THEN
    SELECT id INTO v_existing FROM journal_entries
      WHERE reference_type = 'sale_void' AND reference_id = NEW.id
      LIMIT 1;
    IF v_existing IS NOT NULL THEN
      RETURN NEW;
    END IF;

    v_vat := COALESCE(NEW.tax_amount, 0);
    v_net := NEW.total - v_vat;

    v_entry_no := next_journal_entry_number(v_je_date);

    INSERT INTO journal_entries (
      entry_number, entry_date, description, reference_type, reference_id,
      status, total_debit, total_credit, created_by
    ) VALUES (
      v_entry_no, v_je_date,
      'REVERSAL ' || NEW.order_number, 'sale_void', NEW.id,
      'posted', NEW.total, NEW.total, NEW.served_by
    ) RETURNING id INTO v_je_id;

    INSERT INTO journal_entry_lines (journal_entry_id, account_id, debit, credit, description) VALUES
      (v_je_id, v_sales_id, v_net, 0, 'Sales revenue (reversal)');

    IF v_vat > 0 THEN
      INSERT INTO journal_entry_lines (journal_entry_id, account_id, debit, credit, description) VALUES
        (v_je_id, v_pb1_id, v_vat, 0, 'PB1 payable (reversal)');
    END IF;

    FOR v_pay IN
      SELECT method::TEXT AS method, amount
        FROM order_payments
        WHERE order_id = NEW.id
        ORDER BY paid_at ASC
    LOOP
      -- ADR-077 : même compte qu'à l'encaissement.
      v_acc_id := CASE WHEN NEW.created_via = 'backoffice' AND v_pay.method = 'cash'
        THEN resolve_mapping_account('CASH_WALLET_UNDEPOSITED')
        ELSE resolve_mapping_account(_sale_payment_mapping_key_v1(v_pay.method)) END;

      INSERT INTO journal_entry_lines (journal_entry_id, account_id, debit, credit, description)
        VALUES (v_je_id, v_acc_id, 0, v_pay.amount,
          'Payment reversal (' || v_pay.method || ')');
    END LOOP;

    IF NOT EXISTS (SELECT 1 FROM order_payments WHERE order_id = NEW.id) THEN
      v_acc_id := resolve_mapping_account('SALE_PAYMENT_CASH');
      INSERT INTO journal_entry_lines (journal_entry_id, account_id, debit, credit, description)
        VALUES (v_je_id, v_acc_id, 0, NEW.total,
          'Payment reversal (no order_payments rows — fallback to cash)');
      INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, metadata)
        VALUES (NEW.served_by, 'je.payment_fallback_cash', 'orders', NEW.id,
                jsonb_build_object('order_number', NEW.order_number, 'total', NEW.total,
                                   'direction', 'reversal'));
    END IF;
    -- ADR-064 : une commande payée avant la carte à dix points ne rend pas ses
    -- points à l'annulation : la dette de fidélité n'est pas recréée.
    IF COALESCE(NEW.loyalty_redemption_amount,0)>0
       AND NOT public._loyalty_before_card_v1(COALESCE(NEW.outstanding_at, NEW.paid_at)) THEN
      INSERT INTO journal_entry_lines (journal_entry_id,account_id,debit,credit,description) VALUES
        (v_je_id,resolve_mapping_account('SALE_DISCOUNT'),NEW.loyalty_redemption_amount,0,'Loyalty redemption voided -- DR discount'),
        (v_je_id,resolve_mapping_account('LOYALTY_LIABILITY'),0,NEW.loyalty_redemption_amount,'Loyalty redemption voided -- CR liability');
      UPDATE journal_entries SET total_debit=total_debit+NEW.loyalty_redemption_amount,
        total_credit=total_credit+NEW.loyalty_redemption_amount WHERE id=v_je_id;
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

CREATE FUNCTION public.create_backoffice_order_v1(
  p_items jsonb,
  p_payments jsonb,
  p_idempotency_key uuid,
  p_customer_id uuid DEFAULT NULL,
  p_order_type order_type DEFAULT 'take_out',
  p_notes text DEFAULT NULL,
  p_outstanding boolean DEFAULT false
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid            uuid := auth.uid();
  v_profile_id     uuid;
  v_request        jsonb;
  v_existing       orders%ROWTYPE;
  v_stored         jsonb;
  v_item           jsonb;
  v_pay            jsonb;
  v_product        products%ROWTYPE;
  v_quantity       numeric;
  v_price          record;
  v_items_total    numeric(14,2) := 0;
  v_subtotal       numeric(14,2);
  v_tax            numeric(14,2);
  v_total          numeric(14,2);
  v_pay_sum        numeric(14,2) := 0;
  v_pay_method     payment_method;
  v_pay_amount     numeric;
  v_pay_ref        text;
  v_seq            integer;
  v_order_id       uuid;
  v_order_number   text;
  v_allow_negative boolean;
  v_cons           record;
  v_customer_type  customer_type;
  v_notes          text := NULLIF(btrim(COALESCE(p_notes, '')), '');
  v_je_id          uuid;
  v_result         jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = 'P0001';
  END IF;
  SELECT id INTO v_profile_id
    FROM user_profiles WHERE auth_user_id = v_uid AND deleted_at IS NULL LIMIT 1;
  IF v_profile_id IS NULL THEN
    RAISE EXCEPTION 'user_profile_not_found' USING ERRCODE = 'P0001';
  END IF;
  -- Réservé au propriétaire (décision ADR-077) : aucun droit délégable.
  IF NOT public.is_business_owner_v1() THEN
    RAISE EXCEPTION 'permission_denied: super_admin_required' USING ERRCODE = 'P0003';
  END IF;

  IF p_idempotency_key IS NULL THEN
    RAISE EXCEPTION 'idempotency_key_required' USING ERRCODE = 'P0001';
  END IF;

  v_request := jsonb_build_object('items', p_items, 'payments', p_payments,
    'customer_id', p_customer_id, 'order_type', p_order_type, 'notes', v_notes,
    'outstanding', COALESCE(p_outstanding, false));

  -- Sérialiser avant toute lecture : un retry concurrent attend le premier résultat.
  PERFORM pg_advisory_xact_lock(hashtextextended('bo-order:' || p_idempotency_key::text, 0));
  SELECT * INTO v_existing FROM orders WHERE idempotency_key = p_idempotency_key LIMIT 1;
  IF FOUND THEN
    SELECT metadata INTO v_stored FROM audit_logs
     WHERE action = 'order.backoffice_created' AND entity_type = 'orders' AND entity_id = v_existing.id
     ORDER BY created_at LIMIT 1;
    IF v_existing.created_via IS DISTINCT FROM 'backoffice'
       OR v_stored IS NULL OR v_stored->'request' IS DISTINCT FROM v_request THEN
      RAISE EXCEPTION 'idempotency_key_reused' USING ERRCODE = 'P0001';
    END IF;
    RETURN (v_stored->'result') || jsonb_build_object('idempotent_replay', true);
  END IF;

  IF p_order_type IS NULL OR p_order_type = 'b2b' THEN
    RAISE EXCEPTION 'invalid_order_type' USING ERRCODE = 'P0001';
  END IF;
  IF v_notes IS NOT NULL AND length(v_notes) > 500 THEN
    RAISE EXCEPTION 'notes_too_long' USING ERRCODE = 'P0001';
  END IF;

  IF p_customer_id IS NOT NULL THEN
    SELECT customer_type INTO v_customer_type
      FROM customers WHERE id = p_customer_id AND deleted_at IS NULL;
    IF v_customer_type IS NULL THEN
      RAISE EXCEPTION 'customer_not_found' USING ERRCODE = 'P0002';
    END IF;
    -- Un client B2B se facture par le circuit B2B (créance, prix négociés).
    IF v_customer_type = 'b2b' THEN
      RAISE EXCEPTION 'customer_is_b2b' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'items_required' USING ERRCODE = 'P0001';
  END IF;
  IF jsonb_array_length(p_items) > 100 THEN
    RAISE EXCEPTION 'too_many_items' USING ERRCODE = 'P0001';
  END IF;
  IF COALESCE(p_outstanding, false) THEN
    -- Ardoise : due par un client désigné, aucun encaissement maintenant.
    IF p_customer_id IS NULL THEN
      RAISE EXCEPTION 'outstanding_requires_customer' USING ERRCODE = 'P0001';
    END IF;
    IF p_payments IS NOT NULL AND (jsonb_typeof(p_payments) <> 'array' OR jsonb_array_length(p_payments) > 0) THEN
      RAISE EXCEPTION 'outstanding_takes_no_payment' USING ERRCODE = 'P0001';
    END IF;
  ELSE
    IF p_payments IS NULL OR jsonb_typeof(p_payments) <> 'array' OR jsonb_array_length(p_payments) = 0 THEN
      RAISE EXCEPTION 'payments_required' USING ERRCODE = 'P0001';
    END IF;
    IF jsonb_array_length(p_payments) > 5 THEN
      RAISE EXCEPTION 'too_many_payments' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  PERFORM check_fiscal_period_open(current_date);

  -- Verrous produits dans un ordre fixe (anti-deadlock avec les autres portes de vente).
  PERFORM p.id FROM products p WHERE p.id IN (
    SELECT (x->>'product_id')::uuid FROM jsonb_array_elements(p_items) x) ORDER BY p.id FOR UPDATE;

  -- Passe 1 : validation et prix serveur. Le prix envoyé par le client est ignoré.
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    SELECT * INTO v_product FROM products WHERE id = (v_item->>'product_id')::uuid;
    IF v_product.id IS NULL THEN
      RAISE EXCEPTION 'product_not_found: %', v_item->>'product_id' USING ERRCODE = 'P0002';
    END IF;
    IF v_product.product_type = 'combo' THEN
      RAISE EXCEPTION 'combo_not_supported: %', v_product.name USING ERRCODE = 'P0001';
    END IF;
    PERFORM _assert_product_sellable_v1(v_product.id, false);
    BEGIN
      v_quantity := (v_item->>'quantity')::numeric;
    EXCEPTION WHEN others THEN
      RAISE EXCEPTION 'invalid_quantity for product %', v_product.name USING ERRCODE = 'P0001';
    END;
    IF v_quantity IS NULL OR v_quantity <= 0 OR v_quantity > 10000
       OR v_quantity::text IN ('NaN', 'Infinity', '-Infinity') THEN
      RAISE EXCEPTION 'invalid_quantity for product %', v_product.name USING ERRCODE = 'P0001';
    END IF;
    SELECT lp.unit_price, lp.line_subtotal INTO v_price
      FROM _resolve_line_price_v2(v_product.id, v_quantity, '[]'::jsonb, p_customer_id, false, false) lp;
    IF v_price.unit_price IS NULL OR v_price.unit_price < 0 THEN
      RAISE EXCEPTION 'price_unresolved for product %', v_product.name USING ERRCODE = 'P0002';
    END IF;
    v_items_total := v_items_total + v_price.line_subtotal;
  END LOOP;

  IF v_items_total <= 0 THEN
    RAISE EXCEPTION 'invalid_total' USING ERRCODE = 'P0001';
  END IF;
  SELECT s.subtotal, s.tax_amount, s.total INTO v_subtotal, v_tax, v_total
    FROM _pb1_split_v1(v_items_total) s;

  -- Paiements : moyens hors caisse uniquement, somme exacte, référence hors espèces.
  FOR v_pay IN SELECT * FROM jsonb_array_elements(COALESCE(p_payments, '[]'::jsonb)) LOOP
    BEGIN
      v_pay_method := (v_pay->>'method')::payment_method;
      v_pay_amount := (v_pay->>'amount')::numeric;
    EXCEPTION WHEN others THEN
      RAISE EXCEPTION 'invalid_payment' USING ERRCODE = 'P0001';
    END;
    IF v_pay_method IS NULL OR v_pay_method NOT IN ('cash', 'qris', 'card', 'edc', 'transfer') THEN
      RAISE EXCEPTION 'invalid_payment_method' USING ERRCODE = 'P0001';
    END IF;
    IF v_pay_amount IS NULL OR v_pay_amount <= 0 OR v_pay_amount <> round(v_pay_amount, 2)
       OR v_pay_amount::text IN ('NaN', 'Infinity', '-Infinity') THEN
      RAISE EXCEPTION 'invalid_payment_amount' USING ERRCODE = 'P0001';
    END IF;
    v_pay_ref := NULLIF(btrim(COALESCE(v_pay->>'reference', '')), '');
    IF v_pay_method <> 'cash' AND v_pay_ref IS NULL THEN
      RAISE EXCEPTION 'reference_required' USING ERRCODE = 'P0001';
    END IF;
    IF v_pay_ref IS NOT NULL AND length(v_pay_ref) > 200 THEN
      RAISE EXCEPTION 'reference_too_long' USING ERRCODE = 'P0001';
    END IF;
    v_pay_sum := v_pay_sum + v_pay_amount;
  END LOOP;
  IF NOT COALESCE(p_outstanding, false) AND v_pay_sum <> v_total THEN
    RAISE EXCEPTION 'payments_total_mismatch (total: %, payments: %)', v_total, v_pay_sum
      USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO order_sequences (date, last_number) VALUES (CURRENT_DATE, 1)
    ON CONFLICT (date) DO UPDATE SET last_number = order_sequences.last_number + 1
    RETURNING last_number INTO v_seq;
  -- Même préfixe d'origine que les autres commandes du back-office (rapport par origine).
  v_order_number := 'BO' || to_char(CURRENT_DATE, 'DDMMYYYY') || LPAD(v_seq::text, 3, '0');

  INSERT INTO orders (
    order_number, session_id, served_by, order_type, status,
    subtotal, tax_amount, total, customer_id, idempotency_key,
    created_via, notes
  ) VALUES (
    v_order_number, NULL, v_profile_id, p_order_type, 'pending_payment',
    v_subtotal, v_tax, v_total, p_customer_id, p_idempotency_key,
    'backoffice', v_notes
  ) RETURNING id INTO v_order_id;

  SELECT COALESCE(allow_negative_stock, true) INTO v_allow_negative FROM business_config WHERE id = 1;
  v_allow_negative := COALESCE(v_allow_negative, true);

  -- Passe 2 : lignes (déjà servies : rien n'est envoyé en cuisine) et stock.
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    SELECT * INTO v_product FROM products WHERE id = (v_item->>'product_id')::uuid;
    v_quantity := (v_item->>'quantity')::numeric;
    SELECT lp.unit_price, lp.line_subtotal INTO v_price
      FROM _resolve_line_price_v2(v_product.id, v_quantity, '[]'::jsonb, p_customer_id, false, false) lp;

    INSERT INTO order_items (
      order_id, product_id, name_snapshot, unit_price, quantity, line_total,
      kitchen_status, is_locked, served_at, served_by
    ) VALUES (
      v_order_id, v_product.id, v_product.name, v_price.unit_price, v_quantity, v_price.line_subtotal,
      'served', false, now(), v_profile_id
    );

    IF v_product.track_inventory THEN
      PERFORM _record_sale_stock_v2(
        p_product_id     := v_product.id,
        p_quantity       := v_quantity,
        p_reference_id   := v_order_id,
        p_created_by     := v_profile_id,
        p_reason         := 'Back-office sale',
        p_allow_negative := v_allow_negative
      );
    ELSIF v_product.deduct_stock THEN
      FOR v_cons IN SELECT * FROM _resolve_recipe_consumption_v2(v_product.id, v_quantity) LOOP
        PERFORM _record_sale_stock_v2(
          p_product_id     := v_cons.product_id,
          p_quantity       := v_cons.qty_base,
          p_reference_id   := v_order_id,
          p_created_by     := v_profile_id,
          p_reason         := 'Back-office recipe consumption',
          p_unit           := v_cons.unit,
          p_allow_negative := v_allow_negative
        );
      END LOOP;
    END IF;
  END LOOP;

  IF COALESCE(p_outstanding, false) THEN
    -- Même écriture qu'une ardoise de caisse : DR créance clients / CR 4100 + 2110.
    -- Elle se règle ensuite au back-office ou par retenue sur salaire (ADR-066).
    UPDATE orders SET outstanding_at = now(), updated_at = now() WHERE id = v_order_id;
    PERFORM public._post_pos_outstanding_v3(v_order_id, v_profile_id);
  ELSE
    -- Aucun paiement n'est rattaché à une session : il n'entre dans aucun tiroir.
    PERFORM set_config('breakery.payment_origin', 'backoffice', true);
    PERFORM set_config('breakery.payment_session_id', '', true);
    FOR v_pay IN SELECT * FROM jsonb_array_elements(p_payments) LOOP
      v_pay_method := (v_pay->>'method')::payment_method;
      v_pay_amount := (v_pay->>'amount')::numeric;
      INSERT INTO order_payments (order_id, method, amount, cash_received, change_given, reference, session_id)
      VALUES (v_order_id, v_pay_method, v_pay_amount,
        CASE WHEN v_pay_method = 'cash' THEN v_pay_amount END, 0,
        NULLIF(btrim(COALESCE(v_pay->>'reference', '')), ''), NULL);
    END LOOP;
    PERFORM set_config('breakery.payment_origin', '', true);

    -- Le passage à `paid` émet la JE de vente (trigger) puis clôt la commande.
    UPDATE orders SET status = 'paid', paid_at = now() WHERE id = v_order_id;
  END IF;

  SELECT id INTO v_je_id FROM journal_entries
   WHERE reference_type = 'sale' AND reference_id = v_order_id LIMIT 1;

  v_result := jsonb_build_object(
    'order_id',          v_order_id,
    'order_number',      v_order_number,
    'subtotal',          v_subtotal,
    'tax_amount',        v_tax,
    'total',             v_total,
    'outstanding',       COALESCE(p_outstanding, false),
    'je_id',             v_je_id,
    'idempotent_replay', false
  );

  INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, metadata)
  VALUES (v_profile_id, 'order.backoffice_created', 'orders', v_order_id,
    jsonb_build_object('order_number', v_order_number, 'request', v_request,
      'result', v_result, 'rpc_version', 'v1'));

  RETURN v_result;
END $function$;

COMMENT ON FUNCTION public.create_backoffice_order_v1(jsonb, jsonb, uuid, uuid, order_type, text, boolean) IS
  'ADR-077 : commande saisie au back-office par le super admin, payée hors caisse (sans session).';

REVOKE ALL ON FUNCTION public.create_backoffice_order_v1(jsonb, jsonb, uuid, uuid, order_type, text, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.create_backoffice_order_v1(jsonb, jsonb, uuid, uuid, order_type, text, boolean) FROM anon;
GRANT EXECUTE ON FUNCTION public.create_backoffice_order_v1(jsonb, jsonb, uuid, uuid, order_type, text, boolean) TO authenticated, service_role;
