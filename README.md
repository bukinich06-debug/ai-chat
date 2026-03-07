# Chat — Ollama RAG

Чат с [Ollama](https://ollama.com) и RAG: векторный поиск по чанкам в PostgreSQL с расширением [pgvector](https://github.com/pgvector/pgvector).

---

## Что нужно сделать по шагам

### 1. Загрузка JSON с чанками в БД (нет отдельной вкладки в приложении)

**Отдельной страницы или вкладки в браузере для загрузки JSON нет.** Всё делается из терминала:

1. Положите ваш JSON-файл с чанками в папку проекта (например `chunks.json` в корне) или запомните путь к нему.
2. В терминале из папки проекта выполните:
   ```bash
   npm run ingest
   ```
   Файл по умолчанию: `chunks.json` в корне проекта.  
   Либо укажите путь к файлу:
   ```bash
   npm run ingest C:\path\to\your\chunks.json
   ```
3. Скрипт прочитает JSON, получит эмбеддинги через Ollama и запишет текст и эмбеддинги в таблицу в БД.

**Формат JSON:** массив объектов с полем `text` или `content`, например:
- `[{ "text": "текст чанка 1" }, { "content": "текст чанка 2" }, ...]`
- или объект с массивом: `{ "chunks": [{ "text": "..." }, ...] }`

Перед запуском должны быть настроены `.env.local` (или переменные окружения), запущен Ollama и создана БД с таблицей (см. ниже).

---

### 2. База данных: что создавать вручную, что делает скрипт

**Вручную вам нужно:**

- Установить PostgreSQL и расширение **pgvector** ([инструкция](https://github.com/pgvector/pgvector#installation)).
- **Создать саму базу данных** в PostgreSQL (например через pgAdmin, DBeaver или команду):
  ```bash
  createdb chat
  ```
  Имя базы может быть любым — оно указывается в `DATABASE_URL` в `.env.local`.

**Таблицу создаёт скрипт** — вы не создаёте её вручную. После создания БД выполните в терминале (cmd, PowerShell или встроенный терминал Cursor — любой):

```bash
psql "postgresql://user:password@localhost:5432/chat" -f scripts/init-db.sql
```

**Если `psql` не найден:** на Windows программа `psql` лежит в папке установки PostgreSQL, например `C:\Program Files\PostgreSQL\16\bin\psql.exe`. Либо вызовите её по полному пути, либо добавьте эту папку `bin` в переменную окружения PATH.

Подставьте свои `user`, `password`, `localhost:5432` и имя базы в строку подключения (или используйте переменную окружения):

```bash
set DATABASE_URL=postgresql://user:password@localhost:5432/chat
psql %DATABASE_URL% -f scripts/init-db.sql
```

Скрипт `scripts/init-db.sql`:
- подключает расширение `vector`;
- создаёт таблицу и индекс.

**Справочно — что создаёт скрипт (название таблицы, столбцы, типы):**

| Таблица | Столбец    | Тип          | Описание |
|--------|------------|--------------|----------|
| **chunks** | id        | SERIAL       | Первичный ключ (автоинкремент) |
|         | content    | TEXT         | Текст чанка, обязательный |
|         | embedding  | vector(768)  | Вектор эмбеддинга (768 чисел для nomic-embed-text) |
|         | metadata   | JSONB        | Опциональные метаданные |
|         | created_at | TIMESTAMPTZ | Время добавления (по умолчанию NOW()) |

Если будете использовать другую модель эмбеддингов с другой размерностью (например 1024), откройте `scripts/init-db.sql` и замените `vector(768)` на нужную размерность, затем выполните скрипт заново (при необходимости сначала удалите таблицу).

---

## Требования

- Node.js 20+
- PostgreSQL с расширением **pgvector**
- Запущенный локально Ollama и скачанные модели для эмбеддингов и чата

---

## Настройка по шагам

1. **Переменные окружения**  
   Скопируйте пример и отредактируйте:
   ```bash
   copy .env.example .env.local
   ```
   В `.env.local` обязательно укажите `DATABASE_URL` (строка подключения к PostgreSQL). Остальное при необходимости: `OLLAMA_HOST`, `EMBED_MODEL`, `CHAT_MODEL`, `RAG_TOP_K`.

2. **БД и таблица**  
   Создайте базу в PostgreSQL, затем выполните:
   ```bash
   psql "ВАША_СТРОКА_ПОДКЛЮЧЕНИЯ" -f scripts/init-db.sql
   ```

3. **Модели Ollama**  
   ```bash
   ollama pull nomic-embed-text
   ollama pull llama3.2
   ```
   Имена должны совпадать с `EMBED_MODEL` и `CHAT_MODEL` в `.env.local`.

4. **Загрузка чанков в БД**  
   Положите JSON в проект (например `chunks.json`) и выполните:
   ```bash
   npm run ingest
   ```
   или `npm run ingest путь\к\файлу.json`.

5. **Запуск приложения**  
   ```bash
   npm install
   npm run dev
   ```
   Откройте в браузере [http://localhost:3000](http://localhost:3000).

---

## Команды

| Команда | Описание |
|--------|----------|
| `npm run dev` | Запуск сервера разработки Next.js |
| `npm run ingest [файл]` | Загрузить чанки из JSON в БД (нужны `DATABASE_URL`, `OLLAMA_HOST`, `EMBED_MODEL`) |
| `npm run build` / `npm run start` | Сборка и запуск для продакшена |

---

## Переменные окружения

| Переменная | Описание |
|------------|----------|
| `DATABASE_URL` | Строка подключения к PostgreSQL |
| `OLLAMA_HOST` | URL Ollama (по умолчанию `http://localhost:11434`) |
| `EMBED_MODEL` | Модель для эмбеддингов; размерность должна совпадать с `vector(N)` в `scripts/init-db.sql` |
| `CHAT_MODEL` | Модель для чата |
| `RAG_TOP_K` | Сколько чанков подставлять в контекст (по умолчанию 5, макс. 20) |
