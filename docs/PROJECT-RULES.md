# Правила и договорённости проекта «Кроссовые журналы»

Единая точка правды. При изменении логики — обновлять этот файл.

---

## 1. Терминология

**Иерархия:** Объект → Шкаф → Стойка → Бокс → Плинт → Пара.

- **Плинт** — колодка LSA-PROFIL (Krone), 10 пар (20 контактов). Нумерация пар на плинте: `0–9`.
- **Бокс** — N плинтов (обычно 10), вертикально. Пары нумеруются сквозняком `00–99`.
- **Стойка** — N боксов. Обозначение бокса: `<номер стойки>.<номер бокса>` (например `1.0`).
- **Пара** — контактная группа в плинте + **2 жилы кабеля, подключённые сверху**. Сверху — только кабельные трассы, жёстко. Снизу — кроссировки / оборудование / чужие кабели (переключаемые).
- **Адрес пары** (глобальный): `<rack>.<box>-<pairNum>` (например `1.0-26`). `pairNum` = `plint.number * 10 + pair_number`.
- **Кабельная линия (кабель)** — физический кабель между объектами («дорога»). Содержит жилы.
- **Жила** — провод в кабеле. Одна жила = один конец на паре плинта сверху.
- **Кроссировка** — провод снизу, соединяющий пару с другой парой / оборудованием / чужим кабелем.
- **Свободная пара** — на плинте есть пара, снизу кроссировки нет.
- **Свободные жилы** — жилы кабеля, не подключённые к плинтам (висят в шкафу).

**Два независимых этажа пары:**
- **Сверху** — жилы кабелей (`cores`). Одна пара = максимум одна жила (с любой стороны).
- **Снизу** — кроссировки (`cross_connections`). Жила A и жила B пары — каждая в одном кроссе.
- Этажи **не пересекаются** в проверках: пара может быть занята и сверху, и снизу одновременно.

---

## 2. Архитектурные правила (НЕ НАРУШАТЬ)

- **ID:** PocketBase 0.40+ требует 15 символов `[a-z0-9]` (`generatePbId`). UUID нельзя.
- **Даты:** `created` / `updated` не отправлять в payload — PB ставит сам. Клиентское поле `updated` (ISO) — для версионирования.
- **`pairs.pair_number`:** `required: false` (0 в PB = blank).
- **Relation-поля:** пустые связи — `''`, не `null`. Для text-полей пустое = `''`.
- **404 при delete** = успех (запись уже удалена).
- **Синхронизация (`pullChanges`):** полный `getFullList`, удаление локальных сирот (кроме pending в outbox). Не перезаписывать pending/failed/conflicted.
- **`change_log`:** append-only. `pullChangeLog` — только upsert, **без** удаления сирот.
- **Маппинг имён:** PB `change_log` ↔ Dexie `changeLog` (`dexieTableName` в `engine.ts`).
- **View-коллекции** в PB (`pairs_view`, `cores_view`, `cross_connections_view`) — только для админки, **не** синхронизируются, **не** в `COLLECTIONS`.
- **Caddy:** для внутреннего домена `debian-server` — `tls internal`, `reverse_proxy 127.0.0.1:8090`. CORS для `http://localhost:5173` — через Caddyfile (`handle @options`).
- **JS-хуки** PocketBase (`onRecordAfterDeleteSuccess` и т.п.) — только в `pb_hooks/*.pb.js`, **не** в `pb_migrations/`.
- **Миграции PB:** `view`-коллекции — `viewQuery` (не `options.query`), не передавать `fields: []` (PB сгенерирует).

---

## 3. Модель данных

### Dexie (v10, `src/db/index.ts`)

