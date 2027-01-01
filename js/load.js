import { state } from './state.js';
import { $ } from './utils/dom.js';
import { fmtPermDate } from './utils/format.js';
import { getBestYearData, getYearDelta } from './utils/data.js';
import { initModeToggle } from './features/mode.js';
import { updateFavoritesTab } from './features/favorites.js';
import { populateBrandSelect } from './features/brand-select.js';
import { renderTicker } from './features/ticker.js';
import { renderModelList, selectModel } from './features/model-list.js';
import { loadNews, initNewsToggle } from './features/news.js';
import { showPriceChangesModal } from './features/changes-modal.js';
import { restoreDockState, wireCollapseButtons } from './features/dock.js';
import { initResizers } from './features/resizer.js';

export async function initialize() {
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

  // ═══ Фильтр по цене ═══
  const priceMinEl = $("price-min");
  const priceMaxEl = $("price-max");
  if (priceMinEl) {
    priceMinEl.addEventListener("input", (e) => {
      const v = parseFloat(e.target.value.replace(",", "."));
      state.priceMin = isFinite(v) ? v : null;
      renderModelList();
    });
  }
  if (priceMaxEl) {
    priceMaxEl.addEventListener("input", (e) => {
      const v = parseFloat(e.target.value.replace(",", "."));
      state.priceMax = isFinite(v) ? v : null;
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

  initModeToggle();
  restoreDockState();
  initResizers();
  initNewsToggle();
  wireCollapseButtons();

  // Автооткрытие первой модели из видимого списка
  setTimeout(() => {
    const firstRow = document.querySelector('.model-row');
    if (firstRow && firstRow.dataset.name) {
      selectModel(firstRow.dataset.name);
    }
  }, 50);

  loadNews();
  showPriceChangesModal();
}
