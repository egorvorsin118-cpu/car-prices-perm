import { state } from '../state.js';
import { $ } from '../utils/dom.js';
import { fmtCompact, fmtPct, deltaClass } from '../utils/format.js';
import { getBestYearData } from '../utils/data.js';

export function renderTicker() {
  const track = $("ticker-track");
  if (!track) return;
  const items = state.models
    .map(m => {
      const best = getBestYearData(m);
      if (!best) return "";
      const delta = state.deltas[m.name];
      const pct = delta ? delta.pct : 0;
      const cls = deltaClass(pct);
      const color = cls === "up" ? "var(--up)" : cls === "down" ? "var(--down)" : "var(--text-dim)";
      const arrow = !delta ? "•" : pct > 0.005 ? "▲" : pct < -0.005 ? "▼" : "•";
      return `<span class="tick"><b>${m.name}</b><span>${fmtCompact(best.data.max_avg)}</span><span style="color:${color}">${arrow} ${delta ? fmtPct(Math.abs(pct)) : "—"}</span></span>`;
    })
    .filter(Boolean)
    .slice(0, 30);
  track.innerHTML = items.join("") + items.join("");
}