| Таблица | Индексы | Примечание |
|---|---|---|
| `objects` | id, name, updated | |
| `cabinets` | id, object, name, updated | |
| `racks` | id, cabinet, name, updated | |
| `boxes` | id, rack, number, updated | |
| `plints` | id, box, number, updated | `pair_count`, `type` |
| `pairs` | id, plint, pair_number, line, cable_connected, updated | `pair_number` 0–9 в плинте |
| `cables` | id, name, from_object, to_object, updated | |
| `cores` | id, cable, core_number, from_pair, to_pair, updated, `&[cable+core_number]` | уникальный `cable+core_number` |
| `cross_connections` | id, from_pair, wire, to_pair, to_equipment, to_cable, line_name, fault, updated, `[from_pair+wire]` | |
| `local_equipment` | id, object, connected_pair, updated | |
| `lines` | id, name, updated | справочник названий линий |
| `fault_types` | id, name, updated | справочник неисправностей |
| `faults` | id, pair, wire, status, fault_type, updated | |
| `outbox` | ++id, `&opId`, collection, recordId, status, clientUpdatedAt, createdAt, `[collection+recordId+status]` | |
| `meta` | key | key-value (owner_id, device_id, legacy_import_done, …) |
| `changeLog` | id, entity, entity_id, user_id, created, `[entity+entity_id]` | v7 |
| `settings` | id, `&key`, updated | v10 |

### PocketBase (коллекции)

То же + `change_log` (user_email), `settings` (key, value, updated), `templates` (name, type, file, is_default, updated), view: `pairs_view`, `cores_view`, `cross_connections_view`.

**`cross_connections` (v2):** `from_pair` (required), `wire` (select A/B, required), `to_pair`, `to_equipment`, `to_cable`, `line_name`, `fault`, `note`, `updated`. Уникальный индекс `(from_pair, wire)`.

**`cores` (v2):** `cable` (required), `core_number` (number, required), `from_pair`, `to_pair`, `updated`. Уникальный `(cable, core_number)`.

---

## 4. Нумерация

- Пара в плинте: `pairs.pair_number` — `0–9`.
- Пара в боксе: `plint.number * 10 + pair_number` → `00–99`.
- Бокс: `<rackNum>.<boxNum>` (например `1.0`).
- Пара (глобальный): `<rackNum>.<boxNum>-<pairNum>` (например `1.0-26`).
- Адрес в журнале: `<rackNum>.<boxNum>-<pairNum>`.

`extractNumber` / `firstFilled` — хелперы для парсинга чисел из имён (`Стойка 1` → `1`).

---

## 5. Синхронизация

**Outbox:** `create | update | delete`, статусы `pending | processing | conflicted | failed`.

**Запись (атомарно):** `saveCreate` / `saveUpdate` / `saveDelete` — в одной транзакции: запись в таблицу + операция в outbox + `writeChangeLog` (для change_log).

**Push (`pushOne`):**
- `create`: retry при 400/409 → `getRemote` → `samePayload` → `markSynced` (идемпотентность по стабильному ID). Если payload отличается → `conflicted`.
- `update`: `baseUpdated` vs `remote.updated` — если разошлись и payload не совпадает → `conflicted`. Иначе `update` → `markSynced`.
- `delete`: 404 → `synced`.

**`samePayload`:** канонизация ключей (сортировка рекурсивно) + нормализация `null/undefined/''`.

**Pull (`pullChanges`):** `getFullList` → для каждой серверной записи: если есть pending-операция → не перезаписывать; иначе upsert. Удалить локальные сироты (кроме pending). Записать checkpoint в `meta`.

**`pullChangeLog`:** append-only — только upsert, без удаления. Не трогать записи с pending в outbox.

**`COLLECTIONS` в `syncAll`:** все коллекции + `settings`. **Не** включать: `templates`, view-коллекции, `change_log` (отдельно).

**`resolveSyncIssue`:** `accept-server` / `keep-local` / `retry`.

---

## 6. Проверки валидации

### 6.1. Жилы кабелей (сверху)

**Правило:** одна пара плинта — максимум одна жила кабеля (с любой стороны: `from_pair` или `to_pair`). Проверка сквозная по всем кабелям.

