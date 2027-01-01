import { state } from '../state.js';
import { $ } from '../utils/dom.js';
import { fmtCompact, fmtPct, deltaClass } from '../utils/format.js';
import { getBestYearData, sparkline } from '../utils/data.js';
import { isFavorite, toggleFavoriteState, updateFavoritesTab } from './favorites.js';
import { openChartWindow } from './charts.js';

function getModelPrice(model) {
  const best = getBestYearData(model);
  if (!best) return null;
  return (best.data.min_avg + best.data.max_avg) / 2;
}

export function renderModelList() {
  const list = $("model-list");
  list.innerHTML = "";
  const q = state.search || "";
  const bf = state.brandFilter || "";

  let models = state.models.slice();
  if (bf) models = models.filter(m => (m.mark || "").trim() === bf);
  if (q) models = models.filter(m => m.name.toLowerCase().includes(q));

  // Фильтр по цене (работает и в избранном)
  const pMin = state.priceMin;
  const pMax = state.priceMax;
  if (pMin != null || pMax != null) {
    models = models.filter(m => {
      const p = getModelPrice(m);
      if (p == null) return false;
      if (pMin != null && p < pMin) return false;
      if (pMax != null && p > pMax) return false;
      return true;
    });
  }

  if (state.sortMode === "favorites") {
    models = models.filter(m => state.favorites.has(m.name));
  }

  if (!models.length) {
    let msg = 'Ничего не найдено';
    if (state.sortMode === 'favorites') {
      msg = state.favorites.size > 0
        ? 'Нет избранных моделей в выбранном бюджете'
        : 'Нет избранных моделей';
    }
    list.innerHTML = `<div class="loading">${msg}</div>`;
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
  } else if (state.sortMode === "price-asc") {
    models.sort((a, b) => {
      const pa = getModelPrice(a);
      const pb = getModelPrice(b);
      if (pa == null && pb == null) return a.name.localeCompare(b.name, "ru");
      if (pa == null) return 1;
      if (pb == null) return -1;
      return pa - pb;
    });
  } else if (state.sortMode === "price-desc") {
    models.sort((a, b) => {
      const pa = getModelPrice(a);
      const pb = getModelPrice(b);
      if (pa == null && pb == null) return a.name.localeCompare(b.name, "ru");
      if (pa == null) return 1;
      if (pb == null) return -1;
      return pb - pa;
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
    const fav = isFavorite(m.name);

    const row = document.createElement("div");
    row.className = "model-row" + (m.name === state.current ? " active" : "");
    row.dataset.name = m.name;
    row.innerHTML = `
      <div class="star ${fav ? 'active' : ''}" title="В избранное">${fav ? '★' : '☆'}</div>
      <div class="name" title="${m.name}">${m.name}</div>
      <div class="num-minmax">
        <span class="num">${best ? fmtCompact(best.data.min_avg) : "—"}</span>
        <span class="num max">${best ? fmtCompact(best.data.max_avg) : "—"}</span>
      </div>
      <div class="delta ${cls}">${pct != null ? arrow + " " + fmtPct(pct) : "—"}</div>
      <div class="spark">${best ? sparkline(best.history.slice(-30), sparkColor) : ""}</div>
    `;
    row.querySelector(".star").addEventListener("click", (e) => {
      e.stopPropagation();
      toggleFavoriteState(m.name);
      updateFavoritesTab();
      renderModelList();
    });
    row.addEventListener("click", () => selectModel(m.name));
    list.appendChild(row);
  });
}

export function selectModel(name) {
  state.current = name;
  document.querySelectorAll(".model-row").forEach(r => {
    r.classList.toggle("active", r.dataset.name === name);
  });
  openChartWindow(name);
}
