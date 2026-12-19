#!/usr/bin/env python3
"""Пересобирает data/data.json из:
   - текущего data/data.json (сохраняем историю — ручные данные + прошлые прогоны)
   - всех catalog_*.json в data/ и data/runs/ (прогоны из Tampermonkey)

Дубликаты исключены: значения хранятся по (модель, год, дата),
повторная загрузка за тот же день просто перезаписывает ячейку.
"""
import json
import glob
import os
from collections import defaultdict
from datetime import datetime, timezone

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(BASE_DIR, "data")
OUT_FILE = os.path.join(DATA_DIR, "data.json")
RUNS_DIR = os.path.join(DATA_DIR, "runs")


def load_existing():
    """Возвращает grid из текущего data.json (история)."""
    grid = defaultdict(lambda: defaultdict(dict))  # name → year → date → {min,max}
    meta = {}  # name → {"mark": ..., "model": ...}
    if not os.path.exists(OUT_FILE):
        return grid, meta
    with open(OUT_FILE, encoding="utf-8") as f:
        d = json.load(f)
    for m in d.get("models", []):
        name = m.get("name") or ""
        if not name:
            continue
        if m.get("mark") or m.get("model"):
            meta[name] = {"mark": m.get("mark", ""), "model": m.get("model", "")}
        for year, hist in (m.get("years") or {}).items():
            for h in hist:
                d_str = h.get("date")
                if not d_str:
                    continue
                grid[name][str(year)][d_str] = {
                    "min_avg": int(h.get("min_avg") or 0),
                    "max_avg": int(h.get("max_avg") or 0),
                }
    return grid, meta


def load_runs():
    """Сканирует catalog_*.json (кроме index/checkpoint)."""
    files = []
    files += glob.glob(os.path.join(DATA_DIR, "catalog_*.json"))
    files += glob.glob(os.path.join(RUNS_DIR, "catalog_*.json"))
    files = [f for f in files
             if "index" not in os.path.basename(f)
             and "checkpoint" not in os.path.basename(f)]
    for path in sorted(files):
        try:
            with open(path, encoding="utf-8") as f:
                yield os.path.basename(path), json.load(f)
        except Exception as e:
            print(f"⚠️ {path}: {e}")


def main():
    grid, meta = load_existing()
    n_runs = 0

    for fname, data in load_runs():
        n_runs += 1
        date_str = (data.get("date")
                    or (data.get("generated_at") or "")[:10]
                    or fname.replace("catalog_", "").replace(".json", ""))
        offers = data.get("offers") or []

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
            prices.sort()
            min_two = prices[:2]
            max_two = prices[-2:]
            min_avg = round(sum(min_two) / len(min_two))
            max_avg = round(sum(max_two) / len(max_two))
            grid[name][str(year)][date_str] = {
                "min_avg": min_avg,
                "max_avg": max_avg,
            }
            meta.setdefault(name, {"mark": mark, "model": model})

    models_out = []
    for name in sorted(grid):
        years_out = {}
        for year, by_date in grid[name].items():
            hist = [{"date": d, **v} for d, v in sorted(by_date.items())]
            years_out[year] = hist
        entry = {"name": name, "years": years_out}
        if meta.get(name, {}).get("mark"):
            entry["mark"] = meta[name]["mark"]
        if meta.get(name, {}).get("model"):
            entry["model"] = meta[name]["model"]
        models_out.append(entry)

    payload = {
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "models": models_out,
    }
    with open(OUT_FILE, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)

    print(f"✅ data.json: {len(models_out)} моделей · прогонов обработано: {n_runs}")


if __name__ == "__main__":
    main()
