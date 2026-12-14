"""SQLite → data/data.json."""
import json, logging, sqlite3
from datetime import datetime, timezone
import config

log = logging.getLogger("aggregate")

def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    conn = sqlite3.connect(config.DB_PATH)
    conn.row_factory = sqlite3.Row
    rows = conn.execute(
        "SELECT model, year, date, side, price FROM daily ORDER BY model, year, date"
    ).fetchall()

    # {model: {year: {date: {"min": [], "max": []}}}}
    bucket = {}
    for r in rows:
        m, y, d = r["model"], str(r["year"]), r["date"]
        bucket.setdefault(m, {}).setdefault(y, {}).setdefault(d, {"min": [], "max": []})
        bucket[m][y][d][r["side"]].append(r["price"])

    all_models = json.loads(config.MODELS_JSON.read_text(encoding="utf-8"))
    models_out = []
    
    for entry in all_models:
        model = entry["name"]
        years_data = {}
        if model in bucket:
            for y in bucket[model]:
                history = []
                for d in sorted(bucket[model][y].keys()):
                    mins = bucket[model][y][d]["min"]
                    maxs = bucket[model][y][d]["max"]
                    if not mins or not maxs: continue
                    history.append({
                        "date": d,
                        "min_avg": int(sum(mins) / len(mins)),
                        "max_avg": int(sum(maxs) / len(maxs)),
                    })
                if history:
                    years_data[y] = history
        models_out.append({"name": model, "years": years_data})

    payload = {
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "models": models_out,
    }
    config.DATA_JSON.parent.mkdir(parents=True, exist_ok=True)
    config.DATA_JSON.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    log.info("data.json: %d моделей", len(models_out))
    conn.close()

if __name__ == "__main__":
    main()
