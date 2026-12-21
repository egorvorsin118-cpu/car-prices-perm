#!/usr/bin/env python3
"""Тянет авто-новости из RSS-лент → data/news.json"""
import json
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
OUT = BASE_DIR / "data" / "news.json"
OUT.parent.mkdir(parents=True, exist_ok=True)

FEEDS = [
    ("Motor.ru",     "https://motor.ru/rss"),
    ("Lenta.ru Авто", "https://lenta.ru/rss/news/auto/"),
    ("Mail.ru Авто", "https://auto.mail.ru/rss/"),
    ("За рулём",     "https://www.zr.ru/rss/"),
]

TIMEOUT = 15
MAX_ITEMS = 20


def fetch(url: str) -> bytes:
    req = urllib.request.Request(url, headers={
        "User-Agent": "Mozilla/5.0 (compatible; car-prices-perm/1.0)"
    })
    with urllib.request.urlopen(req, timeout=TIMEOUT) as r:
        return r.read()


def parse_rss(raw: bytes, source: str) -> list:
    try:
        root = ET.fromstring(raw)
    except Exception as e:
        print(f"⚠️ {source}: parse error {e}")
        return []
    items = []
    channel = root.find("channel")
    if channel is not None:
        for it in channel.findall("item"):
            title = (it.findtext("title") or "").strip()
            link = (it.findtext("link") or "").strip()
            pub = (it.findtext("pubDate") or "").strip()
            if title and link:
                items.append({
                    "title": title,
                    "link": link,
                    "published": pub,
                    "source": source,
                })
    return items


def main():
    all_items = []
    for source, url in FEEDS:
        try:
            raw = fetch(url)
            items = parse_rss(raw, source)
            print(f"✓ {source}: {len(items)}")
            all_items.extend(items)
        except Exception as e:
            print(f"⚠️ {source}: {e}")

    # Дедуп по первым 80 символам заголовка
    seen = set()
    unique = []
    for it in all_items:
        key = it["title"][:80].lower()
        if key in seen:
            continue
        seen.add(key)
        unique.append(it)

    def parse_dt(s):
        try:
            return parsedate_to_datetime(s).timestamp()
        except Exception:
            return 0

    unique.sort(key=lambda x: parse_dt(x["published"]), reverse=True)
    unique = unique[:MAX_ITEMS]

    payload = {
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "items": unique,
    }
    OUT.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"✅ data/news.json: {len(unique)} новостей")


if __name__ == "__main__":
    main()
