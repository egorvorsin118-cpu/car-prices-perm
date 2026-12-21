import { state } from '../state.js';
import { $, escapeHtml } from '../utils/dom.js';
import { fmtCompact, fmtPct } from '../utils/format.js';
import { getBestYearData } from '../utils/data.js';
import { selectModel } from './model-list.js';

export function showPriceChangesModal() {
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
  if (sub) sub.textContent = `За период ${dates[0]} → ${dates[dates.length - 1]}`;

  const body = $('changes-modal-body');
  if (body) {
    body.innerHTML = top5.map((x, i) => {
      const cls = x.delta.pct > 0 ? 'up' : 'down';
      const arrow = x.delta.pct > 0 ? '▲' : '▼';
      const price = x.best?.data;
      const priceStr = price ? `${fmtCompact(price.min_avg)} – ${fmtCompact(price.max_avg)}` : '—';
      return `<div class="change-item" data-name="${escapeHtml(x.name)}">
        <div class="change-rank">#${i + 1}</div>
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
      if (name) { close(); selectModel(name); }
    });
  });
}
