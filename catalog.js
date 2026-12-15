"use strict";

const $ = (id) => document.getElementById(id);
const PAGE_SIZE = 50;

const state = {
  index: null,
  currentMark: null,
  offers: [],
  filtered: [],
  page: 1,
  loadedCache: {},
};

const nf = new Intl.NumberFormat("ru-RU");
const fmtFull = (p) => p ? nf.format(Math.round(p)) + " ₽" : "—";
const fmtKm = (km) => km ? nf.format(Math.round(km)) + " км" : "—";

async function init() {
  try {
    const resp = await fetch("data/catalog_index.json", { cache: "no-store" });
    state.index = await resp.json();
  } catch (e) {
    $("offers-grid").innerHTML = `<div class="loading">Не удалось загрузить catalog_index.json<br><small>${e.message}</small></div>`;
    return;
  }

  const dt = new Date(state.index.generated_at);
  $("updated").textContent = dt.toLocaleString("ru-RU", {
    day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit"
  });
  $("total-info").textContent = `${nf.format(state.index.total)} объявлений`;

  const sel = $("mark-select");
  const marks = [...state.index.marks].sort((a, b) => b.count - a.count);
  for (const m of marks) {
    const opt = document.createElement("option");
    opt.value = m.id;
    opt.textContent = `${m.id} (${m.count})`;
    sel.appendChild(opt);
  }

  sel.addEventListener("change", () => loadMark(sel.value || null));
  $("sort-select").addEventListener("change", applyFilters);
  ["model-input","year-from","year-to","price-from","price-to",
   "mileage-from","mileage-to","body-select","trans-select","fuel-select"]
    .forEach(id => $(id).addEventListener("input", applyFilters));
  $("reset-btn").addEventListener("click", resetFilters);

  if (marks.length > 0) {
    sel.value = marks[0].id;
    loadMark(marks[0].id);
  }
}

async function loadMark(markId) {
  state.currentMark = markId;
  state.page = 1;

  if (!markId) {
    $("offers-grid").innerHTML = `<div class="loading">Выберите марку слева — режим «Все марки» не поддерживается (файлов слишком много).</div>`;
    $("pagination").innerHTML = "";
    return;
  }

  $("offers-grid").innerHTML = `<div class="loading">Загрузка ${markId}…</div>`;
  $("pagination").innerHTML = "";

  let data;
  if (state.loadedCache[markId]) {
    data = state.loadedCache[markId];
  } else {
    try {
      const resp = await fetch(`data/catalog_${markId}.json`, { cache: "no-store" });
      if (!resp.ok) throw new Error("HTTP " + resp.status);
      data = await resp.json();
      state.loadedCache[markId] = data;
    } catch (e) {
      $("offers-grid").innerHTML = `<div class="loading">Ошибка загрузки catalog_${markId}.json<br><small>${e.message}</small></div>`;
      return;
    }
  }

  state.offers = data.offers || [];
  populateFilters();
  applyFilters();
}

function populateFilters() {
  const bodies = new Set(), trans = new Set(), fuels = new Set();
  for (const o of state.offers) {
    if (o.body) bodies.add(o.body);
    if (o.transmission) trans.add(o.transmission);
    if (o.fuel) fuels.add(o.fuel);
  }
  const fill = (sel, values) => {
    sel.innerHTML = `<option value="">Любое</option>`;
    [...values].sort().forEach(v => {
      const opt = document.createElement("option");
      opt.value = v; opt.textContent = v;
      sel.appendChild(opt);
    });
  };
  fill($("body-select"), bodies);
  fill($("trans-select"), trans);
  fill($("fuel-select"), fuels);
}

