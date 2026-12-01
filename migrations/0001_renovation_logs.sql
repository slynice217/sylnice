-- D1 schema for the renovation log — the ONLY store for renovation_logs.
--
-- The site reads and writes these rows through the Worker (GET/POST/PUT/DELETE
-- /api/renovation-logs). Supabase is used for the admin login only.
--
-- This file exists so a fresh Cloudflare D1 database can be rebuilt from scratch.
-- Apply with:
--   wrangler d1 execute sylnice-db --file migrations/0001_renovation_logs.sql --remote
-- or, if you let wrangler track migrations:
--   wrangler d1 migrations apply sylnice-db --remote
--
-- The production table already exists, so CREATE TABLE IF NOT EXISTS is a no-op there.
-- To confirm the live schema matches this file, run:
--   wrangler d1 execute sylnice-db --remote \
--     --command "SELECT sql FROM sqlite_master WHERE name='renovation_logs'"
--
-- Ownership map and rebuild steps for both stores: docs/data-sources.md

CREATE TABLE IF NOT EXISTS renovation_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  log_date TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
