"""Telegram-уведомления."""
import logging, requests, config
log = logging.getLogger("notify")
API = "https://api.telegram.org/bot{token}/sendMessage"

def _send(text: str) -> None:
    if not config.ENABLE_TELEGRAM: return
    try:
        requests.post(
            API.format(token=config.TELEGRAM_BOT_TOKEN),
            json={"chat_id": config.TELEGRAM_CHAT_ID, "text": text,
                  "parse_mode": "HTML", "disable_web_page_preview": True},
            timeout=20,
        )
    except Exception as exc:
        log.warning("telegram failed: %s", exc)

def send_summary(total, ok, errors, zero, low) -> None:
    _send(f"<b>Сбор завершён</b>\nСобрано: {ok}/{total}\n"
          f"Ошибок: {errors}\nНулевых: {zero}\nlow_data: {len(low)}")

def send_low_data_alert(models: list[str]) -> None:
    _send("<b>⚠️ low_data 3 дня подряд:</b>\n" + "\n".join(f"• {m}" for m in models))
