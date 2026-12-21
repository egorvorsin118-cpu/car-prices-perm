import { state } from '../state.js';
import { SNAP_PX, WINDOW_MIN_W, WINDOW_MIN_H } from '../constants.js';
import { $, escapeHtml } from '../utils/dom.js';
import { fmtFull, fmtCompact, fmtPct, deltaClass } from '../utils/format.js';
import { getBestYearData, getYearDelta, sliceByPeriod } from '../utils/data.js';

const MOBILE_BREAKPOINT = 980;

export function openChartWindow(name) {
  if (state.openCharts.has(name)) {
    focusChartWindow(name);
    return;
  }
  const model = state.models.find(m => m.name === name);
  if (!model) return;

  const isMobile = window.matchMedia(`(max-width: ${MOBILE_BREAKPOINT}px)`).matches;

  // ═══ Мобильная логика: закрываем все остальные окна ═══
  if (isMobile && state.openCharts.size > 0) {
    for (const [otherName] of [...state.openCharts]) {
      if (otherName !== name) closeChartWindow(otherName);
    }
  }

  const area = $('charts-area');
  const areaRect = area.getBoundingClientRect();
  const W = Math.min(720, Math.max(500, areaRect.width - 60));
  const H = Math.min(520, Math.max(380, areaRect.height - 60));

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

  requestAnimationFrame(() => {
    renderChartWindow(cd);
    setTimeout(() => { if (cd.chart) cd.chart.resize(); }, 60);
  });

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

  document.body.classList.toggle('has-charts', state.openCharts.size > 0);
  if (isMobile) {
    setTimeout(() => {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
  }
  updateBackButton();
}

export function focusChartWindow(name) {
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

export function closeChartWindow(name) {
  const cd = state.openCharts.get(name);
  if (!cd) return;
  if (cd.chart) cd.chart.destroy();
  cd.el.remove();
  state.openCharts.delete(name);
  if (state.openCharts.size === 0) {
    $('charts-empty')?.classList.remove('hidden');
  }
  document.body.classList.toggle('has-charts', state.openCharts.size > 0);
  updateBackButton();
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

/* ═══ DRAG (десктоп) + СВАЙП-ЗАКРЫТИЕ (мобильный) ═══ */
function initChartWindowDrag(el) {
  const handle = el.querySelector('[data-drag-handle]');
  if (!handle) return;

  const isMobile = window.matchMedia(`(max-width: ${MOBILE_BREAKPOINT}px)`).matches;
  if (isMobile) {
    initMobileSwipeToClose(el, handle);
    return;
  }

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

/* ═══ МОБИЛЬНЫЙ СВАЙП ВЛЕВО = ЗАКРЫТЬ ОКНО ═══ */
function initMobileSwipeToClose(el, handle) {
  const SWIPE_THRESHOLD = 80;
  let startX = 0, startY = 0, currentX = 0;
  let swiping = false;
  let horizontal = false;

  handle.addEventListener('touchstart', (e) => {
    if (e.target.closest('button, select, .period-tabs')) return;
    const t = e.touches[0];
    startX = t.clientX;
    startY = t.clientY;
    currentX = 0;
    swiping = true;
    horizontal = false;
    el.style.transition = 'none';
  }, { passive: true });

  handle.addEventListener('touchmove', (e) => {
    if (!swiping) return;
    const t = e.touches[0];
    const dx = t.clientX - startX;
    const dy = t.clientY - startY;

    // Определяем направление: горизонтальный свайп влево
    if (!horizontal && Math.abs(dx) > Math.abs(dy) + 5 && dx < 0) {
      horizontal = true;
    }

    if (horizontal) {
      currentX = Math.max(dx, -160);
      el.style.transform = `translateX(${currentX}px)`;
      el.style.opacity = String(1 - Math.min(Math.abs(currentX) / 300, 0.5));
    }
  }, { passive: true });

  handle.addEventListener('touchend', () => {
    if (!swiping) return;
    swiping = false;
    el.style.transition = 'transform .2s ease, opacity .2s ease';

    if (horizontal && currentX < -SWIPE_THRESHOLD) {
      el.style.transform = 'translateX(-160px)';
      el.style.opacity = '0';
      setTimeout(() => closeChartWindow(el.dataset.model), 200);
    } else {
      el.style.transform = '';
      el.style.opacity = '';
      setTimeout(() => { el.style.transition = ''; }, 200);
    }
  });
}

/* ═══ КНОПКА "НАЗАД К СПИСКУ" (только мобильный) ═══ */
function ensureBackButton() {
  if (document.getElementById('back-to-list')) return;
  const btn = document.createElement('button');
  btn.id = 'back-to-list';
  btn.className = 'back-to-list';
  btn.innerHTML = '↑ К списку моделей';
  btn.addEventListener('click', () => {
    document.querySelector('.sidebar')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  document.body.appendChild(btn);
}

function updateBackButton() {
  ensureBackButton();
  const btn = document.getElementById('back-to-list');
  const isMobile = window.matchMedia(`(max-width: ${MOBILE_BREAKPOINT}px)`).matches;
  if (isMobile && state.openCharts.size > 0) {
    btn.classList.add('show');
  } else {
    btn.classList.remove('show');
  }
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

export function renderChartWindow(cd) {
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
