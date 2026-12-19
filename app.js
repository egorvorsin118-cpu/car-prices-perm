"use strict";

const state = {
  data:null, models:[], current:null, selectedYear:null,
  search:"", period:180, chart:null,
  sortMode:"delta-desc",   // по умолчанию — топ роста
  deltas:{},               // кеш: name → {pct, abs, from, to}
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

function getLatestModelData(model) {
  if (!model || !model.years) return null;
  const years = Object.keys(model.years).sort((a, b) => b - a);
  for (const y of years) {
    const hist = model.years[y];
    if (hist && hist.length > 0) {
      return { year: y, history: hist, data: hist[hist.length - 1] };
    }
  }
  return null;
}

// Изменение средней цены за всё время (между первой и последней точкой)
function getModelDelta(model) {
  if (!model || !model.years) return null;
  const points = [];
  for (const year of Object.keys(model.years)) {
    for (const h of model.years[year]) {
      const mid = ((h.min_avg || 0) + (h.max_avg || 0)) / 2;
      if (mid > 0 && h.date) points.push({ date: h.date, mid });
    }
  }
  if (points.length < 2) return null;
  points.sort((a, b) => a.date.localeCompare(b.date));
  const first = points[0].mid;
  const last = points[points.length - 1].mid;
  if (!first) return null;
  return {
    pct: ((last - first) / first) * 100,
    abs: last - first,
    from: points[0].date,
    to: points[points.length - 1].date,
    points: points.length,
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

  // Считаем delta для всех моделей один раз
  state.deltas = {};
  for (const m of state.models) {
    state.deltas[m.name] = getModelDelta(m);
  }

  const dt = new Date(state.data.generated_at);
  $("updated").textContent = dt.toLocaleString("ru-RU",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"});
  $("count").textContent = state.models.length;

  renderTicker();

  // Поиск
  const searchEl = $("model-search");
  if (searchEl) {
    searchEl.addEventListener("input", (e) => {
      state.search = e.target.value.trim().toLowerCase();
      renderModelList();
    });
  }

  // Сортировка
  document.querySelectorAll("#sort-tabs button").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("#sort-tabs button").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      state.sortMode = btn.dataset.sort;
      renderModelList();
    });
  });

  // Стартовая модель
  const firstWithData = state.models.find(m => getLatestModelData(m));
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
}

function renderTicker(){
  const track = $("ticker-track");
  if (!track) return;
  const items = state.models
    .map(m => {
      const latest = getLatestModelData(m);
      if (!latest) return "";
      const delta = state.deltas[m.name];
      const pct = delta ? delta.pct : 0;
      const cls = deltaClass(pct);
      const color = cls==="up"?"var(--up)":cls==="down"?"var(--down)":"var(--text-dim)";
      const arrow = pct>0.005?"▲":pct<-0.005?"▼":"•";
      return `<span class="tick"><b>${m.name}</b><span>${fmtCompact(latest.data.max_avg)}</span><span style="color:${color}">${arrow} ${fmtPct(Math.abs(pct))}</span></span>`;
    })
    .filter(Boolean)
    .slice(0, 30);
  track.innerHTML = items.join("") + items.join("");
}

