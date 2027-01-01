-- Read-only inspection for Stage 2 functions, grants, triggers, and migration
-- ledger availability. Every statement is SELECT-only. This script does not
-- read migration-history rows, so it remains safe when the ledger is absent.

-- 1. Function definitions, signatures, ownership, and security settings.
-- Returns each matching overload and its complete current definition.
WITH expected(function_name, argument_types, argument_names, return_type, default_count) AS (
  VALUES
    (
      'prevent_rejected_recommendation_activation',
      '',
      ARRAY[]::text[],
      'trigger',
      0
    ),
    (
      'review_product_recommendation',
      'uuid, text, uuid, text',
      ARRAY['p_recommendation_id','p_status','p_reviewer_id','p_review_notes']::text[],
      'jsonb',
      1
    ),
    (
      'publish_product_recommendation',
      'uuid, text, numeric, text[]',
      ARRAY['p_recommendation_id','p_slug','p_price','p_collection_ids']::text[],
      'jsonb',
      1
    )
), actual AS (
  SELECT
    e.function_name AS expected_function_name,
    e.argument_types AS expected_argument_types,
    e.argument_names AS expected_argument_names,
    e.return_type AS expected_return_type,
    e.default_count AS expected_default_count,
    p.oid AS function_oid,
    p.proname,
    pg_catalog.pg_get_function_identity_arguments(p.oid) AS identity_arguments,
    pg_catalog.oidvectortypes(p.proargtypes) AS argument_types,
    p.proargnames AS argument_names,
    p.pronargdefaults AS default_count,
    pg_catalog.format_type(p.prorettype, NULL) AS return_type,
    p.prokind,
    pg_catalog.pg_get_userbyid(p.proowner) AS owner,
    p.prosecdef AS security_definer,
    p.proconfig AS function_settings,
    p.proacl AS explicit_acl,
    pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can_execute,
    pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_can_execute,
    pg_catalog.has_function_privilege('service_role', p.oid, 'EXECUTE') AS service_role_can_execute,
    pg_catalog.pg_get_functiondef(p.oid) AS complete_definition,
    count(p.oid) OVER (PARTITION BY e.function_name) AS same_name_function_count
  FROM expected e
  LEFT JOIN pg_catalog.pg_namespace n
    ON n.nspname = 'public'
  LEFT JOIN pg_catalog.pg_proc p
    ON p.pronamespace = n.oid
   AND p.proname = e.function_name
)
SELECT
  expected_function_name,
  CASE
    WHEN function_oid IS NULL THEN 'MISSING'
    WHEN lower(btrim(argument_types)) = lower(expected_argument_types)
     AND return_type = expected_return_type
     AND default_count = expected_default_count
     AND prokind = 'f'
    THEN 'SIGNATURE MATCH'
    ELSE 'REVIEW SIGNATURE'
  END AS signature_status,
  expected_argument_types,
  expected_argument_names,
  expected_return_type,
  expected_default_count,
  identity_arguments AS existing_identity_arguments,
  argument_types AS existing_argument_types,
  argument_names AS existing_argument_names,
  return_type AS existing_return_type,
  default_count AS existing_default_count,
  owner,
  security_definer,
  function_settings AS search_path_and_other_settings,
  explicit_acl,
  anon_can_execute,
  authenticated_can_execute,
  service_role_can_execute,
  same_name_function_count,
  complete_definition
FROM actual
ORDER BY expected_function_name, argument_types;


-- 2. Explicit and defaulted EXECUTE grants for matching functions.
-- grantee_oid = 0 denotes PUBLIC. Effective role access is also reported in
-- section 1 through has_function_privilege.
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


-- 3. Every non-internal trigger that references one of the three functions,
-- across all schemas and tables.
SELECT
  trigger_schema.nspname AS table_schema,
  table_class.relname AS table_name,
  trigger_row.tgname AS trigger_name,
  trigger_row.tgenabled AS trigger_enabled_state,
  function_schema.nspname AS function_schema,
  function_row.proname AS function_name,
  pg_catalog.pg_get_function_identity_arguments(function_row.oid) AS function_arguments,
  pg_catalog.pg_get_triggerdef(trigger_row.oid, true) AS complete_trigger_definition
FROM pg_catalog.pg_trigger trigger_row
JOIN pg_catalog.pg_class table_class
  ON table_class.oid = trigger_row.tgrelid
JOIN pg_catalog.pg_namespace trigger_schema
  ON trigger_schema.oid = table_class.relnamespace
JOIN pg_catalog.pg_proc function_row
  ON function_row.oid = trigger_row.tgfoid
JOIN pg_catalog.pg_namespace function_schema
  ON function_schema.oid = function_row.pronamespace
WHERE NOT trigger_row.tgisinternal
  AND function_schema.nspname = 'public'
  AND function_row.proname IN (
    'prevent_rejected_recommendation_activation',
    'review_product_recommendation',
    'publish_product_recommendation'
  )
ORDER BY table_schema, table_name, trigger_name;


-- 4. Read-only availability check for the usual Supabase migration ledger.
-- This checks the catalog only and never references ledger rows, so it does
-- not fail if the ledger or its version column is absent.
SELECT
  'supabase_migrations.schema_migrations' AS expected_ledger,
  CASE WHEN ledger.oid IS NULL THEN 'WARNING: ledger not found'
       ELSE 'FOUND'
  END AS ledger_status,
  CASE WHEN ledger.oid IS NOT NULL AND EXISTS (
         SELECT 1
         FROM pg_catalog.pg_attribute a
         WHERE a.attrelid = ledger.oid
           AND a.attname = 'version'
           AND NOT a.attisdropped
       )
       THEN 'version column found'
       WHEN ledger.oid IS NOT NULL THEN 'WARNING: version column not found'
       ELSE 'Not checked because ledger is absent'
  END AS version_column_status,
  CASE WHEN ledger.oid IS NOT NULL
       THEN pg_catalog.has_table_privilege(current_user, ledger.oid, 'SELECT')
       ELSE NULL
  END AS current_role_can_read
FROM (
  SELECT pg_catalog.to_regclass('supabase_migrations.schema_migrations') AS oid
) AS ledger;
