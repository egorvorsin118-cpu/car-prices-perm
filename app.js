"use strict";

const state = {
  data:null, models:[], current:null, selectedYear:null,
  search:"", brandFilter:"", period:180, chart:null,
  sortMode:"delta-desc",
  deltas:{},
  favorites: new Set(JSON.parse(localStorage.getItem('favorites') || '[]')),
  news: [],
  mode: localStorage.getItem('mode') || 'pro',
};

const $ = (id) => document.getElementById(id);
const nf = new Intl.NumberFormat("ru-RU");
const TZ_OFFSET_HOURS = 2; // +2 часа к тому, что показывается

const fmtFull = (p) => p==null||!isFinite(p) ? "—" : nf.format(Math.round(p))+" ₽";
function fmtCompact(p){
  if(p==null||!isFinite(p)) return "—";
  if(p>=1e6) return (p/1e6).toFixed(2)+"M";
  if(p>=1e3) return Math.round(p/1e3)+"K";
  return String(Math.round(p));
}
function fmtPct(x){
  if(x==null||!isFinite(x)) return "—";
  const s = x>0?"+":x<0?"−":"";
  return s+Math.abs(x).toFixed(2)+"%";
}
function deltaClass(x){
  if(x==null||!isFinite(x)||Math.abs(x)<0.005) return "flat";
  return x>0?"up":"down";
}
// Время +2 часа (Пермь/Екатеринбург)
function fmtPermDate(date) {
  try {
    const d = new Date(date);
    if (isNaN(d.getTime())) return date;
    const d2 = new Date(d.getTime() + TZ_OFFSET_HOURS * 3600 * 1000);
    return d2.toLocaleString("ru-RU", {
      day: "2-digit", month: "2-digit",
      hour: "2-digit", minute: "2-digit",
      timeZone: "UTC"
    });
  } catch { return date; }
}
function sliceByPeriod(history, days){
  if(!days) return history;
  const cutoff = new Date(); cutoff.setDate(cutoff.getDate()-days);
  const iso = cutoff.toISOString().slice(0,10);
  return history.filter(h=>h.date>=iso);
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
  const sorted = history.slice().sort((a,b) => a.date.localeCompare(b.date));
  const mid = (h) => ((h.min_avg||0)+(h.max_avg||0))/2;
  const first = mid(sorted[0]);
  const last  = mid(sorted[sorted.length-1]);
  if (!first) return null;
  return {
    pct: ((last - first) / first) * 100,
    from: sorted[0].date,
    to: sorted[sorted.length-1].date,
    points: sorted.length,
  };
}
function sparkline(history, color){
  if(history.length<2) return "";
  const W=100,H=22,PAD=1;
  const vals = history.map(h=>h.max_avg);
  const mn = Math.min(...vals), mx = Math.max(...vals);
  const span = (mx-mn)||1;
  const stepX = (W-PAD*2)/(vals.length-1);
  const pts = vals.map((v,i)=>{
    const x = PAD+i*stepX;
    const y = H-PAD-((v-mn)/span)*(H-PAD*2);
    return x.toFixed(1)+","+y.toFixed(1);
  }).join(" ");
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><polyline points="${pts}" fill="none" stroke="${color}" stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
}

/* ============ РЕЖИМ ============ */
function applyMode(mode) {
  state.mode = mode;
  document.body.classList.toggle('mode-simple', mode === 'simple');
  document.body.classList.toggle('mode-pro', mode === 'pro');
  const btn = $('mode-toggle');
  if (btn) btn.textContent = mode === 'simple' ? '👤 Простой' : '👤 Профи';
  localStorage.setItem('mode', mode);
  if (state.current) {
    const m = state.models.find(x => x.name === state.current);
    if (m) {
      let h = (m.years && state.selectedYear && m.years[state.selectedYear]) || [];
      renderChart(sliceByPeriod(h, state.period));
    }
  }
}
function initModeToggle() {
  const btn = $('mode-toggle');
  if (!btn) return;
  btn.addEventListener('click', () => {
    applyMode(state.mode === 'pro' ? 'simple' : 'pro');
  });
  applyMode(state.mode);
}

/* ============ ИЗБРАННОЕ ============ */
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

/* ============ МАРКИ ============ */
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
    const first = $("model-list").querySelector(".model-row");
    if (first && first.dataset.name && first.dataset.name !== state.current) {
      selectModel(first.dataset.name);
    }
  });
}

