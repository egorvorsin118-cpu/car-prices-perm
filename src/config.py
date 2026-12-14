"""Центральный конфиг. Все секреты — только через ENV."""
import os
from pathlib import Path
from dotenv import load_dotenv

load_dotenv()

BASE_DIR   = Path(__file__).resolve().parent.parent
DATA_DIR   = BASE_DIR / "data"
LOGS_DIR   = BASE_DIR / "logs"
DB_PATH    = DATA_DIR / "prices.db"
DATA_JSON  = DATA_DIR / "data.json"
MODELS_JSON = DATA_DIR / "models.json"

USE_APIFY     = True
APIFY_TOKEN   = os.getenv("APIFY_TOKEN", "")
PROXY_URL     = os.getenv("PROXY_URL", "")
AVITO_ACTOR   = "omkar-cloud/avito-scraper"
AUTORU_ACTOR  = "abotapi/auto-ru-scraper"

REGION_AVITO  = "permskiy_kray"
REGION_AUTORU = "Пермский край"

MIN_PRICE = 50_000
MAX_PRICE = 50_000_000

REQUEST_TIMEOUT_SEC = 60
RETRY_COUNT = 2

TELEGRAM_BOT_TOKEN = os.getenv("TELEGRAM_BOT_TOKEN", "")
TELEGRAM_CHAT_ID   = os.getenv("TELEGRAM_CHAT_ID", "")
ENABLE_TELEGRAM    = bool(TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID)
BRIGHTDATA_API_KEY = os.getenv("BRIGHTDATA_API_KEY", "")
BRIGHTDATA_DATASET_ID = os.getenv("BRIGHTDATA_DATASET_ID", "")
