---
name: Ollama RAG Chat Plan
overview: "Добавить RAG-чат с Ollama: PostgreSQL+pgvector для хранения чанков с эмбеддингами, Node-скрипт индексации из JSON, API-маршрут чата с поиском по векторам и вызовом Ollama с контекстом, подключение существующего UI к этому API."
todos:
  - id: todo-1772747890672-cn7hca0ck
    content: ""
    status: completed
isProject: false
---

# План: AI-чат с Ollama и RAG на PostgreSQL

## Архитектура

```mermaid
flowchart LR
  subgraph ingest [Индексация]
    JSON[JSON chunks] --> Script[Node script]
    Script --> OllamaEmbed[Ollama /api/embed]
    OllamaEmbed --> PG[(PostgreSQL pgvector)]
  end
  subgraph runtime [Чат]
    UI[Chat UI] --> API[Next.js API route]
    API --> EmbedQuery[Ollama embed query]
    EmbedQuery --> Search[pgvector similarity]
    Search --> Context[Top-K chunks]
    Context --> OllamaChat[Ollama /api/chat]
    OllamaChat --> API
    API --> UI
  end
```

- **Индексация (один раз или по необходимости):** JSON → Node-скрипт → эмбеддинги через Ollama → запись в таблицу с векторным полем.
- **Рантайм:** Сообщение пользователя → эмбеддинг запроса → поиск по pgvector → контекст из чанков → запрос в Ollama с контекстом → ответ в UI.

---

## 1. PostgreSQL и pgvector

