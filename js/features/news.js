import { state } from '../state.js';
import { TZ_OFFSET_HOURS } from '../constants.js';
import { $, escapeHtml } from '../utils/dom.js';

export async function loadNews() {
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

function renderNewsWidget() {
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

function parseNewsDate(s) {
  if (!s) return "";
  try {
    const d = new Date(s);
    if (isNaN(d.getTime())) return s.slice(0, 16);
    const d2 = new Date(d.getTime() + TZ_OFFSET_HOURS * 3600 * 1000);
    return d2.toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "UTC" });
  } catch { return ""; }
}

export function initNewsToggle() {
  const widget = $('news-widget');
  const toggle = $('news-toggle');
  if (!widget || !toggle) return;
  if (localStorage.getItem('news-collapsed') === '1') {
    widget.classList.add('collapsed');
    toggle.textContent = '+';
  } else {
    toggle.textContent = '–';
  }
  toggle.addEventListener('click', (e) => {
    e.stopPropagation();
    const isCollapsed = widget.classList.toggle('collapsed');
    toggle.textContent = isCollapsed ? '+' : '–';
    localStorage.setItem('news-collapsed', isCollapsed ? '1' : '0');
  });
}
