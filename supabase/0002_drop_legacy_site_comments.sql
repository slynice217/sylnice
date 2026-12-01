-- OPTIONAL cleanup: drops the unused site_comments mirror in Supabase.
--
-- WHY THIS EXISTS
--   Visitor comments are owned by Cloudflare D1 — the Worker is their only writer,
--   and index.html reads them through /api/comments. Supabase still holds a copy
--   seeded from the same migration, and that copy is structurally broken: 4 of its
--   5 rows have id = NULL, so it has no usable primary key. Nothing reads it.
--
--   Both stores carry the same 5 comments (same nicknames, messages and timestamps);
--   D1 additionally has working surrogate ids (1, 5, 6, 7, 8).
--
-- SAFETY CHECK BEFORE RUNNING — compare the two sides:
--   curl "https://sylnice217.slynice217.workers.dev/api/comments"
--   curl "https://qqduizywyinbvyozjavm.supabase.co/rest/v1/site_comments?select=nickname,message,created_at" \
--        -H "apikey: <publishable key>"
--
-- Run this in the Supabase SQL Editor. It is NOT required for the site to work — the
-- mirror is simply dead weight and a future trap.

DROP TABLE IF EXISTS public.site_comments;