**Реализация:**
- `occupiedPairs` (computed) в `CableDetailView.vue` — все `from_pair`/`to_pair` из всех `cores`, кроме текущей редактируемой.
- `PairPicker` — проп `disabledPairs: Set<string>`; занятые пары в списке серые, подпись «— занята».
- `PlintPicker` (batch) — селекты «с пары / по пару» с `:disabled="occupiedPairs.has(p.id)"`, подпись «NN — занята».
- `submit()` / `submitBatch()` — жёсткая проверка до отправки (alert).
- Петля `from_pair ≠ to_pair` — alert.
- Пересечение диапазонов `from`/`to` на одном плинте в batch — alert.
- Редактирование жилы — её собственные пары исключаются из проверки.
- Удаление жилы — `occupiedPairs` пересчитывается (computed) → пара освобождается автоматически.

**Каскадное удаление:** при удалении кабеля (`CablesView.vue`) удаляются его `cores` через `saveDelete` (outbox → синхронизируется). В таблице кабелей — колонка «Жил».

### 6.2. Кроссировки (снизу)

**Правило (базовое):** жила A/B пары — одна исходящая кроссировка (`from_pair` + `wire`). Сверху не проверяется (этажи независимы).

**Реализация:** `usedWires` (computed) в `PairDetailView.vue` — жилы `A/B`, у которых есть `from_pair === pairId`. Опции `A / B / Обе` в форме блокируются, если заняты. `save()` — жёсткая проверка. Удаление кроссировки → `usedWires` пересчитывается → жила освобождается.

**Открытый вопрос:** `to_wire` для приёмника (`A/B`) — не решено. Сейчас входящие (`to_pair === pairId`) не занимают жилу приёмника, т.к. в `cross_connections` нет `to_wire`. Если добавить — проверка расширится и на входящие.

### 6.3. Импорт Excel (запланирован, не реализован)

**Формат:** `.xlsx` (та же `exceljs`). Листы по сущностям или один лист с колонкой «Тип».

**Идентификация** — по «человеческим путям», не по ID:
- объект — `name`;
- шкаф — `object.name` + `cabinet.name`;
- пара — `объект / шкаф / стойка / бокс / плинт / pair_number` (адрес `1.0-26`);
- кабель — `name`.

**Проверки при импорте жил (сверху):**
- Занятость существующими жилами в БД (та же проверка, что в UI).
- Занятость **внутри файла** — две строки не могут претендовать на одну пару (даже если в БД свободна).
- Петля `from_pair ≠ to_pair`.
- Ссылочная целостность (пара резолвится по пути; если нет — ошибка или создать по галочке).
- `core_number` — положительное, уникальное в рамках кабеля.
- `cable` — существует.

**Проверки при импорте кроссировок (снизу):** те же правила, что в 6.2 (жила A/B — одна исходящая; + входящие если `to_wire` появится).

**Транзакционность:** либо весь лист, либо откат. Отчёт `{ row, sheet, message }` — показывать в UI.

---

## 7. Журнал (Excel / PDF)

**Структура страницы (один бокс):**
- **Строка 1:** заголовок (жирный) + легенда (обычный) в одной ячейке (rich text).
  - Заголовок: `<Объект>, <Шкаф>, Бокс № <rack.box> (00-99):`
  - Легенда: агрегация из `cores` (сверху), формат `00-29 → Объект 2, Шкаф 2, Бокс 0.1 (20-29);` (несколько диапазонов через `;`, внутри — через `, `).
- **Строка 2:** заголовки `Название линии | № | Адрес` × 4 блока.
- **Строки 3+:** 4 блока по 25 пар (00–24, 25–49, 50–74, 75–99). Пустые блоки/строки **удаляются** (страница короче, если пар меньше 100).
- **Пропорции колонок:** 22 / 4 / 13 + зазор 2 (как в исходном Excel-шаблоне).

**Формат А/Б:**
- Жилы A и B ведут в одно место → **одна строка** (без префикса).
- В разные места → **две строки**: `А - <значение>` / `Б - <значение>` (для названия линии); `<адрес> А` / `<адрес> Б` (для адреса).

**Название:** `fault` → `fault_types.name`; иначе `line_name` → `lines.name`; иначе пусто.
**Адрес:** `to_pair` → `rack.box-pairNum`; `to_equipment` → имя оборудования; `to_cable` → имя кабеля.