function applyFilters() {
  const model = $("model-input").value.trim().toLowerCase();
  const yFrom = parseInt($("year-from").value, 10) || 0;
  const yTo = parseInt($("year-to").value, 10) || 9999;
  const pFrom = parseInt($("price-from").value, 10) || 0;
  const pTo = parseInt($("price-to").value, 10) || 1e12;
  const mFrom = parseInt($("mileage-from").value, 10) || 0;
  const mTo = parseInt($("mileage-to").value, 10) || 1e12;
  const body = $("body-select").value;
  const trans = $("trans-select").value;
  const fuel = $("fuel-select").value;

  let filtered = state.offers.filter((o) => {
    if (model && !o.title.toLowerCase().includes(model)) return false;
    if (o.year && (o.year < yFrom || o.year > yTo)) return false;
    if (o.price && (o.price < pFrom || o.price > pTo)) return false;
    if (o.mileage && (o.mileage < mFrom || o.mileage > mTo)) return false;
    if (body && o.body !== body) return false;
    if (trans && o.transmission !== trans) return false;
    if (fuel && o.fuel !== fuel) return false;
    return true;
  });

  const sort = $("sort-select").value;
  const cmp = {
    "price-asc": (a, b) => a.price - b.price,
    "price-desc": (a, b) => b.price - a.price,
    "year-desc": (a, b) => b.year - a.year,
    "year-asc": (a, b) => a.year - b.year,
    "mileage-asc": (a, b) => a.mileage - b.mileage,
    "mileage-desc": (a, b) => b.mileage - a.mileage,
  }[sort] || ((a, b) => a.price - b.price);
  filtered.sort(cmp);

  state.filtered = filtered;
  state.page = 1;
  $("total-info").textContent = `${nf.format(filtered.length)} / ${nf.format(state.offers.length)} объявлений`;
  renderPage();
}

function renderPage() {
  const start = (state.page - 1) * PAGE_SIZE;
  const slice = state.filtered.slice(start, start + PAGE_SIZE);
  const grid = $("offers-grid");

  if (!slice.length) {
    grid.innerHTML = `<div class="loading">Ничего не найдено по выбранным фильтрам</div>`;
    $("pagination").innerHTML = "";
    return;
  }

  grid.innerHTML = slice.map((o) => `
    <a class="offer-card" href="${o.url}" target="_blank" rel="noopener">
      <div class="offer-title">${o.title || "—"}</div>
      <div class="offer-price">${fmtFull(o.price)}</div>
      <div class="offer-meta">
        <span>Год: ${o.year || "—"}</span>
        <span>Пробег: ${fmtKm(o.mileage)}</span>
        <span>${o.body || ""} ${o.doors ? o.doors + " дв" : ""}</span>
        <span>${o.transmission || ""}</span>
        <span>${o.engine_volume ? o.engine_volume.toFixed(1) + " л" : ""} ${o.engine_power ? o.engine_power + " л.с." : ""}</span>
        <span>${o.fuel || ""}</span>
        <span>Владельцев: ${o.owners || "—"}</span>
        <span>${o.drive || ""}</span>
      </div>
      <div class="offer-city">${o.city || o.region || "—"}</div>
    </a>
  `).join("");

  renderPagination();
}

function renderPagination() {
  const total = state.filtered.length;
  const pages = Math.ceil(total / PAGE_SIZE);
  const cur = state.page;
  if (pages <= 1) { $("pagination").innerHTML = ""; return; }

  const parts = [];
  const btn = (label, page, cls = "", disabled = false) =>
    `<button class="${cls}" ${disabled ? "disabled" : ""} data-p="${page}">${label}</button>`;

  parts.push(btn("←", cur - 1, "", cur === 1));

  const window = 2;
  const toShow = new Set();
  toShow.add(1); toShow.add(pages);
  for (let i = cur - window; i <= cur + window; i++) {
    if (i >= 1 && i <= pages) toShow.add(i);
  }
  const sorted = [...toShow].sort((a, b) => a - b);
  let prev = 0;
  for (const p of sorted) {
    if (p - prev > 1) parts.push(`<span class="dots">…</span>`);
    parts.push(btn(p, p, p === cur ? "active" : ""));
    prev = p;
  }
  parts.push(btn("→", cur + 1, "", cur === pages));

  $("pagination").innerHTML = parts.join("");
  $("pagination").querySelectorAll("button[data-p]").forEach(b => {
    b.addEventListener("click", () => {
      const p = parseInt(b.dataset.p, 10);
      if (p >= 1 && p <= pages) {
        state.page = p;
        renderPage();
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    });
  });
}

function resetFilters() {
  ["model-input","year-from","year-to","price-from","price-to",
   "mileage-from","mileage-to"].forEach(id => $(id).value = "");
  ["body-select","trans-select","fuel-select"].forEach(id => $(id).value = "");
  applyFilters();
}

init();
