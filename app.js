"use strict";

/* ═══════════════════════════════════════════════════════════
   CAR/PRICE PERM — app.js
   Секции:
     1. КОНСТАНТЫ
     2. СОСТОЯНИЕ
     3. УТИЛИТЫ ФОРМАТИРОВАНИЯ
     4. УТИЛИТЫ ДАННЫХ
     5. РЕЖИМ ПРОФИ/ПРОСТОЙ
     6. ИЗБРАННОЕ
     7. МАРКИ (селект)
     8. ЗАГРУЗКА data.json
     9. ТИКЕР
    10. СПИСОК МОДЕЛЕЙ
    11. ВЫБОР МОДЕЛИ → ОТКРЫТЬ ОКНО
    12. ОКНА ГРАФИКОВ (создание, drag, resize, магнит)
    13. РЕНДЕР ГРАФИКА
    14. МОДАЛКА ТОП-5 ИЗМЕНЕНИЙ
    15. НОВОСТИ
    16. ДОК (сворачивание панелей)
    17. РЕСАЙЗЕР САЙДБАРА
    18. ИНИЦИАЛИЗАЦИЯ
   ═══════════════════════════════════════════════════════════ */


/* ═══════════════ 1. КОНСТАНТЫ ═══════════════ */
const TZ_OFFSET_HOURS = 2;   // +2 часа к UTC (Пермь/Екатеринбург)
const SNAP_PX = 12;          // радиус магнитного прилипания окон
const WINDOW_MIN_W = 380;
const WINDOW_MIN_H = 260;


/* ═══════════════ 2. СОСТОЯНИЕ ═══════════════ */
const state = {
  data: null,
  models: [],
  search: "",
  brandFilter: "",
  sortMode: "delta-desc",
  deltas: {},
  favorites: new Set(JSON.parse(localStorage.getItem('favorites') || '[]')),
  news: [],
  mode: localStorage.getItem('mode') || 'pro',
  openCharts: new Map(),    // name → chartData
  zIndex: 10,
  current: null,
};

const $ = (id) => document.getElementById(id);


/* ═══════════════ 3. УТИЛИТЫ ФОРМАТИРОВАНИЯ ═══════════════ */
const nf = new Intl.NumberFormat("ru-RU");

const fmtFull = (p) =>
  p == null || !isFinite(p) ? "—" : nf.format(Math.round(p)) + " ₽";

function fmtCompact(p) {
  if (p == null || !isFinite(p)) return "—";
  if (p >= 1e6) return (p / 1e6).toFixed(2) + "M";
  if (p >= 1e3) return Math.round(p / 1e3) + "K";
  return String(Math.round(p));
}

function fmtPct(x) {
  if (x == null || !isFinite(x)) return "—";
  const s = x > 0 ? "+" : x < 0 ? "−" : "";
  return s + Math.abs(x).toFixed(2) + "%";
}

function deltaClass(x) {
  if (x == null || !isFinite(x) || Math.abs(x) < 0.005) return "flat";
  return x > 0 ? "up" : "down";
}

function fmtPermDate(date) {
  try {
    const d = new Date(date);
    if (isNaN(d.getTime())) return date;
    const d2 = new Date(d.getTime() + TZ_OFFSET_HOURS * 3600 * 1000);
    return d2.toLocaleString("ru-RU", {
      day: "2-digit", month: "2-digit",
      hour: "2-digit", minute: "2-digit", timeZone: "UTC"
    });
  } catch { return date; }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}


/* ═══════════════ 4. УТИЛИТЫ ДАННЫХ ═══════════════ */
function sliceByPeriod(history, days) {
  if (!days) return history;
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - days);
  const iso = cutoff.toISOString().slice(0, 10);
  return history.filter(h => h.date >= iso);
}

function getBestYearData(model) {
  if (!model || !model.years) return null;
  let best = null;
  for (const y of Object.keys(model.years)) {
    const hist = model.years[y];
    if (!hist || !hist.length) continue;
    if (!best || hist.length > best.count ||
        (hist.length === best.count && y > best.year)) {
      best = { year: y, count: hist.length, history: hist };
    }
  }
  if (!best) return null;
  return {
    year: best.year,
    history: best.history,
    data: best.history[best.history.length - 1],
  };
}

function getYearDelta(history) {
  if (!history || history.length < 2) return null;
  const sorted = history.slice().sort((a, b) => a.date.localeCompare(b.date));
  const mid = (h) => ((h.min_avg || 0) + (h.max_avg || 0)) / 2;
  const first = mid(sorted[0]);
  const last = mid(sorted[sorted.length - 1]);
  if (!first) return null;
  return {
    pct: ((last - first) / first) * 100,
    from: sorted[0].date,
    to: sorted[sorted.length - 1].date,
    points: sorted.length,
  };
}

function sparkline(history, color) {
  if (history.length < 2) return "";
  const W = 100, H = 22, PAD = 1;
  const vals = history.map(h => h.max_avg);
  const mn = Math.min(...vals), mx = Math.max(...vals);
  const span = (mx - mn) || 1;
  const stepX = (W - PAD * 2) / (vals.length - 1);
  const pts = vals.map((v, i) => {
    const x = PAD + i * stepX;
    const y = H - PAD - ((v - mn) / span) * (H - PAD * 2);
    return x.toFixed(1) + "," + y.toFixed(1);
  }).join(" ");
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><polyline points="${pts}" fill="none" stroke="${color}" stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
}


