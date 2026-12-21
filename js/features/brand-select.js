import { state } from '../state.js';
import { $ } from '../utils/dom.js';
import { renderModelList } from './model-list.js';

export function populateBrandSelect() {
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
  });
}
