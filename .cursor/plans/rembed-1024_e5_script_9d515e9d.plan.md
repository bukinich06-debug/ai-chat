---
name: rembed-1024 E5 script
overview: 'Добавить новую npm-команду по аналогии с `rembed`: скрипт читает чанки из таблицы `chunks`, получает эмбеддинги через POST на http://127.0.0.1:8000/embed с параметром `role: "passage"`, записывает результат в новую таблицу `chunks_1024` (vector(1024)), создавая её при отсутствии.'
todos: []
isProject: false
---

# План: команда rembed:1024 и скрипт для E5 (chunks_1024)

## Контекст

- Существующий скрипт [scripts/rembed.ts](scripts/rembed.ts): читает из `chunks`, дергает `POST { "text": "..." }` на embed-сервис, пишет в `chunks_384` (vector(384)), создаёт таблицу при отсутствии.
- Нужно: такая же команда рядом, но с другой таблицей, другим форматом запроса к embed и размерностью 1024.

## Изменения

### 1. Новый скрипт `scripts/rembed-1024.ts`

Создать файл по образцу [scripts/rembed.ts](scripts/rembed.ts) со следующими отличиями:

- **Источник/приёмник:** читать из таблицы `chunks` (как сейчас), писать в таблицу `**chunks_1024`.
- **Запрос к embed-сервису:** тот же URL (из `EMBED_SERVICE_URL`, по умолчанию `http://127.0.0.1:8000`), путь `/embed`, но тело запроса:
  - `{ "text": "<content>", "role": "passage" }` — для модели intfloat/multilingual-e5-large-instruct.
- **Ответ:** как в rembed — ожидать `embedding: number[]` или `embeddings: number[][]`, брать один вектор.
- **Таблица `chunks_1024`:**
  - Структура как у `chunks_384`: `id`, `content`, `embedding`, `metadata`, `created_at`.
  - Тип столбца: `embedding vector(1024) NOT NULL`.
  - Создавать таблицу при отсутствии (проверка через `information_schema.tables`), плюс индексы:
    - HNSW по `embedding vector_cosine_ops` (m=16, ef_construction=64);
    - GIN по `metadata`.
- **Поведение:** перед вставкой — `TRUNCATE chunks_1024 RESTART IDENTITY` (как в rembed для chunks_384), затем для каждой строки из `chunks`: получить эмбеддинг с `role: "passage"`, вставить в `chunks_1024`.
- Переиспользовать загрузку env, `toVectorLiteral` из [lib/vector-search/pgvector.ts](lib/vector-search/pgvector.ts) (или из rembed), логирование прогресса по чанкам.

Имена: таблица — **chunks_1024**, скрипт — **rembed-1024.ts**.

### 2. Новая команда в `package.json`

В [package.json](package.json) в блоке `scripts` рядом с `rembed` добавить:

```json
"rembed:1024": "tsx scripts/rembed-1024.ts"
```

Итоговая последовательность строк (например): `"rembed"`, `"rembed:1024"`, `"benchmark:embeddings"`.

## Схема потока данных

```mermaid
flowchart LR
  subgraph db [PostgreSQL]
    chunks["chunks\ncontent, metadata"]
    chunks1024["chunks_1024\ncontent, embedding 1024, metadata"]
  end
  subgraph script [rembed-1024.ts]
    read["SELECT from chunks"]
    embed["POST /embed\nrole: passage"]
    insert["INSERT into chunks_1024"]
  end
  chunks --> read
  read --> embed
  embed --> insert
  insert --> chunks1024
```

## Проверка размерности

Скрипт полагается на то, что внешний сервис с моделью intfloat/multilingual-e5-large-instruct возвращает вектор длины 1024. Если сервис вернёт другую длину, INSERT в `vector(1024)` приведёт к ошибке; при необходимости можно добавить проверку `embedding.length === 1024` перед вставкой и понятное сообщение об ошибке.

## Файлы для создания/изменения

| Действие | Файл                                                         |
| -------- | ------------------------------------------------------------ |
| Создать  | [scripts/rembed-1024.ts](scripts/rembed-1024.ts)             |
| Изменить | [package.json](package.json) — добавить скрипт `rembed:1024` |

Опционально: при желании вынести общую логику (loadEnv, создание таблицы по схеме, цикл read→embed→insert) в общий модуль и вызывать его из rembed.ts и rembed-1024.ts с параметрами (имя таблицы, размерность, функция getEmbedding) — в рамках этого плана достаточно дублирования с явными отличиями (таблица 1024, `role: "passage"`), рефакторинг можно сделать отдельно.
