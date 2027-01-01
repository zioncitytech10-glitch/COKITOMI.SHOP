-- Read-only inspection of Stage 2 function definitions, signatures,
-- ownership, and security settings. This file contains Section 1 only.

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
