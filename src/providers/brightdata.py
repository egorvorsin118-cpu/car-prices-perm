"""Провайдер Auto.ru через Bright Data."""
import time
import requests
from config import BRIGHTDATA_API_KEY, BRIGHTDATA_DATASET_ID

def _normalize(item: dict) -> dict:
    # Формат ответа Bright Data может отличаться, 
    # эти поля нужно будет проверить в их документации
    return {
        "source": "brightdata",
        "listing_id": str(item.get("id") or item.get("url", "")),
        "title": item.get("title") or item.get("name") or "",
        "description": item.get("description") or "",
        "price": item.get("price"),
        "year": item.get("year") or 0,
        "url": item.get("url") or "",
    }

def fetch(model_slug: str, sort: str) -> list[dict]:
    if not BRIGHTDATA_API_KEY or not BRIGHTDATA_DATASET_ID:
        raise RuntimeError("Bright Data ключи не заданы")

    # Формируем ссылку
    order = "asc" if sort == "min" else "desc"
    url = f"https://auto.ru/perm/cars/used/?query={model_slug}&sort=price-{order}"

    # Bright Data использует асинхронные запросы. 
    # 1. Отправляем задачу на сбор
    trigger_url = "https://api.brightdata.com/datasets/v3/trigger"
    headers = {"Authorization": f"Bearer {BRIGHTDATA_API_KEY}"}
    payload = [{"url": url}]
    params = {"dataset_id": BRIGHTDATA_DATASET_ID, "include_errors": "true"}

    resp = requests.post(trigger_url, headers=headers, json=payload, params=params, timeout=30)
    resp.raise_for_status()
    snapshot_id = resp.json().get("snapshot_id")

    if not snapshot_id:
        raise RuntimeError("Не удалось получить snapshot_id от Bright Data")

    # 2. Ждем, пока они соберут данные (обычно 1-2 минуты)
    # В идеале нужно использовать webhook, но для простоты сделаем паузу
    time.sleep(60) 

    # 3. Забираем данные
    fetch_url = f"https://api.brightdata.com/datasets/v3/snapshot/{snapshot_id}"
    data_resp = requests.get(fetch_url, headers=headers, timeout=30)
    data_resp.raise_for_status()
    data = data_resp.json()

    # В ответе может быть список объявлений
    results = []
    for item in data if isinstance(data, list) else data.get("results", []):
        results.append(_normalize(item))
    
    return results
