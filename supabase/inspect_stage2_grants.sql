-- Read-only inspection of explicit and defaulted EXECUTE grants for the
-- Stage 2 functions. grantee_oid = 0 denotes PUBLIC.
WITH target_functions AS (
  SELECT
    p.oid,
    p.proname,
    pg_catalog.pg_get_function_identity_arguments(p.oid) AS identity_arguments,
    p.proowner,
    p.proacl
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname IN (
      'prevent_rejected_recommendation_activation',
      'review_product_recommendation',
      'publish_product_recommendation'
    )
)
SELECT
  f.proname AS function_name,
  f.identity_arguments,
  CASE WHEN a.grantee = 0 THEN 'PUBLIC'
       ELSE pg_catalog.pg_get_userbyid(a.grantee)
  END AS grantee,
  pg_catalog.pg_get_userbyid(a.grantor) AS grantor,
  a.privilege_type,
  a.is_grantable
FROM target_functions f
CROSS JOIN LATERAL pg_catalog.aclexplode(
  coalesce(f.proacl, pg_catalog.acldefault('f', f.proowner))
) AS a
ORDER BY function_name, identity_arguments, grantee, privilege_type;