**PDF:** `jsPDF` + `jspdf-autotable` + шрифт **PT Sans** (regular + bold) — для кириллицы. A4 альбомная. 4 отдельные таблицы (по блоку), пропорции колонок как в Excel. Стрелка `->` (ASCII) — PT Sans не рендерит `→`.

**CSV:** UTF-8 с BOM, разделитель `;`.

**Сохранение:** File System Access API (`showSaveFilePicker`) + fallback на `a.click()`. Галочка «Выбирать папку при сохранении» — переключатель.

**Легенда:** агрегация из `cores`:
- Взять пары бокса → найти `cores`, где `from_pair` или `to_pair` ∈ эти пары.
- «Другой конец» — пара не в этом боксе. Свободные (другой конец пуст) — пропустить.
- Дедупликация по паре кабеля (две жилы → одна запись).
- Группировка по (объект, шкаф) → внутри по боксу.
- `compressRanges` — сжатие в диапазоны, через `, ` (с пробелом).

---

## 8. Шаблоны Excel с тегами

**PB-коллекция `templates`:** `name`, `type` (`journal_page | cover | schedule`), `file` (`.xlsx`, до 10 МБ), `is_default` (bool), `updated`. Права: чтение — все авторизованные, загрузка/обновление — admin/editor, удаление — admin.

**UI:** `/settings?tab=templates` (таб «Шаблоны» в Настройках). Загрузка, скачивание, активация (клик по бейджу или кнопка), удаление, «Скачать пример шаблона», «Скачать пример обложки».

**Теги (страница бокса):** `<ЗаголовокБокса>`, `<Легенда>`, `<НазваниеЛинии>`, `<НазваниеЛинииА>`, `<НазваниеЛинииБ>`, `<№>`, `<Адрес>`, `<АдресА>`, `<АдресБ>`.

**Теги (обложка):** `<Заголовок>`, `<Объект>`, `<Шкаф>`, `<Организация>`, `<Дата>`, `<Год>`, `<Пользователь>`.

**Форматы шаблона (страница бокса):**
- **Горизонтальный:** одна строка-образец, 4 блока в колонках (A/B/C, E/F/G, I/J/K, M/N/O). Блок 0 → пары 0–24, блок 1 → 25–49, и т.д.
- **Вертикальный:** 4 строки-образца (по одной на блок).

**Клонирование:** × 25 на блок (или по числу пар в блоке). Пустые ячейки (пар не хватает) **очищаются** от тегов. Пустые блоки — удаляются.

**Rich text:** если `<ЗаголовокБокса>` и `<Легенда>` в одной ячейке — жирный заголовок + обычная легенда (rich text).

**Галочки в JournalView:** «Добавить обложку», «Добавить расписание», «Применить шаблон пользователя» (отдельные). Если активный шаблон есть → используется; нет → встроенный. Кнопка «Редактировать шаблон» → `/settings?tab=templates`.

**Обложка:** шаблон `cover` (если активный) или встроенная (заголовок «КРОССОВЫЙ ЖУРНАЛ», объект, шкаф, организация, дата, год, пользователь).

**Расписание:** пока **встроенное** (заголовок, объект/шкаф, «Оглавление», список боксов с их легендами «в столбик»). Шаблон `schedule` — позже.

**Порядок листов:** Обложка → Расписание → Боксы.

---

## 9. Аудит (журнал операций)

**`change_log`:** `entity`, `entity_id`, `op` (`create/update/delete`), `before`, `after` (полный снапшот), `user_id`, `user_email`, `device_id`, `comment`, `created`.

**Запись:** атомарно с outbox-операцией (`writeChangeLog` в `outbox.ts`). `user_id` — `pb.authStore.model.id`, `user_email` — `pb.authStore.model.email`. `created` — локально, в payload не отправляется.

**`AuditLogView` (`/audit`):** список (новые сверху), фильтры (период от/до, пользователь, операция, сущность, поиск), diff-вьюер (клик → поле/было/стало, изменённые подсвечены), CSV-экспорт (UTF-8 BOM, `;`), пагинация (по 100). Резолв имён — `auditResolve.ts` (для delete — из `before`).