/* ============ ЗАГРУЗКА ============ */
async function load(){
  try {
    const resp = await fetch("data/data.json",{cache:"no-store"});
    if(!resp.ok) throw new Error("HTTP "+resp.status);
    state.data = await resp.json();
  } catch(err){
    $("model-list").innerHTML = `<div class="loading">Не удалось загрузить data/data.json<br><small>${err.message}</small></div>`;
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
  const countEl = $("count");
  if (countEl) countEl.textContent = state.models.length;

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

  const firstWithData = state.models.find(m => getBestYearData(m));
  if (firstWithData) selectModel(firstWithData.name);
  else {
    $("model-list").innerHTML = `<div class="loading">В data.json нет моделей с данными</div>`;
  }

  document.querySelectorAll("#period-tabs button").forEach(btn=>{
    btn.addEventListener("click",()=>{
      document.querySelectorAll("#period-tabs button").forEach(b=>b.classList.remove("active"));
      btn.classList.add("active");
      state.period = parseInt(btn.dataset.p,10);
      renderAsset();
    });
  });

  loadNews();
  showPriceChangesModal();
}

/* ============ ТИКЕР ============ */
function renderTicker(){
  const track = $("ticker-track");
  if (!track) return;
  const items = state.models
    .map(m => {
      const best = getBestYearData(m);
      if (!best) return "";
      const delta = state.deltas[m.name];
      const pct = delta ? delta.pct : 0;
      const cls = deltaClass(pct);
      const color = cls==="up"?"var(--up)":cls==="down"?"var(--down)":"var(--text-dim)";
      const arrow = !delta ? "•" : pct>0.005?"▲":pct<-0.005?"▼":"•";
      return `<span class="tick"><b>${m.name}</b><span>${fmtCompact(best.data.max_avg)}</span><span style="color:${color}">${arrow} ${delta ? fmtPct(Math.abs(pct)) : "—"}</span></span>`;
    })
    .filter(Boolean)
    .slice(0, 30);
  track.innerHTML = items.join("") + items.join("");
}

/* ============ СПИСОК МОДЕЛЕЙ ============ */
function renderModelList(){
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

  const countEl = $("count");
  if (countEl) countEl.textContent = models.length;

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
    const cls = pct==null ? "flat" : deltaClass(pct);
    const arrow = pct==null ? "" : pct>0.005 ? "▲" : pct<-0.005 ? "▼" : "•";
    const sparkColor = cls==="up"?"#0ecb81":cls==="down"?"#f6465d":"#787b86";
    const isFav = state.favorites.has(m.name);

    const row = document.createElement("div");
    row.className = "model-row" + (m.name===state.current?" active":"");
    row.dataset.name = m.name;
    row.innerHTML = `
      <div class="star ${isFav ? 'active' : ''}" title="В избранное">${isFav ? '★' : '☆'}</div>
      <div class="name" title="${m.name}">${m.name}</div>
      <div class="num-minmax">
        <span class="num">${best ? fmtCompact(best.data.min_avg) : "—"}</span>
        <span class="num max">${best ? fmtCompact(best.data.max_avg) : "—"}</span>
      </div>
      <div class="delta ${cls}">${pct!=null ? arrow + " " + fmtPct(pct) : "—"}</div>
      <div class="spark">${best ? sparkline(best.history.slice(-30), sparkColor) : ""}</div>
    `;
    row.querySelector(".star").addEventListener("click", (e) => toggleFavorite(m.name, e));
    row.addEventListener("click", () => selectModel(m.name, true));
    list.appendChild(row);
  });
}

/* ============ МОДЕЛЬ ============ */
function selectModel(name, fromUser = false){
  state.current = name;
  document.querySelectorAll(".model-row").forEach(r=>{
    r.classList.toggle("active", r.dataset.name===name);
  });

  const model = state.models.find(m => m.name === name);
  const yearSelect = $("year-select");
  if (yearSelect) {
    yearSelect.innerHTML = "";
    if (model && model.years) {
      const years = Object.keys(model.years).sort((a, b) => b - a);
      years.forEach(y => {
        const opt = document.createElement("option");
        opt.value = y;
        opt.textContent = y + " год";
        yearSelect.appendChild(opt);
      });
      const best = getBestYearData(model);
      state.selectedYear = best ? best.year : (years[0] || null);
      yearSelect.value = state.selectedYear || "";
    } else {
      state.selectedYear = null;
    }
    yearSelect.onchange = () => {
      state.selectedYear = yearSelect.value;
      renderAsset();
    };
  }

  if (fromUser && dockedPanels.has('content')) {
    expandPanel('content');
    setTimeout(() => {
      renderAsset();
      if (state.chart) state.chart.resize();
    }, 460);
  } else {
    renderAsset();
  }
}