/* ═══════════════ 5. РЕЖИМ ПРОФИ/ПРОСТОЙ ═══════════════ */
function applyMode(mode) {
  state.mode = mode;
  document.body.classList.toggle('mode-simple', mode === 'simple');
  document.body.classList.toggle('mode-pro', mode === 'pro');
  const btn = $('mode-toggle');
  if (btn) btn.textContent = mode === 'simple' ? '👤 Простой' : '👤 Профи';
  localStorage.setItem('mode', mode);
  for (const [, cd] of state.openCharts) renderChartWindow(cd);
}

function initModeToggle() {
  const btn = $('mode-toggle');
  if (!btn) return;
  btn.addEventListener('click', () => {
    applyMode(state.mode === 'pro' ? 'simple' : 'pro');
  });
  applyMode(state.mode);
}


/* ═══════════════ 6. ИЗБРАННОЕ ═══════════════ */
function toggleFavorite(name, event) {
  event.stopPropagation();
  if (state.favorites.has(name)) state.favorites.delete(name);
  else state.favorites.add(name);
  localStorage.setItem('favorites', JSON.stringify([...state.favorites]));
  updateFavoritesTab();
  renderModelList();
}

function updateFavoritesTab() {
  const tab = $('favorites-tab');
  if (!tab) return;
  const n = state.favorites.size;
  tab.textContent = n ? `★ (${n})` : `★`;
}


/* ═══════════════ 7. МАРКИ (селект) ═══════════════ */
function populateBrandSelect() {
  const brandSel = $("brand-select");
  if (!brandSel) return;
  const brandCount = new Map();
  for (const m of state.models) {
    const mark = (m.mark || "").trim();
    if (!mark) continue;
    brandCount.set(mark, (brandCount.get(mark) || 0) + 1);
  }
  const brands = [...brandCount.keys()].sort((a, b) => {
    const diff = brandCount.get(b) - brandCount.get(a);
    return diff !== 0 ? diff : a.localeCompare(b, "ru");
  });
  brandSel.innerHTML = `<option value="">Все марки</option>`;
  for (const b of brands) {
    const opt = document.createElement("option");
    opt.value = b;
    opt.textContent = `${b} (${brandCount.get(b)})`;
    brandSel.appendChild(opt);
  }
  brandSel.addEventListener("change", (e) => {
    state.brandFilter = e.target.value;
    renderModelList();
  });
}


/* ═══════════════ 8. ЗАГРУЗКА data.json ═══════════════ */
async function load() {
  try {
    const resp = await fetch("data/data.json", { cache: "no-store" });
    if (!resp.ok) throw new Error("HTTP " + resp.status);
    state.data = await resp.json();
  } catch (err) {
    $("model-list").innerHTML =
      `<div class="loading">Не удалось загрузить data/data.json<br><small>${err.message}</small></div>`;
    $("updated").textContent = "offline";
    return;
  }
  state.models = state.data.models || [];
  state.deltas = {};
  for (const m of state.models) {
    const best = getBestYearData(m);
    const delta = best ? getYearDelta(best.history) : null;
    state.deltas[m.name] = delta ? { ...delta, year: best.year } : null;
  }

  $("updated").textContent = fmtPermDate(state.data.generated_at);

  populateBrandSelect();
  updateFavoritesTab();
  renderTicker();
  renderModelList();

  const searchEl = $("model-search");
  if (searchEl) {
    searchEl.addEventListener("input", (e) => {
      state.search = e.target.value.trim().toLowerCase();
      renderModelList();
    });
  }
  document.querySelectorAll("#sort-tabs button").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("#sort-tabs button").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      state.sortMode = btn.dataset.sort;
      renderModelList();
    });
  });

  loadNews();
  showPriceChangesModal();
}


/* ═══════════════ 9. ТИКЕР ═══════════════ */
function renderTicker() {
  const track = $("ticker-track");
  if (!track) return;
  const items = state.models
    .map(m => {
      const best = getBestYearData(m);
      if (!best) return "";
      const delta = state.deltas[m.name];
      const pct = delta ? delta.pct : 0;
      const cls = deltaClass(pct);
      const color = cls === "up" ? "var(--up)" : cls === "down" ? "var(--down)" : "var(--text-dim)";
      const arrow = !delta ? "•" : pct > 0.005 ? "▲" : pct < -0.005 ? "▼" : "•";
      return `<span class="tick"><b>${m.name}</b><span>${fmtCompact(best.data.max_avg)}</span><span style="color:${color}">${arrow} ${delta ? fmtPct(Math.abs(pct)) : "—"}</span></span>`;
    })
    .filter(Boolean)
    .slice(0, 30);
  track.innerHTML = items.join("") + items.join("");
}


