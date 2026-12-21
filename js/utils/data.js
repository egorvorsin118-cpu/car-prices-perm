export function sliceByPeriod(history, days) {
  if (!days) return history;
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - days);
  const iso = cutoff.toISOString().slice(0, 10);
  return history.filter(h => h.date >= iso);
}

export function getBestYearData(model) {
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

export function getYearDelta(history) {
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

export function sparkline(history, color) {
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
