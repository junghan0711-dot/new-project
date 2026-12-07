interface RoomRow {
  id: string;
  title: string;
  prompt: string;
  created_at: string;
}

interface WordCategoryRow {
  word: string;
  category: string;
  cnt: number;
  last_id: number;
}

interface EntryRow {
  id: number;
  word: string;
  category: string;
  author: string;
  created_at: string;
}

const VALID_CATEGORIES = new Set([
  "文化記憶",
  "產業創生",
  "空間活化",
  "青年回流",
  "生態永續",
  "一般",
]);

const DEFAULT_TITLE = "地方創生工作坊｜核心關鍵詞共創";
const DEFAULT_PROMPT =
  "談到地方創生，你認為最關鍵的資源、課題或願景詞彙是什麼？（可輸入多個詞，次數越多字體越大）";

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

function logEvent(level: "info" | "error", payload: Record<string, unknown>): void {
  const line = JSON.stringify({ level, ts: new Date().toISOString(), ...payload });
  if (level === "error") {
    console.error(line);
  } else {
    console.log(line);
  }
}

function normalizeRoomId(raw: string | null | undefined): string {
  const cleaned = (raw ?? "").trim().replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40);
  return cleaned || "default";
}

function normalizeCategory(raw: string | null | undefined): string {
  const trimmed = (raw ?? "").trim();
  return VALID_CATEGORIES.has(trimmed) ? trimmed : "一般";
}

function parseWords(input: string): string[] {
  const parts = input
    .split(/[\n,，、;；]+/)
    .map((s) => s.trim().replace(/\s+/g, " "))
    .filter((s) => s.length > 0)
    .map((s) => Array.from(s).slice(0, 24).join(""));
  return parts.slice(0, 10);
}

async function ensureRoom(db: D1Database, roomId: string): Promise<RoomRow> {
  const existing = await db
    .prepare("SELECT id, title, prompt, created_at FROM rooms WHERE id = ?")
    .bind(roomId)
    .first<RoomRow>();
  if (existing) return existing;

  const title = roomId === "default" ? DEFAULT_TITLE : `地方創生工作坊｜${roomId}`;
  const createdAt = new Date().toISOString();
  await db
    .prepare("INSERT OR IGNORE INTO rooms (id, title, prompt, created_at) VALUES (?, ?, ?, ?)")
    .bind(roomId, title, DEFAULT_PROMPT, createdAt)
    .run();

  const created = await db
    .prepare("SELECT id, title, prompt, created_at FROM rooms WHERE id = ?")
    .bind(roomId)
    .first<RoomRow>();
  return created ?? { id: roomId, title, prompt: DEFAULT_PROMPT, created_at: createdAt };
}

async function readBoundedJson<T>(request: Request, maxBytes = 8192): Promise<T> {
  const cl = Number(request.headers.get("content-length") ?? "0");
  if (cl > maxBytes) {
    throw new Error("PAYLOAD_TOO_LARGE");
  }
  const text = await request.text();
  if (text.length > maxBytes) {
    throw new Error("PAYLOAD_TOO_LARGE");
  }
  return JSON.parse(text) as T;
}

