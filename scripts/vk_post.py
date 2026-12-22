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


def vk_call(method: str, params: dict) -> dict:
    params = {**params, "access_token": VK_TOKEN, "v": VK_API_VERSION}
    r = requests.post(f"https://api.vk.com/method/{method}", data=params, timeout=30)
    data = r.json()
    if "error" in data:
        raise RuntimeError(f"VK error {data['error']['error_code']}: {data['error']['error_msg']}")
    return data["response"]


def get_last_post_date() -> str | None:
    """Возвращает дату последнего поста (YYYY-MM-DD) или None."""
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


def calc_delta(history: list[dict], days: int = 7) -> float | None:
    """Изменение средней цены за N дней (в процентах)."""
    if len(history) < 2:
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
    mid_first = (first["min_avg"] + first["max_avg"]) / 2
    mid_last = (last["min_avg"] + last["max_avg"]) / 2
    if mid_first == 0:
        return None
    return (mid_last - mid_first) / mid_first * 100


def build_message(data: dict) -> str:
    models = data.get("models", [])
    rows = []
    for m in models:
        if not m.get("years"):
            continue
        # берём год с наибольшим числом точек
        best_year = max(m["years"].items(), key=lambda kv: len(kv[1]))
        history = sorted(best_year[1], key=lambda h: h["date"])
        if len(history) < 2:
            continue
        # отсеиваем модели с одним объявлением (min == max)
        if all(h["min_avg"] == h["max_avg"] for h in history[-2:]):
            continue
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

    lines = ["📊 <b>Цены на авто в Перми: итоги недели</b>", ""]

    if up:
        lines.append("🔺 <b>Сильнее всего подорожали:</b>")
        for name, delta, year in up[:5]:
            lines.append(f"• {name} ({year}) — +{delta:.1f}%")
        lines.append("")

    if down:
        lines.append("🔻 <b>Сильнее всего подешевели:</b>")
        for name, delta, year in down[:5]:
            lines.append(f"• {name} ({year}) — {delta:.1f}%")
        lines.append("")

    lines.append(f"📍 Смотреть графики: {SITE_URL}")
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
        print("⚠️ Нет данных для поста")
        return

    resp = vk_call("wall.post", {
        "owner_id": f"-{VK_GROUP_ID}",
        "message": message,
        "from_group": 1,
    })
    print(f"✅ Пост опубликован: https://vk.com/wall-{VK_GROUP_ID}_{resp['post_id']}")


if __name__ == "__main__":
    main()
