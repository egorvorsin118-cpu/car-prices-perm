import { state } from '../state.js';
import { $ } from '../utils/dom.js';

export function initResizers() {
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
    for (const [, cd] of state.openCharts) {
      if (cd.chart) cd.chart.resize();
    }
  });
  document.addEventListener("mouseup", () => {
    if (!dragging) return;
    dragging = false;
    document.body.style.cursor = "";
    document.body.style.userSelect = "";
    const currentWidth = parseInt(layout.style.gridTemplateColumns, 10) || 440;
    localStorage.setItem("sidebar-width", currentWidth);
  });
}