function csvCell(value: string | number): string {
  const raw = String(value);
  // Neutralize spreadsheet formula triggers on export
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

async function buildWordCloudPayload(db: D1Database, roomId: string) {
  const room = await ensureRoom(db, roomId);
  const [wordCatRes, recentRes] = await db.batch([
    db
      .prepare(
        "SELECT word, category, COUNT(*) AS cnt, MAX(id) AS last_id FROM entries WHERE room_id = ? GROUP BY word, category"
      )
      .bind(roomId),
    db
      .prepare(
        "SELECT id, word, category, author, created_at FROM entries WHERE room_id = ? ORDER BY id DESC LIMIT 20"
      )
      .bind(roomId),
  ]);

  const rows = (wordCatRes.results ?? []) as WordCategoryRow[];
  const recent = (recentRes.results ?? []) as EntryRow[];

  const byWord = new Map<
    string,
    { word: string; count: number; topCat: string; topCatCount: number; lastId: number }
  >();
  const categoryCounts: Record<string, number> = {};
  let totalEntries = 0;

  for (const r of rows) {
    totalEntries += r.cnt;
    categoryCounts[r.category] = (categoryCounts[r.category] ?? 0) + r.cnt;

    const prev = byWord.get(r.word);
    if (!prev) {
      byWord.set(r.word, {
        word: r.word,
        count: r.cnt,
        topCat: r.category,
        topCatCount: r.cnt,
        lastId: r.last_id,
      });
    } else {
      prev.count += r.cnt;
      if (r.last_id > prev.lastId) prev.lastId = r.last_id;
      if (r.cnt > prev.topCatCount) {
        prev.topCat = r.category;
        prev.topCatCount = r.cnt;
      }
    }
  }

  const words = Array.from(byWord.values())
    .sort((a, b) => b.count - a.count || b.lastId - a.lastId)
    .slice(0, 120)
    .map((item) => ({
      word: item.word,
      count: item.count,
      category: item.topCat,
      last_id: item.lastId,
    }));

  return {
    room,
    words,
    recent,
    stats: {
      total_entries: totalEntries,
      unique_words: byWord.size,
      category_counts: categoryCounts,
    },
  };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;

    if (!pathname.startsWith("/api/")) {
      return env.ASSETS.fetch(request);
    }

    try {
      if (pathname === "/api/health" && request.method === "GET") {
        const row = await env.DB.prepare("SELECT 1 AS ok").first<{ ok: number }>();
        return json({ ok: row?.ok === 1, db: "connected" });
      }

      if (pathname === "/api/wordcloud" && request.method === "GET") {
        const roomId = normalizeRoomId(url.searchParams.get("room"));
        const data = await buildWordCloudPayload(env.DB, roomId);
        return json(data);
      }

      if (pathname === "/api/words" && request.method === "POST") {
        const body = await readBoundedJson<{
          room?: string;
          words?: string;
          word?: string;
          category?: string;
          author?: string;
        }>(request);

        const roomId = normalizeRoomId(body.room);
        const rawInput = body.words ?? body.word ?? "";
        const parsed = parseWords(rawInput);
        if (parsed.length === 0) {
          return json({ error: "請至少輸入一個關鍵詞" }, 400);
        }

        const category = normalizeCategory(body.category);
        const author = Array.from((body.author ?? "").trim()).slice(0, 20).join("");
        const now = new Date().toISOString();

        await ensureRoom(env.DB, roomId);
        const stmt = env.DB.prepare(
          "INSERT INTO entries (room_id, word, category, author, created_at) VALUES (?, ?, ?, ?, ?)"
        );
        await env.DB.batch(parsed.map((w) => stmt.bind(roomId, w, category, author, now)));

        logEvent("info", { event: "words_inserted", roomId, count: parsed.length, category });
        const data = await buildWordCloudPayload(env.DB, roomId);
        return json({ ok: true, inserted: parsed.length, words: parsed, data }, 201);
      }

      if (pathname === "/api/room" && request.method === "PATCH") {
        const body = await readBoundedJson<{
          room?: string;
          title?: string;
          prompt?: string;
        }>(request);

        const roomId = normalizeRoomId(body.room);
        const current = await ensureRoom(env.DB, roomId);
        const title = Array.from((body.title ?? current.title).trim()).slice(0, 60).join("") || current.title;
        const prompt =
          Array.from((body.prompt ?? current.prompt).trim()).slice(0, 200).join("") || current.prompt;

        await env.DB.prepare("UPDATE rooms SET title = ?, prompt = ? WHERE id = ?")
          .bind(title, prompt, roomId)
          .run();

        logEvent("info", { event: "room_updated", roomId });
        return json({ ok: true, room: { ...current, title, prompt } });
      }

      if (pathname === "/api/words" && request.method === "DELETE") {
        const roomId = normalizeRoomId(url.searchParams.get("room"));
        const idParam = url.searchParams.get("id");
        if (idParam) {
          const entryId = Number(idParam);
          if (!Number.isInteger(entryId) || entryId <= 0) {
            return json({ error: "無效的詞彙 ID" }, 400);
          }
          await env.DB.prepare("DELETE FROM entries WHERE id = ? AND room_id = ?")
            .bind(entryId, roomId)
            .run();
          logEvent("info", { event: "entry_deleted", roomId, entryId });
          const data = await buildWordCloudPayload(env.DB, roomId);
          return json({ ok: true, data });
        }

        if (url.searchParams.get("confirm") !== "true") {
          return json({ error: "清空場次需加上 confirm=true" }, 400);
        }
        await env.DB.prepare("DELETE FROM entries WHERE room_id = ?").bind(roomId).run();
        logEvent("info", { event: "room_cleared", roomId });
        const data = await buildWordCloudPayload(env.DB, roomId);
        return json({ ok: true, data });
      }

      if (pathname === "/api/export" && request.method === "GET") {
        const roomId = normalizeRoomId(url.searchParams.get("room"));
        const { results } = await env.DB.prepare(
          "SELECT id, word, category, author, created_at FROM entries WHERE room_id = ? ORDER BY id ASC"
        )
          .bind(roomId)
          .all<EntryRow>();

        const lines = ["ID,場次,關鍵詞,面向分類,填寫者,提交時間"];
        for (const r of results ?? []) {
          lines.push(
            [
              csvCell(r.id),
              csvCell(roomId),
              csvCell(r.word),
              csvCell(r.category),
              csvCell(r.author),
              csvCell(r.created_at),
            ].join(",")
          );
        }
        const csv = "\uFEFF" + lines.join("\r\n");
        return new Response(csv, {
          headers: {
            "content-type": "text/csv; charset=utf-8",
            "content-disposition": `attachment; filename="placemaking-wordcloud-${roomId}.csv"`,
            "cache-control": "no-store",
          },
        });
      }

      return json({ error: "Not Found" }, 404);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg === "PAYLOAD_TOO_LARGE") {
        return json({ error: "輸入內容過大" }, 413);
      }
      logEvent("error", { event: "api_error", path: pathname, error: msg });
      return json({ error: "伺服器發生錯誤，請稍後再試" }, 500);
    }
  },
} satisfies ExportedHandler<Env>;
