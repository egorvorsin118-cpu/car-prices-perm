"""Провайдер Авито через Apify."""
from apify_client import ApifyClient
from config import APIFY_TOKEN, PROXY_URL, AVITO_ACTOR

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
    if not APIFY_TOKEN:
        raise RuntimeError("APIFY_TOKEN не задан")
    client = ApifyClient(APIFY_TOKEN)
    
    # Формируем прямую ссылку на поиск (Пермский край, по модели)
    search_url = f"https://www.avito.ru/permskiy_kray/avtomobili?q={model_slug}"
    
    run_input = {
        "startUrls": [{"url": search_url}],
        "maxResults": 15,
        "sort": f"price_{'asc' if sort == 'min' else 'desc'}",
    }
    if PROXY_URL:
        run_input["proxyConfiguration"] = {"useApifyProxy": False, "proxyUrls": [PROXY_URL]}
        
    run = client.actor(AVITO_ACTOR).call(run_input=run_input)
    # ИСПРАВЛЕНО: используем точку вместо квадратных скобок
    return [_normalize(i) for i in client.dataset(run.default_dataset_id).iterate_items()]
