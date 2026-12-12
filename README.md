# CAR/PRICE PERM — динамика цен на авто (Пермский край)

Автосбор цен с Avito и Auto.ru по 10 моделям, фильтрация битых,
график в биржевом стиле на GitHub Pages.

## Локальный запуск
```bash
pip install -r requirements.txt
export APIFY_TOKEN=...
export PYTHONPATH=src
python src/parser.py
python src/aggregate.py
python -m http.server 8000
