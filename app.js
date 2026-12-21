"use strict";

const state = {
  data:null, models:[], current:null, selectedYear:null,
  search:"", brandFilter:"", period:180, chart:null,
  sortMode:"delta-desc",
  deltas:{},
  favorites: new Set(JSON.parse(localStorage.getItem('favorites') || '[]')),
  news: [],
};

const $ = (id) => document.getElementById(id);
const nf = new Intl.NumberFormat("ru-RU");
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
  // Без "(N моделей)"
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
  const dt = new Date(state.data.generated_at);
  $("updated").textContent = dt.toLocaleString("ru-RU",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"});
  $("count").textContent = state.models.length;

  populateBrandSelect();
  updateFavoritesTab();
  renderTicker();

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
    renderModelList();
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

  $("count").textContent = models.length;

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
    row.addEventListener("click",()=>selectModel(m.name));
    list.appendChild(row);
  });
}

/* ============ МОДЕЛЬ ============ */
function selectModel(name){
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
  renderAsset();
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
    const
