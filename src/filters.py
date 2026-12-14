"""Пост-фильтрация: битые, цена, дубликаты."""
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
    return bool(DAMAGED_RE.search(f"{title or ''} {description or ''}"))

def is_price_valid(price: Any) -> bool:
    try:
        p = int(price)
    except (TypeError, ValueError):
        return False
    return MIN_PRICE < p < MAX_PRICE

def is_relevant(title: str, model_name: str) -> bool:
    """Проверяет, что в заголовке есть название модели (напр. 'Camry')."""
    if not title:
        return False
    # Берем последнее слово из названия модели (например, из "Toyota Camry" берем "Camry")
    words = model_name.replace("(", "").replace(")", "").split()
    keyword = words[-1].lower()
    return keyword in title.lower()

def deduplicate(listings: list[dict]) -> list[dict]:
    seen, out = set(), []
    for it in listings:
        key = (str(it.get("source", "")), str(it.get("listing_id", "")))
        if key in seen: continue
        seen.add(key); out.append(it)
    return out

def filter_listings(listings: list[dict], model_name: str) -> list[dict]:
    """Полный конвейер: битые → цена → релевантность → дедуп."""
    return deduplicate([
        it for it in listings
        if not is_damaged(it.get("title"), it.get("description"))
        and is_price_valid(it.get("price"))
        # and is_relevant(it.get("title", ""), model_name)
    ])
