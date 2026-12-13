"""Основной сбор: модель → провайдеры → фильтры → SQLite."""
import json, logging, sqlite3, sys, time
from datetime import date
import config
from filters import filter_listings
from notify import send_low_data_alert, send_summary
from providers import autoru, avito

PROVIDERS = [("avito", avito), ("autoru", autoru)]
log = logging.getLogger("parser")

def _setup_logging() -> None:
    config.LOGS_DIR.mkdir(parents=True, exist_ok=True)
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s %(levelname)s %(message)s",
        handlers=[
            logging.FileHandler(config.LOGS_DIR / f"{date.today().isoformat()}.log", encoding="utf-8"),
            logging.StreamHandler(sys.stdout),
        ],
    )

def _init_db(conn: sqlite3.Connection) -> None:
    conn.execute("""
        CREATE TABLE IF NOT EXISTS daily (
            date TEXT NOT NULL, model TEXT NOT NULL, source TEXT NOT NULL,
            side TEXT NOT NULL, price INTEGER NOT NULL, url TEXT, title TEXT,
            low_data INTEGER NOT NULL DEFAULT 0,
            PRIMARY KEY (date, model, source, side, url)
        )""")
    conn.commit()

def _with_retry(fn, *args, **kwargs):
    last = None
    for attempt in range(config.RETRY_COUNT + 1):
        try:
            return fn(*args, **kwargs)
        except Exception as exc:
            last = exc
            if attempt < config.RETRY_COUNT:
                time.sleep(2 ** attempt * 2)
                log.warning("retry %d: %s", attempt + 1, exc)
    raise last

def _collect(name: str, slug: str):
    result = {}
    for src, prov in PROVIDERS:
        for side in ("min", "max"):
            try:
                batch = _with_retry(prov.fetch, slug, side)
            except Exception as exc:
                log.error("FAIL model=%s source=%s side=%s error=%s", name, src, side, exc)
                result[(src, side)] = []
                continue
            filtered = filter_listings(batch, name)
            filtered.sort(key=lambda x: x["price"])
            picked = filtered[:2] if side == "min" else list(reversed(filtered[-2:]))
            result[(src, side)] = picked
            log.info("OK model=%s source=%s side=%s kept=%d", name, src, side, len(picked))
    return result

def _write(conn, today, name, data) -> bool:
    low = any(len(v) < 2 for v in data.values())
    for (src, side), items in data.items():
        for it in items:
            url = it.get("url") or f"{src}:{it['listing_id']}"
            conn.execute(
                "INSERT OR REPLACE INTO daily (date, model, source, side, price, url, title, low_data) "
                "VALUES (?,?,?,?,?,?,?,?)",
                (today, name, src, side, int(it["price"]), url, it.get("title", ""), int(low)),
            )
    conn.commit()
    return low

def _three_day_low(conn):
    rows = conn.execute("""
        SELECT model FROM daily
        WHERE low_data = 1 AND date >= date('now','-2 day')
        GROUP BY model HAVING COUNT(DISTINCT date) >= 3
    """).fetchall()
    return [r[0] for r in rows]

def main() -> int:
    _setup_logging()
    if config.USE_APIFY and not config.APIFY_TOKEN:
        log.error("APIFY_TOKEN не задан, USE_APIFY=True — прерываюсь")
        return 2

    config.DATA_DIR.mkdir(parents=True, exist_ok=True)
    models = json.loads(config.MODELS_JSON.read_text(encoding="utf-8"))

    conn = sqlite3.connect(config.DB_PATH)
    _init_db(conn)
    today = date.today().isoformat()

    ok = err = zero = 0
    low_models = []
    for entry in models:
        name, slug = entry["name"], entry["slug"]
        try:
            data = _collect(name, name)  # Передаем реальное имя
            total = sum(len(v) for v in data.values())
            if total == 0:
                zero += 1
                log.warning("ZERO model=%s", name)
            else:
                ok += 1
            if _write(conn, today, name, data):
                low_models.append(name)
        except Exception as exc:
            err += 1
            log.exception("FAIL model=%s error=%s", name, exc)

    log.info("DONE ok=%d err=%d zero=%d low=%d", ok, err, zero, len(low_models))
    send_summary(len(models), ok, err, zero, low_models)

    persistent = _three_day_low(conn)
    if persistent:
        send_low_data_alert(persistent)
    conn.close()
    return 0

if __name__ == "__main__":
    sys.exit(main())
