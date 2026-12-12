"""Провайдер Авито через Apify."""
from apify_client import ApifyClient
from config import (APIFY_TOKEN, PROXY_URL, REQUEST_TIMEOUT_SEC,
                    AVITO_ACTOR, REGION_AVITO)

def _normalize(item: dict) -> dict:
    price_raw = item.get("price")
    price = price_raw.get("value") if isinstance(price_raw, dict) else price_raw
    listing_id = item.get("id") or item.get("listingId") or item.get("url", "")
    return {
        "source": "avito",
        "listing_id": str(listing_id),
        "title": item.get("title") or item.get("name") or "",
        "description": item.get("description") or "",
        "price": price,
        "url": item.get("url") or "",
    }

def fetch(model_slug: str, sort: str) -> list[dict]:
    """sort: 'min' | 'max'."""
    if not APIFY_TOKEN:
        raise RuntimeError("APIFY_TOKEN не задан — установите env или USE_APIFY=False")
    client = ApifyClient(APIFY_TOKEN)
    run_input = {
    "searchQueries": [model_slug],  # <-- Исправлено: теперь это список
    "location": REGION_AVITO,
    "category": "avtomobili",       # <-- Добавлено: ищем только в категории "Автомобили"
    "maxResults": 15,
    "sort": f"price_{'asc' if sort == 'min' else 'desc'}",
    "condition": "undamaged",
}
    if PROXY_URL:
        run_input["proxyConfiguration"] = {"useApifyProxy": False, "proxyUrls": [PROXY_URL]}
    run = client.actor(AVITO_ACTOR).call(run_input=run_input, timeout_secs=REQUEST_TIMEOUT_SEC * 3)
    return [_normalize(i) for i in client.dataset(run["defaultDatasetId"]).iterate_items()]