function renderAsset(){
  const model = state.models.find(m=>m.name===state.current);
  if(!model){
    $("asset-name").textContent = "—";
    $("asset-sub").textContent = "—";
    return;
  }
  let history = [];
  if (model.years && state.selectedYear && model.years[state.selectedYear]) {
    history = model.years[state.selectedYear];
  } else {
    const best = getBestYearData(model);
    if (best) history = best.history;
  }
  const filteredHistory = sliceByPeriod(history, state.period);
  const last = filteredHistory[filteredHistory.length-1];
  const yearDelta = getYearDelta(filteredHistory);

  $("asset-name").textContent = model.name;
  $("asset-sub").textContent = `MARKET · ${last?.date || "—"} · Пермский край`;

  if(last){
    $("m-min").textContent = fmtFull(last.min_avg);
    $("m-max").textContent = fmtFull(last.max_avg);
    const dcls = yearDelta ? deltaClass(yearDelta.pct) : "flat";
    const arrow = yearDelta && Math.abs(yearDelta.pct)>=0.005 ? (yearDelta.pct>0?"▲ ":"▼ ") : "";
    const label = yearDelta
      ? `${arrow}${fmtPct(yearDelta.pct)} (${yearDelta.from} → ${yearDelta.to})`
      : "мало данных";
    $("m-min-d").textContent = label;
    $("m-min-d").className = "metric-delta " + dcls;
    $("m-max-d").textContent = label;
    $("m-max-d").className = "metric-delta " + dcls;

    const spread = last.max_avg - last.min_avg;
    $("m-spread").textContent = fmtFull(spread);
    $("m-spread-p").textContent = last.min_avg ? ((spread/last.min_avg)*100).toFixed(1)+"% от MIN" : "—";

    const mins = filteredHistory.map(h=>h.min_avg);
    const maxs = filteredHistory.map(h=>h.max_avg);
    $("m-period").textContent = yearDelta ? fmtPct(yearDelta.pct) : "—";
    $("m-period").style.color = yearDelta ? (yearDelta.pct>0?"var(--up)":yearDelta.pct<0?"var(--down)":"var(--text)") : "var(--text)";
    $("m-period-rng").textContent = `${fmtCompact(Math.min(...mins))} – ${fmtCompact(Math.max(...maxs))}`;
    $("chart-hint").textContent = `${filteredHistory.length} точек`;
  } else {
    ["m-min","m-max","m-spread","m-period"].forEach(id=>$(id).textContent="—");
    ["m-min-d","m-max-d","m-spread-p","m-period-rng"].forEach(id=>{
      $(id).textContent="—"; $(id).className="metric-delta muted";
    });
    $("chart-hint").textContent = "Нет данных";
  }
  renderChart(filteredHistory);
}

