#!/usr/bin/env python3
"""build_data.py v6 — пересборка data.json из прогонов catalog_YYYY-MM-DD.json.

Логика цен (устойчивая к выбросам):
  - удаляем выбросы: IQR-метод (Тьюки) + sanity-check «медиана × 5»
  - min_avg = среднее НИЖНИХ 25% очищенной выборки
  - max_avg = среднее ВЕРХНИХ 25% очищенной выборки
  - mid_avg = МЕДИАНА очищенной выборки (средний рынок, не сдвигается выбросами)
  - count   = сколько объявлений в очищенной выборке
  - count_raw = сколько было до очистки
"""
import json, glob, os, re, statistics
from collections import defaultdict
from datetime import datetime, timezone

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(BASE_DIR, "data")
OUT_DATA = os.path.join(DATA_DIR, "data.json")
RUNS_DIR = os.path.join(DATA_DIR, "runs")

DATE_RE = re.compile(r'^catalog_(\d{4}-\d{2}-\d{2})\.json$')
ISO_DATE_RE = re.compile(r'^\d{4}-\d{2}-\d{2}$')
FALLBACK_DATE = "2026-12-15"

LOW_SHARE = 0.25
HIGH_SHARE = 0.25
IQR_MULT = 1.5         # классический множитель Тьюки
MEDIAN_FACTOR = 5.0    # sanity-check: цена > median*5 или < median/5 — выброс
MIN_FOR_CLEANING = 4   # меньше 4 объявлений — не чистим (нечего)


def _clean_prices(prices: list[int]) -> list[int]:
    """Удаляет выбросы из отсортированного списка цен.

    Два шага:
      1) IQR-метод (Тьюки) — отсекает всё вне [Q1 - 1.5*IQR, Q3 + 1.5*IQR]
      2) sanity-check — если цена > median*5 или < median/5, тоже выброс
    Если после очистки осталось меньше 2 цен — возвращаем исходный список.
    """
    if len(prices) < MIN_FOR_CLEANING:
        return prices

    s = sorted(prices)
    n = len(s)

    # Шаг 1: IQR
    q1 = s[int(n * 0.25)]
    q3 = s[int(n * 0.75)]
    iqr = q3 - q1
    if iqr > 0:
        lo = q1 - IQR_MULT * iqr
        hi = q3 + IQR_MULT * iqr
        s = [p for p in s if lo <= p <= hi]

    if len(s) < 2:
        return prices  # всё отсеялось — возвращаем исходник

    # Шаг 2: sanity-check по медиане
    med = statistics.median(s)
    if med > 0:
        lo2 = med / MEDIAN_FACTOR
        hi2 = med * MEDIAN_FACTOR
        s2 = [p for p in s if lo2 <= p <= hi2]
        if len(s2) >= 2:
            s = s2

    return s if len(s) >= 2 else prices


def _calc_three(prices_raw: list[int]) -> dict:
    """Из списка цен считает min_avg, max_avg, mid_avg, count, count_raw."""
    n_raw = len(prices_raw)
    if n_raw == 0:
        return {"min_avg": 0, "max_avg": 0, "mid_avg": 0, "count": 0, "count_raw": 0}

    prices = sorted(_clean_prices(prices_raw))
    n = len(prices)
    if n == 0:
        return {"min_avg": 0, "max_avg": 0, "mid_avg": 0, "count": 0, "count_raw": n_raw}

    low_n = max(1, round(n * LOW_SHARE))
    high_n = max(1, round(n * HIGH_SHARE))

    low_slice = prices[:low_n]
    high_slice = prices[-high_n:]

    min_avg = round(sum(low_slice) / len(low_slice))
    max_avg = round(sum(high_slice) / len(high_slice))
    mid_avg = round(statistics.median(prices))

    return {
        "min_avg": min_avg,
        "max_avg": max_avg,
        "mid_avg": mid_avg,
        "count": n,
        "count_raw": n_raw,
    }


def load_existing_data():
    grid = defaultdict(lambda: defaultdict(dict))
    meta = {}
    if not os.path.exists(OUT_DATA):
        return grid, meta
    try:
        with open(OUT_DATA, encoding="utf-8") as f:
            d = json.load(f)
    except Exception as e:
        print(f"⚠️ data.json: {e}")
        return grid, meta

    skipped = 0
    for m in d.get("models", []):
        name = m.get("name") or ""
        if not name:
            continue
        if m.get("mark") or m.get("model"):
            meta[name] = {"mark": m.get("mark", ""), "model": m.get("model", "")}
        for year, hist in (m.get("years") or {}).items():
            for h in hist:
                date = h.get("date") or ""
                if not ISO_DATE_RE.match(date):
                    skipped += 1
                    continue

                mn = int(h.get("min_avg") or 0)
                mx = int(h.get("max_avg") or 0)
                md = h.get("mid_avg")
                if md is None:
                    md = round((mn + mx) / 2)

                grid[name][str(year)][date] = {
                    "min_avg": mn,
                    "max_avg": mx,
                    "mid_avg": int(md),
                    "count": int(h.get("count") or 0),
                    "count_raw": int(h.get("count_raw") or h.get("count") or 0),
                }
    if skipped:
        print(f"🧹 Отфильтровано мусорных дат: {skipped}")
    return grid, meta


def iter_catalog_files():
    files = glob.glob(os.path.join(DATA_DIR, "catalog_*.json"))
    files += glob.glob(os.path.join(RUNS_DIR, "catalog_*.json"))
    for path in sorted(files):
        base = os.path.basename(path)
        if not DATE_RE.match(base):
            continue
        try:
            with open(path, encoding="utf-8") as f:
                yield base, json.load(f)
        except Exception as e:
            print(f"⚠️ {path}: {e}")


def process_offers(offers, date_str, grid, meta):
    grouped = defaultdict(list)
    for o in offers:
        mark = (o.get("mark") or "").strip()
        model = (o.get("model") or "").strip()
        year = int(o.get("year") or 0)
        price = int(o.get("price") or 0)
        if not mark or not model or not year or not price:
            continue
        name = f"{mark} {model}".strip()
        grouped[(name, mark, model, year)].append(price)

    for (name, mark, model, year), prices in grouped.items():
        grid[name][str(year)][date_str] = _calc_three(prices)
        meta.setdefault(name, {"mark": mark, "model": model})


def main():
    grid, meta = load_existing_data()
    files = list(iter_catalog_files())
    files.sort(key=lambda x: x[0])

    n_runs = 0
    for fname, data in files:
        n_runs += 1
        m = DATE_RE.match(fname)
        date_str = m.group(1) if m else (data.get("date") or FALLBACK_DATE)
        if not ISO_DATE_RE.match(date_str):
            date_str = FALLBACK_DATE
        offers = data.get("offers") or []
        process_offers(offers, date_str, grid, meta)

    models_out = []
    for name in sorted(grid):
        years_out = {}
        for year, by_date in grid[name].items():
            years_out[year] = [{"date": d, **v} for d, v in sorted(by_date.items())]
        entry = {"name": name, "years": years_out}
        if meta.get(name, {}).get("mark"):
            entry["mark"] = meta[name]["mark"]
        if meta.get(name, {}).get("model"):
            entry["model"] = meta[name]["model"]
        models_out.append(entry)

    with open(OUT_DATA, "w", encoding="utf-8") as f:
        json.dump({
            "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "models": models_out,
        }, f, ensure_ascii=False, indent=2)
    print(f"✅ data.json: {len(models_out)} моделей · прогонов: {n_runs}")


if __name__ == "__main__":
    main()
