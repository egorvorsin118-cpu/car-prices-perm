export const state = {
  data: null,
  models: [],
  search: "",
  brandFilter: "",
  sortMode: "delta-desc",
  deltas: {},
  favorites: new Set(JSON.parse(localStorage.getItem("favorites") || "[]")),
  news: [],
  mode: localStorage.getItem("mode") || "pro",
  openCharts: new Map(),
  zIndex: 100,
  current: null,
};
