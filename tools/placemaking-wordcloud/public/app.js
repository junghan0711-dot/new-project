const CATEGORY_COLORS = {
  文化記憶: "#C24D2C",
  產業創生: "#2A6F5B",
  空間活化: "#34598A",
  青年回流: "#B87A1E",
  生態永續: "#4C7A34",
  一般: "#4E555E",
};

const state = {
  roomId: new URLSearchParams(window.location.search).get("room") || "default",
  selectedCategory: "文化記憶",
  data: null,
  placedWords: [],
  projector: false,
};

const els = {
  shell: document.getElementById("app-shell"),
  roomBadge: document.getElementById("room-badge"),
  roomTitle: document.getElementById("room-title"),
  roomPrompt: document.getElementById("room-prompt"),
  statTotal: document.getElementById("stat-total"),
  statUnique: document.getElementById("stat-unique"),
  legend: document.getElementById("category-legend"),
  syncStatus: document.getElementById("sync-status"),
  form: document.getElementById("word-form"),
  wordsInput: document.getElementById("words-input"),
  authorInput: document.getElementById("author-input"),
  categoryPills: document.getElementById("category-pills"),
  feedback: document.getElementById("form-feedback"),
  btnSubmit: document.getElementById("btn-submit"),
  recentList: document.getElementById("recent-list"),
  cloudStage: document.getElementById("cloud-stage"),
  canvas: document.getElementById("cloud-canvas"),
  emptyState: document.getElementById("empty-state"),
  tooltip: document.getElementById("cloud-tooltip"),
  topStrip: document.getElementById("top-words-strip"),
  btnProjector: document.getElementById("btn-projector"),
  btnCopyLink: document.getElementById("btn-copy-link"),
  btnExportPng: document.getElementById("btn-export-png"),
  btnExportCsv: document.getElementById("btn-export-csv"),
  btnClearRoom: document.getElementById("btn-clear-room"),
  btnRoomSettings: document.getElementById("btn-room-settings"),
  roomModal: document.getElementById("room-modal"),
  roomForm: document.getElementById("room-form"),
  modalRoomId: document.getElementById("modal-room-id"),
  modalRoomTitle: document.getElementById("modal-room-title"),
  modalRoomPrompt: document.getElementById("modal-room-prompt"),
  btnModalCancel: document.getElementById("btn-modal-cancel"),
};

function setFeedback(text, isError = false) {
  els.feedback.textContent = text;
  els.feedback.classList.toggle("error", isError);
}

function updateRoomLinks() {
  els.roomBadge.textContent = `場次：${state.roomId}`;
  els.btnExportCsv.href = `/api/export?room=${encodeURIComponent(state.roomId)}`;
}

function renderLegend(categoryCounts = {}) {
  els.legend.innerHTML = "";
  for (const [cat, color] of Object.entries(CATEGORY_COLORS)) {
    const count = categoryCounts[cat] || 0;
    const item = document.createElement("span");
    item.className = "legend-item";
    const dot = document.createElement("span");
    dot.className = "legend-dot";
    dot.style.backgroundColor = color;
    const label = document.createElement("span");
    label.textContent = count > 0 ? `${cat} (${count})` : cat;
    item.append(dot, label);
    els.legend.appendChild(item);
  }
}

function renderRecent(recent = []) {
  els.recentList.innerHTML = "";
  if (recent.length === 0) {
    const li = document.createElement("li");
    li.className = "recent-item";
    li.textContent = "尚無紀錄";
    els.recentList.appendChild(li);
    return;
  }

  for (const row of recent) {
    const li = document.createElement("li");
    li.className = "recent-item";

    const meta = document.createElement("div");
    meta.className = "recent-meta";

    const wordEl = document.createElement("span");
    wordEl.className = "recent-word";
    wordEl.textContent = row.word;

    const tag = document.createElement("span");
    tag.className = "recent-tag";
    tag.textContent = row.category;
    tag.style.backgroundColor = CATEGORY_COLORS[row.category] || CATEGORY_COLORS["一般"];

    meta.append(wordEl, tag);

    if (row.author) {
      const author = document.createElement("span");
      author.className = "recent-author";
      author.textContent = row.author;
      meta.appendChild(author);
    }

    const delBtn = document.createElement("button");
    delBtn.className = "recent-del";
    delBtn.type = "button";
    delBtn.title = "刪除此筆";
    delBtn.textContent = "×";
    delBtn.addEventListener("click", () => deleteEntry(row.id));

    li.append(meta, delBtn);
    els.recentList.appendChild(li);
  }
}

function renderTopStrip(words = []) {
  els.topStrip.innerHTML = "";
  for (const w of words.slice(0, 10)) {
    const chip = document.createElement("div");
    chip.className = "top-chip";
    chip.style.borderLeft = `4px solid ${CATEGORY_COLORS[w.category] || CATEGORY_COLORS["一般"]}`;
    const wordSpan = document.createTextNode(w.word + " ");
    const countSpan = document.createElement("span");
    countSpan.textContent = `×${w.count}`;
    chip.append(wordSpan, countSpan);
    els.topStrip.appendChild(chip);
  }
}

