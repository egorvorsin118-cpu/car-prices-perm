#!/usr/bin/env python3
"""build_data.py v3 — пересборка data.json и каталога.

Изменения v3:
  - load_existing_data пропускает записи с датой не-ISO формата
    (например, "acura", "lada", которые остались от старой v1)
"""
import json, glob, os, re
from collections import defaultdict
from datetime import datetime, timezone

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(BASE_DIR, "data")
OUT_DATA = os.path.join(DATA_DIR, "data.json")
OUT_INDEX = os.path.join(DATA_DIR, "catalog_index.json")
RUNS_DIR = os.path.join(DATA_DIR, "runs")

DATE_RE = re.compile(r'^catalog_(\d{4}-\d{2}-\d{2})\.json$')
ISO_DATE_RE = re.compile(r'^\d{4}-\d{2}-\d{2}$')
FALLBACK_DATE = "2026-12-15"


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
                if not ISO_DATE_RE.match(date):        # <-- ключевое изменение
                    skipped += 1
                    continue
                grid[name][str(year)][date] = {
                    "min_avg": int(h.get("min_avg") or 0),
                    "max_avg": int(h.get("max_avg") or 0),
                }
    if skipped:
        print(f"🧹 Отфильтровано мусорных дат: {skipped}")
    return grid, meta


def iter_catalog_files():
    files = glob.glob(os.path.join(DATA_DIR, "catalog_*.json"))
    files += glob.glob(os.path.join(RUNS_DIR, "catalog_*.json"))
    for path in sorted(files):
        base = os.path.basename(path)
        if "index" in base or "checkpoint" in base:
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
        prices.sort()
        grid[name][str(year)][date_str] = {
            "min_avg": round(sum(prices[:2]) / len(prices[:2])),
            "max_avg": round(sum(prices[-2:]) / len(prices[-2:])),
        }
        meta.setdefault(name, {"mark": mark, "model": model})


def main():
    grid, meta = load_existing_data()
    files = list(iter_catalog_files())
    files.sort(key=lambda x: x[0])

    latest_offers = None
    latest_meta = None
    n_runs = 0
    for fname, data in files:
        n_runs += 1
        m = DATE_RE.match(fname)
        date_str = m.group(1) if m else (data.get("date") or FALLBACK_DATE)
        if not ISO_DATE_RE.match(date_str):
            date_str = FALLBACK_DATE
        offers = data.get("offers") or []
        process_offers(offers, date_str, grid, meta)
        if latest_offers is None or date_str > (latest_meta["date"] if latest_meta else ""):
            latest_offers = offers
            latest_meta = {
                "date": date_str,
                "generated_at": data.get("generated_at"),
                "region": data.get("region", "perm"),
            }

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
    print(f"✅ data.json: {len(models_out)} моделей · файлов: {n_runs}")

    if not latest_offers:
        print("⚠️ Нет офферов для каталога")
        return

    by_mark = defaultdict(list)
    for o in latest_offers:
        mark = (o.get("mark") or "").strip()
        if not mark:
            continue
        mark_id = re.sub(r'[^a-z0-9]', '', mark.lower())
        if not mark_id:
            continue
        by_mark[mark_id].append(o)

    marks_summary = []
    for mid, moffers in by_mark.items():
        with open(os.path.join(DATA_DIR, f"catalog_{mid}.json"), "w", encoding="utf-8") as f:
            json.dump({
                "mark": mid,
                "count": len(moffers),
                "date": latest_meta["date"],
                "generated_at": latest_meta.get("generated_at"),
                "offers": moffers,
            }, f, ensure_ascii=False)
        marks_summary.append({"id": mid, "count": len(moffers)})

    marks_summary.sort(key=lambda x: -x["count"])
    with open(OUT_INDEX, "w", encoding="utf-8") as f:
        json.dump({
            "generated_at": latest_meta.get("generated_at") or datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "region": latest_meta.get("region", "perm"),
            "total": len(latest_offers),
            "marks": marks_summary,
        }, f, ensure_ascii=False, indent=2)
    print(f"✅ catalog_index.json: {len(marks_summary)} марок, {len(latest_offers)} офферов")


if __name__ == "__main__":
    main()
