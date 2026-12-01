BEGIN READ ONLY;
SET LOCAL statement_timeout='8s';
SET LOCAL search_path=pg_catalog;
SELECT NOT EXISTS (SELECT FROM cbt_loyalty.campaigns) AS no_campaign_seeded,
  NOT EXISTS (SELECT FROM cbt_loyalty.ledger) AS no_history_seeded,
  (SELECT count(*)=8 FROM pg_class WHERE relnamespace='cbt_loyalty'::regnamespace
    AND relkind='r' AND relrowsecurity AND relforcerowsecurity) AS force_rls_ok,
  (SELECT NOT rolcanlogin AND NOT rolbypassrls AND NOT rolsuper AND NOT rolinherit
    FROM pg_roles WHERE rolname='cbt_loyalty_engine') AS engine_role_ok,
  NOT has_table_privilege('cbt_loyalty_engine','cbt_loyalty.ledger','UPDATE,DELETE,TRUNCATE') AS ledger_append_only,
  NOT has_table_privilege('cbt_loyalty_engine','cbt_loyalty.settlement_obligations','UPDATE,DELETE,TRUNCATE')
    AND NOT has_table_privilege('cbt_loyalty_engine','cbt_loyalty.reward_review_history','UPDATE,DELETE,TRUNCATE')
    AND NOT has_table_privilege('cbt_loyalty_engine','cbt_loyalty.ordinary_settlement_terms','INSERT,UPDATE,DELETE,TRUNCATE')
    AS financial_history_append_only,
  (SELECT count(*)=4 FROM pg_trigger WHERE tgname IN ('loyalty_guard_zero_reward_payment','loyalty_observe_report',
    'loyalty_observe_reconciliation','loyalty_release_cancelled_reward') AND tgenabled IN ('O','A')) AS triggers_enabled;
SELECT p.oid::regprocedure AS signature, pg_get_userbyid(p.proowner) AS function_owner,
  p.prosecdef, p.proconfig, has_function_privilege('anon',p.oid,'EXECUTE') AS anon_execute,
  has_function_privilege('authenticated',p.oid,'EXECUTE') AS authenticated_execute,
  has_function_privilege('service_role',p.oid,'EXECUTE') AS service_role_execute
FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND proname IN
 ('get_my_loyalty_v1','redeem_my_loyalty_v1','get_my_loyalty_eligible_bags_v1',
  'report_store_pickup_quantity_v1','admin_reconcile_quantity_v1',
  'admin_confirm_reward_no_show_v1','admin_reward_pricing_v1','admin_review_loyalty_reward_v1','claim_reservation_confirmation_v1') ORDER BY 1;
ROLLBACK;