function boxesOverlap(a, b, pad = 6) {
  return !(
    a.right + pad < b.left ||
    a.left - pad > b.right ||
    a.bottom + pad < b.top ||
    a.top - pad > b.bottom
  );
}

function renderWordCloud(words = []) {
  const rect = els.cloudStage.getBoundingClientRect();
  const width = Math.max(320, Math.floor(rect.width));
  const height = Math.max(320, Math.floor(rect.height));
  const dpr = window.devicePixelRatio || 1;

  els.canvas.width = width * dpr;
  els.canvas.height = height * dpr;
  els.canvas.style.width = `${width}px`;
  els.canvas.style.height = `${height}px`;

  const ctx = els.canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);

  els.emptyState.hidden = words.length > 0;
  state.placedWords = [];
  if (words.length === 0) return;

  const maxCount = Math.max(...words.map((w) => w.count), 1);
  const minCount = Math.min(...words.map((w) => w.count), 1);
  const maxFont = Math.min(68, Math.max(38, Math.floor(Math.min(width, height) * 0.13)));
  const minFont = Math.max(15, Math.floor(maxFont * 0.28));

  const cx = width / 2;
  const cy = height / 2;
  const placedBoxes = [];

  for (let i = 0; i < words.length; i++) {
    const item = words[i];
    const ratio = maxCount === minCount ? 1 : (item.count - minCount) / (maxCount - minCount);
    const fontSize = Math.round(minFont + Math.pow(ratio, 0.72) * (maxFont - minFont));
    const fontWeight = ratio > 0.45 ? 700 : 600;
    const font = `${fontWeight} ${fontSize}px "PingFang TC", "Noto Sans TC", "Microsoft JhengHei", sans-serif`;

    ctx.font = font;
    const metrics = ctx.measureText(item.word);
    const textW = Math.ceil(metrics.width);
    const textH = Math.ceil(fontSize * 1.12);

    let placed = null;
    for (let step = 0; step < 900; step++) {
      const angle = step * 0.28;
      const radius = 3.2 * angle;
      const x = cx + Math.cos(angle) * radius * (width / Math.max(height, 1) > 1.25 ? 1.25 : 1);
      const y = cy + Math.sin(angle) * radius;

      const box = {
        left: x - textW / 2,
        right: x + textW / 2,
        top: y - textH / 2,
        bottom: y + textH / 2,
      };

      if (box.left < 12 || box.right > width - 12 || box.top < 12 || box.bottom > height - 12) {
        continue;
      }

      let collides = false;
      for (const other of placedBoxes) {
        if (boxesOverlap(box, other, 6)) {
          collides = true;
          break;
        }
      }
      if (!collides) {
        placed = { x, y, box };
        break;
      }
    }

    if (!placed) continue;

    placedBoxes.push(placed.box);
    const color = CATEGORY_COLORS[item.category] || CATEGORY_COLORS["一般"];

    ctx.fillStyle = color;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(item.word, placed.x, placed.y);

    state.placedWords.push({
      ...item,
      box: placed.box,
      cx: placed.x,
      cy: placed.y,
    });
  }
}

function applyData(data) {
  state.data = data;
  els.roomTitle.textContent = data.room.title;
  els.roomPrompt.textContent = data.room.prompt;
  document.title = `${data.room.title}｜互動文字雲`;
  els.statTotal.textContent = String(data.stats.total_entries);
  els.statUnique.textContent = String(data.stats.unique_words);
  renderLegend(data.stats.category_counts);
  renderRecent(data.recent);
  renderTopStrip(data.words);
  renderWordCloud(data.words);
}

