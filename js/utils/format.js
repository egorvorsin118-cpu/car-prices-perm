import { TZ_OFFSET_HOURS } from '../constants.js';

const nf = new Intl.NumberFormat("ru-RU");

export const fmtFull = (p) =>
  p == null || !isFinite(p) ? "—" : nf.format(Math.round(p)) + " ₽";

export function fmtCompact(p) {
  if (p == null || !isFinite(p)) return "—";
  if (p >= 1e6) return (p / 1e6).toFixed(2) + "M";
  if (p >= 1e3) return Math.round(p / 1e3) + "K";
  return String(Math.round(p));
}

export function fmtPct(x) {
  if (x == null || !isFinite(x)) return "—";
  const s = x > 0 ? "+" : x < 0 ? "−" : "";
  return s + Math.abs(x).toFixed(2) + "%";
}

export function deltaClass(x) {
  if (x == null || !isFinite(x) || Math.abs(x) < 0.005) return "flat";
  return x > 0 ? "up" : "down";
}

export function fmtPermDate(date) {
  try {
    const d = new Date(date);
    if (isNaN(d.getTime())) return date;
    const d2 = new Date(d.getTime() + TZ_OFFSET_HOURS * 3600 * 1000);
    return d2.toLocaleString("ru-RU", {
      day: "2-digit", month: "2-digit",
      hour: "2-digit", minute: "2-digit", timeZone: "UTC"
    });
  } catch { return date; }
}
