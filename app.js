"use strict";

const state = { data:null, models:[], current:null, selectedYear:null, search:"", period:180, chart:null };
const $ = (id) => document.getElementById(id);

const nf = new Intl.NumberFormat("ru-RU");
function fmtFull(p){ if(p==null||!isFinite(p)) return "—"; return nf.format(Math.round(p))+" ₽"; }
function fmtCompact(p){ if(p==null||!isFinite(p)) return "—";
  if(p>=1e6) return (p/1e6).toFixed(2)+"M";
  if(p>=1e3) return Math.round(p/1e3)+"K";
  return String(Math.round(p)); }
function fmtPct(x){ if(x==null||!isFinite(x)) return "—";
  const s = x>0?"+":x<0?"−":"";
  return s+Math.abs(x).toFixed(2)+"%"; }
function deltaClass(x){ if(x==null||!isFinite(x)||Math.abs(x)<0.005) return "flat"; return x>0?"up":"down"; }

function sliceByPeriod(history, days){
  if(!days) return history;
  const cutoff = new Date(); cutoff.setDate(cutoff.getDate()-days);
  const iso = cutoff.toISOString().slice(0,10);
  return history.filter(h=>h.date>=iso);
}
function dayDelta(h){ if(h.length<2) return null;
  const a = h[h.length-2].max_avg, b = h[h.length-1].max_avg;
  return a ? (b-a)/a*100 : null; }
function periodDelta(h){ if(h.length<2) return null;
  const a = h[0].max_avg, b = h[h.length-1].max_avg;
  return a ? (b-a)/a*100 : null; }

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

// Возвращает { year, history, data } — самый свежий год с данными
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

  // Стартовая модель — первая с данными
  const firstWithData = state.models.find(m => getLatestModelData(m));
  if (firstWithData) {
    selectModel(firstWithData.name);
  } else {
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
      const d = dayDelta(latest.history) ?? 0;
      const cls = deltaClass(d);
      const color = cls==="up"?"var(--up)":cls==="down"?"var(--down)":"var(--text-dim)";
      const arrow = d>0?"▲":d<0?"▼":"•";
      return `<span class="tick"><b>${m.name}</b><span>${fmtCompact(latest.data.max_avg)}</span><span style="color:${color}">${arrow} ${fmtPct(Math.abs(d))}</span></span>`;
    })
    .filter(Boolean)
    .slice(0, 30);
  track.innerHTML = items.join("") + items.join("");
}

function renderModelList(){
  const list = $("model-list");
  list.innerHTML = "";
  const q = state.search || "";
  const models = q
    ? state.models.filter(m => m.name.toLowerCase().includes(q))
    : state.models;

  if (!models.length) {
    list.innerHTML = `<div class="loading">Ничего не найдено</div>`;
    return;
  }

  models.forEach(m=>{
    const latest = getLatestModelData(m);
    const d = latest ? dayDelta(latest.history) : null;
    const cls = deltaClass(d);
    const sparkColor = cls==="up"?"#0ecb81":cls==="down"?"#f6465d":"#787b86";
    const row = document.createElement("div");
    row.className = "model-row" + (m.name===state.current?" active":"");
    row.dataset.name = m.name;
    row.innerHTML = `
      <div class="name" title="${m.name}">${m.name}</div>
      <div class="num">${latest ? fmtCompact(latest.data.min_avg) : "—"}</div>
      <div class="num max">${latest ? fmtCompact(latest.data.max_avg) : "—"}</div>
      <div class="delta ${latest ? cls : "flat"}">${latest ? fmtPct(d) : "—"}</div>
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
  renderModelList(); // подсветка активной строки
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
    const d = dayDelta(filteredHistory);
    const dcls = deltaClass(d);
    $("m-min-d").textContent = d!=null ? fmtPct(d)+" к пред. точке" : "—";
    $("m-min-d").className = "metric-delta "+dcls;
    $("m-max-d").textContent = d!=null ? fmtPct(d)+" к пред. точке" : "—";
    $("m-max-d").className = "metric-delta "+dcls;
    const spread = last.max_avg - last.min_avg;
    $("m-spread").textContent = fmtFull(spread);
    $("m-spread-p").textContent = last.min_avg ? ((spread/last.min_avg)*100).toFixed(1)+"% от MIN" : "—";
    const pd = periodDelta(filteredHistory);
    $("m-period").textContent = fmtPct(pd);
    $("m-period").style.color = pd>0?"var(--up)":pd<0?"var(--down)":"var(--text)";
    const mins = filteredHistory.map(h=>h.min_avg);
    const maxs = filteredHistory.map(h=>h.max_avg);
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
