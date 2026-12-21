import { state } from '../state.js';
import { $ } from '../utils/dom.js';

const dockedPanels = new Set(JSON.parse(localStorage.getItem('docked-panels') || '[]'));
dockedPanels.delete('content');
dockedPanels.delete('news-widget');

const PANEL_LABELS = {
  sidebar: { icon: '📊', name: 'Модели' },
};

function saveDockedPanels() {
  localStorage.setItem('docked-panels', JSON.stringify([...dockedPanels]));
}

function updateDock() {
  const dock = $('dock');
  if (!dock) return;
  dock.innerHTML = '';
  for (const id of dockedPanels) {
    const info = PANEL_LABELS[id];
    if (!info) continue;
    const btn = document.createElement('button');
    btn.className = 'dock-btn';
    btn.dataset.target = id;
    btn.innerHTML = `<span class="dock-icon">${info.icon}</span><span class="dock-name">${info.name}</span>`;
    btn.addEventListener('click', () => expandPanel(id));
    dock.appendChild(btn);
  }
  dock.style.display = dockedPanels.size > 0 ? 'flex' : 'none';
}

export function collapsePanel(panelId) {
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
    setTimeout(() => {
      for (const [, cd] of state.openCharts) {
        if (cd.chart) cd.chart.resize();
      }
    }, 400);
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
    for (const [, cd] of state.openCharts) {
      if (cd.chart) cd.chart.resize();
    }
  }, 420);
  dockedPanels.delete(panelId);
  saveDockedPanels();
  updateDock();
  if (panelId === 'sidebar') document.body.classList.remove('no-sidebar');
}

export function restoreDockState() {
  for (const id of dockedPanels) {
    const panel = document.getElementById(id);
    if (panel) panel.style.display = 'none';
    if (id === 'sidebar') document.body.classList.add('no-sidebar');
  }
  updateDock();
}

export function wireCollapseButtons() {
  document.querySelectorAll('[data-collapse]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      collapsePanel(btn.dataset.collapse);
    });
  });
}
