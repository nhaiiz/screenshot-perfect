-- Operator confirms project and reviewed dependency hashes separately.
BEGIN READ ONLY;
SET LOCAL statement_timeout='8s';
SET LOCAL search_path=pg_catalog;
SELECT current_database() AS database_name, current_user AS installer,
  current_user='postgres' AND (SELECT rolcreaterole FROM pg_roles WHERE rolname=current_user)
  AND has_database_privilege(current_user,current_database(),'CREATE')
  AND has_schema_privilege(current_user,'public','CREATE WITH GRANT OPTION')
  AND has_column_privilege(current_user,'auth.users','id','REFERENCES') AS installer_ok,
  to_regnamespace('cbt_loyalty') IS NULL AND to_regrole('cbt_loyalty_engine') IS NULL
    AND NOT EXISTS (SELECT FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND proname IN
      ('get_my_loyalty_v1','redeem_my_loyalty_v1','get_my_loyalty_eligible_bags_v1',
       'report_store_pickup_quantity_v1','admin_reconcile_quantity_v1',
       'admin_confirm_reward_no_show_v1','admin_reward_pricing_v1','admin_review_loyalty_reward_v1'))
    AND NOT EXISTS (SELECT FROM pg_attribute WHERE attrelid IN
      (to_regclass('cbt_pickup.reports'),to_regclass('cbt_admin_lite.reconciliation_history'))
      AND attname='fulfilled_quantity' AND NOT attisdropped) AS no_collisions,
  (SELECT count(*)=3 FROM pg_class WHERE oid IN (to_regclass('cbt_pickup.reports'),
    to_regclass('cbt_reservation.reservations'),to_regclass('cbt_admin_lite.reconciliation_history'))
    AND relowner=current_user::regrole AND relrowsecurity AND relforcerowsecurity) AS source_tables_ok,
  EXISTS (SELECT FROM pg_trigger WHERE tgrelid=to_regclass('cbt_reservation.reservations')
    AND tgname='require_active_reservation_store' AND tgenabled IN ('O','A')) AS partner_gate_ok,
  to_regprocedure('public.pickup_verification_v2(uuid)') IS NOT NULL AS d3_present,
  EXISTS (SELECT FROM pg_proc WHERE oid=to_regprocedure('public.claim_reservation_confirmation_v1()')
    AND proowner=current_user::regrole AND prosecdef
    AND has_function_privilege('service_role',oid,'EXECUTE')
    AND NOT has_function_privilege('authenticated',oid,'EXECUTE')
    AND NOT has_function_privilege('anon',oid,'EXECUTE')) AS email_dependency_ok;
SELECT r.rolname, EXISTS(SELECT FROM pg_auth_members m WHERE m.roleid=r.oid
   AND m.member=current_user::regrole AND m.admin_option)
   OR (SELECT rolsuper FROM pg_roles WHERE rolname=current_user) AS installer_admin_option
FROM pg_roles r WHERE r.rolname IN ('cbt_pickup_api','cbt_admin_lite_api','cbt_reservation_api',
  'cbt_customer_profile','cbt_authz_reader') ORDER BY 1;
ROLLBACK;
