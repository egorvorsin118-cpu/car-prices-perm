"""Провайдер Авто.ру через Apify."""
import urllib.parse
from apify_client import ApifyClient
from config import APIFY_TOKEN, PROXY_URL, AUTORU_ACTOR

def _normalize(item: dict) -> dict:
    price_raw = item.get("price")
    price = price_raw.get("value") if isinstance(price_raw, dict) else price_raw
    listing_id = item.get("id") or item.get("offerId") or item.get("url", "")
    year = item.get("year") or item.get("yearOfManufacture") or 0
    return {
        "source": "autoru",
        "listing_id": str(listing_id),
        "title": item.get("title") or item.get("name") or "",
        "description": item.get("description") or "",
        "price": price,
        "year": year,
        "url": item.get("url") or "",
    }

def fetch(model_slug: str, sort: str) -> list[dict]:
    if not APIFY_TOKEN:
        raise RuntimeError("APIFY_TOKEN не задан")
    client = ApifyClient(APIFY_TOKEN)
    
    query = urllib.parse.quote(model_slug)
    order = "asc" if sort == "min" else "desc"
    url = f"https://auto.ru/perm/cars/used/?query={query}&sort=price-{order}"
    
    run_input = {
        "startUrls": [{"url": url}],
        "maxResults": 50,
    }
    if PROXY_URL:
        run_input["proxyConfiguration"] = {"useApifyProxy": False, "proxyUrls": [PROXY_URL]}
        
    run = client.actor(AUTORU_ACTOR).call(run_input=run_input)
    return [_normalize(i) for i in client.dataset(run.default_dataset_id).iterate_items()]