**Очистка (только admin):** модалка «Управление журналом» → период (весь / год / месяц / произвольный) → формат архива (JSON + CSV) → «Архивировать и очистить» или «Очистить без архива». Удаление на сервере (по одной, 404 = ок) + локально + чистка outbox-остатков. Прогресс-бар. Авто-pull при открытии модалки. Проверки: онлайн, admin, VITE_PB_URL.

---

## 10. Кабельные линии

**`CablesView.vue` (`/cables`):** список, создание, редактирование, удаление (admin), колонка «Жил». При удалении — каскадно удаляются `cores` кабеля (через outbox).

**`CableDetailView.vue` (`/cables/:id`):** шапка (название, объекты), таблица жил (№, от пары, к паре). Создание/редактирование/удаление жил. **Одиночное** (`PairPicker` для обоих концов) и **batch** (`PlintPicker` + диапазоны «От»/«К»). Проверка занятости — см. 6.1.

**Persist последнего пути:** `PairPicker` / `PlintPicker` сохраняют последний выбор (object/cabinet/rack/box/plint) в `localStorage` под ключом `pairPicker:<userId>:<persistKey>` / `plintPicker:<userId>:<persistKey>`. Пара не запоминается (выбирается каждый раз). При восстановлении из persist — `PlintPicker` эмитит `update:modelValue`, чтобы родитель получил значение.

**Batch:** «+ Несколько жил» → начальный номер жилы, плинт «От» + диапазон пар, плинт «К» (опционально) + диапазон. Если `to_start === to_end` — все жилы идут на одну пару «К». Иначе длина диапазона «К» должна совпадать с «От». Пересечение диапазонов на одном плинте — ошибка.

---

## 11. Настройки

**PB-коллекция `settings`:** `key` (unique), `value`, `updated`. **Dexie v10:** `settings` (`id`, `&key`, `updated`). Синхронизируется через outbox (`saveCreate`/`saveUpdate`).

**Ключи:** `organization` (название организации), `auto_sync_interval` (секунды, 5–3600, по умолчанию 60).

**UI:** `/settings` → табы «Общие» | «Шаблоны». `/settings/templates` → редирект на `/settings?tab=templates`.

**`applyAutoSyncInterval`** (в `useAutoSync.ts`): читает `auto_sync_interval` из Dexie, пересоздаёт `setInterval`. Вызывается при старте, при сохранении в настройках, при смене пользователя.

---

## 12. View-коллекции в PocketBase (только админка)

Не синхронизируются, не в `COLLECTIONS`, только для чтения в Admin UI. Создаются миграцией (`viewQuery`, без `fields`).

- **`pairs_view`:** `pair_label`, `pair_number`, `cable_connected`, `plint_number`, `box_number`, `rack_name`, `cabinet_name`, `object_name`, `line_name`, `updated`.
- **`cores_view`:** `core_number`, `cable_name`, `from_pair_label`, `from_plint`, `from_box`, `from_rack`, `from_cabinet`, `from_object`, `to_pair_label`, `to_plint`, `to_box`, `to_rack`, `to_cabinet`, `to_object`, `updated`.
- **`cross_connections_view`:** `wire`, `from_pair_label`, `from_box`, `from_object`, `to_pair_label`, `to_box`, `to_object`, `to_cable_name`, `line_name_text`, `fault_name`, `note`, `updated`.

---

## 13. Открытые вопросы

- `to_wire` для `cross_connections` (A/B приёмника) — не решено. Влияет на проверку входящих кроссировок и импорт.
- Импорт Excel — формат листов, UI, валидация (см. 6.3), транзакционность.
- Шаблон `schedule` — отдельным шагом (пока встроенное расписание).
- PDF по шаблону (сложная вёрстка) — нужен серверный LibreOffice (отложено).
- `cables.type/mark/length/note` — отдельной опцией позже.
- `racks.number` (поле «номер» стойки, чтобы не парсить из `name`) — можно добавить.
- `plints.type` в UI (размыкаемый/неразмыкаемый) — не отображается.
- Хук каскадного удаления `cores` в `pb_hooks/` (если удалять кабель через админку PB) — не создан (клиентский каскад работает).