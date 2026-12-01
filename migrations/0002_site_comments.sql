-- D1 schema for the visitor comment board — the ONLY store for site_comments.
--
-- The site reads and writes these rows through the Worker (GET/POST /api/comments).
--
-- This file exists so a fresh Cloudflare D1 database can be rebuilt from scratch.
-- Apply with:
--   wrangler d1 execute sylnice-db --file migrations/0002_site_comments.sql --remote
-- or, if you let wrangler track migrations:
--   wrangler d1 migrations apply sylnice-db --remote
--
-- The production table already exists, so CREATE TABLE IF NOT EXISTS is a no-op there.
-- To confirm the live schema matches this file, run:
--   wrangler d1 execute sylnice-db --remote \
--     --command "SELECT sql FROM sqlite_master WHERE name='site_comments'"
--
-- Ownership map and rebuild steps for both stores: docs/data-sources.md

CREATE TABLE IF NOT EXISTS site_comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nickname TEXT NOT NULL,
  message TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now') || '+00')
);