/* ═══════════════ 10. СПИСОК МОДЕЛЕЙ ═══════════════ */
function renderModelList() {
  const list = $("model-list");
  list.innerHTML = "";
  const q = state.search || "";
  const bf = state.brandFilter || "";

  let models = state.models.slice();
  if (bf) models = models.filter(m => (m.mark || "").trim() === bf);
  if (q) models = models.filter(m => m.name.toLowerCase().includes(q));
  if (state.sortMode === "favorites") {
    models = models.filter(m => state.favorites.has(m.name));
  }

  if (!models.length) {
    list.innerHTML = `<div class="loading">${state.sortMode === 'favorites' ? 'Нет избранных моделей' : 'Ничего не найдено'}</div>`;
    return;
  }

  if (state.sortMode === "delta-desc") {
    models.sort((a, b) => {
      const ad = state.deltas[a.name]?.pct;
      const bd = state.deltas[b.name]?.pct;
      if (ad == null && bd == null) return a.name.localeCompare(b.name, "ru");
      if (ad == null) return 1;
      if (bd == null) return -1;
      return bd - ad;
    });
  } else if (state.sortMode === "delta-asc") {
    models.sort((a, b) => {
      const ad = state.deltas[a.name]?.pct;
      const bd = state.deltas[b.name]?.pct;
      if (ad == null && bd == null) return a.name.localeCompare(b.name, "ru");
      if (ad == null) return 1;
      if (bd == null) return -1;
      return ad - bd;
    });
  } else {
    models.sort((a, b) => a.name.localeCompare(b.name, "ru"));
  }

  models.forEach(m => {
    const best = getBestYearData(m);
    const delta = state.deltas[m.name];
    const pct = delta ? delta.pct : null;
    const cls = pct == null ? "flat" : deltaClass(pct);
    const arrow = pct == null ? "" : pct > 0.005 ? "▲" : pct < -0.005 ? "▼" : "•";
    const sparkColor = cls === "up" ? "#0ecb81" : cls === "down" ? "#f6465d" : "#787b86";
    const isFav = state.favorites.has(m.name);

    const row = document.createElement("div");
    row.className = "model-row" + (m.name === state.current ? " active" : "");
    row.dataset.name = m.name;
    row.innerHTML = `
      <div class="star ${isFav ? 'active' : ''}" title="В избранное">${isFav ? '★' : '☆'}</div>
      <div class="name" title="${m.name}">${m.name}</div>
      <div class="num-minmax">
        <span class="num">${best ? fmtCompact(best.data.min_avg) : "—"}</span>
        <span class="num max">${best ? fmtCompact(best.data.max_avg) : "—"}</span>
      </div>
      <div class="delta ${cls}">${pct != null ? arrow + " " + fmtPct(pct) : "—"}</div>
      <div class="spark">${best ? sparkline(best.history.slice(-30), sparkColor) : ""}</div>
    `;
    row.querySelector(".star").addEventListener("click", (e) => toggleFavorite(m.name, e));
    row.addEventListener("click", () => selectModel(m.name));
    list.appendChild(row);
  });
}


/* ═══════════════ 11. ВЫБОР МОДЕЛИ → ОТКРЫТЬ ОКНО ═══════════════ */
function selectModel(name) {
  state.current = name;
  document.querySelectorAll(".model-row").forEach(r => {
    r.classList.toggle("active", r.dataset.name === name);
  });
  openChartWindow(name);
}


