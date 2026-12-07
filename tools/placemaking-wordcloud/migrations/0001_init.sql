CREATE TABLE IF NOT EXISTS rooms (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  prompt TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  room_id TEXT NOT NULL,
  word TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT '一般',
  author TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_entries_room_word ON entries(room_id, word);
CREATE INDEX IF NOT EXISTS idx_entries_room_id ON entries(room_id, id DESC);

INSERT OR IGNORE INTO rooms (id, title, prompt, created_at)
VALUES (
  'default',
  '地方創生工作坊｜核心關鍵詞共創',
  '談到地方創生，你認為最關鍵的資源、課題或願景詞彙是什麼？（可輸入多個詞，次數越多字體越大）',
  '2026-12-07T09:00:00.000Z'
);
