"""Провайдер Авто.ру через Apify."""
from apify_client import ApifyClient
from config import (APIFY_TOKEN, PROXY_URL, REQUEST_TIMEOUT_SEC,
                    AUTORU_ACTOR, REGION_AUTORU)

def _normalize(item: dict) -> dict:
    price_raw = item.get("price")
    price = price_raw.get("value") if isinstance(price_raw, dict) else price_raw
    listing_id = item.get("id") or item.get("offerId") or item.get("url", "")
    return {
        "source": "autoru",
        "listing_id": str(listing_id),
        "title": item.get("title") or item.get("name") or "",
        "description": item.get("description") or "",
        "price": price,
        "url": item.get("url") or "",
    }

def fetch(model_slug: str, sort: str) -> list[dict]:
    if not APIFY_TOKEN:
        raise RuntimeError("APIFY_TOKEN не задан — установите env или USE_APIFY=False")
    client = ApifyClient(APIFY_TOKEN)
    run_input = {
        "query": model_slug,
        "region": REGION_AUTORU,
        "maxResults": 15,
        "sort": f"price_{'asc' if sort == 'min' else 'desc'}",
        "includeDamaged": False,
    }
    if PROXY_URL:
        run_input["proxyConfiguration"] = {"useApifyProxy": False, "proxyUrls": [PROXY_URL]}
    run = client.actor(AUTORU_ACTOR).call(run_input=run_input, timeout_secs=REQUEST_TIMEOUT_SEC * 3)
    return [_normalize(i) for i in client.dataset(run["defaultDatasetId"]).iterate_items()]