async function fetchWordCloud() {
  try {
    const res = await fetch(`/api/wordcloud?room=${encodeURIComponent(state.roomId)}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    applyData(data);
    const now = new Date();
    els.syncStatus.textContent = `已同步 ${now.toTimeString().slice(0, 8)}`;
  } catch {
    els.syncStatus.textContent = "同步暫時失敗，稍後重試";
  }
}

async function submitWords(event) {
  event.preventDefault();
  const words = els.wordsInput.value.trim();
  if (!words) return;

  const author = els.authorInput.value.trim();
  if (author) {
    localStorage.setItem("placemaking_author", author);
  }

  els.btnSubmit.disabled = true;
  setFeedback("送出中...");
  try {
    const res = await fetch("/api/words", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        room: state.roomId,
        words,
        category: state.selectedCategory,
        author,
      }),
    });
    const payload = await res.json();
    if (!res.ok) {
      setFeedback(payload.error || "送出失敗", true);
      return;
    }
    els.wordsInput.value = "";
    applyData(payload.data);
    setFeedback(`已投入 ${payload.inserted} 個詞：${payload.words.join("、")}`);
  } catch {
    setFeedback("網路異常，請稍後再試", true);
  } finally {
    els.btnSubmit.disabled = false;
  }
}

async function deleteEntry(id) {
  try {
    const res = await fetch(
      `/api/words?room=${encodeURIComponent(state.roomId)}&id=${encodeURIComponent(id)}`,
      { method: "DELETE" }
    );
    if (!res.ok) return;
    const payload = await res.json();
    applyData(payload.data);
  } catch {
    // ignore transient error
  }
}

async function clearRoom() {
  if (!window.confirm(`確定要清空場次「${state.roomId}」的所有關鍵詞紀錄嗎？`)) return;
  try {
    const res = await fetch(
      `/api/words?room=${encodeURIComponent(state.roomId)}&confirm=true`,
      { method: "DELETE" }
    );
    if (!res.ok) return;
    const payload = await res.json();
    applyData(payload.data);
    setFeedback("已清空本場次紀錄");
  } catch {
    setFeedback("清空失敗", true);
  }
}

function initEvents() {
  const savedAuthor = localStorage.getItem("placemaking_author");
  if (savedAuthor) els.authorInput.value = savedAuthor;

  els.categoryPills.addEventListener("click", (e) => {
    const btn = e.target.closest(".cat-pill");
    if (!btn) return;
    for (const pill of els.categoryPills.querySelectorAll(".cat-pill")) {
      pill.classList.remove("active");
    }
    btn.classList.add("active");
    state.selectedCategory = btn.dataset.cat;
  });

  els.form.addEventListener("submit", submitWords);

  els.wordsInput.addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      els.form.requestSubmit();
    }
  });

  els.btnProjector.addEventListener("click", () => {
    state.projector = !state.projector;
    els.shell.classList.toggle("projector", state.projector);
    els.btnProjector.textContent = state.projector ? "返回編輯" : "投影模式";
    requestAnimationFrame(() => renderWordCloud(state.data?.words || []));
  });

  els.btnCopyLink.addEventListener("click", async () => {
    const shareUrl = `${window.location.origin}/?room=${encodeURIComponent(state.roomId)}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      els.btnCopyLink.textContent = "已複製！";
      setTimeout(() => (els.btnCopyLink.textContent = "複製網址"), 1600);
    } catch {
      window.prompt("複製此分享連結給學員：", shareUrl);
    }
  });

  els.btnExportPng.addEventListener("click", () => {
    const exportCanvas = document.createElement("canvas");
    exportCanvas.width = els.canvas.width;
    exportCanvas.height = els.canvas.height;
    const ctx = exportCanvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, exportCanvas.width, exportCanvas.height);
    ctx.drawImage(els.canvas, 0, 0);
    const link = document.createElement("a");
    link.download = `placemaking-wordcloud-${state.roomId}.png`;
    link.href = exportCanvas.toDataURL("image/png");
    link.click();
  });

  els.btnClearRoom.addEventListener("click", clearRoom);

  els.btnRoomSettings.addEventListener("click", () => {
    els.modalRoomId.value = state.roomId;
    els.modalRoomTitle.value = state.data?.room?.title || "";
    els.modalRoomPrompt.value = state.data?.room?.prompt || "";
    els.roomModal.showModal();
  });

  els.btnModalCancel.addEventListener("click", () => els.roomModal.close());

  els.roomForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const nextRoom = els.modalRoomId.value.trim() || "default";
    const title = els.modalRoomTitle.value.trim();
    const prompt = els.modalRoomPrompt.value.trim();

    if (nextRoom !== state.roomId) {
      state.roomId = nextRoom;
      const nextUrl = new URL(window.location.href);
      nextUrl.searchParams.set("room", nextRoom);
      window.history.replaceState({}, "", nextUrl);
      updateRoomLinks();
    }

    await fetch("/api/room", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ room: state.roomId, title, prompt }),
    });
    els.roomModal.close();
    await fetchWordCloud();
  });

  els.canvas.addEventListener("mousemove", (e) => {
    const rect = els.canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const hit = state.placedWords.find(
      (w) => mx >= w.box.left && mx <= w.box.right && my >= w.box.top && my <= w.box.bottom
    );
    if (!hit) {
      els.tooltip.hidden = true;
      return;
    }
    els.tooltip.hidden = false;
    els.tooltip.style.left = `${hit.cx}px`;
    els.tooltip.style.top = `${hit.box.top}px`;
    els.tooltip.textContent = `${hit.word} · ${hit.count} 次（${hit.category}）`;
  });

  els.canvas.addEventListener("mouseleave", () => {
    els.tooltip.hidden = true;
  });

  window.addEventListener("resize", () => {
    renderWordCloud(state.data?.words || []);
  });

  setInterval(() => {
    if (!document.hidden) fetchWordCloud();
  }, 5000);
}

updateRoomLinks();
initEvents();
fetchWordCloud();