/* ═══════════════ 12. ОКНА ГРАФИКОВ ═══════════════ */
function openChartWindow(name) {
  if (state.openCharts.has(name)) {
    focusChartWindow(name);
    return;
  }
  const model = state.models.find(m => m.name === name);
  if (!model) return;

  const area = $('charts-area');
  const areaRect = area.getBoundingClientRect();
  const W = Math.min(620, areaRect.width - 40);
  const H = Math.min(420, areaRect.height - 40);

  const count = state.openCharts.size;
  const maxX = Math.max(0, areaRect.width - W - 20);
  const maxY = Math.max(0, areaRect.height - H - 20);
  const offset = (count % 6) * 32;
  const left = Math.min(20 + offset, maxX);
  const top = Math.min(20 + offset, maxY);

  const el = createChartWindowEl(model);
  el.style.left = left + 'px';
  el.style.top = top + 'px';
  el.style.width = W + 'px';
  el.style.height = H + 'px';
  state.zIndex++;
  el.style.zIndex = state.zIndex;
  area.appendChild(el);

  $('charts-empty')?.classList.add('hidden');

  const best = getBestYearData(model);
  const year = best ? best.year : null;
  const period = 180;

  const cd = {
    el, model, year, period, chart: null,
    els: {
      title: el.querySelector('.win-title'),
      yearSelect: el.querySelector('[data-year-select]'),
      periodTabs: el.querySelectorAll('[data-period-tabs] button'),
      mMin: el.querySelector('[data-metric="min"]'),
      mMax: el.querySelector('[data-metric="max"]'),
      mMinD: el.querySelector('[data-metric="min-d"]'),
      mMaxD: el.querySelector('[data-metric="max-d"]'),
      mSpread: el.querySelector('[data-metric="spread"]'),
      mSpreadP: el.querySelector('[data-metric="spread-p"]'),
      mPeriod: el.querySelector('[data-metric="period"]'),
      mPeriodRng: el.querySelector('[data-metric="period-rng"]'),
      canvas: el.querySelector('canvas'),
    },
  };
  state.openCharts.set(name, cd);

  initChartWindowDrag(el);
  initChartWindowResize(el);
  bindChartWindowControls(cd);

  populateWindowYearSelect(cd);
  renderChartWindow(cd);

  el.addEventListener('mousedown', () => {
    state.zIndex++;
    el.style.zIndex = state.zIndex;
    document.querySelectorAll('.chart-window').forEach(w => w.classList.remove('active'));
    el.classList.add('active');
    state.current = name;
    document.querySelectorAll(".model-row").forEach(r => {
      r.classList.toggle("active", r.dataset.name === name);
    });
  });
  document.querySelectorAll('.chart-window').forEach(w => w.classList.remove('active'));
  el.classList.add('active');

  // Мобильная логика: класс на body + автоскролл к окну
  document.body.classList.toggle('has-charts', state.openCharts.size > 0);
  if (window.matchMedia('(max-width: 980px)').matches) {
    setTimeout(() => {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
  }
}

function focusChartWindow(name) {
  const cd = state.openCharts.get(name);
  if (!cd) return;
  state.zIndex++;
  cd.el.style.zIndex = state.zIndex;
  document.querySelectorAll('.chart-window').forEach(w => w.classList.remove('active'));
  cd.el.classList.add('active');
  state.current = name;
  document.querySelectorAll(".model-row").forEach(r => {
    r.classList.toggle("active", r.dataset.name === name);
  });
}

function closeChartWindow(name) {
  const cd = state.openCharts.get(name);
  if (!cd) return;
  if (cd.chart) cd.chart.destroy();
  cd.el.remove();
  state.openCharts.delete(name);
  if (state.openCharts.size === 0) {
    $('charts-empty')?.classList.remove('hidden');
  }
  document.body.classList.toggle('has-charts', state.openCharts.size > 0);
}

function createChartWindowEl(model) {
  const el = document.createElement('div');
  el.className = 'chart-window';
  el.dataset.model = model.name;
  el.innerHTML = `
    <div class="chart-window-header" data-drag-handle>
      <span class="win-title">${escapeHtml(model.name)}</span>
      <div class="win-controls">
        <select class="year-select" data-year-select></select>
        <div class="period-tabs" data-period-tabs>
          <button data-p="90">3M</button>
          <button data-p="180" class="active">6M</button>
          <button data-p="365">1Y</button>
          <button data-p="0">ALL</button>
        </div>
        <button class="win-btn win-close" data-close-win title="Закрыть">×</button>
      </div>
    </div>
    <div class="chart-window-body">
      <div class="win-metrics">
        <div class="metric">
          <div class="metric-label">
            <span class="pro-only">MIN_AVG</span>
            <span class="simple-only">Самая дешёвая</span>
          </div>
          <div class="metric-value" data-metric="min">—</div>
          <div class="metric-delta" data-metric="min-d">—</div>
        </div>
        <div class="metric">
          <div class="metric-label">
            <span class="pro-only">MAX_AVG</span>
            <span class="simple-only">Самая дорогая</span>
          </div>
          <div class="metric-value" data-metric="max">—</div>
          <div class="metric-delta" data-metric="max-d">—</div>
        </div>
        <div class="metric pro-only-metric">
          <div class="metric-label">SPREAD</div>
          <div class="metric-value" data-metric="spread">—</div>
          <div class="metric-delta muted" data-metric="spread-p">—</div>
        </div>
        <div class="metric pro-only-metric">
          <div class="metric-label">Δ ЗА ПЕРИОД</div>
          <div class="metric-value" data-metric="period">—</div>
          <div class="metric-delta muted" data-metric="period-rng">—</div>
        </div>
      </div>
      <div class="chart-wrap">
        <canvas></canvas>
      </div>
    </div>
    <div class="resize-handle resize-handle-n" data-resize="n"></div>
    <div class="resize-handle resize-handle-s" data-resize="s"></div>
    <div class="resize-handle resize-handle-e" data-resize="e"></div>
    <div class="resize-handle resize-handle-w" data-resize="w"></div>
    <div class="resize-handle resize-handle-nw" data-resize="nw"></div>
    <div class="resize-handle resize-handle-ne" data-resize="ne"></div>
    <div class="resize-handle resize-handle-sw" data-resize="sw"></div>
    <div class="resize-handle resize-handle-se" data-resize="se"></div>
  `;
  return el;
}

function populateWindowYearSelect(cd) {
  const sel = cd.els.yearSelect;
  if (!sel) return;
  sel.innerHTML = '';
  if (cd.model.years) {
    Object.keys(cd.model.years).sort((a, b) => b - a).forEach(y => {
      const opt = document.createElement('option');
      opt.value = y;
      opt.textContent = y + ' год';
      sel.appendChild(opt);
    });
    sel.value = cd.year || '';
  }
  sel.onchange = () => {
    cd.year = sel.value;
    renderChartWindow(cd);
  };
}

function bindChartWindowControls(cd) {
  cd.els.periodTabs.forEach(btn => {
    btn.addEventListener('click', () => {
      cd.els.periodTabs.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      cd.period = parseInt(btn.dataset.p, 10);
      renderChartWindow(cd);
    });
  });
  const closeBtn = cd.el.querySelector('[data-close-win]');
  if (closeBtn) {
    closeBtn.addEventListener('click', () => closeChartWindow(cd.model.name));
  }
}

/* --- DRAG окна с магнитом --- */
function initChartWindowDrag(el) {
  const handle = el.querySelector('[data-drag-handle]');
  if (!handle) return;
  let dragging = false, sx = 0, sy = 0, ox = 0, oy = 0;

  handle.addEventListener('mousedown', (e) => {
    if (e.target.closest('button, select, .period-tabs')) return;
    dragging = true;
    sx = e.clientX; sy = e.clientY;
    ox = parseFloat(el.style.left) || 0;
    oy = parseFloat(el.style.top) || 0;
    document.body.style.userSelect = 'none';
    document.body.classList.add('dragging-window');
    el.classList.add('snap-active');
    e.preventDefault();
  });

  document.addEventListener('mousemove', (e) => {
    if (!dragging) return;
    const area = $('charts-area');
    const areaRect = area.getBoundingClientRect();
    const winW = el.offsetWidth;
    const winH = el.offsetHeight;
    let nx = ox + (e.clientX - sx);
    let ny = oy + (e.clientY - sy);

    const targets = getSnapTargets(el);

    // Прилипание по X
    let snapX = null;
    for (const tx of targets.x) {
      if (Math.abs(nx - tx) < SNAP_PX) {
        if (snapX === null || Math.abs(tx - nx) < Math.abs(snapX - nx)) snapX = tx;
      }
      if (Math.abs(nx + winW - tx) < SNAP_PX) {
        const candidate = tx - winW;
        if (snapX === null || Math.abs(candidate - nx) < Math.abs(snapX - nx)) snapX = candidate;
      }
    }
    if (snapX !== null) nx = snapX;

    // Прилипание по Y
    let snapY = null;
    for (const ty of targets.y) {
      if (Math.abs(ny - ty) < SNAP_PX) {
        if (snapY === null || Math.abs(ty - ny) < Math.abs(snapY - ny)) snapY = ty;
      }
      if (Math.abs(ny + winH - ty) < SNAP_PX) {
        const candidate = ty - winH;
        if (snapY === null || Math.abs(candidate - ny) < Math.abs(snapY - ny)) snapY = candidate;
      }
    }
    if (snapY !== null) ny = snapY;

    // Границы области
    nx = Math.max(0, Math.min(areaRect.width - winW, nx));
    ny = Math.max(0, Math.min(areaRect.height - winH, ny));

    el.style.left = nx + 'px';
    el.style.top = ny + 'px';

    showSnapGuides(el, targets, nx, ny, winW, winH);
  });

  document.addEventListener('mouseup', () => {
    if (!dragging) return;
    dragging = false;
    document.body.style.userSelect = '';
    document.body.classList.remove('dragging-window');
    el.classList.remove('snap-active');
    hideSnapGuides();
  });
}

function getSnapTargets(el) {
  const area = $('charts-area');
  const areaRect = area.getBoundingClientRect();
  const targets = {
    x: [0, areaRect.width],
    y: [0, areaRect.height],
  };
  document.querySelectorAll('.chart-window').forEach(w => {
    if (w === el) return;
    const r = w.getBoundingClientRect();
    targets.x.push(r.left - areaRect.left);
    targets.x.push(r.right - areaRect.left);
    targets.y.push(r.top - areaRect.top);
    targets.y.push(r.bottom - areaRect.top);
  });
  return targets;
}

let snapGuidesEl = null;
function ensureSnapGuides() {
  if (snapGuidesEl && snapGuidesEl.parentElement) return snapGuidesEl;
  snapGuidesEl = document.createElement('div');
  snapGuidesEl.id = 'snap-guides';
  snapGuidesEl.innerHTML = '';
  const area = $('charts-area');
  if (area) area.appendChild(snapGuidesEl);
  return snapGuidesEl;
}

function showSnapGuides(el, targets, nx, ny, winW, winH) {
  const area = $('charts-area');
  if (!area) return;
  const g = ensureSnapGuides();
  g.innerHTML = '';

  const vertX = [];
  for (const tx of targets.x) {
    if (Math.abs(nx - tx) < 0.5) vertX.push(tx);
    if (Math.abs(nx + winW - tx) < 0.5) vertX.push(tx);
  }
  const horzY = [];
  for (const ty of targets.y) {
    if (Math.abs(ny - ty) < 0.5) horzY.push(ty);
    if (Math.abs(ny + winH - ty) < 0.5) horzY.push(ty);
  }

  const uniqVert = [...new Set(vertX.map(v => Math.round(v)))];
  const uniqHorz = [...new Set(horzY.map(v => Math.round(v)))];

  for (const x of uniqVert) {
    const line = document.createElement('div');
    line.className = 'snap-guide snap-guide-v';
    line.style.left = x + 'px';
    g.appendChild(line);
  }
  for (const y of uniqHorz) {
    const line = document.createElement('div');
    line.className = 'snap-guide snap-guide-h';
    line.style.top = y + 'px';
    g.appendChild(line);
  }
}

function hideSnapGuides() {
  if (snapGuidesEl) snapGuidesEl.innerHTML = '';
}

/* --- RESIZE окна (8 ручек) --- */
function initChartWindowResize(el) {
  el.querySelectorAll('[data-resize]').forEach(handle => {
    const dir = handle.dataset.resize;
    let resizing = false, sx = 0, sy = 0, ox = 0, oy = 0, ow = 0, oh = 0;

    handle.addEventListener('mousedown', (e) => {
      resizing = true;
      sx = e.clientX; sy = e.clientY;
      ox = parseFloat(el.style.left) || 0;
      oy = parseFloat(el.style.top) || 0;
      ow = el.offsetWidth;
      oh = el.offsetHeight;
      document.body.style.userSelect = 'none';
      e.preventDefault();
      e.stopPropagation();
    });

    document.addEventListener('mousemove', (e) => {
      if (!resizing) return;
      const dx = e.clientX - sx;
      const dy = e.clientY - sy;
      const area = $('charts-area');
      const areaRect = area.getBoundingClientRect();

      let nx = ox, ny = oy, nw = ow, nh = oh;

      if (dir.includes('e')) {
        nw = Math.max(WINDOW_MIN_W, ow + dx);
        if (nx + nw > areaRect.width) nw = areaRect.width - nx;
      }
      if (dir.includes('w')) {
        const maxDeltaW = ow - WINDOW_MIN_W;
        const deltaW = Math.min(maxDeltaW, Math.max(-ox, dx));
        nx = ox + deltaW;
        nw = ow - deltaW;
      }
      if (dir.includes('s')) {
        nh = Math.max(WINDOW_MIN_H, oh + dy);
        if (ny + nh > areaRect.height) nh = areaRect.height - ny;
      }
      if (dir.includes('n')) {
        const maxDeltaH = oh - WINDOW_MIN_H;
        const deltaH = Math.min(maxDeltaH, Math.max(-oy, dy));
        ny = oy + deltaH;
        nh = oh - deltaH;
      }

      el.style.left = nx + 'px';
      el.style.top = ny + 'px';
      el.style.width = nw + 'px';
      el.style.height = nh + 'px';

      const cd = state.openCharts.get(el.dataset.model);
      if (cd && cd.chart) cd.chart.resize();
    });

    document.addEventListener('mouseup', () => {
      if (!resizing) return;
      resizing = false;
      document.body.style.userSelect = '';
    });
  });
}


/* ═══════════════ 13. РЕНДЕР ГРАФИКА ═══════════════ */
function renderChartWindow(cd) {
  const model = cd.model;
  let history = [];
  if (model.years && cd.year && model.years[cd.year]) {
    history = model.years[cd.year];
  } else {
    const best = getBestYearData(model);
    if (best) history = best.history;
  }
  const filtered = sliceByPeriod(history, cd.period);
  renderChartMetrics(cd, filtered);
  renderChartDraw(cd, filtered);
}

function renderChartMetrics(cd, history) {
  const last = history[history.length - 1];
  const yearDelta = getYearDelta(history);

  if (last) {
    cd.els.mMin.textContent = fmtFull(last.min_avg);
    cd.els.mMax.textContent = fmtFull(last.max_avg);
    const dcls = yearDelta ? deltaClass(yearDelta.pct) : "flat";
    const arrow = yearDelta && Math.abs(yearDelta.pct) >= 0.005 ? (yearDelta.pct > 0 ? "▲ " : "▼ ") : "";
    const label = yearDelta
      ? `${arrow}${fmtPct(yearDelta.pct)} (${yearDelta.from} → ${yearDelta.to})`
      : "мало данных";
    cd.els.mMinD.textContent = label;
    cd.els.mMinD.className = "metric-delta " + dcls;
    cd.els.mMaxD.textContent = label;
    cd.els.mMaxD.className = "metric-delta " + dcls;

    const spread = last.max_avg - last.min_avg;
    cd.els.mSpread.textContent = fmtFull(spread);
    cd.els.mSpreadP.textContent = last.min_avg ? ((spread / last.min_avg) * 100).toFixed(1) + "% от MIN" : "—";

    const mins = history.map(h => h.min_avg);
    const maxs = history.map(h => h.max_avg);
    cd.els.mPeriod.textContent = yearDelta ? fmtPct(yearDelta.pct) : "—";
    cd.els.mPeriod.style.color = yearDelta
      ? (yearDelta.pct > 0 ? "var(--up)" : yearDelta.pct < 0 ? "var(--down)" : "var(--text)")
      : "var(--text)";
    cd.els.mPeriodRng.textContent = `${fmtCompact(Math.min(...mins))} – ${fmtCompact(Math.max(...maxs))}`;
  } else {
    cd.els.mMin.textContent = "—";
    cd.els.mMax.textContent = "—";
    cd.els.mSpread.textContent = "—";
    cd.els.mPeriod.textContent = "—";
    cd.els.mMinD.textContent = "—";
    cd.els.mMaxD.textContent = "—";
    cd.els.mSpreadP.textContent = "—";
    cd.els.mPeriodRng.textContent = "—";
  }
}

function renderChartDraw(cd, history) {
  const canvas = cd.els.canvas;
  const ctx = canvas.getContext('2d');
  if (cd.chart) cd.chart.destroy();

  const labels = history.map(h => h.date);
  const mins = history.map(h => h.min_avg);
  const maxs = history.map(h => h.max_avg);
  const mids = history.map(h => Math.round((h.min_avg + h.max_avg) / 2));

  const gMin = ctx.createLinearGradient(0, 0, 0, 400);
  gMin.addColorStop(0, "rgba(14,203,129,0.20)");
  gMin.addColorStop(1, "rgba(14,203,129,0)");
  const gMax = ctx.createLinearGradient(0, 0, 0, 400);
  gMax.addColorStop(0, "rgba(246,70,93,0.20)");
  gMax.addColorStop(1, "rgba(246,70,93,0)");

  const datasets = [
    { label: "min_avg", data: mins, borderColor: "#0ecb81", backgroundColor: gMin,
      fill: true, tension: 0.25, pointRadius: history.length === 1 ? 5 : 0, pointHoverRadius: 5,
      pointHoverBackgroundColor: "#0ecb81", pointHoverBorderColor: "#0b0e11", borderWidth: 1.8 },
    { label: "max_avg", data: maxs, borderColor: "#f6465d", backgroundColor: gMax,
      fill: true, tension: 0.25, pointRadius: history.length === 1 ? 5 : 0, pointHoverRadius: 5,
      pointHoverBackgroundColor: "#f6465d", pointHoverBorderColor: "#0b0e11", borderWidth: 1.8 },
    { label: "mid_avg", data: mids, borderColor: "#f3ba2f", backgroundColor: "transparent",
      borderDash: [5, 5], tension: 0.25, pointRadius: history.length === 1 ? 4 : 0, pointHoverRadius: 5,
      pointHoverBackgroundColor: "#f3ba2f", pointHoverBorderColor: "#0b0e11", borderWidth: 1.5 },
  ];

  cd.chart = new Chart(ctx, {
    type: "line",
    data: { labels, datasets },
    options: {
      responsive: true, maintainAspectRatio: false, animation: { duration: 250 },
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: "#1a1f2e", borderColor: "#2f3545", borderWidth: 1,
          titleColor: "#d1d4dc", bodyColor: "#d1d4dc",
          titleFont: { family: "JetBrains Mono, monospace", size: 11 },
          bodyFont: { family: "JetBrains Mono, monospace", size: 12 },
          padding: 10, displayColors: true,
          callbacks: {
            label: (c) => {
              const simple = state.mode === 'simple';
              let lbl = c.dataset.label;
              if (simple) {
                lbl = lbl === 'min_avg' ? 'Мин' : lbl === 'max_avg' ? 'Макс' : 'Середина рынка';
              }
              return ` ${lbl}: ${fmtFull(c.parsed.y)}`;
            }
          }
        }
      },
      scales: {
        x: {
          grid: { color: "rgba(35,40,56,0.6)", drawBorder: false },
          ticks: { color: "#787b86", font: { family: "JetBrains Mono, monospace", size: 10.5 }, maxRotation: 0, autoSkipPadding: 20 }
        },
        y: {
          position: "right",
          grid: { color: "rgba(35,40,56,0.6)", drawBorder: false },
          ticks: { color: "#787b86", font: { family: "JetBrains Mono, monospace", size: 10.5 }, callback: (v) => fmtCompact(v) }
        }
      }
    }
  });
}