function renderChart(history){
  const ctx = $("chart").getContext("2d");
  if(state.chart) state.chart.destroy();
  const labels = history.map(h=>h.date);
  const mins = history.map(h=>h.min_avg);
  const maxs = history.map(h=>h.max_avg);
  const mids = history.map(h => Math.round((h.min_avg + h.max_avg) / 2));

  const gMin = ctx.createLinearGradient(0,0,0,400);
  gMin.addColorStop(0,"rgba(14,203,129,0.20)");
  gMin.addColorStop(1,"rgba(14,203,129,0)");
  const gMax = ctx.createLinearGradient(0,0,0,400);
  gMax.addColorStop(0,"rgba(246,70,93,0.20)");
  gMax.addColorStop(1,"rgba(246,70,93,0)");

  const datasets = [
    { label:"min_avg", data:mins, borderColor:"#0ecb81", backgroundColor:gMin,
      fill:true, tension:0.25, pointRadius: history.length === 1 ? 5 : 0, pointHoverRadius:5,
      pointHoverBackgroundColor:"#0ecb81", pointHoverBorderColor:"#0b0e11", borderWidth:1.8 },
    { label:"max_avg", data:maxs, borderColor:"#f6465d", backgroundColor:gMax,
      fill:true, tension:0.25, pointRadius: history.length === 1 ? 5 : 0, pointHoverRadius:5,
      pointHoverBackgroundColor:"#f6465d", pointHoverBorderColor:"#0b0e11", borderWidth:1.8 },
    { label:"mid_avg", data:mids, borderColor:"#f3ba2f", backgroundColor:"transparent",
      borderDash:[5,5], tension:0.25, pointRadius: history.length === 1 ? 4 : 0, pointHoverRadius:5,
      pointHoverBackgroundColor:"#f3ba2f", pointHoverBorderColor:"#0b0e11", borderWidth:1.5 },
  ];

  state.chart = new Chart(ctx,{
    type:"line",
    data:{ labels, datasets },
    options:{
      responsive:true, maintainAspectRatio:false, animation:{duration:300},
      interaction:{mode:"index", intersect:false},
      plugins:{
        legend:{display:false},
        tooltip:{
          backgroundColor:"#1a1f2e", borderColor:"#2f3545", borderWidth:1,
          titleColor:"#d1d4dc", bodyColor:"#d1d4dc",
          titleFont:{family:"JetBrains Mono, monospace", size:11},
          bodyFont:{family:"JetBrains Mono, monospace", size:12},
          padding:10, displayColors:true,
          callbacks:{ label:(c)=>{
            const simple = state.mode === 'simple';
            let lbl = c.dataset.label;
            if (simple) {
              lbl = lbl === 'min_avg' ? 'Мин' : lbl === 'max_avg' ? 'Макс' : 'Середина рынка';
            }
            return ` ${lbl}: ${fmtFull(c.parsed.y)}`;
          } }
        }
      },
      scales:{
        x:{ grid:{color:"rgba(35,40,56,0.6)", drawBorder:false},
            ticks:{color:"#787b86", font:{family:"JetBrains Mono, monospace", size:10.5}, maxRotation:0, autoSkipPadding:20} },
        y:{ position:"right", grid:{color:"rgba(35,40,56,0.6)", drawBorder:false},
            ticks:{color:"#787b86", font:{family:"JetBrains Mono, monospace", size:10.5}, callback:(v)=>fmtCompact(v)} }
      }
    }
  });
}

