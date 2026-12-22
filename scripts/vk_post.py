#!/usr/bin/env python3
"""Публикует дайджест изменений цен в сообщество VK.
Запускается после успешного Build data.json — только если данные за сегодня.
"""
import json
import os
import sys
from datetime import datetime, timezone, timedelta
from pathlib import Path

import requests

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_FILE = BASE_DIR / "data" / "data.json"

VK_TOKEN = os.getenv("VK_TOKEN", "")
VK_GROUP_ID = os.getenv("VK_GROUP_ID", "")
VK_API_VERSION = "5.199"
SITE_URL = "https://egorvorsin118-cpu.github.io/car-prices-perm/"

# Пермь = UTC+5
PERM_TZ = timezone(timedelta(hours=5))

MAX_DELTA_PCT = 100
MIN_HISTORY_POINTS = 2


def plural_ru(n: int, form1: str, form2: str, form5: str) -> str:
    """1 модель, 2 модели, 5 моделей."""
    n = abs(n) % 100
    if 11 <= n <= 19:
        return form5
    n = n % 10
    if n == 1:
        return form1
    if 2 <= n <= 4:
        return form2
    return form5


def vk_call(method: str, params: dict) -> dict:
    params = {**params, "access_token": VK_TOKEN, "v": VK_API_VERSION}
    r = requests.post(f"https://api.vk.com/method/{method}", data=params, timeout=30)
    data = r.json()
    if "error" in data:
        raise RuntimeError(
            f"VK error {data['error']['error_code']}: {data['error']['error_msg']}"
        )
    return data["response"]


def get_last_post_date() -> str | None:
    """Дата последнего поста на стене (YYYY-MM-DD, UTC) или None."""
    try:
        resp = vk_call("wall.get", {
            "owner_id": f"-{VK_GROUP_ID}",
            "count": 1,
        })
        items = resp.get("items", [])
        if not items:
            return None
        return datetime.fromtimestamp(
            items[0]["date"], tz=timezone.utc
        ).strftime("%Y-%m-%d")
    except Exception as e:
        print(f"⚠️ Не удалось проверить последний пост: {e}")
        return None


def last_data_date(data: dict) -> str | None:
    """Самая свежая дата в data.json (YYYY-MM-DD)."""
    dates = []
    for m in data.get("models", []):
        for year, hist in (m.get("years") or {}).items():
            for h in hist:
                if h.get("date"):
                    dates.append(h["date"])
    if not dates:
        return None
    return max(dates)


def is_data_fresh(data: dict) -> bool:
    """True, если последняя точка данных — сегодня по Перми."""
    last = last_data_date(data)
    if not last:
        return False
    today_perm = datetime.now(PERM_TZ).strftime("%Y-%m-%d")
    return last == today_perm


def has_real_spread(h: dict) -> bool:
    """Отсеиваем точки с 1 объявлением (min == max)."""
    return h["min_avg"] != h["max_avg"]


def calc_delta(history: list[dict], days: int = 7) -> float | None:
    """Изменение средней цены за N дней в %. None — если данных мало."""
    if len(history) < MIN_HISTORY_POINTS:
        return None

    last = history[-1]
    cutoff = datetime.fromisoformat(last["date"]).date().toordinal() - days

    first = None
    for h in history:
        if datetime.fromisoformat(h["date"]).date().toordinal() <= cutoff:
            first = h
            break
    if first is None:
        first = history[0]

    if not has_real_spread(first) or not has_real_spread(last):
        return None

    mid_first = (first["min_avg"] + first["max_avg"]) / 2
    mid_last = (last["min_avg"] + last["max_avg"]) / 2
    if mid_first == 0:
        return None

    delta = (mid_last - mid_first) / mid_first * 100
    if abs(delta) > MAX_DELTA_PCT:
        return None
    return delta


def build_message(data: dict) -> str:
    """Формирует текст поста. Пустая строка — если данных мало."""
    models = data.get("models", [])
    rows = []
    total_models = 0

    for m in models:
        if not m.get("years"):
            continue
        total_models += 1

        best_year = max(m["years"].items(), key=lambda kv: len(kv[1]))
        history = sorted(best_year[1], key=lambda h: h["date"])
        delta = calc_delta(history, days=7)
        if delta is None:
            continue

        rows.append((m["name"], delta, best_year[0]))

    if not rows:
        return ""

    rows.sort(key=lambda x: abs(x[1]), reverse=True)
    top = rows[:10]

    up = [r for r in top if r[1] > 0]
    down = [r for r in top if r[1] < 0]

    lines = ["📊 Цены на авто в Перми: итоги недели", ""]

    if up:
        lines.append("🔺 Сильнее всего подорожали:")
        for name, delta, year in up[:5]:
            lines.append(f"• {name} ({year}) — +{delta:.1f}%")
        lines.append("")

    if down:
        lines.append("🔻 Сильнее всего подешевели:")
        for name, delta, year in down[:5]:
            lines.append(f"• {name} ({year}) — {delta:.1f}%")
        lines.append("")
    elif up:
        lines.append("🔻 Падений за неделю среди крупных моделей не зафиксировано")
        lines.append("")

    if not up and not down:
        return ""

    lines.append(f"📍 Графики: {SITE_URL}")

    word = plural_ru(total_models, "модель", "модели", "моделей")
    lines.append(f"🗂 В базе: {total_models} {word} с историей")
    lines.append("#Пермь #авто #цены")

    return "\n".join(lines)


def main():
    if not VK_TOKEN or not VK_GROUP_ID:
        print("❌ Не заданы VK_TOKEN или VK_GROUP_ID")
        sys.exit(1)

    data = json.loads(DATA_FILE.read_text(encoding="utf-8"))

    # ═══ Проверка свежести данных (сегодня по Перми) ═══
    if not is_data_fresh(data):
        last = last_data_date(data)
        print(f"⏭ Данные не за сегодня (последняя точка: {last}). Пост не публикую.")
        return

    # ═══ Защита от дубля (сегодня уже был пост) ═══
    today_utc = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    last_post = get_last_post_date()
    if last_post == today_utc:
        print(f"⏭ Сегодня ({today_utc}) уже публиковали — пропускаю")
        return

    message = build_message(data)
    if not message:
        print("⚠️ Нет данных для поста (мало истории с разными min/max)")
        return

    resp = vk_call("wall.post", {
        "owner_id": f"-{VK_GROUP_ID}",
        "message": message,
        "from_group": 1,
    })
    print(f"✅ Пост опубликован: https://vk.com/wall-{VK_GROUP_ID}_{resp['post_id']}")


if __name__ == "__main__":
    main()
