-- Read-only inspection of every non-internal trigger that references one of
-- the three Stage 2 functions, across all schemas and tables.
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