/* ============ МОДАЛКА ТОП-5 ============ */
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
  if (sub) sub.textContent = `За период ${dates[0]} → ${dates[dates.length-1]}`;

  const body = $('changes-modal-body');
  if (body) {
    body.innerHTML = top5.map((x, i) => {
      const cls = x.delta.pct > 0 ? 'up' : 'down';
      const arrow = x.delta.pct > 0 ? '▲' : '▼';
      const price = x.best?.data;
      const priceStr = price ? `${fmtCompact(price.min_avg)} – ${fmtCompact(price.max_avg)}` : '—';
      return `<div class="change-item" data-name="${escapeHtml(x.name)}">
        <div class="change-rank">#${i+1}</div>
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
      if (name) { close(); selectModel(name, true); }
    });
  });
}

/* ============ НОВОСТИ ============ */
async function loadNews(){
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
function renderNewsWidget(){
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
function parseNewsDate(s){
  if (!s) return "";
  try {
    const d = new Date(s);
    if (isNaN(d.getTime())) return s.slice(0, 16);
    const d2 = new Date(d.getTime() + TZ_OFFSET_HOURS * 3600 * 1000);
    return d2.toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "UTC" });
  } catch { return ""; }
}
function escapeHtml(s){
  return String(s).replace(/[&<>"']/g, c => (
    { '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]
  ));
}

/* ============ ДОК (только Модели и График) ============ */
const dockedPanels = new Set(JSON.parse(localStorage.getItem('docked-panels') || '[]'));
const PANEL_LABELS = {
  sidebar: { icon: '📊', name: 'Модели' },
  content: { icon: '📈', name: 'График' },
};
// Новости в доке больше не участвуют — убираем из сохранённого состояния
dockedPanels.delete('news-widget');

function saveDockedPanels() {
  localStorage.setItem('docked-panels', JSON.stringify([...dockedPanels]));
}
function updateDock() {
  const dock = $('dock');
  if (!dock) return;
  dock.innerHTML = '';
  for (const id of dockedPanels) {
    if (id === 'news-widget') continue; // новости — никогда в док
    const info = PANEL_LABELS[id] || { icon: '📄', name: id };
    const btn = document.createElement('button');
    btn.className = 'dock-btn';
    btn.dataset.target = id;
    btn.innerHTML = `<span class="dock-icon">${info.icon}</span><span class="dock-name">${info.name}</span>`;
    btn.addEventListener('click', () => expandPanel(id));
    dock.appendChild(btn);
  }
  dock.style.display = dockedPanels.size > 0 ? 'flex' : 'none';
  // Центрирование больше не нужно — dock всегда справа сверху
  dock.classList.remove('centered');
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
    if (panelId === 'content') document.body.classList.add('no-content');
    if (state.chart) state.chart.resize();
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
    if (state.chart) state.chart.resize();
  }, 420);
  dockedPanels.delete(panelId);
  saveDockedPanels();
  updateDock();
  if (panelId === 'sidebar') document.body.classList.remove('no-sidebar');
  if (panelId === 'content') document.body.classList.remove('no-content');
}
function restoreDockState() {
  for (const id of dockedPanels) {
    if (id === 'news-widget') continue;
    const panel = document.getElementById(id);
    if (panel) panel.style.display = 'none';
    if (id === 'sidebar') document.body.classList.add('no-sidebar');
    if (id === 'content') document.body.classList.add('no-content');
  }
  updateDock();
}

/* ============ НОВОСТИ: DRAG + СБРОС + COLLAPSED ============ */
function resetNewsPosition() {
  const widget = $('news-widget');
  if (!widget) return;
  widget.style.left = '';
  widget.style.top = '';
  widget.style.right = '';
  widget.style.bottom = '';
  localStorage.removeItem('news-position');
}

function initNewsDrag() {
  const widget = $('news-widget');
  const handle = $('news-drag-handle');
  if (!widget || !handle) return;

  const headActions = handle.querySelector('.news-head-actions');
  if (headActions && !handle.querySelector('.news-reset')) {
    const resetBtn = document.createElement('button');
    resetBtn.className = 'news-reset';
    resetBtn.title = 'Сбросить позицию';
    resetBtn.textContent = '↺';
    resetBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      resetNewsPosition();
    });
    headActions.insertBefore(resetBtn, headActions.firstChild);
  }

  const isMobile = window.matchMedia('(max-width: 640px)').matches;
  const saved = JSON.parse(localStorage.getItem('news-position') || 'null');
  if (!isMobile && saved && typeof saved.x === 'number' && typeof saved.y === 'number' && dockedPanels.size > 0) {
    widget.style.left = saved.x + 'px';
    widget.style.top = saved.y + 'px';
    widget.style.right = 'auto';
    widget.style.bottom = 'auto';
  } else {
    resetNewsPosition();
  }

  // Восстановить состояние свёрнутости
  const toggle = $('news-toggle');
  if (toggle) {
    if (localStorage.getItem('news-collapsed') === '1') {
      widget.classList.add('collapsed');
      toggle.textContent = '+';
    } else {
      toggle.textContent = '–';
    }
    // Кнопка "–"/"+" — сворачивает в компактный вид (не в док)
    toggle.addEventListener('click', (e) => {
      e.stopPropagation();
      const isCollapsed = widget.classList.toggle('collapsed');
      toggle.textContent = isCollapsed ? '+' : '–';
      localStorage.setItem('news-collapsed', isCollapsed ? '1' : '0');
    });
  }

  if (isMobile) return;

  let dragging = false, startX = 0, startY = 0, origX = 0, origY = 0;
  handle.addEventListener('mousedown', (e) => {
    if (e.target.closest('.news-toggle, .news-reset')) return;
    dragging = true;
    const rect = widget.getBoundingClientRect();
    startX = e.clientX;
    startY = e.clientY;
    origX = rect.left;
    origY = rect.top;
    document.body.style.userSelect = 'none';
    e.preventDefault();
  });
  document.addEventListener('mousemove', (e) => {
    if (!dragging) return;
    const newX = Math.max(0, Math.min(window.innerWidth - 100, origX + (e.clientX - startX)));
    const newY = Math.max(60, Math.min(window.innerHeight - 100, origY + (e.clientY - startY)));
    widget.style.left = newX + 'px';
    widget.style.top = newY + 'px';
    widget.style.right = 'auto';
    widget.style.bottom = 'auto';
  });
  document.addEventListener('mouseup', () => {
    if (!dragging) return;
    dragging = false;
    document.body.style.userSelect = '';
    const rect = widget.getBoundingClientRect();
    localStorage.setItem('news-position', JSON.stringify({ x: rect.left, y: rect.top }));
  });
}

/* ============ DRAG ГРАФИКА + СЕТКА ============ */
function initChartDrag() {
  const isMobile = window.matchMedia('(max-width: 640px)').matches;
  if (isMobile) return;

  const content = $('content');
  const handle = $('chart-drag-handle');
  if (!content || !handle) return;

  const saved = JSON.parse(localStorage.getItem('chart-position') || 'null');
  if (saved && typeof saved.x === 'number' && typeof saved.y === 'number') {
    content.style.transform = `translate(${saved.x}px, ${saved.y}px)`;
  }

  let dragging = false, startX = 0, startY = 0, origX = 0, origY = 0;
  handle.addEventListener('mousedown', (e) => {
    if (e.target.closest('button, select')) return;
    dragging = true;
    document.body.classList.add('dragging-chart');
    const s = JSON.parse(localStorage.getItem('chart-position') || '{"x":0,"y":0}');
    startX = e.clientX;
    startY = e.clientY;
    origX = s.x;
    origY = s.y;
    document.body.style.userSelect = 'none';
    e.preventDefault();
  });
  document.addEventListener('mousemove', (e) => {
    if (!dragging) return;
    let newX = origX + (e.clientX - startX);
    let newY = origY + (e.clientY - startY);
    // Прилипание к сетке 50px при зажатом Shift (для центровки)
    if (e.shiftKey) {
      newX = Math.round(newX / 50) * 50;
      newY = Math.round(newY / 50) * 50;
    }
    content.style.transform = `translate(${newX}px, ${newY}px)`;
  });
  document.addEventListener('mouseup', () => {
    if (!dragging) return;
    dragging = false;
    document.body.classList.remove('dragging-chart');
    document.body.style.userSelect = '';
    const m = content.style.transform.match(/translate\(([-\d.]+)px,\s*([-\d.]+)px\)/);
    if (m) {
      localStorage.setItem('chart-position', JSON.stringify({ x: parseFloat(m[1]), y: parseFloat(m[2]) }));
    }
  });
}

/* ============ RESIZERS ============ */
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
    if (state.chart) state.chart.resize();
  });
  document.addEventListener("mouseup", () => {
    if (!dragging) return;
    dragging = false;
    document.body.style.cursor = "";
    document.body.style.userSelect = "";
    const currentWidth = parseInt(layout.style.gridTemplateColumns, 10) || 440;
    localStorage.setItem("sidebar-width", currentWidth);
  });

  const chartResizer = $("chart-resizer");
  const chartWrap = $("chart-wrap");
  if (!chartResizer || !chartWrap) return;
  const savedHeight = parseInt(localStorage.getItem("chart-height"), 10);
  if (savedHeight && savedHeight >= 220 && savedHeight <= 800) {
    chartWrap.style.height = savedHeight + "px";
  }
  let draggingChart = false;
  chartResizer.addEventListener("mousedown", (e) => {
    draggingChart = true;
    document.body.style.cursor = "row-resize";
    document.body.style.userSelect = "none";
    e.preventDefault();
  });
  document.addEventListener("mousemove", (e) => {
    if (!draggingChart) return;
    const rect = chartWrap.getBoundingClientRect();
    const newHeight = Math.max(220, Math.min(800, e.clientY - rect.top));
    chartWrap.style.height = newHeight + "px";
    if (state.chart) state.chart.resize();
  });
  document.addEventListener("mouseup", () => {
    if (!draggingChart) return;
    draggingChart = false;
    document.body.style.cursor = "";
    document.body.style.userSelect = "";
    localStorage.setItem("chart-height", chartWrap.offsetHeight);
  });
}

/* ============ INIT ============ */
document.querySelectorAll('[data-collapse]').forEach(btn => {
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    collapsePanel(btn.dataset.collapse);
  });
});

initModeToggle();
restoreDockState();
initResizers();
initNewsDrag();
initChartDrag();
load();
