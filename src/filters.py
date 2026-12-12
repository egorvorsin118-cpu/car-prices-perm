"""Пост-фильтрация: битые, цена, дубликаты."""
from __future__ import annotations
import re
from typing import Any
from config import MIN_PRICE, MAX_PRICE

DAMAGED_RE = re.compile(
    r"(^|[^а-яё])(битый|битая|битое|битые|аварийн|не на ходу|"
    r"на запчасти|распил|некомплект|под восстановление|гнилой|"
    r"убитый|утопленник|конструктор)",
    re.IGNORECASE | re.UNICODE,
)

def is_damaged(title: str | None, description: str | None) -> bool:
    """True, если в тексте есть маркер битого авто."""
    return bool(DAMAGED_RE.search(f"{title or ''} {description or ''}"))

def is_price_valid(price: Any) -> bool:
    """Цена в диапазоне (MIN_PRICE, MAX_PRICE)."""
    try:
        p = int(price)
    except (TypeError, ValueError):
        return False
    return MIN_PRICE < p < MAX_PRICE

def deduplicate(listings: list[dict]) -> list[dict]:
    """Убирает дубли по (source, listing_id)."""
    seen, out = set(), []
    for it in listings:
        key = (str(it.get("source", "")), str(it.get("listing_id", "")))
        if key in seen: continue
        seen.add(key); out.append(it)
    return out

def filter_listings(listings: list[dict]) -> list[dict]:
    """Полный конвейер: битые → цена → дедуп."""
    return deduplicate([
        it for it in listings
        if not is_damaged(it.get("title"), it.get("description"))
        and is_price_valid(it.get("price"))
    ])
