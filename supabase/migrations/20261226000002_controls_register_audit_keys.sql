-- ADR-060. Les identifiants d'audit sont des bigint, à transporter sans perte en texte.
DO $patch$
DECLARE
  src text := pg_get_functiondef('public.controls_register_v1(date,text)'::regprocedure);
  old_pattern constant text := $old$^Q3:(void|refund|order[.]cancel_unpaid|order[.]close_cancelled_tablet):[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$$old$;
  new_pattern constant text := $new$^Q3:((void|refund):[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|order[.](cancel_unpaid|close_cancelled_tablet):[0-9]{1,19})$$new$;
  old_id constant text := $old$'audit',CASE WHEN audits=1 THEN aid END$old$;
BEGIN
  IF cardinality(string_to_array(src,old_pattern)) <> 2 OR cardinality(string_to_array(src,old_id)) <> 2 THEN
    RAISE EXCEPTION 'Unexpected register definition';
  END IF;
  EXECUTE replace(replace(src,old_pattern,new_pattern),old_id,$new$'audit',CASE WHEN audits=1 THEN aid::text END$new$);
END
$patch$;