/* ═══════════════ 14. МОДАЛКА ТОП-5 ═══════════════ */
function showPriceChangesModal() {
  const modal = $('changes-modal');
  if (!modal) return;
  const today = new Date().toISOString().slice(0, 10);
  const lastSeen = localStorage.getItem('price-changes-seen');
  if (lastSeen === today) return;

  const withDelta = state.models
    .map(m => ({
      name: m.name,
      mark: m.mark || '',
      year: state.deltas[m.name]?.year,
      delta: state.deltas[m.name],
      best: getBestYearData(m),
    }))
    .filter(x => x.delta && x.delta.pct != null && Math.abs(x.delta.pct) >= 0.1);

  if (withDelta.length < 3) return;

  const sorted = withDelta.slice().sort((a, b) => Math.abs(b.delta.pct) - Math.abs(a.delta.pct));
  const top5 = sorted.slice(0, 5);

  const dates = [...new Set(top5.flatMap(x => [x.delta.from, x.delta.to]))].sort();
  const sub = $('changes-modal-sub');
  if (sub) sub.textContent = `За период ${dates[0]} → ${dates[dates.length - 1]}`;

  const body = $('changes-modal-body');
  if (body) {
    body.innerHTML = top5.map((x, i) => {
      const cls = x.delta.pct > 0 ? 'up' : 'down';
      const arrow = x.delta.pct > 0 ? '▲' : '▼';
      const price = x.best?.data;
      const priceStr = price ? `${fmtCompact(price.min_avg)} – ${fmtCompact(price.max_avg)}` : '—';
      return `<div class="change-item" data-name="${escapeHtml(x.name)}">
        <div class="change-rank">#${i + 1}</div>
        <div class="change-name">${escapeHtml(x.name)}<small>${x.year ? x.year + ' год' : ''}</small></div>
        <div class="change-price">${priceStr}</div>
        <div class="change-pct ${cls}">${arrow} ${fmtPct(x.delta.pct)}</div>
      </div>`;
    }).join("");
  }

  modal.classList.add('open');

  const close = () => {
    modal.classList.remove('open');
    localStorage.setItem('price-changes-seen', today);
  };
  $('changes-modal-close').onclick = close;
  $('changes-modal-ok').onclick = close;
  modal.addEventListener('click', (e) => {
    if (e.target === modal) close();
  });
  document.querySelectorAll('.change-item').forEach(el => {
    el.addEventListener('click', () => {
      const name = el.dataset.name;
      if (name) { close(); selectModel(name); }
    });
  });
}


