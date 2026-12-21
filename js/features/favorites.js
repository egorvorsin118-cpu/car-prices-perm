import { state } from '../state.js';
import { $ } from '../utils/dom.js';

export function isFavorite(name) {
  return state.favorites.has(name);
}

export function toggleFavoriteState(name) {
  if (state.favorites.has(name)) state.favorites.delete(name);
  else state.favorites.add(name);
  localStorage.setItem('favorites', JSON.stringify([...state.favorites]));
}

export function updateFavoritesTab() {
  const tab = $('favorites-tab');
  if (!tab) return;
  const n = state.favorites.size;
  tab.textContent = n ? `★ (${n})` : '★';
}
