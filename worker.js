const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Cache-Control, Pragma, Authorization",
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...CORS_HEADERS },
  });
}

function error(message, status = 400) {
  return json({ error: message }, status);
}

// D1 stores the seeded timestamps as "2026-10-25 12:02:12.480799+00" (copied from Postgres).
// Normalise to ISO-8601 so the browser can parse them with new Date().
function toIso(value) {
  if (value === null || value === undefined) return value;
  let text = String(value).trim();
  if (!text) return text;
  if (/^\d{4}-\d{2}-\d{2} /.test(text)) text = text.replace(" ", "T");
  text = text.replace(/([+-]\d{2})$/, "$1:00");
  return text;
}

function normaliseLog(row) {
  return {
    id: row.id,
    title: row.title,
    content: row.content,
    log_date: row.log_date,
    created_at: toIso(row.created_at),
    updated_at: toIso(row.updated_at),
  };
}

// Admin identity still comes from Supabase Auth: the browser signs in with supabase-js,
// then sends the session JWT as "Authorization: Bearer <token>". The Worker verifies that
// JWT against Supabase and checks the admin id, so the write path keeps the same
// protection the Supabase RLS policies used to give.
//
// Only a publishable (anon-equivalent) key is needed for the verification call — no
// service_role / secret key is ever deployed.
async function requireAdmin(request, env) {
  const header = request.headers.get("Authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token) return { error: "请先登录管理员账号。", status: 401 };
  if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) {
    return { error: "Worker 缺少 Supabase 校验配置。", status: 500 };
  }

  let response;
  try {
    response = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, {
      headers: {
        apikey: env.SUPABASE_ANON_KEY,
        Authorization: `Bearer ${token}`,
      },
    });
  } catch (e) {
    return { error: "无法校验登录状态，请稍后再试。", status: 502 };
  }

  if (!response.ok) return { error: "登录状态无效或已过期，请重新登录。", status: 401 };
  const user = await response.json().catch(() => null);
  if (!user || !user.id) return { error: "登录状态无效或已过期，请重新登录。", status: 401 };
  if (env.ADMIN_USER_ID && user.id !== env.ADMIN_USER_ID) {
    return { error: "该账号没有管理权限。", status: 403 };
  }
  return { user };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/$/, "") || "/";

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    // Data ownership (see docs/data-sources.md):
    //   - renovation_logs -> this Worker -> the D1 binding "database" (the only store)
    //   - site_comments   -> this Worker -> the D1 binding "database" (the only store)
    // Supabase is used for authentication only.
    if (path === "/api/health" && request.method === "GET") {
      try {
        const logs = await env.database.prepare("SELECT COUNT(*) AS count FROM renovation_logs").first();
        const comments = await env.database.prepare("SELECT COUNT(*) AS count FROM site_comments").first();
        return json({
          ok: true,
          database: "connected",
          counts: { renovation_logs: logs?.count ?? 0, site_comments: comments?.count ?? 0 },
          stores: { renovation_logs: "d1", site_comments: "d1" },
        });
      } catch (e) {
        return error("Database check failed", 500);
      }
    }

    if (path === "/api/renovation-logs") {
      if (request.method === "GET") {
        try {
          const { results = [] } = await env.database.prepare(
            "SELECT id, title, content, log_date, created_at, updated_at FROM renovation_logs ORDER BY log_date DESC, created_at DESC"
          ).all();
          return json(results.map(normaliseLog));
        } catch (e) {
          return error("Could not load renovation logs", 500);
        }
      }

      if (request.method === "POST" || request.method === "PUT") {
        const auth = await requireAdmin(request, env);
        if (auth.error) return error(auth.error, auth.status);

        let body;
        try {
          body = await request.json();
        } catch (e) {
          return error("请求格式不正确。", 400);
        }

        const title = String(body.title ?? "").trim().slice(0, 160);
        const content = String(body.content ?? "").trim().slice(0, 20000);
        const logDate = String(body.log_date ?? "").trim().slice(0, 10);
        if (!title || !content || !/^\d{4}-\d{2}-\d{2}$/.test(logDate)) {
          return error("标题、日期和内容都不能为空。", 400);
        }

        const now = new Date().toISOString();
        try {
          if (request.method === "PUT") {
            const id = Number(body.id);
            if (!Number.isInteger(id)) return error("缺少日志 ID。", 400);
            const result = await env.database.prepare(
              "UPDATE renovation_logs SET title = ?, content = ?, log_date = ?, updated_at = ? WHERE id = ?"
            ).bind(title, content, logDate, now, id).run();
            if (result.meta && result.meta.changes === 0) return error("没有找到要更新的日志。", 404);
            return json({ ok: true, id });
          }
          const result = await env.database.prepare(
            "INSERT INTO renovation_logs (title, content, log_date, created_at, updated_at) VALUES (?, ?, ?, ?, ?)"
          ).bind(title, content, logDate, now, now).run();
          return json({ ok: true, id: result.meta?.last_row_id }, 201);
        } catch (e) {
          return error("Could not save renovation log", 500);
        }
      }

      if (request.method === "DELETE") {
        const auth = await requireAdmin(request, env);
        if (auth.error) return error(auth.error, auth.status);

        const id = Number(url.searchParams.get("id"));
        if (!Number.isInteger(id)) return error("缺少日志 ID。", 400);
        try {
          const result = await env.database.prepare("DELETE FROM renovation_logs WHERE id = ?").bind(id).run();
          if (result.meta && result.meta.changes === 0) return error("没有找到要删除的日志。", 404);
          return json({ ok: true, id });
        } catch (e) {
          return error("Could not delete renovation log", 500);
        }
      }
    }

    if (path === "/api/comments" && request.method === "GET") {
      try {
        const { results = [] } = await env.database.prepare(
          "SELECT id, nickname, message, created_at FROM site_comments ORDER BY created_at DESC LIMIT 100"
        ).all();
        return json(results);
      } catch (e) {
        return error("Could not load comments", 500);
      }
    }

    if (path === "/api/comments" && request.method === "POST") {
      try {
        const body = await request.json();
        const nickname = String(body.nickname ?? "").trim().slice(0, 40);
        const message = String(body.message ?? "").trim().slice(0, 2000);
        if (!nickname || !message) return error("Nickname and message are required.");
        const result = await env.database.prepare(
          "INSERT INTO site_comments (nickname, message) VALUES (?, ?)"
        ).bind(nickname, message).run();
        return json({ ok: true, id: result.meta?.last_row_id }, 201);
      } catch (e) {
        return error("Could not submit comment", 500);
      }
    }

    return error("Not found", 404);
  },
};
