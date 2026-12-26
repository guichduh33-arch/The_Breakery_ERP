-- ADR-060. Seul le void hérite de la note de son miroir.
DO $patch$
DECLARE
  src text := pg_get_functiondef('public.controls_register_v1(date,text)'::regprocedure);
  old_link constant text := 'ce.control_key=ANY(old_keys)';
BEGIN
  IF cardinality(string_to_array(src,old_link)) <> 2 THEN
    RAISE EXCEPTION 'Unexpected register note relation';
  END IF;
  EXECUTE replace(src,old_link,'(a.is_void AND ce.control_key=ANY(a.old_keys))');
END
$patch$;
