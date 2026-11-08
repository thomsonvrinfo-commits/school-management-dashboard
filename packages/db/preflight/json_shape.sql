-- Data-shape check for the two JSON columns: audit_log.details and processed_operations.result. READ-ONLY: it only selects.
--
--     psql "$DATABASE_URL" -f packages/db/preflight/json_shape.sql        (or paste it into the database's SQL editor)
--
-- Why this exists: before 7 Nov 2026 the code sent JSON text to `$n::jsonb` parameters. Through the production driver
-- (postgres.js) that text is stringified a second time, so the column held ONE JSON string where an object belongs
-- (packages/db/test/json-params.test.ts). The seed failed loudly because of it; these two writers failed quietly. A
-- database that only ever ran code written before that fix, and whose sync or activity features were used, may hold such
-- rows. The Activity screen shows no detail for them; a replayed sync result is still read correctly.
--
-- No rows come back  ->  nothing is stored the wrong way, nothing to do.
-- Rows come back     ->  advisory only (they never block a migration). packages/db/repair/json_shape_repair.sql fixes
--                        them; it changes data, so take a backup first and decide deliberately. (It lives in its own folder
--                        because everything in THIS folder only reads.)
--
-- Works on every version of the schema (both columns exist since migration 0001). Columns: severity, problem, school_id, detail.

select 'advisory' as severity, 'audit_details_stored_as_string' as problem, school_id,
       format('%s activity entries of school %s hold their details as one JSON string instead of an object.', count(*), school_id) as detail
  from audit_log
 where jsonb_typeof(details) = 'string'
 group by school_id

union all
select 'advisory', 'operation_result_stored_as_string', school_id,
       format('%s saved sync results of school %s hold their content as one JSON string instead of an object.', count(*), school_id)
  from processed_operations
 where jsonb_typeof(result) = 'string'
 group by school_id;
