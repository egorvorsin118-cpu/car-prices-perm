"""Основной сбор: модель → провайдеры → фильтры → SQLite."""
import json, logging, sqlite3, sys, time
from datetime import date, datetime
import config
from filters import filter_listings
from notify import send_low_data_alert, send_summary
from providers import autoru, brightdata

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
            date TEXT NOT NULL, model TEXT NOT NULL, year INTEGER NOT NULL, 
            source TEXT NOT NULL, side TEXT NOT NULL, price INTEGER NOT NULL, 
            url TEXT, title TEXT, low_data INTEGER NOT NULL DEFAULT 0,
            PRIMARY KEY (date, model, year, source, side, url)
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
    for side in ("min", "max"):
        batch = []
        
        # --- ПОПЫТКА 1: APIFY ---
        try:
            batch = _with_retry(autoru.fetch, slug, side)
            log.info("APIFY OK model=%s side=%s found=%d", name, side, len(batch))
        except Exception as exc:
            log.warning("APIFY FAIL model=%s side=%s error=%s", name, side, exc)
            batch = []

        # --- ПОПЫТКА 2: BRIGHT DATA (если Apify пуст или упал) ---
        if not batch:
            try:
                log.info("Переключаюсь на Bright Data для model=%s side=%s", name, side)
                batch = _with_retry(brightdata.fetch, slug, side)
                log.info("BRIGHTDATA OK model=%s side=%s found=%d", name, side, len(batch))
            except Exception as exc:
                log.error("BRIGHTDATA FAIL model=%s side=%s error=%s", name, side, exc)
                batch = []

        # Фильтруем и отбираем
        filtered = filter_listings(batch, name)
        filtered.sort(key=lambda x: x["price"])
        picked = filtered[:2] if side == "min" else list(reversed(filtered[-2:]))
        result[("combined", side)] = picked
        
    return result

def _write(conn, today, name, data) -> bool:
    low = any(len(v) < 2 for v in data.values())
    for (src, side), items in data.items():
        for it in items:
            url = it.get("url") or f"{src}:{it['listing_id']}"
            year = int(it.get("year") or 0)
            conn.execute(
                "INSERT OR REPLACE INTO daily (date, model, year, source, side, price, url, title, low_data) "
                "VALUES (?,?,?,?,?,?,?,?,?)",
                (today, name, year, src, side, int(it["price"]), url, it.get("title", ""), int(low)),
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
    all_models = json.loads(config.MODELS_JSON.read_text(encoding="utf-8"))
    
    # --- ЛОГИКА РОТАЦИИ ---
    month = datetime.now().month
    batch_size = 10
    total_models = len(all_models)
    start_idx = ((month - 1) * batch_size) % total_models
    
    models_to_parse = []
    for i in range(batch_size):
        if total_models == 0: break
        idx = (start_idx + i) % total_models
        models_to_parse.append(all_models[idx])
        
    log.info("ROTATION: Месяц %d. Парсим %d моделей из %d", month, len(models_to_parse), total_models)

    conn = sqlite3.connect(config.DB_PATH)
    _init_db(conn)
    today = date.today().isoformat()

    ok = err = zero = 0
    low_models = []
    
    for entry in models_to_parse:
        name, slug = entry["name"], entry["slug"]
        try:
            data = _collect(name, slug)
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
    send_summary(len(models_to_parse), ok, err, zero, low_models)

    persistent = _three_day_low(conn)
    if persistent:
        send_low_data_alert(persistent)
    conn.close()
    return 0

if __name__ == "__main__":
    sys.exit(main())
