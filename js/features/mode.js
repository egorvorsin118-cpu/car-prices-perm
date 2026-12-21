import { state } from '../state.js';
import { $ } from '../utils/dom.js';
import { renderChartWindow } from './charts.js';

export function applyMode(mode) {
  state.mode = mode;
  document.body.classList.toggle('mode-simple', mode === 'simple');
  document.body.classList.toggle('mode-pro', mode === 'pro');
  const btn = $('mode-toggle');
  if (btn) btn.textContent = mode === 'simple' ? '👤 Простой' : '👤 Профи';
  localStorage.setItem('mode', mode);
  for (const [, cd] of state.openCharts) renderChartWindow(cd);
}

export function initModeToggle() {
  const btn = $('mode-toggle');
  if (!btn) return;
  btn.addEventListener('click', () => {
    applyMode(state.mode === 'pro' ? 'simple' : 'pro');
  });
  applyMode(state.mode);
}
