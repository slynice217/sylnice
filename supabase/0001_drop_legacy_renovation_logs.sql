-- Drops the Supabase copy of renovation_logs. D1 is now the only store.
--
-- WHY THIS EXISTS
--   renovation_logs used to live in BOTH Supabase and Cloudflare D1, with no sync
--   mechanism, and the two copies had drifted. Row #10 held a different title in
--   each store, and the site was reading the Supabase side — so an edit made in the
--   D1 console never showed up on the site. The site now reads and writes D1 only
--   (through the Worker), and Supabase keeps nothing but the login accounts.
--
--   D1 currently holds all 10 rows, including the title that was edited in the D1
--   console, so nothing unique is lost by dropping the Supabase copy.
--
-- BEFORE YOU RUN THIS, confirm D1 still holds every row:
--   curl "https://sylnice217.slynice217.workers.dev/api/renovation-logs"
--
-- Run this in the Supabase SQL Editor.

DROP TABLE IF EXISTS public.renovation_logs;