/* ═══════════════ 15. НОВОСТИ ═══════════════ */
async function loadNews() {
  try {
    const resp = await fetch("data/news.json", { cache: "no-store" });
    if (!resp.ok) throw new Error("HTTP " + resp.status);
    const data = await resp.json();
    state.news = data.items || [];
  } catch (e) {
    state.news = [];
  }
  renderNewsWidget();
}

function renderNewsWidget() {
  const body = $("news-body");
  if (!body) return;
  const items = state.news.slice(0, 10);
  if (!items.length) {
    body.innerHTML = `<div class="news-loading">Новостей пока нет</div>`;
    return;
  }
  body.innerHTML = items.map(it => {
    const dt = parseNewsDate(it.published);
    return `<a class="news-item" href="${it.link}" target="_blank" rel="noopener">
      <span class="news-item-title">${escapeHtml(it.title)}</span>
      <span class="news-item-meta">${it.source || ""} · ${dt}</span>
    </a>`;
  }).join("");
}

function parseNewsDate(s) {
  if (!s) return "";
  try {
    const d = new Date(s);
    if (isNaN(d.getTime())) return s.slice(0, 16);
    const d2 = new Date(d.getTime() + TZ_OFFSET_HOURS * 3600 * 1000);
    return d2.toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "UTC" });
  } catch { return ""; }
}