function renderModelList(){
  const list = $("model-list");
  list.innerHTML = "";
  const q = state.search || "";
  let models = q
    ? state.models.filter(m => m.name.toLowerCase().includes(q))
    : state.models.slice();

  if (!models.length) {
    list.innerHTML = `<div class="loading">Ничего не найдено</div>`;
    return;
  }

  // Сортировка
  if (state.sortMode === "delta-desc") {
    models.sort((a, b) => {
      const ad = state.deltas[a.name]?.pct ?? -Infinity;
      const bd = state.deltas[b.name]?.pct ?? -Infinity;
      return bd - ad;
    });
  } else if (state.sortMode === "delta-asc") {
    models.sort((a, b) => {
      const ad = state.deltas[a.name]?.pct ?? Infinity;
      const bd = state.deltas[b.name]?.pct ?? Infinity;
      return ad - bd;
    });
  } else {
    models.sort((a, b) => a.name.localeCompare(b.name, "ru"));
  }

  models.forEach(m => {
    const latest = getLatestModelData(m);
    const delta = state.deltas[m.name];
    const pct = delta ? delta.pct : null;
    const cls = pct==null ? "flat" : deltaClass(pct);
    const arrow = pct==null ? "" : pct>0.005 ? "▲" : pct<-0.005 ? "▼" : "•";
    const sparkColor = cls==="up"?"#0ecb81":cls==="down"?"#f6465d":"#787b86";

    const row = document.createElement("div");
    row.className = "model-row" + (m.name===state.current?" active":"");
    row.dataset.name = m.name;
    row.innerHTML = `
      <div class="name" title="${m.name}">${m.name}</div>
      <div class="num">${latest ? fmtCompact(latest.data.min_avg) : "—"}</div>
      <div class="num max">${latest ? fmtCompact(latest.data.max_avg) : "—"}</div>
      <div class="delta ${cls}">${pct!=null ? arrow + " " + fmtPct(pct) : "—"}</div>
      <div class="spark">${latest ? sparkline(latest.history.slice(-30), sparkColor) : ""}</div>
    `;
    row.addEventListener("click",()=>selectModel(m.name));
    list.appendChild(row);
  });
}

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
      state.selectedYear = years[0] || null;
    } else {
      state.selectedYear = null;
    }
    yearSelect.onchange = () => {
      state.selectedYear = yearSelect.value;
      renderAsset();
    };
  }
  renderAsset();
  renderModelList();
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
    const latest = getLatestModelData(model);
    if (latest) history = latest.history;
  }

  const filteredHistory = sliceByPeriod(history, state.period);
  const last = filteredHistory[filteredHistory.length-1];

  $("asset-name").textContent = model.name;
  $("asset-sub").textContent = `MARKET · ${last?.date || "—"} · Пермский край`;

  if(last){
    $("m-min").textContent = fmtFull(last.min_avg);
    $("m-max").textContent = fmtFull(last.max_avg);
    const delta = state.deltas[model.name];
    const dcls = delta ? deltaClass(delta.pct) : "flat";
    const arrow = delta && Math.abs(delta.pct)>=0.005 ? (delta.pct>0?"▲ ":"▼ ") : "";
    $("m-min-d").textContent = delta ? arrow + fmtPct(delta.pct) + " за всё время" : "—";
    $("m-min-d").className = "metric-delta "+dcls;
    $("m-max-d").textContent = delta ? arrow + fmtPct(delta.pct) + " за всё время" : "—";
    $("m-max-d").className = "metric-delta "+dcls;

    const spread = last.max_avg - last.min_avg;
    $("m-spread").textContent = fmtFull(spread);
    $("m-spread-p").textContent = last.min_avg ? ((spread/last.min_avg)*100).toFixed(1)+"% от MIN" : "—";

    const mins = filteredHistory.map(h=>h.min_avg);
    const maxs = filteredHistory.map(h=>h.max_avg);
    $("m-period").textContent = "—";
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

  state.chart = new Chart(ctx,{
    type:"line",
    data:{ labels, datasets:[
      { label:"min_avg", data:mins, borderColor:"#0ecb81", backgroundColor:gMin,
        fill:true, tension:0.25, pointRadius: history.length === 1 ? 5 : 0, pointHoverRadius:5,
        pointHoverBackgroundColor:"#0ecb81", pointHoverBorderColor:"#0b0e11", borderWidth:1.8 },
      { label:"max_avg", data:maxs, borderColor:"#f6465d", backgroundColor:gMax,
        fill:true, tension:0.25, pointRadius: history.length === 1 ? 5 : 0, pointHoverRadius:5,
        pointHoverBackgroundColor:"#f6465d", pointHoverBorderColor:"#0b0e11", borderWidth:1.8 },
      { label:"mid_avg", data:mids, borderColor:"#f3ba2f", backgroundColor:"transparent",
        borderDash:[5,5], tension:0.25, pointRadius: history.length === 1 ? 4 : 0, pointHoverRadius:5,
        pointHoverBackgroundColor:"#f3ba2f", pointHoverBorderColor:"#0b0e11", borderWidth:1.5 }
    ]},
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
          callbacks:{ label:(c)=>` ${c.dataset.label}: ${fmtFull(c.parsed.y)}` }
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

load();
