import { state } from '../state.js';
import { $ } from '../utils/dom.js';
import { fmtCompact, fmtPct, deltaClass } from '../utils/format.js';
import { getBestYearData, sparkline } from '../utils/data.js';
import { isFavorite, toggleFavoriteState, updateFavoritesTab } from './favorites.js';
import { openChartWindow } from './charts.js';

export function renderModelList() {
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