function initNewsToggle() {
  const widget = $('news-widget');
  const toggle = $('news-toggle');
  if (!widget || !toggle) return;
  if (localStorage.getItem('news-collapsed') === '1') {
    widget.classList.add('collapsed');
    toggle.textContent = '+';
  } else {
    toggle.textContent = '–';
  }
  toggle.addEventListener('click', (e) => {
    e.stopPropagation();
    const isCollapsed = widget.classList.toggle('collapsed');
    toggle.textContent = isCollapsed ? '+' : '–';
    localStorage.setItem('news-collapsed', isCollapsed ? '1' : '0');
  });
}


/* ═══════════════ 16. ДОК (сворачивание панелей) ═══════════════ */
const dockedPanels = new Set(JSON.parse(localStorage.getItem('docked-panels') || '[]'));
dockedPanels.delete('content');
dockedPanels.delete('news-widget');

const PANEL_LABELS = {
  sidebar: { icon: '📊', name: 'Модели' },
};

function saveDockedPanels() {
  localStorage.setItem('docked-panels', JSON.stringify([...dockedPanels]));
}

function updateDock() {
  const dock = $('dock');
  if (!dock) return;
  dock.innerHTML = '';
  for (const id of dockedPanels) {
    const info = PANEL_LABELS[id];
    if (!info) continue;
    const btn = document.createElement('button');
    btn.className = 'dock-btn';
    btn.dataset.target = id;
    btn.innerHTML = `<span class="dock-icon">${info.icon}</span><span class="dock-name">${info.name}</span>`;
    btn.addEventListener('click', () => expandPanel(id));
    dock.appendChild(btn);
  }
  dock.style.display = dockedPanels.size > 0 ? 'flex' : 'none';
}

