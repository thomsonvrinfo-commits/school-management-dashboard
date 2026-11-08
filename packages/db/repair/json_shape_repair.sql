-- REPAIR for the rows that packages/db/preflight/json_shape.sql reports. THIS CHANGES DATA. Never run it unprompted, never run it
-- without a backup. (Kept out of packages/db/preflight/ on purpose: everything there only reads, so a whole-folder run is safe.)
--
-- Rows written through the production driver by code from before 7 Nov 2026 hold their JSON as a single JSON string
-- (`"{\"name\":\"Kuda\"}"`). This unwraps each such string back into the object or array it spells.
--
--   1. Take a backup (docs/GOVERNANCE.md, "Backup and restore") or run this on a copy first.
--   2. Run packages/db/preflight/json_shape.sql and note the counts.
--   3. Run this file. It is one transaction: if any string is not valid JSON the whole thing stops and changes nothing.
--   4. Run json_shape.sql again: no rows should come back.
--
-- Only strings that begin like an object or an array are touched; a string that is genuinely just text is left alone.
-- Rows already stored correctly (objects) are not selected, so running it twice is harmless.

begin;

update audit_log
   set details = (details #>> '{}')::jsonb
 where jsonb_typeof(details) = 'string'
   and (details #>> '{}') ~ '^\s*[{\[]';

update processed_operations
   set result = (result #>> '{}')::jsonb
 where jsonb_typeof(result) = 'string'
   and (result #>> '{}') ~ '^\s*[{\[]';

commit;
