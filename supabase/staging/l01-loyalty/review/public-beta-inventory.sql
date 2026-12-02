-- PB01 operator review only. Confirm hcwojuuunylyevedibsw outside SQL first.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '8s';
SET LOCAL lock_timeout = '2s';
SET LOCAL search_path = pg_catalog;

-- Return counts only. Markers are a lower bound, never a publication allowlist.
WITH fixture_stores AS (
  SELECT id FROM public.stores
  WHERE id IN ('10000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000002')
     OR slug ~* '^(synthetic|fixture|test|demo)(-|$)'
     OR name ~* '(synthetic|fictional|fixture|placeholder|^test |^demo )'
), fixture_bags AS (
  SELECT id FROM public.rescue_bags
  WHERE store_id IN (SELECT id FROM fixture_stores)
     OR id IN ('20000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000002',
               '20000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000004',
               '20000000-0000-4000-8000-000000000005')
     OR title ~* '(synthetic|fictional|fixture|placeholder|^test |^demo )'
)
SELECT (SELECT count(*) FROM public.stores) AS stores_total,
       (SELECT count(*) FROM fixture_stores) AS known_or_marked_fixture_stores,
       (SELECT count(*) FROM public.catalog_stores WHERE id IN (SELECT id FROM fixture_stores)) AS fixture_stores_public,
       (SELECT count(*) FROM public.rescue_bags) AS bags_total,
       (SELECT count(*) FROM fixture_bags) AS known_or_marked_fixture_bags,
       (SELECT count(*) FROM public.catalog_reservation_bags_v1 WHERE id IN (SELECT id FROM fixture_bags)) AS fixture_bags_public,
       (SELECT count(*) FROM cbt_reservation.reservations) AS reservations_total,
       (SELECT count(*) FROM cbt_reservation.reservations WHERE bag_id IN (SELECT id FROM fixture_bags)) AS reservations_on_fixture_bags,
       (SELECT count(*) FROM cbt_reservation.reservations WHERE cancelled_at IS NULL) AS uncancelled_history,
       (SELECT count(*) FROM cbt_reservation.reservations
        WHERE cancelled_at IS NULL AND pickup_ends_at > transaction_timestamp()) AS tickets_still_in_window,
       (SELECT count(*) FROM cbt_reservation.bag_schedules
        WHERE intake_state = 'open' AND pickup_starts_at > transaction_timestamp() + interval '15 minutes') AS open_or_scheduled_intake;

SELECT count(*) AS auth_users_total,
       count(*) FILTER (WHERE email_confirmed_at IS NOT NULL) AS email_verified,
       count(*) FILTER (WHERE is_anonymous) AS anonymous_users
FROM auth.users;

SELECT has_function_privilege('anon', 'public.create_reservation_v1(uuid,integer,uuid)', 'EXECUTE') AS anon_reserve,
       has_function_privilege('authenticated', 'public.create_reservation_v1(uuid,integer,uuid)', 'EXECUTE') AS authenticated_reserve;

SELECT state, count(*) AS jobs
FROM cbt_email.reservation_confirmation
GROUP BY state ORDER BY state;

ROLLBACK;