function collapsePanel(panelId) {
  const panel = document.getElementById(panelId);
  if (!panel || dockedPanels.has(panelId)) return;
  panel.classList.add('collapsing');
  setTimeout(() => {
    panel.style.display = 'none';
    panel.classList.remove('collapsing');
    dockedPanels.add(panelId);
    saveDockedPanels();
    updateDock();
    if (panelId === 'sidebar') document.body.classList.add('no-sidebar');
    setTimeout(() => {
      for (const [, cd] of state.openCharts) {
        if (cd.chart) cd.chart.resize();
      }
    }, 400);
  }, 320);
}

function expandPanel(panelId) {
  const panel = document.getElementById(panelId);
  if (!panel) return;
  panel.style.display = '';
  panel.offsetHeight;
  panel.classList.add('expanding');
  setTimeout(() => {
    panel.classList.remove('expanding');
    for (const [, cd] of state.openCharts) {
      if (cd.chart) cd.chart.resize();
    }
  }, 420);
  dockedPanels.delete(panelId);
  saveDockedPanels();
  updateDock();
  if (panelId === 'sidebar') document.body.classList.remove('no-sidebar');
}

function restoreDockState() {
  for (const id of dockedPanels) {
    const panel = document.getElementById(id);
    if (panel) panel.style.display = 'none';
    if (id === 'sidebar') document.body.classList.add('no-sidebar');
  }
  updateDock();
}


/* ═══════════════ 17. РЕСАЙЗЕР САЙДБАРА ═══════════════ */
function initResizers() {
  const isMobile = window.matchMedia('(max-width: 980px)').matches;
  if (isMobile) return;

  const resizer = $("resizer-vertical");
  const layout = $("layout");
  if (!resizer || !layout) return;

  const savedWidth = parseInt(localStorage.getItem("sidebar-width"), 10);
  if (savedWidth && savedWidth >= 280 && savedWidth <= 700) {
    layout.style.gridTemplateColumns = `${savedWidth}px 4px 1fr`;
  }
  let dragging = false;
  resizer.addEventListener("mousedown", (e) => {
    dragging = true;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    e.preventDefault();
  });
  document.addEventListener("mousemove", (e) => {
    if (!dragging) return;
    const rect = layout.getBoundingClientRect();
    const newWidth = Math.max(280, Math.min(700, e.clientX - rect.left));
    layout.style.gridTemplateColumns = `${newWidth}px 4px 1fr`;
    for (const [, cd] of state.openCharts) {
      if (cd.chart) cd.chart.resize();
    }
  });
  document.addEventListener("mouseup", () => {
    if (!dragging) return;
    dragging = false;
    document.body.style.cursor = "";
    document.body.style.userSelect = "";
    const currentWidth = parseInt(layout.style.gridTemplateColumns, 10) || 440;
    localStorage.setItem("sidebar-width", currentWidth);
  });
}


/* ═══════════════ 18. ИНИЦИАЛИЗАЦИЯ ═══════════════ */
document.querySelectorAll('[data-collapse]').forEach(btn => {
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    collapsePanel(btn.dataset.collapse);
  });
});

initModeToggle();
restoreDockState();
initResizers();
initNewsToggle();
load();
