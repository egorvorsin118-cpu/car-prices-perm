#!/usr/bin/env python3
"""Публикует ежедневный дайджест изменений цен в сообщество VK."""
import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path

import requests

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_FILE = BASE_DIR / "data" / "data.json"

VK_TOKEN = os.getenv("VK_TOKEN", "")
VK_GROUP_ID = os.getenv("VK_GROUP_ID", "")
VK_API_VERSION = "5.199"
SITE_URL = "https://egorvorsin118-cpu.github.io/car-prices-perm/"
# Отсекаем шум: модели, где в выборке 1 объявление или дельта скачет >100%
MAX_DELTA_PCT = 100
MIN_HISTORY_POINTS = 2


def vk_call(method: str, params: dict) -> dict:
    params = {**params, "access_token": VK_TOKEN, "v": VK_API_VERSION}
    r = requests.post(f"https://api.vk.com/method/{method}", data=params, timeout=30)
    data = r.json()
    if "error" in data:
        raise RuntimeError(f"VK error {data['error']['error_code']}: {data['error']['error_msg']}")
    return data["response"]


def get_last_post_date() -> str | None:
    try:
        resp = vk_call("wall.get", {
            "owner_id": f"-{VK_GROUP_ID}",
            "count": 1,
        })
        items = resp.get("items", [])
        if not items:
            return None
        return datetime.fromtimestamp(items[0]["date"], tz=timezone.utc).strftime("%Y-%m-%d")
    except Exception as e:
        print(f"⚠️ Не удалось проверить последний пост: {e}")
        return None


def has_real_spread(h: dict) -> bool:
    """Отсеиваем точки с 1 объявлением (min == max)."""
    return h["min_avg"] != h["max_avg"]


def calc_delta(history: list[dict], days: int = 7) -> float | None:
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
    # Обе точки должны иметь >1 объявление — иначе дельта случайна
    if not has_real_spread(first) or not has_real_spread(last):
        return None
    mid_first = (first["min_avg"] + first["max_avg"]) / 2
    mid_last = (last["min_avg"] + last["max_avg"]) / 2
    if mid_first == 0:
        return None
    delta = (mid_last - mid_first) / mid_first * 100
    if abs(delta) > MAX_DELTA_PCT:
        return None  # слишком много, чтобы быть правдой
    return delta


def build_message(data: dict) -> str:
    models = data.get("models", [])
    rows = []
    total_models = 0
    for m in models:
        if not m.get("years"):
            continue
        total_models += 1
        # берём год с наибольшим числом точек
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

    if not up and not down:
        return ""

    lines.append(f"📍 Графики: {SITE_URL}")
    lines.append(f"🗂 В базе: {total_models} моделей с историей")
    lines.append("#Пермь #авто #цены")

    return "\n".join(lines)


def main():
    if not VK_TOKEN or not VK_GROUP_ID:
        print("❌ Не заданы VK_TOKEN или VK_GROUP_ID")
        sys.exit(1)

    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    last = get_last_post_date()
    if last == today:
        print(f"⏭ Сегодня ({today}) уже публиковали — пропускаю")
        return

    data = json.loads(DATA_FILE.read_text(encoding="utf-8"))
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