- **Расширение:** Да, нужно расширение [pgvector](https://github.com/pgvector/pgvector) — оно добавляет тип `vector` и операторы для поиска по сходству (cosine, L2).
- Установка: через пакет ОС (например `apt install postgresql-16-pgvector`) или из исходников. В БД: `CREATE EXTENSION vector;`.
- **Таблица чанков**, например:
  - `id` (uuid/serial), `content` (text), `embedding` (vector(N)), опционально `metadata` (jsonb). Размерность `N` должна совпадать с размерностью эмбеддингов модели Ollama (зависит от модели, например 768 или 1024).
- Для быстрого поиска — индекс по `embedding` (HNSW или IVFFlat). Для cosine similarity в pgvector используется оператор `<=>`.

Файл инициализации схемы можно хранить в репозитории (например `scripts/init-db.sql` или миграции), чтобы один раз выполнить создание расширения и таблицы.

---

## 2. Скрипт индексации (Node/TypeScript)

- **Назначение:** прочитать JSON с массивом чанков, для каждого получить эмбеддинг через Ollama, записать в PostgreSQL.
- **Расположение:** например `scripts/ingest.ts` (или `ingest.js`) в корне/в `scripts/`.
- **Зависимости:** `pg`, типы `@types/pg`. Вызов Ollama — через `fetch` к `OLLAMA_HOST/api/embed` (без дополнительных библиотек). Для запуска скрипта: `ts-node`/`tsx` или скомпилированный JS через `node scripts/ingest.js`.
- **Формат JSON:** массив объектов с полем текста. Поддержать оба варианта: `text` и `content` (например, брать `chunk.text ?? chunk.content`). Пути: аргумент CLI или путь по умолчанию, например `./chunks.json`.
- **Логика:**
  1. Загрузить JSON, нормализовать в массив `{ content: string }`.
  2. Опционально батчинг (например по 10–50 чанков), чтобы вызывать Ollama `input: [str1, str2, ...]` и уменьшить число запросов.
  3. Для каждого батча: `POST /api/embed` с выбранной моделью (например `nomic-embed-text` или `mxbai-embed-large` — указать в README или .env).
  4. Вставка в таблицу: `INSERT INTO chunks (content, embedding) VALUES ($1, $2)` — передать вектор как массив чисел или строку в формате pgvector `[x,y,z,...]`.
- **Конфиг:** URL БД и URL Ollama через переменные окружения (например `DATABASE_URL`, `OLLAMA_HOST`, `EMBED_MODEL`). Файл `.env.example` с перечислением переменных.

LlamaIndex для этого не обязателен: достаточно Node + Ollama API + `pg` + pgvector.

---

## 3. API чата (Next.js)

- **Маршрут:** `app/api/chat/route.ts` (App Router).
- **Вход:** POST, body например `{ messages: { id, role, content }[] }`. Для RAG достаточно последнего сообщения пользователя (или конкатенации последних user-сообщений) как запрос для поиска.
- **Шаги обработки:**
  1. Взять текст последнего user-сообщения.
  2. Получить эмбеддинг: `POST OLLAMA_HOST/api/embed` с тем же `EMBED_MODEL`, что и при индексации.
  3. Поиск в БД: запрос к PostgreSQL с `ORDER BY embedding <=> $1 LIMIT k` (cosine distance), параметр — вектор запроса. `k` — константа или конфиг (например 5–10).
  4. Собрать контекст: конкатенировать `content` найденных чанков (например через разделитель `\n\n`).
  5. Вызов Ollama для чата: `POST OLLAMA_HOST/api/chat`. В сообщениях передать:
  - системный промпт (system): указать, что бот отвечает на основе переданного контекста и не выдумывает факты вне его.
  - контекст: включить в system или первым user-сообщением, например «Контекст: …», затем диалог `messages`.
  1. Вернуть ответ ассистента в JSON, например `{ content: string }`, или поддержать стриминг через `stream: true` и передачу стрима в Response (по желанию).
- **Ошибки:** обработать недоступность Ollama/БД, пустой контекст (можно всё равно вызывать Ollama без контекста или вернуть сообщение «Базе знаний не найдено подходящих фрагментов»).
- **Конфиг:** `OLLAMA_HOST`, `EMBED_MODEL`, `CHAT_MODEL`, `DATABASE_URL`, `RAG_TOP_K` в env.

---

## 4. Фронтенд (существующий чат)

- В [app/page.tsx](app/page.tsx) в `handleSend`:
  - Добавить сообщение пользователя в state.
  - Включить состояние загрузки (например `disabled` у инпута / спиннер или placeholder «…» в списке сообщений).
  - Вызвать `fetch('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: [...messages, userMessage] }) })`.
  - По ответу добавить сообщение ассистента с `content` из ответа API; при ошибке — сообщение об ошибке от бота или тост.
  - Выключить загрузку.
- Интерфейс `Message` уже есть в [components/chat/MessageList.tsx](components/chat/MessageList.tsx); убедиться, что API возвращает строку контента, совместимую с `Message.content`.

---

## 5. Зависимости и конфигурация

- **Новые зависимости:** `pg` (и `@types/pg` в dev) для скрипта и для API-роута. Остальное — встроенный `fetch` к Ollama.
- **Переменные окружения (пример для `.env.local` и скрипта):**
  - `DATABASE_URL` — строка подключения к PostgreSQL.
  - `OLLAMA_HOST` — например `http://localhost:11434`.
  - `EMBED_MODEL` — модель эмбеддингов (та же при индексации и в API).
  - `CHAT_MODEL` — модель чата в Ollama (например `llama3.2`, `qwen2.5`).
  - `RAG_TOP_K` — число чанков для контекста (по умолчанию 5).
- В `.env.example` перечислить эти переменные без секретов; в `.gitignore` убедиться, что `.env` и `.env.local` игнорируются.

---

## 6. Порядок внедрения

1. Добавить pgvector в PostgreSQL и создать таблицу (скрипт/миграция в репо).
2. Реализовать скрипт индексации: чтение JSON, эмбеддинги через Ollama, запись в таблицу.
3. Реализовать `app/api/chat/route.ts`: эмбеддинг запроса, поиск по pgvector, вызов Ollama с контекстом, возврат ответа.
4. Подключить UI к `/api/chat`: вызов из `handleSend`, отображение ответа и состояния загрузки/ошибки.
5. Добавить `.env.example` и кратко описать в README: установка pgvector, настройка env, запуск индексации, запуск приложения.

---

## Важные моменты

- **Одна и та же модель эмбеддингов** должна использоваться при индексации и при поиске в API; размерность вектора в таблице должна совпадать с этой моделью.
- **Модели в Ollama:** предварительно выполнить `ollama pull <embed_model>` и `ollama pull <chat_model>`.
- Стриминг ответа от Ollama можно добавить позже через `stream: true` в `/api/chat` и передачу стрима в Response для улучшения UX.
