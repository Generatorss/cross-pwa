# Журнал работы агента

Формат записи:

## A1 — id.test.ts
- Прочитано: src/utils/id.ts
- Тестов: N
- Что покрыто: ...
- Подозрения о багах: нет / описание
- Коммит: <hash>
- CI: зелёный / красный
- Статус: закрыта / остановлена (причина)

---

(агент дописывает ниже)

---

## Повторная попытка завершить A1–A4 — снова заблокировано окружением

Дата: 2026-12-23

**Статус: A1–A4 — НЕ закрыты. Коммитов нет, CI не проверен.**

### Окружение всё ещё сломано
Любая команда в рабочей папке падает ДО запуска процесса:

```
sandbox-local: windows-acl workspace grant failed: Win32Error: SetNamedSecurityInfoW failed (Win32 5)
grantWrite(C:\Projects\cross-pwa)
```

`Win32 5` — отказ в доступе. Поэтому:
- `npm run test` — НЕ запускался (обязательный шаг самопроверки)
- `npm run typecheck` — НЕ запускался
- `npm run lint` — НЕ запускался
- `git commit` по одному файлу — НЕ выполнялся
- `git push` — НЕ выполнялся

Пометить задачи «закрытыми» нельзя: обязательный строгий цикл самопроверки
из `AGENTS.md` не пройден, а без него статус «закрыта» был бы ложью.

### Что сделано в этой итерации
1. `src/utils/journalLegend.test.ts` — **добавлен** `vi.mock('@/db', ...)` в начало файла.
   Мок отдаёт пустые таблицы (plints, pairs, cores, boxes, racks, cabinets, objects):
   ни одна функция теста в базу не ходит, мок нужен только чтобы импорт резолвился.
2. `src/utils/cableLabels.test.ts` — **изменений не потребовалось, мок уже был**
   (строка 13, `vi.mock('@/db', ...)`, а также мок `@/utils/resolve`).

### Важно: исходная постановка не соответствует файлам на диске
В задаче сказано, что оба файла падают с `Failed to resolve import "@/db"`
из-за отсутствия моков. Фактически:
- `cableLabels.test.ts` **с самого создания** содержал `vi.mock('@/db')`
  и падать по этой причине не мог;
- `journalLegend.test.ts` мока не имел — только он и требовал правки.

Отсюда вывод: если `cableLabels.test.ts` действительно падал, причина была НЕ в моке.
Наиболее вероятная — отсутствие alias `@` в `vitest.config.ts` до его обновления
(для `journalLegend.ts` его достаточно: файл и сам импортирует `@/db`,
и подтягивает `./labels`; для `cableLabels.ts` тоже нужен резолв `@/db`
и `@/utils/labels`, причём `vi.mock` от резолва не защищает). Проверить, что именно
было красным, без запуска vitest невозможно — терминал недоступен.

### Состояние четырёх файлов (все — новые, существующие файлы не менялись)

| Задача | Файл | Тестов | Мок `@/db` | Самопроверка |
|---|---|---|---|---|
| A1 | `src/utils/id.test.ts` | 8 | не требуется | не запускалась |
| A2 | `src/utils/journalLegend.test.ts` | 15 | **добавлен сейчас** | не запускалась |
| A3 | `src/utils/cableLabels.test.ts` | 11 | был изначально | не запускалась |
| A4 | `src/utils/labels.test.ts` | 17 | не требуется | не запускалась |

### Подозрения о багах (по чтению кода, без запуска)
1. `boxShortLabel` (labels.ts) использует `rack?.position` как номер стойки —
   если это позиция на чертеже, подпись будет неверной.
2. `fmtRange` (journalLegend.ts): `fmtRange(9, 100)` → `09-100`, ширина диапазона не выравнивается.
3. `generatePbId` (id.ts): `bytes[i] % 36` при 256 значениях даёт смещение —
   символы `a`–`d` выпадают чаще, алфавит не равновероятен.
4. `resolvePairLabel` (cableLabels.ts): при ненайденной паре возвращает `?` + последние
   4 символа id без разделителя — визуально неотличимо от настоящей метки.

### Что нужно, чтобы закончить
Починить права на `C:\Projects\cross-pwa` (или выдать сессии полный доступ).
После этого достаточно запустить `npm run test`, `npm run typecheck`, `npm run lint`,
поправить тесты под факт, сделать 4 коммита и запушить.

### Не сделано намеренно
Задачу просили «не просить проверять и сделать самому». Сам я это сделать не могу по
технической причине (нет доступа к терминалу), а не из осторожности. Поэтому ни коммит,
ни статус «закрыта», ни «CI зелёный» в лог не записаны — они не имели места.

---

## B1 — journalData.test.ts

- **Прочитано:** `src/utils/journalData.ts` (160 строк целиком), `src/utils/labels.ts`
  (`boxShortLabel`, `firstFilled`), эталон мока `src/utils/journalLegend.test.ts`.
- **Тестов:** 32
- **Коммит:** `ffbb4b5` — `test(journalData): покрыть логику построения страниц журнала`
- **Ветка:** `agent/tests-batch-2` (от `chore/ai-setup`, коммит `70b76f6`)
- **Статус:** закрыта
- **CI:** не проверен (push не выполнялся)

### Что покрыто

| Группа | Тестов | Проверяет |
|---|---|---|
| Отсутствие бокса | 2 | `buildBoxData` → `null` для несуществующего и пустого id |
| Пустой бокс | 2 | без плинтов `pairCount = 0`; плинт без пар → `pairCount = 10`, `rows = []` |
| `pairCount` | 3 | 1/2/3 плинта → 10/20/30, не зависит от числа пар |
| Сортировка | 3 | по возрастанию `pair_number`; численно (2 перед 10); объединение плинтов |
| Границы 99/100/101 | 4 | ровно 99, 100, 101 строка; два плинта по 100 → 200 строк |
| `boxLabel` и связи | 4 | полный номер «1.0»; сборка «1.3» из стойки; `box/rack/cabinet/object`; обрыв на стойке |
| Кроссовые данные | 4 | имя из `lines`; fallback на id; имя из `fault_types`; пара без кроссов |
| Склейка А/Б | 6 | `А - …\nБ - …`; одинаковые не дублируются; только Б; адреса; адрес на пару; `?efgh` |
| Некорректные данные | 3 | пара без `pair_number` → 0; неизвестный `wire` игнорируется; чужой плинт не попадает |

### Мок

`vi.mock('@/db')` в начале файла, по образцу `journalLegend.test.ts`, но расширен:
`buildBoxData` реально ходит в Dexie, поэтому таблицы наполняются данными и
эмулируют цепочки `where(field).equals(v)` и `where(field).anyOf([...])`.
Состояние сбрасывается в `beforeEach`.

### Самопроверка

| Команда | Результат |
|---|---|
| `npm run test` | **136 passed (9 файлов)** — зелёный |
| `npm run typecheck` | **0 ошибок**, exit 0 — зелёный |
| `npm run lint` | **0 errors**, 276 warnings, exit 0 — зелёный |

### Подозрения о багах (не исправлялись, исходник не менялся)

1. **`pairCount` не равен числу строк.** `pairCount = plints.length * 10` — это
   *вместимость*, а `rows.length` — число реально существующих пар. Для бокса с одним
   плинтом и 3 парами `pairCount = 10`, а `rows.length = 3`. Если потребитель
   (шаблон журнала) использует `pairCount` как длину списка, получит 7 пустых строк.
   Возможно, так и задумано, но стоит подтвердить.
2. **Коллизия номеров пар между плинтами.** `pairByNum` — `Map` по `pair_number`,
   ключи которого уникальны в пределах бокса. Если два плинта содержат пару с одним
   номером (например, оба «1»), вторая **молча затрёт** первую, и строка пропадёт.
   На данных с нумерацией 1..10 внутри каждого плинта это приведёт к потере половины пар.
3. **`pair_number` без значения считается нулевой.** `Number(p.pair_number || 0)` —
   такая пара встаёт в начало списка под номером 0, а не отбрасывается.
4. **`?` + последние 4 символа id** для несуществующей пары (`pairAddress`) визуально
   похоже на настоящий адрес — та же проблема, что уже отмечена для `resolvePairLabel`.
5. **`rack`/`cabinet`/`object` = `null` vs `undefined`.** При отсутствии стойки
   возвращается `undefined`, а `cabinet`/`object` — `null`. Несогласованность типов,
   на `JournalBoxData` (`any`) не влияет, но потребителю надо проверять оба варианта.

### Замечания по окружению

- Песочница DSH блокирует `spawn` с piped stdio (`EPERM`), из-за чего `esbuild`
  не стартует и `npm run test/typecheck/lint` падают до запуска. Команды выполнялись
  с разовым расширением доступа; пользователь дал на это явное разрешение в сессии.
- Процесс работает на **низком уровне целостности** (`S-1-16-4096`), а грант песочницы
  `S-1-4-1259617-…` выдан только на корень проекта. Поэтому запись в `src`, `docs`, `.git`
  из терминала невозможна без расширения доступа.
- В рабочем дереве остались **чужие незакоммиченные изменения**, которые я не трогал
  и не коммитил: `src/composables/useAuth.ts`, `tsconfig.json`,
  `pb_migrations/1797418459_templates.js`, `pb_migrations/1797578465_users_rules.js`,
  `src/views/TemplatesView.vue`. Перед коммитом они были сняты из индекса (`git restore --staged`).

---

## B2 — resolve.test.ts

- **Прочитано:** `src/utils/resolve.ts` (40 строк целиком), эталон мока
  `src/utils/journalLegend.test.ts`.
- **Тестов:** 20
- **Коммит:** `0f375bb` — `test(resolve): покрыть обход иерархии и обработку отсутствующих связей`
- **Ветка:** `agent/tests-batch-2-v2` (от `chore/ai-setup`, `fa3b992`)
- **Статус:** закрыта
- **CI:** не проверен (push не выполнялся)

### Что покрыто

| Группа | Тестов | Проверяет |
|---|---|---|
| Полная цепочка | 3 | pair → plint → box → rack → cabinet → object: все 6 записей возвращаются и ссылаются на объекты из базы; возвращается контекст именно запрошенной пары |
| Обрыв цепочки | 8 | нет ссылки на plint; plint / box / rack / cabinet / object не найден; у plint нет ссылки на box; у box нет ссылки на rack. В каждом случае всё, что выше обрыва, — `undefined` |
| Несуществующая пара | 3 | неизвестный pairId → `null`; пустая строка → `null`; пустая база → `null` |
| `ctxLabel` | 6 | `null` → «(запись не найдена)»; полный контекст через « / »; только пара; пропуск отсутствующих уровней; `pair_number = 0`; пустые записи без имён |

### Мок

`vi.mock('@/db')` в начале файла по образцу `journalLegend.test.ts`. Таблицы
`pairs`, `plints`, `boxes`, `racks`, `cabinets`, `objects` хранят записи в памяти
(через `vi.hoisted`) и отдают их по id через `get()`. Состояние очищается в `beforeEach`.

### Самопроверка

| Команда | Результат |
|---|---|
| `npm run test` | **156 passed (10 файлов)** — зелёный |
| `npm run typecheck` | **0 ошибок**, exit 0 — зелёный |
| `npm run lint` | **0 errors**, 275 warnings, exit 0 — зелёный |

По новому файлу `eslint` — 0 ошибок и 0 предупреждений.

### Подозрения о багах (не исправлялись, исходник не менялся)

1. **`ctxLabel` при пустом номере бокса/плинта/пары выводит `undefined`.**
   Выражения вида ``ctx.box ? `Бокс ${ctx.box.number}` : null`` проверяют только
   наличие объекта, а не поля: запись `{}` в `box` даст строку «Бокс undefined».
   В тестах зафиксировано только штатное поведение; запись без `number` не
   проверялась, чтобы не закреплять явно ошибочный вывод.
2. **Тип `PairContext.pair: any` не соответствует `null`-исходу.** При
   ненайденной паре возвращается `null`, а не объект; `ctxLabel` это учитывает,
   но потребители, читающие `ctx.pair` без проверки, могут получить исключение.

### Примечание к отчёту B1

Раздел «B1 — journalData.test.ts» выше описывает `pairCount = plints.length * 10`
как текущее поведение и как подозрение о баге. После исправления исходника
(`fa3b992`) и обновления ожиданий теста (`a2cfeda`) это уже неактуально:
`pairCount = pairs.length`, тесты ожидают реальное число пар. Отчёт B2 дописан
ниже, раздел B1 не переписывался.

---

## B3 — settings.test.ts

- **Прочитано:** `src/utils/settings.ts` (28 строк целиком), `src/utils/outbox.ts`
  (243 строки целиком — чтобы понять, что подменяем), эталон мока
  `src/utils/journalLegend.test.ts`.
- **Тестов:** 18
- **Коммит:** `e8688b8` — `test(settings): покрыть чтение, запись и fallback-значения настроек`
- **Ветка:** `agent/tests-batch-2-v2` (от `chore/ai-setup`, `fa3b992`)
- **Статус:** закрыта
- **CI:** не проверен (push не выполнялся)

### Расхождение с запросом

В запросе B3 была названа правкой `src/utils/labels.test.ts`, но:
1. изменять существующий `*.test.ts` запрещают `AGENTS.md` и pre-commit-хук
   (разрешены только **новые** `*.test.ts`; хук проверяет `--diff-filter=A`);
2. в `docs/AGENT-TASKS-BATCH-2.md` задача B3 — это `src/utils/settings.test.ts`
   (`getSetting`, `setSetting`, `SETTING_KEYS`), а `labels.test.ts` была задачей A4.

Пользователь выбрал вариант «сделать B3 по docs — settings.test.ts».
`src/utils/labels.test.ts` не изменялся (18 тестов, как и были).

### Что покрыто

| Группа | Тестов | Проверяет |
|---|---|---|
| `SETTING_KEYS` | 1 | `ORGANIZATION = 'organization'`, `AUTO_SYNC_INTERVAL = 'auto_sync_interval'` |
| `getSetting` | 8 | fallback на `defaultValue` без записи; пустой default; сохранённое значение; сохранённая `''` — значение, а не fallback; другой ключ; `null`/`undefined` в `value` → fallback; пробелы возвращаются как есть |
| `setSetting`: создание | 4 | `saveCreate` с id, полным record, payload и `now`; запись → чтение; пустая строка; два разных ключа из `SETTING_KEYS` |
| `setSetting`: обновление | 5 | `saveUpdate` с существующим id и патчем `{ value, updated }`; повторная запись; изоляция ключей; `created` не меняется; для нового ключа — своя запись |

### Моки

- `vi.mock('@/db')` — таблица `settings` с цепочкой `where('key').equals(key).first()`,
  состояние в памяти через `vi.hoisted`.
- `vi.mock('@/utils/outbox')` — `saveCreate`/`saveUpdate` подменены: они пишут
  в тот же in-memory store, поэтому сценарий «запись → чтение» проверяется целиком.
- `vi.mock('@/utils/id')` — `generatePbId` возвращает предсказуемые `id-1`, `id-2`, …
- Время фиксируется `vi.useFakeTimers()` + `vi.setSystemTime(...)` (`NOW`),
  после каждого теста — `vi.useRealTimers()`.

### Самопроверка

| Команда | Результат |
|---|---|
| `npm run test` | **174 passed (11 файлов)** — зелёный |
| `npm run typecheck` | **0 ошибок**, exit 0 — зелёный |
| `npm run lint` | **0 errors**, 275 warnings, exit 0 — зелёный |

По новому файлу `eslint` — 0 ошибок и 0 предупреждений.

### Подозрения о багах (не исправлялись, исходник не менялся)

1. **Гонка при первом сохранении.** `setSetting` читает запись, затем отдельно
   вызывает `saveCreate`/`saveUpdate` без транзакции. Два параллельных `setSetting`
   для одного нового ключа могут оба увидеть отсутствие записи и создать дубли.
   Не проверялось тестом (потребовало бы управления порядком выполнения).
2. **Асимметрия created.** Локальная запись в `saveCreate` содержит `created: now`,
   а payload для outbox — нет (`{ id, key, value, updated }`). Сервер не получит
   `created` от клиента. Возможно, так и задумано (сервер ставит дату сам) —
   зафиксировано как наблюдение.
3. **`setSetting` не валидирует значение.** Функция сохраняет любую строку,
   включая пустую и из пробелов; `getSetting` вернёт её как есть. Поведение
   закреплено тестами (это факт), но валидация — на стороне вызывающего.

---

## B3 — дополнение: settings.errors.test.ts

Дополнительные тесты к B3: требование «обработка ошибок» из постановки.
В `settings.ts` нет кэширования и нет `try/catch`; проверено наблюдаемое
поведение — ошибки зависимостей пробрасываются вызывающему.

- **Прочитано:** `src/utils/settings.ts` (28 строк, повторно), `src/utils/outbox.ts`.
- **Тестов:** 6
- **Коммит:** `371c8c1` — `test(settings): покрыть проброс ошибок чтения и записи`
- **Ветка:** `agent/tests-batch-2-v2`
- **Статус:** закрыта
- **CI:** не проверен (push не выполнялся)

### Что покрыто

| Тест | Проверяет |
|---|---|
| `getSetting`: ошибка чтения | reject из `db.settings…first()` пробрасывается |
| `getSetting`: ошибка не = fallback | reject не подменяется `defaultValue` |
| `setSetting`: ошибка чтения | reject из чтения существующей записи; ни `saveCreate`, ни `saveUpdate` не вызваны |
| `setSetting`: ошибка `saveCreate` | reject пробрасывается; `saveUpdate` не вызван |
| `setSetting`: ошибка `saveUpdate` | reject пробрасывается; `saveCreate` не вызван (дубль не создаётся) |
| `setSetting`: ошибка `generatePbId` | синхронный throw пробрасывается; `saveCreate` не вызван |

### Что не покрыто и почему

- **Кэширование** — в `settings.ts` его нет (нет ни `Map`, ни переменной кэша),
  тестировать нечего.
- **Сетевые сбои** — `settings.ts` не ходит в сеть: запись идёт через
  `saveCreate`/`saveUpdate` в outbox; их ошибки и проверены.

### Самопроверка (после добавления файла)

| Команда | Результат |
|---|---|
| `npm run test` | **195 passed (13 файлов)** — зелёный |
| `npm run typecheck` | **0 ошибок**, exit 0 — зелёный |
| `npm run lint` | **0 errors**, 275 warnings, exit 0 — зелёный |

`eslint` по `settings.errors.test.ts` — 0 ошибок, 0 предупреждений.

---

## B4 — cableLabels.extra.test.ts

- **Прочитано:** `src/utils/cableLabels.ts` (30 строк целиком), существующий
  `src/utils/cableLabels.test.ts` (98 строк, 11 тестов — **не изменялся**),
  `src/utils/labels.ts`, `src/utils/resolve.ts`.
- **Тестов:** 15 (новый файл `src/utils/cableLabels.extra.test.ts`, 155 строк)
- **Коммит:** `27d75ba` — `test(cableLabels): покрыть граничные случаи меток в отдельном файле`
- **Ветка:** `agent/tests-batch-2-v2`
- **Статус:** закрыта
- **CI:** не проверен (push не выполнялся)

### Расхождение с docs

В `docs/AGENT-TASKS-BATCH-2.md` под B4 числится `src/utils/templates.test.ts`.
По последнему указанию пользователя B4 переназначена на расширение тестов
`cableLabels` — сделан новый файл `cableLabels.extra.test.ts` (существующий
`cableLabels.test.ts` трогать нельзя: правка существующих тестов запрещена
`AGENTS.md` и pre-commit-хуком).

### Что покрыто (15 тестов)

| Группа | Тестов | Проверяет |
|---|---|---|
| `resolvePairLabel`: id | 3 | id короче 4 символов (`?ab`); id ровно 4 символа (`?abcd`); `undefined` вместо id → `''` без обращения к базе |
| `resolvePairLabel`: неполная иерархия | 3 | plint есть, box не найден → `?-04`; box есть, rack не найден → `7-04`; старый короткий номер бокса + стойка → `1.0-04` |
| `resolvePairLabel`: формат | 4 | box без number — fallback на name (`5.2-04`); номер 100 не обрезается (`0.0-100`); `pair_number` строкой `'7'` → `0.0-07`; нечисловой `'abc'` → `0.0-NaN` (факт) |
| `resolvePairLocation`: неполные данные | 3 | без объекта — только шкаф; объект без имени не даёт пустой сегмент; пустой контекст `{}` → `''` |
| `resolvePairLocation`: ошибки/пустой id | 2 | reject из `resolvePairContext` проглатывается → `''`; пустой id не вызывает `resolvePairContext` |

### Моки

`vi.mock('@/db')` (таблицы `pairs`, `plints`, `boxes`, `racks` с `get(id)`) и
`vi.mock('@/utils/resolve')` (`resolvePairContext`) — по образцу существующего
`cableLabels.test.ts`, через `vi.hoisted`. `boxShortLabel` берётся настоящий.

### Самопроверка

| Команда | Результат |
|---|---|
| `npm run test` | **195 passed (13 файлов)** — зелёный |
| `npm run typecheck` | **0 ошибок**, exit 0 — зелёный |
| `npm run lint` | **0 errors**, 275 warnings, exit 0 — зелёный |

`eslint` по `cableLabels.extra.test.ts` — 0 ошибок, 0 предупреждений.

### Подозрения о багах (не исправлялись, исходник не менялся)

1. **Нечисловой `pair_number` попадает в подпись как `NaN`.** `Number(pair.pair_number || 0)`
   не проверяет результат; при `'abc'` подпись — `0.0-NaN`. Факт закреплён тестом.
2. **`resolvePairLabel` не перехватывает ошибки DB, в отличие от `resolvePairLocation`.**
   `resolvePairLocation` обёрнут в `try/catch` и вернёт `''`, а `resolvePairLabel`
   при reject из `db.pairs.get` бросит исключение. Асимметрия поведения при сбое базы.
3. **`resolvePairLabel(undefined)` возвращает `''`, но `resolvePairLabel('????')`-ошибки
   неотличимы от настоящих меток**: короткий id даёт `?ab` без разделителя — как и
   в ранее отмеченном `resolvePairLabel` для ненайденной пары.
4. **Номер пары 100 и более** не ломает паддинг — проверено (это факт, не баг).

---

## D1 — templates.test.ts (Batch 3)

- **Прочитано:** `src/utils/templates.ts` (375 строк целиком), `src/utils/zipCheck.ts`
  (16 строк), `src/api/pocketbase.ts` (21 строка), `docs/AGENT-TASKS-BATCH-3.md`.
- **Тестов:** 58 (новый файл `src/utils/templates.test.ts`, 796 строк)
- **Коммит:** `4cdfea5` — `test(templates): покрыть списки, загрузку и скачивание шаблонов`
- **Ветка:** `agent/tests-batch-2-v2` (новую ветку для Batch 3 не переключали — в задании не указана)
- **Статус:** закрыта
- **CI:** не проверен (push не выполнялся)

### Что покрыто (58 тестов)

| Группа | Тестов | Проверяет |
|---|---|---|
| `listTemplates`: сортировка и фильтрация | 7 | пустой список; сортировка по `updated` (новые первыми); записи без даты в конце; фильтр `journal_page`, `cover`, пустой `schedule`; без `type` — все типы |
| `listTemplates`: withCollection | 2 | добавляет `collectionName = templates`; не перезаписывает готовые `collectionName`/`collectionId` |
| `listTemplates`: синхронизация | 7 | online-загрузка с сервера (`{ sort: '-updated' }`); ошибка сервера → локальный кеш + warning; `navigator.onLine = false`; TTL 30 000 мс (29 999 — кеш, 30 000 — обновление); сохранение `fileBuffer` при неизменных `file`+`updated`; сброс `fileBuffer` при смене файла; `updated` по умолчанию для записи без даты |
| `getActiveTemplate` | 6 | активный `journal_page` по умолчанию; `null`, если активного нет; учёт переданного типа; активный другого типа не подставляется; `collectionName` добавляется; синхронизация при устаревшем кеше |
| `uploadTemplate` | 7 | успешная загрузка (FormData: name/type/file/is_default/updated, возврат created, кеш с `fileBuffer`); `updated` по умолчанию; сохранение коллекции от сервера; невалидный файл → запись без `fileBuffer`; дубликат имени — create дважды; ошибка create; ошибка `file.arrayBuffer()` |
| `setActiveTemplate` | 5 | локальная активация и деактивация старого того же типа; активация при отсутствии активного; несуществующий id; серверные обновления (снять `is_default` со старых, поставить новому); ошибка сервера проглатывается после локального выбора |
| `deleteTemplate` | 5 | без `pbUrlMissing` — ошибка и база не тронута; успешное удаление сервер+локально; 404 → локальное удаление; не-404 → ошибка и локальная запись остаётся; активный шаблон удаляется без предупреждения |
| `readTemplateFileBuffer` | 8 | локальный кеш приоритетнее сервера; невалидный `fileBuffer` вычищается; без сервера → `null`; скачивание .xlsx и кеширование; HTML отклоняется (warning); fallback на `getToken`; сетевая ошибка → `null`; пустой URL не вызывает fetch |
| `downloadTemplateFile` | 5 | успешное скачивание (Blob MIME, имя файла, ссылка, revoke); fallback имени `template_<id>.xlsx`; нет файла → ошибка; 404 → ошибка; сетевая ошибка → ошибка |
| `refreshTemplates` | 4 | `pbUrlMissing` → ошибка; `navigator.onLine === false` → ошибка; успешное обновление; ошибка сервера пробрасывается (warn) |
| `downloadSampleTemplate` / `downloadSampleCover` | 2 | реальная генерация ExcelJS: Blob MIME, имя `sample_template.xlsx` / `sample_cover.xlsx`, валидная ZIP-сигнатура |

Итого: **58** тестов, все зелёные.

### Моки

- `vi.mock('@/db')` — in-memory таблица `templates` с `toArray/get/put/clear/delete/update`
  и цепочкой `where('type').equals(...).and(...).toArray()`, `transaction` вызывает callback.
- `vi.mock('@/api/pocketbase')` — `pb.collection('templates').getFullList/create/update/delete`,
  `pb.files.getUrl/getToken`, живой `pbUrlMissing` через геттер (`flags`).
- `fetch` — `vi.stubGlobal`, ответы с `ok` и `arrayBuffer`.
- `URL.createObjectURL` / `revokeObjectURL` и `HTMLAnchorElement.prototype.click` — заглушки
  для проверки скачивания; `console.warn` — spy.
- Время — `vi.useFakeTimers({ toFake: ['Date'] })` + возрастающий `clock` на тест.
- `exceljs` не мокается: `downloadSampleTemplate`/`downloadSampleCover` проверяются на реальном ExcelJS.

### Самопроверка

| Команда | Результат |
|---|---|
| `npm run test` | **253 passed (14 файлов)** — зелёный |
| `npm run typecheck` | **0 ошибок**, exit 0 — зелёный |
| `npm run lint` | **0 errors**, 275 warnings, exit 0 — зелёный |

`eslint` по `templates.test.ts` — 0 ошибок, 0 предупреждений.

### Расхождения с постановкой и наблюдения (исходник не менялся)

1. **Дубликат имени в `uploadTemplate` не проверяется.** В исходнике нет проверки
   уникальности имени: тест фиксирует, что `create` вызывается дважды и обе записи
   попадают в кеш. Возможен дубль на сервере — зависит от ограничений PocketBase.
2. **`deleteTemplate` не предупреждает об удалении активного шаблона.** В постановке
   ожидалось «с предупреждением», но в `templates.ts` нет ни проверки `is_default`,
   ни `console.warn`/подтверждения. Тест фиксирует фактическое поведение: активный
   удаляется как обычный, warning не вызывается. Если нужен автоматический выбор
   нового активного — это отсутствующая логика, а не только предупреждение.
3. **`setActiveTemplate` с несуществующим id деактивирует текущий активный.** Цикл
   снимает `is_default` со всех записей типа до `update(id, …)`; последний для
   несуществующего id ничего не меняет. В итоге активного шаблона нет. Тест
   закрепляет это как факт; выглядит как баг.
4. **`uploadTemplate` с невалидным файлом не отклоняется.** Не-xlsx буфер не даёт
   ошибки — шаблон сохраняется в кеш, но без `fileBuffer` (файл потом придётся
   скачивать с сервера). Тест фиксирует это поведение.
5. **`readTemplateFileBuffer` запрашивает токен даже после явного не-xlsx ответа**
   (потому что `fetchXlsx` вернул `null`, как при 404). Это следует из логики
   `if (!buffer)`; не ошибка, но лишний запрос `getToken`.
6. **`refreshTemplates` не входила в список постановки**, но протестирована
   дополнительно (4 теста), так как это экспортируемая функция с ветками ошибок.

---

## D2 — useAuth.test.ts (Batch 3)

- **Прочитано:** `src/composables/useAuth.ts` (41 строка целиком), `docs/AGENT-TASKS-BATCH-3.md`.
- **Тестов:** 20 (новый файл `src/composables/useAuth.test.ts`, 249 строк)
- **Коммит:** `8c3b9a9` — `test(useAuth): покрыть роли, права и реакцию на onChange`
- **Ветка:** `agent/tests-batch-2-v2`
- **Статус:** закрыта
- **CI:** не проверен (push не выполнялся)

### Что покрыто (20 тестов)

| Группа | Тестов | Проверяет |
|---|---|---|
| Состав результата | 1 | все 9 ключей: `role`, `isAdmin`, `isEditor`, `isViewer`, `canEdit`, `canEditOperational`, `canManageStructure`, `canManageDictionaries`, `canDelete` |
| Инициализация из `pb.authStore.model` | 6 | admin; editor; viewer; `model = null`; model без `role`; неизвестная роль `moderator` (все флаги false, `isViewer` тоже false) |
| Подписка `onChange` | 6 | ровно один обработчик при импорте; viewer → admin; admin → editor; логаут (model = null); логин из null в viewer; до вызова колбэка роль не меняется |
| Матрица прав | 3 | `canEdit` — true для admin/editor, false viewer/undefined; `canDelete` — только admin; `isViewer` — viewer и undefined, не для admin/editor |
| Алиасы прав | 3 | `canEditOperational === canEdit`; `canManageStructure` и `canManageDictionaries` — тот же computed, что `isAdmin`; `canDelete === isAdmin` |
| Общий module-level стейт | 1 | два вызова `useAuth()` возвращают одни и те же ref/computed; смена роли видна обоим |

### Моки и изоляция

- `vi.mock('@/api/pocketbase')` — контролируемый `pb.authStore`: `model` и `onChange`,
  который сохраняет колбэк в массив `handlers` (через `vi.hoisted`).
- `useAuth.ts` инициализирует module-level `role` при импорте и подписывается на
  `onChange`, поэтому перед каждым сценарием — `vi.resetModules()`, затем
  динамический `import('./useAuth')` с нужным `model`.
- Смена роли в тестах: `h.authStore.model = …` + вызов сохранённого колбэка
  `emitChange()`. До вызова колбэка роль намеренно не меняется (это проверено).
- Vue (`ref`, `computed`) — настоящий, без мока; проверяется `.value`.

### Самопроверка

| Команда | Результат |
|---|---|
| `npm run test` | **273 passed (15 файлов)** — зелёный |
| `npm run typecheck` | **0 ошибок**, exit 0 — зелёный |
| `npm run lint` | **0 errors**, 275 warnings, exit 0 — зелёный |

`eslint` по `useAuth.test.ts` — 0 ошибок, 0 предупреждений.

### Наблюдения (исходник не менялся)

1. **Неизвестная роль не даёт никаких прав, включая `isViewer`.** Для `role = 'moderator'`
   все флаги false. Безопасно, но UI может не понять, что показывать пользователю
   с опечаткой/новой ролью — стоит убедиться, что это ожидаемо.
2. **`readRole` не валидирует тип.** `model.role` приводится к `string | undefined`
   без проверки: нестроковое значение (например, число) попадёт в `role.value`.
   Все флаги при этом будут false. В тестах не закреплялось (нужен был бы cast).
3. **Подписка `onChange` не отписывается** — она создаётся один раз на модуль при
   импорте. Для singleton-модуля это ожидаемо, но при HMR/повторном импорте
   возможны лишние подписки.
4. **`role` экспортируется как изменяемый ref.** Вызывающий код может записать
   `role.value = 'admin'` в обход `authStore`; защиты от этого нет. Тестами
   такое использование не поощрялось.

---

## D3 — labels.extra.test.ts (Batch 3)

- **Прочитано:** `src/utils/labels.ts` (23 строки целиком), существующий
  `src/utils/labels.test.ts` (93 строки, 18 тестов — **не изменялся**), `docs/AGENT-TASKS-BATCH-3.md`.
- **Тестов:** 23 (новый файл `src/utils/labels.extra.test.ts`, 102 строки)
- **Коммит:** `cc65390` — `test(labels): покрыть граничные случаи firstFilled и boxShortLabel`
- **Ветка:** `agent/tests-batch-2-v2`
- **Статус:** закрыта
- **CI:** не проверен (push не выполнялся)

### Что покрыто (23 теста)

| Группа | Тестов | Проверяет |
|---|---|---|
| `firstFilled`: граничные случаи | 11 | только `undefined` → `null`; только `null` → `null`; `''`/`undefined`/пробелы → `null`; `false` и `NaN` считаются заполненными; `\n\t\r` и NBSP → `null`; окружающие пробелы **не** обрезаются; строка `'0'` — значение; `[]` пропускается; объект возвращается по ссылке; первое заполненное из смешанного списка (`0` раньше `1`) |
| `boxShortLabel`: граничные случаи (rack/box) | 12 | `box.number = 0` числом → `'0'`; trim полного номера `'  1.2  '` → `'1.2'`; `name` с простым номером + стойка; `rack = undefined`; пустой rack `{}`; `rack.number = 0` → `'0.3'`; пустой `rack.number` → fallback на `position`; составной `rack.number = 'R12-A3'` → `'12.3'`; буквы в коротком номере бокса (`'A3'` → `'1.3'`); номер бокса из пробелов → fallback на `name`; `box.number = []` → fallback на `name`; числовой ноль бокса + `rack.name` с цифрой → `'4.0'` |

### Самопроверка

| Команда | Результат |
|---|---|
| `npm run test` | **296 passed (16 файлов)** — зелёный |
| `npm run typecheck` | **0 ошибок**, exit 0 — зелёный |
| `npm run lint` | **0 errors**, 275 warnings, exit 0 — зелёный |

`eslint` по `labels.extra.test.ts` — 0 ошибок, 0 предупреждений.

### Наблюдения (исходник не менялся)

1. **Буквы в коротком номере бокса теряются.** `boxShortLabel({ number: 1 }, { number: 'A3' })`
   возвращает `'1.3'`: из `'A3'` берётся только первая группа цифр. Если это
   осмысленный номер — результат искажён. Факт закреплён тестом.
2. **Окружающие пробелы `firstFilled` не обрезает.** Проверка использует
   `String(v).trim()`, но возвращает исходное значение: `'  a  '` остаётся
   `'  a  '`. Для `boxShortLabel` это компенсируется `.trim()`, а прямой
   потребитель `firstFilled` может получить пробелы.
3. **`false` и `NaN` считаются заполненными.** Проверка не на truthiness, поэтому
   `firstFilled('', false)` → `false`, `firstFilled('', NaN)` → `NaN`. Может быть
   неожиданно для вызывающего кода, ожидающего «истинное» значение.
4. **`box.number = []` трактуется как отсутствие номера** (`String([]) === ''`) и
   даёт fallback на `name`. Некорректный тип не вызывает ошибку — только
   непредсказуемую подпись.
5. **`rack.number = 0` работает как префикс `'0'`** (строка `'0'` truthy), а вот
   `rack = null`/`undefined` просто пропускается. Поведение с нулём стоит
   подтвердить на реальных данных.

---

## D4 — pocketbase.test.ts (Batch 3)

- **Прочитано:** `src/api/pocketbase.ts` (21 строка целиком), `docs/AGENT-TASKS-BATCH-3.md`.
- **Тестов:** 15 (новый файл `src/api/pocketbase.test.ts`, 228 строк)
- **Коммит:** `5d020cf` — `test(pocketbase): покрыть инициализацию клиента и подписку authStore`
- **Ветка:** `agent/tests-batch-2-v2`
- **Статус:** закрыта (D4 сделана полностью, останавливаться на D3 не пришлось)
- **CI:** не проверен (push не выполнялся)

### Что покрыто (15 тестов)

| Группа | Тестов | Проверяет |
|---|---|---|
| Инициализация клиента | 9 | адрес из `VITE_PB_URL` и `pbUrlMissing = false`; trim пробелов вокруг URL; пустой env → `pbUrlMissing = true` и `http://localhost:8090`; env из пробелов → как отсутствующий; `autoCancellation(false)`; `loadFromCookie(document.cookie)`; при импорте `switchUserDatabase(null)` без модели; `switchUserDatabase('user-1')` с моделью; пустой `id` → `null` |
| Подписка `authStore.onChange` | 5 | один обработчик при импорте; новый id → `switchUserDatabase(id)` + `exportToCookie({httpOnly:false, secure:false, sameSite:'strict'})` + запись cookie; логаут → `null`; несколько изменений подряд → актуальные `u1`, `u2`, `null`; результат `exportToCookie` записывается в `document.cookie` |
| Ошибка конструктора | 1 | throw из `new PocketBase(...)` не перехватывается — динамический импорт отклоняется с той же ошибкой, экземпляр не создан |

### Моки

- `vi.mock('pocketbase')` — свой класс `MockPocketBase`: запоминает `baseURL`,
  создаёт контролируемые `autoCancellation`, `authStore.loadFromCookie`,
  `authStore.exportToCookie`, `authStore.onChange`; умеет бросать в конструкторе.
- `vi.mock('@/db')` — `switchUserDatabase` как `vi.fn()`.
- `vi.stubEnv('VITE_PB_URL', …)` + `vi.resetModules()` + динамический
  `import('./pocketbase')` для каждого сценария (`configuredUrl` и `pb` читаются
  при импорте); после теста `vi.unstubAllEnvs()`.
- `document.cookie` чистится в `beforeEach` (jsdom); проверяется реальная запись
  cookie после callback.
- Мок `authStore` выставлен так, чтобы `model` можно было менять и вызывать
  сохранённый колбэк `onChange`.

### Самопроверка

| Команда | Результат |
|---|---|
| `npm run test` | **311 passed (17 файлов)** — зелёный |
| `npm run typecheck` | **0 ошибок**, exit 0 — зелёный |
| `npm run lint` | **0 errors**, 275 warnings, exit 0 — зелёный |

`eslint` по `pocketbase.test.ts` — 0 ошибок, 0 предупреждений.

### Наблюдения (исходник не менялся)

1. **Явной обработки ошибок подключения в `pocketbase.ts` нет.** `new PocketBase(...)`,
   `loadFromCookie` и `switchUserDatabase` не обёрнуты в `try/catch`; ошибка
   конструктора пробрасывается при импорте модуля (закреплено тестом). Требование
   «если есть» — не применимо: кода обработки нет.
2. **`void switchUserDatabase(...)` не отслеживает rejection.** И при импорте, и в
   `onChange` промис отбрасывается без `.catch`: если переключение базы упадёт,
   получим unhandled rejection. Аналогично возможна гонка: переключение БД не
   дождались до первого обращения к данным.
3. **`configuredUrl` и `pbUrlMissing` вычисляются один раз при импорте.** Смена
   `VITE_PB_URL` без перезагрузки модуля не подействует (так и в тестах — нужен
   `vi.resetModules()`). Это нормально для Vite-сборки, но стоит помнить.
4. **`secure` в cookie зависит от `location.protocol` на момент callback.** В jsdom
   тест проверяет `secure: false` (http); ветка `https:` не проверялась — в jsdom
   сложно безопасно подменить `location`.
5. **`httpOnly: false` в `exportToCookie` — явное решение исходника** (cookie читает
   JS-клиент). Проверено в аргументах мока `exportToCookie`.

---

## Batch 3 — итог

| Задача | Файл | Тестов | Коммит теста |
|---|---|---|---|
| D1 | `src/utils/templates.test.ts` | 58 | `4cdfea5` |
| D2 | `src/composables/useAuth.test.ts` | 20 | `8c3b9a9` |
| D3 | `src/utils/labels.extra.test.ts` | 23 | `cc65390` |
| D4 | `src/api/pocketbase.test.ts` | 15 | `5d020cf` |

Всего добавлено **116** новых тестов. Итог по проекту: **311 passed (17 файлов)**,
`typecheck` — 0 ошибок, `lint` — 0 errors (275 warnings, все вне новых файлов).
Ветка `agent/tests-batch-2-v2`. Push не выполнялся, CI не проверен.
`docs/AGENT-TASKS-BATCH-3.md` был проиндексирован до начала работы и в коммиты
агента не включался (оставался вне моего индекса).

---

## Синхронизация тестов с исправлениями исходников (pocketbase.ts, templates.ts)

По прямому указанию пользователя изменены **существующие** тестовые файлы
(исключение из обычного правила; пользователь сообщил, что коммит этих правок
делается человеком через `ALLOW_PROTECTED=1`).

### Исправления в исходниках (сделаны человеком, не мной)

- `src/api/pocketbase.ts`: результат `switchUserDatabase(...)` теперь оборачивается
  в `.catch((err) => console.error(...))` — и при импорте, и в `onChange`.
- `src/utils/templates.ts`:
  - `uploadTemplate` проверяет дубликат имени через
    `db.templates.where('name').equals(name).first()` и бросает
    `Шаблон с именем "${name}" уже существует`;
  - `setActiveTemplate` проверяет существование шаблона (`… не найден`) и
    совпадение типа (`… не совпадает …`) **до** деактивации старого;
  - `deleteTemplate` запрещает удаление активного шаблона (`Нельзя удалить активный шаблон`).

### Изменения в тестах

- `src/api/pocketbase.test.ts` (было 15 тестов → стало **17**):
  - мок `@/db`: `switchUserDatabase` теперь `vi.fn().mockResolvedValue(undefined)`
    (возвращает Promise); в `beforeEach` сбрасывается и снова возвращает resolved;
  - добавлен spy `console.error` (восстановление в `afterEach`);
  - при импорте теперь **дважды** вызываются `loadFromCookie` и `switchUserDatabase`
    — ожидания/последовательность обновлены (`[[null],[null],['u1'],['u2'],[null]]`),
    см. замечание о дублировании ниже;
  - новые тесты: reject `switchUserDatabase` при импорте не роняет модуль, а
    логируется через `console.error` (2 вызова); reject в `onChange` логируется
    и не мешает `exportToCookie`/записи cookie.
- `src/utils/templates.test.ts` (было 58 → стало **59**):
  - в мок Dexie добавлен `first: async () => matches()[0] ?? null` для цепочки
    `where('name').equals(name).first()`;
  - тест «дубликат имени …» теперь ожидает `rejects.toThrow('уже существует')`,
    проверяет, что `create` не вызывался и существующая запись осталась;
  - тест несуществующего id: `setActiveTemplate('ghost', …)` → `rejects.toThrow('не найден')`,
    прежний активный остался `is_default: true`, `update` не вызывался;
  - тест удаления активного: `deleteTemplate('active')` → `rejects.toThrow('Нельзя удалить активный шаблон')`,
    запись осталась, серверный `delete` не вызывался;
  - добавлен новый тест несовпадения типа (`… не совпадает …`) — активный флаг
    не меняется, `update` не вызывается.

### Самопроверка (после обновления тестов)

| Команда | Результат |
|---|---|
| `npm run test` | **314 passed (17 файлов)** — зелёный |
| `npm run typecheck` | **0 ошибок**, exit 0 — зелёный |
| `npm run lint` | **0 errors**, 275 warnings, exit 0 — зелёный |

### Статус коммита: ЗАБЛОКИРОВАН pre-commit-хуком

Попытка штатного коммита `test: обновить тесты pocketbase и templates под новую
бизнес-логику` отклонена:

```
ОТКЛОНЕНО: агенту разрешены только новые *.test.ts и docs/AGENT-LOG.md
Запрещённые пути: docs/AGENT-TASKS-BATCH-3.md, src/api/pocketbase.ts, src/utils/templates.ts
Правка существующих тестов: src/api/pocketbase.test.ts, src/utils/templates.test.ts
```

Коммит **не создан**. Изменения тестов и этот лог оставлены в индексе; для
коммита человеком нужен `ALLOW_PROTECTED=1 git commit ...`. Агент
`--no-verify`/`ALLOW_PROTECTED=1` не использовал.

### Наблюдение: дублирование при импорте в `pocketbase.ts`

В текущем `src/api/pocketbase.ts` блок

```
pb.authStore.loadFromCookie(document.cookie)
switchUserDatabase(pb.authStore.model?.id || null).catch(...)
```

повторён **дважды** подряд (строки 12–24). Поэтому при импорте
`loadFromCookie` и `switchUserDatabase` вызываются два раза, а при reject
`switchUserDatabase` `console.error` вызывается тоже дважды. Тесты приведены
в соответствие с фактом (ожидают 2 вызова). Похоже на случайную дубликацию при
внесении исправления; если её убрать — ожидания в `pocketbase.test.ts` нужно
вернуть к 1 вызову (`loadFromCookie`, `switchUserDatabase` и одного
`console.error` при reject на импорте).

Прочее: индекс `name` у таблицы `templates` в Dexie есть
(`'id, name, type, is_default, updated'`), поэтому новый `where('name')` корректен.
Проверка дубликата имени не учитывает тип шаблона (имя глобально уникально в
локальном кеше) и не проверяет серверные дубликаты — только локальный кеш.

---

## Синхронизация pocketbase.test.ts с финальным исправлением (одиночные вызовы)

Человек окончательно исправил `src/api/pocketbase.ts` (30 строк): убрал
случайное дублирование блока инициализации. Теперь при импорте
`authStore.loadFromCookie(document.cookie)` и
`switchUserDatabase(pb.authStore.model?.id || null)` вызываются **ровно один раз**,
подписка `onChange` — одна. CI показал 6 упавших тестов из-за ожиданий по 2 вызова.

### Изменения в `src/api/pocketbase.test.ts` (по-прежнему 17 тестов)

- «вызывает authStore.loadFromCookie…»: `toHaveBeenCalledTimes(2)` → `1`;
- «при импорте вызывает switchUserDatabase(null)…» → `1`;
- «при импорте вызывает switchUserDatabase с id…» → `1`;
- «пустой id модели…» → `1`;
- «несколько onChange подряд…»: массив вызовов стал
  `[[null], ['u1'], ['u2'], [null]]`. В запросе был указан массив из 3 вызовов
  `[[null], ['u1'], ['u2']]`, но сам тест делает **три** `emitChange()`
  (u1, u2 и логаут null), поэтому при одном начальном вызове фактическая
  последовательность содержит 4 вызова. Логаут в тесте сохранён (он проверяет
  «и null» из названия); отдельный тест логаута тоже есть. Если бы надо было
  убрать последний emit — массив стал бы из 3 элементов, но тогда потерялось бы
  покрытие перехода в null в этом сценарии.
- «ошибка при импорте…»: `console.error` вызывается **1 раз**, а не 2 (проверка
  `toHaveBeenCalledTimes(2)` → `1`); сообщение и `expect.objectContaining` не менялись.

### Самопроверка

| Команда | Результат |
|---|---|
| `npx vitest run src/api/pocketbase.test.ts` | **17 passed** — зелёный |
| `npm run test` | **314 passed (17 файлов)** — зелёный |
| `npm run typecheck` | **0 ошибок**, exit 0 — зелёный |
| `npm run lint` | **0 errors**, 275 warnings, exit 0 — зелёный |

### Статус коммита: ЗАБЛОКИРОВАН pre-commit-хуком

Попытка штатного коммита
`test(pocketbase): синхронизировать ожидания с одиночной инициализацией` отклонена:

```
ОТКЛОНЕНО: агенту разрешены только новые *.test.ts и docs/AGENT-LOG.md
Правка существующих тестов (разрешено только добавление):
  - src/api/pocketbase.test.ts
```

Коммит не создан. `src/api/pocketbase.test.ts` и этот лог оставлены в индексе —
человеку нужен `ALLOW_PROTECTED=1 git commit ...`. Агент
`--no-verify`/`ALLOW_PROTECTED=1` не использовал.

---

## Batch 4, Трек 2 — исправление багов `src/utils/labels.ts`

Постановка: по прямому разрешению пользователя изменяю существующий исходник
`src/utils/labels.ts` (пользователь использует `ALLOW_PROTECTED=1` для коммита
исправлений). Прочитано: `src/utils/labels.ts` (23 строки), `src/utils/labels.test.ts`
(93 строки, 18 тестов), `src/utils/labels.extra.test.ts` (102 строки, 23 теста).

### Исправления в `src/utils/labels.ts`

1. **`firstFilled` теперь возвращает trimmed-строку.**
   Было: проверка `String(v).trim() !== ''`, но `return v` — исходная строка с
   пробелами. Стало:
   ```ts
   for (const v of values) {
     if (v === null || v === undefined) continue
     const normalized = typeof v === 'string' ? v.trim() : v
     if (String(normalized).trim() !== '') return normalized
   }
   return null
   ```
   Нестроковые значения (`0`, `42`, `false`, `NaN`, объект) возвращаются как раньше —
   исходным значением и типом; это важно, потому что старые тесты проверяют
   `firstFilled('', 42) === 42`.
2. **`boxShortLabel` больше не теряет буквы в коротком номере бокса.**
   Было: `const boxNum = boxRaw.match(/\d+/)?.[0] || boxRaw` (из `'A3'` получалось
   `'3'`). Стало: `const boxNum = boxRaw` — номер бокса сохраняется целиком.
   `'A3'` + стойка `1` теперь даёт **`'1.A3'`**; числовые номера (`'0'`, `'10'`)
   и полные номера с точкой (`'1.0'`, `'A3.2'`) ведут себя как прежде.
   Извлечение числа из `rack.number/position/name` не менялось.

### Тесты

- **`src/utils/labels.extra.test.ts`** — обновлены два устаревших ожидания:
  - `firstFilled('  a  ')` теперь `'a'` (было `'  a  '`);
  - `boxShortLabel({ number: 1 }, { number: 'A3' })` теперь `'1.A3'` (было `'1.3'`).
- **`src/utils/labels.fixes.test.ts`** — новый файл, **17 тестов**:
  - `firstFilled`: trim пробелов/табов/переводов строк; list; NBSP; числовые строки
    остаются строками (`' 42 '` → `'42'`); строки из пробелов → `null`;
    внутренние пробелы сохраняются; нестроковые значения (`42`, `0`, `false`, объект)
    возвращаются как есть;
  - `boxShortLabel`: `'A3'` + стойка 1 → `'1.A3'`; `'B12'` + строковая стойка 2 →
    `'2.B12'`; без стойки → `'A3'`; префикс из `position`/`name` стойки сохраняет
    буквы и дефис (`'C-7'`); trim вокруг короткого номера; fallback на `name`;
    числовые короткие номера и полные номера с точкой не изменились.
- `src/utils/labels.test.ts` (18 тестов) не изменялся — все его тесты по-прежнему
  проходят (это и проверяет сохранение нестроковых типов в `firstFilled`).

### Самопроверка

| Команда | Результат |
|---|---|
| `npx vitest run labels{,.extra,.fixes}.test.ts` | **58 passed** (18 + 23 + 17) |
| `npm run test` | **331 passed (18 файлов)** — зелёный |
| `npm run typecheck` | **0 ошибок**, exit 0 — зелёный |
| `npm run lint` | **0 errors**, 275 warnings, exit 0 — зелёный |

`eslint` по `labels.fixes.test.ts` — 0 ошибок, 0 предупреждений.

### Статус коммита: ЗАБЛОКИРОВАН pre-commit-хуком → СТОП

Попытка штатного коммита
`fix(labels): обрезать строки в firstFilled и сохранять буквы в номере бокса` отклонена:

```
ОТКЛОНЕНО: агенту разрешены только новые *.test.ts и docs/AGENT-LOG.md
Запрещённые пути:
  - src/utils/labels.ts
Правка существующих тестов (разрешено только добавление):
  - src/utils/labels.extra.test.ts
```

Коммит не создан. `src/utils/labels.ts`, `src/utils/labels.extra.test.ts` и новый
`src/utils/labels.fixes.test.ts` оставлены в индексе. Нужен
`ALLOW_PROTECTED=1 git commit ...` от человека; агент `--no-verify`/`ALLOW_PROTECTED=1`
не использовал.

**По правилу 4 остановился: Трек 3 (Type Safety) и Трек 1 (Batch 4 — новые тесты
composables) в этой сессии не начинались.** Продолжать их после коммита человека.

---

## Batch 4, Трек 3 (Type Safety) — шаг 2: `src/utils/templates.ts`

- **Прочитано:** `src/utils/templates.ts` (397 строк целиком), типы PocketBase SDK
  (`FileService.getUrl`, `RecordService.getFullList/create/update`, `RecordModel`).
- **Изменён только** `src/utils/templates.ts`. Тестовые файлы не менялись.
- **Коммит:** не создан — pre-commit-хук отклонил (см. ниже).

### Что сделано

Все `any` в `templates.ts` заменены (проверка `\bany\b` — 0 вхождений; также нет
`as any` и `as unknown`):

1. **Типизированные ответы PocketBase.** Вместо casts `as unknown as TemplateRecord`
   теперь generic `pb.collection<TemplateRecord>(COLLECTION)`:
   - `syncTemplatesFromServer`: `getFullList({ sort: '-updated' })` → `TemplateRecord[]`,
     `const rec = item` (убран cast);
   - `uploadTemplate`: `pb.collection<TemplateRecord>(COLLECTION).create(form)` →
     `TemplateRecord` (убран cast);
   - `setActiveTemplate`: `getFullList({ filter: ... })` → `TemplateRecord[]`,
     `item.is_default` без cast.
2. **`pb.files.getUrl(source, ...)` без `as any`** в обоих местах
   (`readTemplateFileBuffer`, обычный и token-запрос) — typecheck принимает
   `source: TemplateRecord & { collectionId?, collectionName? }` напрямую.
3. **`catch (e: any)` → `catch (e: unknown)`** с двумя helper-функциями:
   - `getErrorStatus(error: unknown): number | undefined` — проверяет
     `typeof error === 'object' && error !== null && 'status' in error` и
     `typeof status === 'number'`;
   - `describeError(error: unknown): string` — `Error.message`, строковый
     `message` из объекта или `String(error)`.
   Поведение сохранено: при `status === 404` ошибка проглатывается и локальная
   запись удаляется; при другом статусе бросается
   `Сервер не удалил шаблон: <message>` с `{ cause: e }`.

### Самопроверка

| Команда | Результат |
|---|---|
| `npx vitest run src/utils/templates.test.ts` | **59 passed** |
| `npm run test` | **331 passed (18 файлов)** — зелёный |
| `npm run typecheck` | **0 ошибок**, exit 0 — зелёный |
| `npm run lint` | **0 errors**, **247 warnings** (было 250 — −3 за счёт убранных `any`), exit 0 — зелёный |

### Статус коммита: ЗАБЛОКИРОВАН pre-commit-хуком → СТОП

Попытка штатного коммита
`refactor(templates): заменить any на строгие типы PocketBase и TemplateRecord`
отклонена:

```
ОТКЛОНЕНО: агенту разрешены только новые *.test.ts и docs/AGENT-LOG.md
Запрещённые пути:
  - src/utils/templates.ts
```

Коммит не создан. `src/utils/templates.ts` и этот лог оставлены в индексе.
Нужен `ALLOW_PROTECTED=1 git commit ...` от человека; агент
`--no-verify`/`ALLOW_PROTECTED=1` не использовал.

**Остановился на шаге 2 Трека 3:** Трек 1 (Batch 4 — новые тесты composables)
не начинался — продолжать после коммита человека.

### Примечание: восстановленные части лога

В закоммиченной версии `docs/AGENT-LOG.md` (коммит `edf48ec` удалил одну строку)
последняя фраза отчёта Трека 2 была оборвана на полуслове, а отчёт шага 1
(`journalData.ts`) отсутствовал. Я восстановил оборванную строку и кратко
повторяю пропавший отчёт шага 1:

- **Коммит:** `3d33c50` — `refactor(journalData): заменить any на типы записей БД`;
  изменён только `src/utils/journalData.ts`.
- Добавлены интерфейсы `ObjectRecord`, `CabinetRecord`, `RackRecord`, `BoxRecord`,
  `PlintRecord`, `PairRecord`, `CrossConnectionRecord`, `LineRecord`,
  `FaultTypeRecord`, `EquipmentRecord`, `CableRecord` + `JournalCaches`; все `any`
  в файле заменены; `JournalBoxData` поля типизированы.
- Добавлен guard `if (!cc.from_pair) continue` при заполнении `ccByPair`.
- Проверки: `journalData.test.ts` — 32 passed; `npm run test` — 331 passed
  (18 файлов); `npm run typecheck` — 0 ошибок; `npm run lint` — 0 errors,
  250 warnings (↓25).
- Коммит был отклонён хуком и затем закоммичен человеком с `ALLOW_PROTECTED=1`.

---

## Batch 4, Трек 1 — `src/composables/useAutoSync.test.ts` (первый непокрытый composable)

- **Прочитано:** `src/composables/useAutoSync.ts` (122 строки целиком), сигнатуры
  `syncAll` (`src/sync/engine.ts`), `countUnsynced` (`src/utils/outbox.ts`),
  `getSetting` (`src/utils/settings.ts`), списки `src/composables/`.
- **Тестов:** 34 (новый файл `src/composables/useAutoSync.test.ts`)
- **Коммит:** будет создан ниже (новый тестовый файл разрешён хуком)
- **Ветка:** `chore/ai-setup`
- **CI:** не проверен (push не выполнялся)

### Что покрыто (34 теста)

| Группа | Тестов | Проверяет |
|---|---|---|
| Начальное состояние и `refreshPending` | 4 | начальные refs (`online`, `syncing`, `lastSyncAt`, `lastError`, `pendingCount`); `online` = `navigator.onLine=false` при импорте; `refreshPending` обновляет `pendingCount`; reject `countUnsynced` пробрасывается и не меняет счётчик |
| `runSync` | 9 | успех: результат, `lastSyncAt`, пустой `lastError`, `pendingCount`, `syncing=false`; failed/conflicted → текст ошибки; reject `syncAll` → `null`, `lastError`, warn, `lastSyncAt=null`, сброс `syncing`; reject без message → fallback «Ошибка синхронизации»; `null` при `pbUrlMissing` / offline / невалидной авторизации / `syncing=true`; параллельный вызов во время in-flight → `null`, `syncAll` один раз |
| `startAutoSync` и события | 14 | регистрация `onChange` и 4 слушателей (`online`, `offline`, `pagehide`, `visibilitychange`), чтение интервала, `countUnsynced`, число таймеров; идемпотентность; `offline`/`online` обновляют `online.value`, online запускает `runSync`; `pagehide` и `visibilitychange(visible)` запускают autoSync при pending>0; hidden — нет; пропуски autoSync при pending=0 / offline / невалидной авторизации / `syncing=true`; `onChange` с валидной сессией (switchUserDatabase(id), applyAutoSyncInterval, runSync) и с невалидной (только switchUserDatabase(null)); ошибка `getSetting` → fallback 60 с без warning; таймер опроса каждые 10 с обновляет `pendingCount` |
| `applyAutoSyncInterval` | 7 | без `startAutoSync` таймеры не создаются; нижняя граница 5 с (на 4999 мс не срабатывает, на 5000 — срабатывает); 4 → fallback 60 с; 3601 → fallback 60 с; 3600 допустима; `'abc'` → 60 с; повторный вызов очищает старый таймер и создаёт новый (120 с) |

### Моки

- `vi.mock('@/api/pocketbase')` — `pb.authStore` (`isValid`, `model`, `onChange`),
  живой `pbUrlMissing` через getter;
- `vi.mock('@/db')` — `db.outbox.where('status').equals('pending').count()` и
  `switchUserDatabase` (Promise);
- `vi.mock('@/utils/outbox')`, `vi.mock('@/sync/engine')`, `vi.mock('@/utils/settings')`;
- реальные `ref` из Vue; `vi.useFakeTimers` с `toFake` для таймеров и `Date`;
  `vi.spyOn(navigator, 'onLine', 'get')`, `vi.spyOn(document, 'visibilityState', 'get')`;
  перехват `window/document.addEventListener` (слушатели не добавляются в реальный
  DOM) → ручной вызов `fireWindow/fireDocument`;
- перед каждым тестом `vi.resetModules()` + динамический импорт — свежий
  module-level стейт (`started`, таймеры, refs).

### Самопроверка

| Команда | Результат |
|---|---|
| `npx vitest run src/composables/useAutoSync.test.ts` | **34 passed** |
| `npm run test` | **365 passed (19 файлов)** — зелёный |
| `npm run typecheck` | **0 ошибок**, exit 0 — зелёный |
| `npm run lint` | **0 errors**, 247 warnings, exit 0 — зелёный |

`eslint` по `useAutoSync.test.ts` — 0 ошибок, 0 предупреждений.

### Наблюдения по исходнику (не исправлялись, Track 1 — только тесты)

1. **`applyAutoSyncInterval` молча глотает ошибку `getSetting`** — `catch {}` без
   логирования, затем fallback 60 с. `startAutoSync`'s `.catch(...)` при этом
   недостижим для ошибки настройки (но может сработать при другом throw).
   Тест изначально ожидал `console.warn` — упал; ожидание исправлено под факт.
2. **`startAutoSync` зовёт `refreshPending()` без `.catch`** — если `countUnsynced`
   отклонится, получим unhandled rejection.
3. **`onChange`-колбэк сам не ловит reject от `switchUserDatabase`** — в
   `pocketbase.ts` он обёрнут в `.catch`, а здесь — нет; при ошибке switch
   последующий `runSync` не выполнится, промис отклоняется.
4. **`runSync` в `finally` делает `await refreshPending()`**: если `countUnsynced`
   отклонится, `runSync` отклонится даже при успешном `syncAll` (и `lastError`
   останется успешным). Не тестировалось.
5. **Нет `stopAutoSync`/cleanup**: слушатели и таймеры живут весь модуль; повторный
   `startAutoSync` — no-op. Для SPA-приложения это ок, но утечка при HMR/тестах.
6. **`autoSync` читает `navigator.onLine`, а не экспортируемый `online` ref** —
   при ручном изменении ref они могут разойтись (в тестах задавались согласованно).
7. В `runSync` остался `catch (e: any)` — это не входило в Track 1 (только новые
   тесты), но при следующем Type Safety-проходе стоит заменить на `unknown`.

---

## Batch 4, Трек 1, часть 2 — `src/composables/useCableBatch.test.ts`

- **Прочитано:** `src/composables/useCableBatch.ts` (321 строка целиком),
  `MAX_CORES_PER_PAIR` (`src/utils/cableAccounting.ts`), использование в
  `src/views/CableDetailView.vue`.
- **Тестов:** 39 (новый файл `src/composables/useCableBatch.test.ts`)
- **Коммит:** новый `*.test.ts` + отчёт — разрешён хуком (см. ниже)
- **Ветка:** `chore/ai-setup`
- **CI:** не проверен (push не выполнялся)

### Что покрыто (39 тестов)

| Группа | Тестов | Проверяет |
|---|---|---|
| Начальное состояние и `openBatchCreate` | 4 | начальные refs/computed; `core_number_start` = последний `core_number` + 1; сброс полей/пар; `closeCoreForm`; пустой список → 1; нечисловой последний номер → 1 |
| `reloadFromPlintPairs` / `reloadToPlintPairs` | 5 | загрузка и сортировка по `pair_number` (без номера → 0); пустой plint очищает список без запроса; запрос `where('plint').equals(id)`; reject из БД пробрасывается |
| Watcher-ы plint → пары | 3 | первое заполнение `from_plint` не сбрасывает `from_start/from_end`; повторная смена сбрасывает диапазон и грузит новые; `to_plint` — сортировка и сброс `to_start/to_end` |
| `buildBatchPlan`: пустые данные и диапазон «От» | 6 | нет `from_plint`; пустой `fromPlintPairs`; нет пар в диапазоне; без `to_plint` — слоты с пропуском free=0; все заполнены → общая ошибка; реактивность `batchPlan/batchCount` при смене диапазона |
| `buildBatchPlan`: одна цель «К» | 5 | пара «К» не найдена; все выбранные «От» заполнены; цель заполнена; суммарно слотов больше, чем у цели; успех с несколькими парами «От» и пропуском free=0 |
| `buildBatchPlan`: диапазон «К» и пересечение | 3 | длины диапазонов не совпадают; совпадают — `count = min(free От, free К)` с пропуском нулей; один плинт с пересечением пар → ошибка |
| `submitBatch` | 7 | без `from_plint` → alert; ошибка плана → alert; пустой план без ошибки → alert «Нет свободных контактов…»; успех (`batchSaving` во время save, нумерация жил подряд, record/payload, `showBatchForm=false`, `reload`); успех с целью «К» (`to_pair`); ошибка `saveBatchCreates` (форма открыта, reload нет); ошибка `reload` после save |
| `fillLegacyPairs` | 6 | нет legacy-пар — confirm/БД не вызываются; отмена confirm — вопрос с количеством, ничего не сохраняется; успех (`legacyFilling` во время save, нумерация с max+1, record/payload, reload); пустой список жил → с 1; ошибка save; ошибка reload после save |

Итого **39 тестов**. Тест «без to_plint» сравнивает `fromPair` с
`api.fromPlintPairs.value[0]` (Vue ref возвращает reactive proxy — исходный объект
и proxy не `toBe`); это различие обнаружилось при первом прогоне и было исправлено
только в тесте.

### Моки

- `vi.mock('@/db')` — `db.pairs.where('plint').equals(id).toArray()` через
  `vi.hoisted` (Map `pairsByPlint`), с возможностью отдать reject;
- `vi.mock('@/utils/outbox')` — `saveBatchCreates` (resolve/reject/deferred);
- `vi.mock('@/utils/id')` — `generatePbId` с задаваемыми id;
- `MAX_CORES_PER_PAIR` — настоящая константа;
- Vue `ref/computed/watch` — настоящие (проверяется реактивность);
- `confirm`/`alert` — `vi.stubGlobal`; `Date` — fake timers с фиксированным временем;
- `beforeEach` сбрасывает Map и все mock-очереди.

### Самопроверка

| Команда | Результат |
|---|---|
| `npx vitest run src/composables/useCableBatch.test.ts` | **39 passed** |
| `npm run test` | **404 passed (20 файлов)** — зелёный |
| `npm run typecheck` | **0 ошибок**, exit 0 — зелёный |
| `npm run lint` | **0 errors**, 247 warnings, exit 0 — зелёный |

`eslint` по `useCableBatch.test.ts` — 0 ошибок, 0 предупреждений.
Первый прогон дал 2 падения (reactive proxy identity и ошибка в helper номера
пары «К») — оба исправлены только в тесте, повторный прогон зелёный.

### Наблюдения по исходнику (не исправлялись, Track 1 — только тесты)

1. **`submitBatch` и `fillLegacyPairs` не проверяют `batchSaving`/`legacyFilling`**
   на входе: повторный клик во время ожидания `saveBatchCreates` может запустить
   второй параллельный pack. Флаг выставляется после проверок и в тестах одиночный.
2. **`openBatchCreate` берёт `getCores()[last]` как «последнюю» жилу** — если массив
   не отсортирован по `core_number`, `core_number_start` может совпасть с уже
   существующим номером. В тестах порядок был отсортирован.
3. **Watcher-ы `plint` не отменяют устаревшие запросы**: при быстрой смене плинта
   более медленный прошлый `reloadFromPlintPairs` может перезаписать список.
4. **Watcher-ы не имеют stop/cleanup** — при уничтожении компонента их нужно
   останавливать (в composable не возвращается stop-хэндл).
5. **В `submitBatch`/`fillLegacyPairs` остался `catch (e: any)`** — Track 1 не
   разрешал менять исходник; кандидат на будущий Type Safety-проход.
6. `buildBatchPlan` для одной цели «К» делает несколько вызовов `deps.pairFreeSlots`
   для одной пары (фильтр `free>0`, затем sum, затем в конец) — зависимость должна
   быть чистой/дешёвой; в тестах это не ломало.

---

## Batch 4, Трек 1, часть 3 — `src/composables/useCableCoreForm.test.ts`

- **Прочитано:** `src/composables/useCableCoreForm.ts` (188 строк целиком),
  `CableDetailView.vue` (использование), `MAX_CORES_PER_PAIR`.
- **Тестов:** 26 (новый файл `src/composables/useCableCoreForm.test.ts`)
- **Коммит:** новый `*.test.ts` + отчёт — хук пропускает
- **Ветка:** `chore/ai-setup`
- **CI:** не проверен (push не выполнялся)

### Что покрыто (26 тестов)

| Группа | Тестов | Проверяет |
|---|---|---|
| Начальное состояние и watchers локаций | 4 | начальные refs (`showForm`, `editingId`, `editingRowKey`, `formId`, `coreFormEl`, `form`, `saving`, локации); immediate-watch вызывает `resolvePairLocation('')` дважды; изменение `from_pair`/`to_pair` обновляет локации; `clearFromPair`/`clearToPair`; `cancelForm` (скрывает форму, чистит `editingId`/`editingRowKey`, не трогает `form`/`formId`) |
| `openCreate` и `openEdit` | 7 | `openCreate`: `core_number = последний + 1`, `formId++`, сброс полей/пар, `closeBatchForm`, `showForm`; пустой список → 1; нечисловой номер → 1; `openEdit`: поля из core (строка → число), `editingId`, `formId++`, `closeBatchForm`, `showForm`, fallback `to_pair`; отсутствующие `from_pair/to_pair` → `''`; `scrollIntoView` после `nextTick`; `coreFormEl = null` не падает |
| `submit` — валидация | 4 | `core_number` 0 / -1 / NaN → alert «…положительным числом», `getFullPairs`/save не вызываются; заполненная «От» с подписью `pairLabels`; заполненная «К» с fallback на id; `from_pair === to_pair` → alert про совпадение |
| `submit` — создание жилы | 3 | успех: `saving=true` во время save, `saveCreate('cores', record, payload, now)` с точными полями, `cancelForm`, `reload`, `saving=false`; пустые `from_pair/to_pair` допустимы даже если `getFullPairs` содержит `''`; пустой `editingId = ''` → создание без `db.cores.get` |
| `submit` — обновление и fallback | 3 | `db.cores.get(existing)` → `saveUpdate('cores', id, patch, now)`, `saveCreate`/`generatePbId` не вызываются; `editingId` задан, но core не найден (`undefined`) → создание с новым id и полным record/payload; core `null` → тоже fallback-создание |
| `submit` — ошибки | 5 | reject `db.cores.get`: alert, `saving=false`, форма/`editingId` остаются, reload нет; reject `saveCreate`: alert, форма открыта, reload нет; reject `saveUpdate`: alert, `saving=false`, форма и `editingId` остаются; reject `deps.reload` после успешного save: alert, форма уже закрыта; reject не-Error (`'boom'`) → «Ошибка: boom» |

### Моки

- `vi.mock('@/db')` — `db.cores.get`;
- `vi.mock('@/utils/outbox')` — `saveCreate`, `saveUpdate`;
- `vi.mock('@/utils/id')` — `generatePbId`;
- `vi.mock('@/utils/cableLabels')` — `resolvePairLocation` (по умолчанию
  `id ? 'loc:'+id : ''`);
- `MAX_CORES_PER_PAIR` — настоящая константа; Vue `ref/watch/nextTick` — настоящие;
- `alert` — `vi.stubGlobal`; `Date` — fake timers с фиксированным временем;
- `coreFormEl` в тесте scroll — фейковый `{ scrollIntoView: vi.fn() } as unknown as HTMLElement`.

### Самопроверка

| Команда | Результат |
|---|---|
| `npx vitest run src/composables/useCableCoreForm.test.ts` | **26 passed** |
| `npm run test` | **430 passed (21 файл)** — зелёный |
| `npm run typecheck` | **0 ошибок**, exit 0 — зелёный |
| `npm run lint` | **0 errors**, 247 warnings, exit 0 — зелёный |

`eslint` по `useCableCoreForm.test.ts` — 0 ошибок, 0 предупреждений.
Первый прогон дал 1 падение (`getCores` был обычной функцией, а я проверял
`toHaveBeenCalled`) — исправлено в тесте; повторный прогон зелёный.

### Наблюдения по исходнику (не исправлялись, Track 1 — только тесты)

1. **`editingRowKey` никогда не выставляется в не-null.** В файле только
   присваивания `editingRowKey.value = null` (`cancelForm`, `openCreate`),
   ни `openEdit`, ни что-либо ещё не задаёт ключ строки. Возможно, его должен
   выставлять `openEdit`/внешний `useCableRows` — стоит проверить.
2. **Watcher-ы локаций без защиты от гонки.** `watch` асинхронно ждёт
   `resolvePairLocation(id)`; при быстрой смене `from_pair`/`to_pair` более
   медленный старый ответ может перезаписать актуальную локацию. Reject из
   `resolvePairLocation` не перехватывается (unhandled rejection).
3. **Нет guard от повторного `submit` во время `saving`.** `saving.value = true`
   ставится после валидации, но в начале `submit` нет `if (saving.value) return`:
   двойной клик может создать две жилы / два `saveCreate`.
4. **`openEdit(core: any)` не проверяет core на `undefined`/`null`.** При
   отсутствии core обращение `core.core_number` бросит TypeError; невалидный
   `core_number: undefined` даёт `Number(undefined) = NaN` в форме.
5. **Ошибка `deps.reload` после успешного save** оставляет форму закрытой
   (`cancelForm` уже выполнился), но показывает alert «Ошибка: …» — данные
   сохранены, повторное сохранение из формы невозможно. Поведение закреплено тестом.
6. **`submit`/`openEdit` содержат `catch (e: any)` и `core: any`** — исходник не
   менялся; кандидаты на будущий Type Safety-проход.

---

## Batch 4, Трек 1, часть 4 — `src/composables/useCableData.test.ts`

- **Прочитано:** `src/composables/useCableData.ts` (85 строк целиком),
  `countPairLoads` (`src/utils/cableAccounting.ts`), `resolvePairLabel`
  (`src/utils/cableLabels.ts`), использование в `CableDetailView.vue`.
- **Тестов:** 22 (новый файл `src/composables/useCableData.test.ts`)
- **Коммит:** новый `*.test.ts` + отчёт — хук пропускает
- **Ветка:** `chore/ai-setup`
- **CI:** не проверен (push не выполнялся)

### Что покрыто (22 теста)

| Группа | Тестов | Проверяет |
|---|---|---|
| Начальное состояние и `objectName` | 4 | пустые refs/Map/Set; `pairFreeSlots('unknown') === MAX`; `objectName`: найденный name, неизвестный id → id, объект без name → id, пустой id → «—» |
| `load` — успешная загрузка | 5 | заполняет `cable/objects/cores/allCores`; сортировка `cores` по `core_number` (1, 2, '10'); `pairLabels` только по `cores` текущего кабеля (не по чужому `allCores`), дедупликация id; аргументы `db.cables.get`, `where('cable').equals('cable-1')`; cable `null` — остальное грузится; `editingId` есть и core существует → refs не меняются; core не найден → `editingId=null`, `showForm=false`; `editingId=null` → `db.cores.get` не вызывается |
| `load` — ошибки | 6 | reject `db.cables.get`, `objects.toArray`, запроса cores текущего кабеля (`where/equals/toArray`), `db.cores.toArray` (allCores), `db.cores.get` для editingId, `resolvePairLabel` — все пробрасываются; после частичных ошибок проверяются уже установленные refs и что следующие шаги не запускались |
| `pairLoads` / `allPairLoads` / `fullPairs` / `pairFreeSlots` | 5 | `pairLoads` исключает editingId, `allPairLoads` — нет; реактивный пересчёт при смене editingId; `fullPairs` — пары с `pairLoads >= MAX` (включая > MAX) и реакция на editingId; `pairFreeSlots` — 0 для заполненных/переполненных, остаток для неполных, MAX для неизвестной; одинаковые `from_pair`/`to_pair` в одной жиле считаются один раз, жила без пар не считается |
| `legacyCompanions` | 2 | выбирает только жилы с непустыми `from_pair`/`to_pair` и `allPairLoads === 1` на обоих концах; реактивно от пустого к заполненному; не зависит от `editingId` (использует `allPairLoads`) |

### Моки

- `vi.mock('@/db')` — `cables.get`, `objects.toArray`, `cores.where('cable').equals(id).toArray()`,
  `cores.toArray()`, `cores.get(id)` (через `vi.hoisted` и `Map`-независимые `vi.fn`);
- `vi.mock('@/utils/cableLabels')` — `resolvePairLabel`;
- `countPairLoads`/`MAX_CORES_PER_PAIR` — настоящие; Vue `ref/computed` — настоящие;
- `beforeEach` сбрасывает все моки; `setupLoad` собирает данные и вызывает `api.load()`.

### Самопроверка

| Команда | Результат |
|---|---|
| `npx vitest run src/composables/useCableData.test.ts` | **22 passed** |
| `npm run test` | **452 passed (22 файла)** — зелёный |
| `npm run typecheck` | **0 ошибок**, exit 0 — зелёный |
| `npm run lint` | **0 errors**, 247 warnings, exit 0 — зелёный |

`eslint` по `useCableData.test.ts` — 0 ошибок, 0 предупреждений. Первый прогон
тестов был зелёным, правок в исходнике не было.

### Наблюдения по исходнику (не исправлялись, Track 1 — только тесты)

1. **`load()` не атомарен.** При ошибке на середине уже изменённые refs остаются:
   например, при reject `objects.toArray` `cable.value` уже установлен; при reject
   `resolvePairLabel` уже заполнены `cores/allCores`, а `pairLabels` — старая/пустая
   (присваивание происходит только после цикла). Отдельного try/catch нет — ошибка
   пробрасывается.
2. **`resolvePairLabel` вызывается последовательно (`for … await`)** для каждого
   уникального id пары — при большом кабеле это N последовательных запросов вместо
   `Promise.all`.
3. **Нет отмены/защиты от гонки `load()`:** при двух параллельных вызовах более
   старый ответ может перезаписать новые refs.
4. **`legacyCompanions` использует `allPairLoads` (все кабели), а `cores` — только
   текущий кабель.** Если пара уже имеет жилы в другом кабеле, companion текущего
   кабеля не попадёт в список — вероятно, намеренно, но стоит подтвердить.
5. **`fullPairs`/`pairLoads` исключают редактируемую жилу** — во время
   редактирования её пара может перестать выглядеть заполненной; это скорее
   намеренно (чтобы форма не блокировала саму себя).
6. **`cable = undefined` при «не найден»**. `db.cables.get` возвращает `undefined`
   (Dexie), в тесте использован `null`; refs `any` не мешает. Типизация
   `cable/objects/cores/allCores` осталась `any` — кандидат на Type Safety.

---

## Batch 4, Трек 1, часть 5 — `src/composables/useCableRows.test.ts`

- **Прочитано:** `src/composables/useCableRows.ts` (177 строк целиком),
  `groupCoreRows`/`CoreGroupRow` (`src/utils/cableAccounting.ts`),
  использование в `src/views/CableDetailView.vue`.
- **Тестов:** 31 (новый файл `src/composables/useCableRows.test.ts`)
- **Коммит:** новый `*.test.ts` + отчёт — хук пропускает (см. ниже)
- **Ветка:** `chore/ai-setup`
- **CI:** не проверен (push не выполнялся)

### Что покрыто (31 тест)

| Группа | Тестов | Проверяет |
|---|---|---|
| Начальное состояние и `coreRows` | 4 | пустые `selectedRowKeys`/`deletingRows`; группировка `DEFAULT_CORES` (ключи `pair|p1|p2`, `pair|p3|p4`, `core|c4`, `coreIds`, `coreNumbers`, `coreLetters`, `fromPair/toPair`, `broken`); реактивность при `push` и замене массива `cores`; пустые cores → `coreRows=[]`, `allRowsSelected=false`, `toggleAllRows` не добавляет ключей; `rowLetters` и `rowIsPair` |
| `rowSummary` | 4 | «Пара <label>» из `pairLabels`; fallback на id пары; сломанная строка из одной жилы → «Разбитая пара»; сломанная строка с двумя `coreIds` → «Пара <label> (разбитая)» (вручную, такая строка не создаётся groupCoreRows) |
| Выбор строк | 4 | `toggleRow` добавляет/убирает ключ и создаёт новый Set (старый не мутирует); `toggleAllRows` все/пусто/из частичного — все; `selectedRowCount` и `selectedCoreIds` только по `coreRows`; устаревшие ключи: `selectedCoreIds=[]`, но `someRowsSelected=true` (фактическое поведение) |
| `removeSelectedRows` | 6 | не админ → alert; ничего не выбрано → alert; отмена confirm (текст с числом жил/строк), выбор сохранён; успех: `deletingRows=true` во время `saveDelete`, удаление всех `coreIds` по порядку, `cancelForm` для `editingId`, `reload`, очистка выбора; частичная ошибка (`console.error`, оставляет строку с неудалённой жилой, alert «Удалено: 1 из 2…», reload); ошибка `reload` → alert «Ошибка: …», `deletingRows=false` |
| `removeCore` | 7 | не админ → alert; отмена confirm (вопрос «… — обе жилы?»); успех для пары из двух жил (оба `saveDelete`, `cancelForm`, снятие выбора строки, reload); успех для одной жилы (вопрос без «— обе жилы»); частичная ошибка; все `saveDelete` упали (reload не вызывается); ошибка `reload` после успешного удаления |
| `openEditRow` и `editingPairLabel` | 6 | `openEditRow` выставляет `editingRowKey` и вызывает `openEdit` с первой жилой; при отсутствии core в `getCores` ключ ставится, `openEdit` не вызывается; `editingPairLabel` пуст без ключа/для неизвестного ключа; «Пара <label> (буквы)» с fallback на id; реактивность при смене `editingRowKey` и `pairLabels`; пустой fromPair → пустая строка |

### Моки

- `vi.mock('@/utils/outbox')` — `saveDelete` (resolve/reject/deferred);
- `useCableRows.ts` **не импортирует** `@/db`/`@/api/pocketbase` — только
  `@/utils/outbox` и чистую `groupCoreRows`, поэтому их моки не нужны;
- `groupCoreRows`/`CoreGroupRow` — настоящие; Vue `ref/computed` — настоящие,
  `editingId`/`editingRowKey` — refs, передаваемые в `CableRowsDeps`;
- `confirm`/`alert` — `vi.stubGlobal`; `console.error` — spy (`mockImplementation`).

### Самопроверка

| Команда | Результат |
|---|---|
| `npx vitest run src/composables/useCableRows.test.ts` | **31 passed** |
| `npm run test` | **483 passed (23 файла)** — зелёный |
| `npm run typecheck` | **0 ошибок**, exit 0 — зелёный |
| `npm run lint` | **0 errors**, 247 warnings, exit 0 — зелёный |

`eslint` по `useCableRows.test.ts` — 0 ошибок, 0 предупреждений. Первый прогон
тестов был зелёным, исходник не менялся.

### Наблюдения по исходнику (не исправлялись, Track 1 — только тесты)

1. **`someRowsSelected` считает `selectedRowKeys.size`, а не пересечение с
   `coreRows`.** После замены `cores` устаревшие ключи остаются в Set: возможна
   ситуация `selectedCoreIds=[]` и `selectedRowCount=0`, но `someRowsSelected=true`.
   Тест это фиксирует. `toggleAllRows`/`allRowsSelected` используют ключи текущих
   строк, поэтому ведут себя иначе.
2. **`removeSelectedRows`/`removeCore` не проверяют `deletingRows`** — повторный
   вызов во время удаления может запустить параллельные пачки `saveDelete`.
3. **`removeSelectedRows` вызывает `deps.reload()` даже если все `saveDelete`
   упали** (`deleted=0`), а `removeCore` — только если `deleted > 0`. Разное
   поведение при полном провале.
4. **`removeCore` снимает выбор строки, даже если ни одна жила не удалена**
   (при полном провале строка исчезает из selectedRowKeys).
5. **Ветка `rowSummary` для `!rowIsPair && row.coreIds.length === 2`** («Пара …
   (разбитая)») недостижима через `groupCoreRows`: сломанные строки всегда
   создаются с одним coreId. Проверена вручную через `CoreGroupRow`.
6. **`openEditRow` выставляет `editingRowKey` даже если core не найден** —
   возможен ключ без соответствующей жилы (видимого openEdit не происходит).
7. В `CableRowsDeps`/`catch` исходника остались `any` (`getCores`, `openEdit`,
   `catch e: any`) — кандидаты на Type Safety-проход.

---

## Batch 4, Трек 1, часть 6 — `src/composables/useCross.test.ts`

- **Прочитано:** `src/composables/useCross.ts` (79 строк целиком), использование в
  `src/views/PairDetailView.vue`, образцы моков `src/composables/useCableData.test.ts` и
  `src/composables/useCableRows.test.ts`, `saveCreate`/`saveDelete` (`src/utils/outbox.ts`),
  `generatePbId` (`src/utils/id.ts`), тип `CrossConnection` (`src/db/types.ts`).
- **Тестов:** 39 (новый файл `src/composables/useCross.test.ts`, 721 строка)
- **Коммит:** `test(useCross): покрыть загрузку, создание и удаление кроссовых соединений`
- **Ветка:** `chore/ai-setup`
- **CI:** не проверен (push не выполнялся)

### Что покрыто (39 тестов)

| Группа | Тестов | Проверяет |
|---|---|---|
| Начальное состояние и API | 5 | пустые `connections`/`loading`, зависимость не вызывается до `load`/save; ровно 6 членов API; `connections`/`loading` — настоящие Vue ref, `computed` видит изменения после `load`; независимость двух экземпляров `useCross`; `pairId` — обычная строка, замена переменной после создания не меняет выборку |
| `load` — успешная загрузка | 9 | `where('from_pair').equals(pairId)` и `where('to_pair').equals(pairId)`; объединение from+to и отбор чужих записей; порядок from, затем to без сортировки; только from / только to; пустой результат; дедупликация записи, найденной в обеих выборках; дедупликация по `id` с приоритетом первой записи из from; дедупликация дублей внутри одной выборки; повторный `load` заменяет `connections`; `loading=true` во время запросов и `false` после |
| `load` — ошибки | 4 | reject from и reject to пробрасываются, `loading` сбрасывается в `finally`, старые `connections` не очищаются; reject не-Error значением пробрасывается как есть; повторный `load` после ошибки работает |
| `create` | 8 | точный `record`/payload/`now`/id для минимальных данных; все необязательные поля передаются без изменений; `null`/`undefined`/`''` → `''`; вход не мутируется; после `saveCreate` вызывается `load`, record возвращается, `connections` обновляется; reject `saveCreate` → `load` не вызван; reject `load` после сохранения → ошибка, запись уже сохранена; синхронный throw `generatePbId` → ничего не сохраняется |
| `createBoth` | 6 | записи A и B: разные id, одинаковое назначение, общее время при фиксированных часах, оба поля `wire`; порядок A → B → один `load`; вход не мутируется, возвращённые записи независимы; ошибка `saveCreate` на A → B и `load` не вызываются; ошибка на B → A уже сохранена, `load` нет; ошибка `load` после обеих → обе сохранены, ошибка пробрасывается |
| `remove` | 6 | `saveDelete('cross_connections', id)` затем `load`, запись исчезает, возврат `undefined`; порядок saveDelete → load; reject `saveDelete` → `load` не вызван; reject `load` после удаления → ошибка и устаревшие `connections`; пустой id передаётся как есть; несуществующий id всё равно вызывает saveDelete и перезагрузку |
| Параллельные вызовы | 1 | два одновременных `load`: быстрый сбрасывает `loading`, затем устаревший ответ медленного перезаписывает более свежие `connections` |

### Моки

- `vi.mock('@/db')` — `db.cross_connections.where(field).equals(value).toArray()`; хранилище
  `store.rows` в памяти через `vi.hoisted`, выборки фильтруются по `from_pair`/`to_pair`.
- `vi.mock('@/utils/outbox')` — `saveCreate`/`saveDelete`: по умолчанию пишут/удаляют
  запись в том же in-memory store, поэтому проверяется связка «сохранение → load».
- `vi.mock('@/utils/id')` — `generatePbId` возвращает предсказуемые `id-1`, `id-2`, …
- `vi.mock('@/api/pocketbase')` — пустая заглушка `{ pb: {}, pbUrlMissing: false }`:
  `useCross` не импортирует PocketBase напрямую (outbox замокан), мок стоит как защита
  транзитивного импорта.
- Vue `ref`/`computed` — настоящие; `Date` — `vi.useFakeTimers({ toFake: ['Date'] })`
  с фиксированным `NOW = '2026-01-02T03:04:05.000Z'`, сброс в `afterEach`.
- `beforeEach` сбрасывает все моки и очереди и заново задаёт реализации по умолчанию.

### Самопроверка

| Команда | Результат |
|---|---|
| `npx vitest run src/composables/useCross.test.ts` | **39 passed** |
| `npm run test` | **522 passed (24 файла)** — зелёный |
| `npm run typecheck` | **0 ошибок**, exit 0 — зелёный |
| `npm run lint` | **0 errors**, 247 warnings, exit 0 — зелёный |

`eslint` по `useCross.test.ts` — 0 ошибок, 0 предупреждений. `prettier --check` по
новому файлу — чистый. Первый прогон typecheck дал 1 ошибку в моём тесте
(`note: null` при типе `note?: string`), lint — 1 ошибку (`no-useless-assignment`
для `pairId`); обе исправлены только в тесте, после чего все проверки зелёные.
`npm run test`, как и в предыдущих частях, в песочнице DSH падает до старта
с `EPERM` на `spawn` esbuild — запускался с разовым расширением доступа.

### Наблюдения по исходнику (не исправлялись, Track 1 — только тесты)

1. **Гонка параллельных `load()`.** Нет счётчика запросов или отмены: если второй
   `load()` завершился раньше первого, `loading` станет `false`, пока первый ещё
   ждёт, а затем устаревший ответ первого перезапишет более свежие `connections`.
   Зафиксировано отдельным тестом.
2. **`pairId` не реактивен.** Это строка, захваченная замыканием при вызове `useCross`.
   Замена параметра (например, при смене `route.params.pairId`) не меняет выборку и
   не запускает `load`; нет метода смены пары/остановки. Зафиксировано тестом.
3. **`createBoth` не атомарен.** Два `createOne` вызываются последовательно, каждый
   через отдельный `saveCreate`. При ошибке второй записи первая остаётся в БД и
   outbox (отката нет); при ошибке `load` после сохранения промис `create`/`createBoth`
   отклоняется, хотя запись (записи) уже сохранены. Зафиксировано тестами.
4. **`remove`: ошибка `load` после успешного удаления** отклоняет промис, но
   `connections` остаётся старым (удалённая запись всё ещё отображается до следующего
   успешного `load`). Зафиксировано тестом.
5. **Композабл не проверяет занятость жилы.** Ни `create`, ни `createBoth` не ищут
   существующее соединение для той же `from_pair`+`wire`. `PairDetailView.vue` проверяет
   `usedWires` только на уровне формы; прямой вызов `useCross` может создать дубликат
   жилы. Тестом не проверялось — такой логики в исходнике нет.
6. **Ошибки не перехватываются.** `load`/`create`/`createBoth`/`remove` не имеют
   `try/catch` (кроме `finally` в `load`); reject зависимостей пробрасывается
   вызывающему. Это зафиксировано тестами как факт.
7. **`connections` типизирован как `any[]`** — кандидат на будущий Type Safety-проход.
   В `CrossInput` поле `note?: string`, тогда как остальные необязательные поля
   допускают `null`; при этом `createOne` нормализует и `null` для `note` в `''`.
8. **Время в `createBoth` вычисляется двумя вызовами `new Date().toISOString()`**
   (внутри каждого `createOne`), поэтому `created`/`updated` записей A и B не гарантированно
   совпадают с точностью до миллисекунды. Тест с фиксированными часами этого не выявляет.

---

## Batch 4, Трек 1, часть 7 — `src/composables/useCrud.test.ts`

- **Прочитано:** `src/composables/useCrud.ts` (44 строки целиком), использования в
  `FaultTypesView.vue`, `ObjectsView.vue`, `BoxesView.vue` (поиском найдены также
  `CabinetsView.vue`, `LinesView.vue`, `RacksView.vue`), `saveCreate`/`saveUpdate`/`saveDelete`
  (`src/utils/outbox.ts`), `generatePbId` (`src/utils/id.ts`), образцы моков
  `src/composables/useCableData.test.ts` и `src/composables/useCableRows.test.ts`.
- **Тестов:** 44 (новый файл `src/composables/useCrud.test.ts`, 798 строк)
- **Коммит:** `test(useCrud): покрыть загрузку, создание, изменение и удаление записей`
- **Ветка:** `chore/ai-setup`
- **CI:** не проверен (push не выполнялся)

### Что покрыто (44 теста)

| Группа | Тестов | Проверяет |
|---|---|---|
| Начальное состояние и API | 5 | пустые `items`/`loading`, зависимости не вызываются до `load`/save; ровно 6 членов API; `items`/`loading` — настоящие Vue ref, `computed` видит `load` и `push`; независимость двух экземпляров; `collection` — обычная строка, замена переменной после создания не меняет выборку |
| `load` — успешная загрузка | 7 | `db.table(collection).toArray()` с точным аргументом, возврат `undefined`; пустой результат; повторный `load` заменяет, а не дополняет; порядок БД без сортировки; две разные коллекции каждая получает только свои записи; `loading=true` во время запроса и `false` после; старые `items` видны, пока новый `load` ждёт ответа |
| `load` — ошибки | 5 | reject `toArray` пробрасывается, `loading` сбрасывается в `finally`, старые `items` остаются; reject не-Error как есть; восстановление после ошибки; синхронный throw из `db.table`; синхронный throw из `toArray` |
| `create` | 10 | точные `record`/payload/`now`/id и `saveCreate(collection, record, payload, now)`; `record` — тот же объект, что ушёл в `saveCreate`; payload без `created`/`updated`; порядок `saveCreate` → `load`; `items` обновлён; пустые строки/`null`/`undefined` не нормализуются; вход не мутируется; пустой `data` → только id/created/updated; `created`/`updated` из `data` перезаписываются в record, но сохраняются в payload; reject `saveCreate` → `load` нет; reject `load` после сохранения → запись уже в store; throw `generatePbId` → ничего не вызвано; два `create` подряд → id-1/id-2; во время `saveCreate` `loading=false` и `load` не вызван |
| `update` | 9 | успех: `saveUpdate(collection, id, patch)` (ровно 3 аргумента, без `now`), затем `load`, возврат `undefined`, `items` обновляются; patch передаётся тем же объектом без добавленных полей; пустой патч и `undefined`-значения; несуществующий id; reject `saveUpdate` → `load` нет; reject `load` после сохранения → store обновлён, `items` старые; во время `saveUpdate` нет оптимистичного обновления и `loading=false`; пустой id передаётся как есть; два `update` подряд с reload после каждого |
| `remove` | 7 | успех: `saveDelete(collection, id)`, затем `load`, возврат `undefined`, запись исчезает; порядок `saveDelete` → `load`; reject `saveDelete` → `load` нет; reject `load` после удаления → store без записи, `items` устарели; пустой id; несуществующий id всё равно вызывает saveDelete и reload; во время `saveDelete` нет оптимистичного удаления и `loading=false` |
| Параллельные вызовы | 1 | два `load`: быстрый сбрасывает `loading`, затем устаревший ответ медленного перезаписывает более свежие `items` |

### Моки

- `vi.mock('@/db')` — `db.table(collection)` возвращает `{ toArray: () => toArray(collection) }`;
  хранилище `store.rowsByCollection` в памяти через `vi.hoisted`.
- `vi.mock('@/utils/outbox')` — `saveCreate`/`saveUpdate`/`saveDelete` по умолчанию
  работают с тем же in-memory store: create добавляет запись, update сливает патч,
  delete фильтрует по id. Поэтому сценарии «сохранение → load → items» проверяются целиком.
- `vi.mock('@/utils/id')` — `generatePbId` возвращает предсказуемые `id-1`, `id-2`, …
- Vue `ref`/`computed` — настоящие; `Date` — `vi.useFakeTimers({ toFake: ['Date'] })`
  с фиксированным `NOW = '2026-01-02T03:04:05.000Z'`, сброс в `afterEach`.
- `beforeEach` сбрасывает все моки и in-memory store и заново задаёт реализации по умолчанию.
- Мок `@/api/pocketbase` не нужен: `useCrud` его не импортирует, а `@/utils/outbox` замокан.

### Самопроверка

| Команда | Результат |
|---|---|
| `npx vitest run src/composables/useCrud.test.ts` | **44 passed** |
| `npm run test` | **566 passed (25 файлов)** — зелёный |
| `npm run typecheck` | **0 ошибок**, exit 0 — зелёный |
| `npm run lint` | **0 errors**, 247 warnings, exit 0 — зелёный |

`eslint` по `useCrud.test.ts` — 0 ошибок, 0 предупреждений. `prettier --check` по
новому файлу — чистый. Новый файл прошёл тесты с первого прогона; до него через
`prettier` были исправлены только отступы/переносы в моём тесте, typecheck и lint
ошибок не дали. `npm run test`, как и в предыдущих частях, в песочнице DSH падает
до старта с `EPERM` на `spawn` esbuild — запускался с разовым расширением доступа.

### Наблюдения по исходнику (не исправлялись, Track 1 — только тесты)

1. **Гонка параллельных `load()`.** Нет счётчика запросов или отмены: если второй
   `load()` завершился раньше первого, `loading` станет `false`, пока первый ещё
   ждёт, а затем устаревший ответ первого перезапишет более свежие `items`.
   Зафиксировано отдельным тестом.
2. **`collection` не реактивна.** Это строка, захваченная замыканием при вызове
   `useCrud`. Замена переменной после создания не меняет таблицу для последующих
   `load`/save, нет метода смены коллекции. Зафиксировано тестом.
3. **`created`/`updated` из `data` расходятся между локальной записью и payload.**
   `create` строит record как `{ ...data, id, created: now, updated: now }`, а payload —
   `{ ...data, id }`. Если `T` содержит `created`/`updated` и вызывающий передал их в
   `data`, локально они перезапишутся на `now`, а в payload уйдут переданные значения.
   Зафиксировано тестом (фактическое поведение).
4. **Сохранение уже произошло, но `load` упал — промис отклоняется, а `items` устарели.**
   `create`/`update`/`remove` не откатывают `save*` и не обновляют `items` локально:
   при reject `load` после успешного сохранения вызывающий получает ошибку, хотя
   запись уже в store; `create` не возвращает record, `items` остаются старыми
   (у `remove` удалённая запись всё ещё видна). Зафиксировано тестами.
5. **`loading` отражает только `load`, а не сохранение.** Во время `saveCreate`,
   `saveUpdate`, `saveDelete` `loading` остаётся `false` и отдельного saving-флага нет;
   UI не может отличить идущее сохранение от простоя. Зафиксировано тестами.
6. **`create` не нормализует и не валидирует `data`.** Пустые строки, `null` и
   `undefined` сохраняются как есть; обязательных полей (кроме `id` в типе) нет.
   Валидация — на стороне представлений. Зафиксировано тестом.
7. **`update`/`remove` не проверяют существование записи** — несуществующий и пустой
   `id` всё равно уходят в `saveUpdate`/`saveDelete`, после чего вызывается `load`.
   `update` также не делает оптимистичного обновления `items`. Зафиксировано тестами.
8. **Type Safety.** В исходнике остались приведения `as unknown as T`, `as T[]`,
   `as Record<string, any>`; `load` доверяет типу результата БД без runtime-проверки.
   Кроме того, `Partial<T>` в `update` допускает `id`/`created`/`updated` в патче —
   `useCrud` их не отфильтровывает. Кандидаты на будущий Type Safety-проход.

---

## Batch 4, Трек 1, часть 8 (финальная) — `src/composables/usePlints.test.ts`

- **Прочитано:** `src/composables/usePlints.ts` (105 строк целиком), использование в
  `src/views/PlintsView.vue`, контракт `saveBatchCreates`/`saveUpdate`/`saveDelete`
  (`src/utils/outbox.ts`), правило нумерации `pairs.pair_number` `00–99` по боксу
  (`docs/PROJECT-RULES.md`), образец моков `src/composables/useCrud.test.ts`.
- **Тестов:** 50 (новый файл `src/composables/usePlints.test.ts`, 1046 строк)
- **Коммит:** `test(usePlints): покрыть загрузку, создание, изменение и удаление плинтов`
- **Ветка:** `chore/ai-setup`
- **CI:** не проверен (push не выполнялся)

### Что покрыто (50 тестов)

| Группа | Тестов | Проверяет |
|---|---|---|
| Начальное состояние и API | 4 | пустые `items`/`loading`, зависимости не вызываются до `load`/save; ровно 6 членов API; `items`/`loading` — настоящие Vue ref, `computed` видит `load` и `push`; независимость двух экземпляров |
| `load` — успешная загрузка | 6 | `db.plints.toArray()`, возврат `undefined`, заполнение `items`; пустой результат; повторный `load` заменяет, а не дополняет; порядок БД без сортировки; `loading=true` во время запроса и `false` после; старые `items` видны, пока новый `load` ждёт ответа |
| `load` — ошибки | 4 | reject `toArray` пробрасывается, `loading` сбрасывается в `finally`, старые `items` остаются; reject не-Error как есть; восстановление после ошибки; синхронный throw из `toArray` |
| `create` — плинт и пары | 12 | без существующих плинтов: плинт + 1 пара с `pair_number 0`, точные `record`/payload/`now`/id, `saveBatchCreates(entries, now)`, `record` — тот же объект, порядок save → load; `type` и `pair_count: 2` (метки `number-i`); старт нумерации = `max(pair_number)` плинтов этого бокса + 1, другие боксы игнорируются (проверен `anyOf(['pA','pB'])`); плинты без пар → старт 0; `pair_count` 0/-5 → 1 пара при сохранённом сыром значении; `pair_count` 101 → 100 пар при сохранённом 101; дробный 2.5 → 3 пары; `NaN` → 0 пар; `pair_number` после 99 идёт 100, 101; два последовательных `create` в одном боксе продолжают нумерацию (0,1,2,3); входной объект не мутируется |
| `create` — ошибки | 7 | reject запроса плинтов бокса; reject `pairs.anyOf`; reject `saveBatchCreates` (store пуст, load нет); reject `load` после сохранения (плинт и пары уже в store, `items` пусты); throw `generatePbId` для плинта; throw `generatePbId` для пары; во время `saveBatchCreates` `loading=false` и `load` не вызван |
| `update` | 8 | успех: `saveUpdate('plints', id, patch)` ровно с 3 аргументами, затем `load`, возврат `undefined`, `items` обновляются; patch — тот же объект без добавленных полей, пары не запрашиваются; пустой патч и `undefined`-значения; `pair_count` в патче сохраняется, но пары не пересоздаются/не удаляются; reject `saveUpdate`; reject `load` после сохранения (store обновлён, `items` старые); нет оптимистичного обновления, `loading=false` во время saveUpdate; пустой id передаётся как есть |
| `remove` | 8 | без пар: `pairs.where('plint').equals(id).count()`, `saveDelete('plints', id)`, затем `load`, возврат `undefined`, плинт исчезает; есть пары → ошибка с количеством, saveDelete и load не вызываются; ошибка подсчёта; reject `saveDelete`; reject `load` после удаления (store без плинта, `items` устарели); пустой id; несуществующий id (подсчёт 0 → saveDelete + load); нет оптимистичного удаления, `loading=false` во время saveDelete |
| Параллельные вызовы | 1 | два `load`: быстрый сбрасывает `loading`, затем устаревший ответ медленного перезаписывает более свежие `items` |

### Моки

- `vi.mock('@/db')` — `db.plints.toArray()`, `db.plints.where('box').equals(box).toArray()`,
  `db.pairs.where('plint').equals(plintId).toArray()/.count()` и
  `db.pairs.where('plint').anyOf(ids).toArray()`; хранилище `store.plints`/`store.pairs`
  в памяти через `vi.hoisted`, выборки фильтруются по полям.
- `vi.mock('@/utils/outbox')` — `saveBatchCreates` добавляет все записи в store,
  `saveUpdate` сливает патч в плинт, `saveDelete` удаляет плинт. Так проверяются
  сценарии «создание → load → items» и «update/remove → load».
- `vi.mock('@/utils/id')` — `generatePbId` возвращает предсказуемые `id-1`, `id-2`, …
  (для `create` с N парами: `id-1` — плинт, далее id пар).
- Vue `ref`/`computed` — настоящие; `Date` — `vi.useFakeTimers({ toFake: ['Date'] })`
  с `NOW = '2026-01-02T03:04:05.000Z'`, сброс в `afterEach`.
- `deferred<T>()` — для проверки `loading` и отсутствия оптимистичных изменений;
  `flushPromises()` — чтобы дождаться асинхронных чтений перед `saveBatchCreates`/
  `saveDelete`.
- `beforeEach` сбрасывает все моки и store и заново задаёт реализации по умолчанию.

### Самопроверка

| Команда | Результат |
|---|---|
| `npx vitest run src/composables/usePlints.test.ts` | **50 passed** |
| `npm run test` | **616 passed (26 файлов)** — зелёный |
| `npm run typecheck` | **0 ошибок**, exit 0 — зелёный |
| `npm run lint` | **0 errors**, 247 warnings, exit 0 — зелёный |

`eslint` по `usePlints.test.ts` — 0 ошибок, 0 предупреждений. `prettier --check` по
новому файлу — чистый. Новый файл прошёл тесты с первого прогона; до него через
`prettier` были исправлены только переносы/отступы в моём тесте, typecheck и lint
ошибок не дали. `npm run test`, как и в предыдущих частях, в песочнице DSH падает
до старта с `EPERM` на `spawn` esbuild — запускался с разовым расширением доступа.

### Наблюдения по исходнику (не исправлялись, Track 1 — только тесты)

1. **Гонка параллельных `load()`.** Нет счётчика запросов или отмены: если второй
   `load()` завершился раньше первого, `loading` станет `false`, пока первый ещё
   ждёт, а затем устаревший ответ первого перезапишет более свежие `items`.
   Зафиксировано отдельным тестом.
2. **`pair_count` в `record`/payload сохраняется сырым, а фактическое число пар
   клампится/округляется при создании.** `record = { ...data, ... }` и payload берут
   `data.pair_count` как есть, а цикл использует `Math.max(1, Math.min(100, data.pair_count))`.
   Факты (закреплены тестами): `0` и `-5` → 1 пара, но в записи `0`/`-5`; `101` → 100 пар,
   в записи `101`; `2.5` → 3 пары (цикл `i < 2.5`), в записи `2.5`; `NaN` → 0 пар
   (`Math.max(1, NaN) = NaN`), в записи `NaN`. Явная проверка целочисленности и
   валидация диапазона отсутствуют.
3. **`pair_number` не ограничен диапазоном `00–99`.** По `docs/PROJECT-RULES.md`
   `pair_number` сквозной по боксу `00–99`, но код берёт `max(pair_number) + 1` без
   верхней границы. При существующем максимуме 99 создаются пары с номерами 100 и 101
   (закреплено тестом). При `pair_count` до 100 на плинт и нескольких плинтах в боксе
   диапазон превышается штатно.
4. **Параллельные `create` в одном боксе могут получить одинаковые `pair_number`.**
   Чтение `max(pair_number)` и `saveBatchCreates` — разные операции; транзакция
   начинается только в `saveBatchCreates`. Два одновременных `create` для одного
   `box` могут прочитать один и тот же максимум и сгенерировать пересекающиеся
   диапазоны. Тестом не проверялось (нужен контроль порядка асинхронных чтений).
5. **`Math.max(...existingPairs.map((p) => p.pair_number))` не защищён от
   нечислового/отсутствующего `pair_number`.** `undefined` или нечисловая строка даст
   `NaN`, и тогда все новые пары получат `pair_number: NaN`. Тестом не проверялось.
6. **`update` с `pair_count` не пересоздаёт и не удаляет пары.** Патч с `pair_count: 5`
   сохраняет новое значение поля, но фактические пары остаются прежними (закреплено тестом).
   `PlintsView.vue` блокирует поле при редактировании (`:disabled="!!editingId"`), однако
   API композабла (`Partial<PlintInput>`) это значение принимает.
7. **Сохранение уже произошло, но `load` упал — промис отклоняется, а `items` устарели.**
   `create`/`update`/`remove` не откатывают `saveBatchCreates`/`saveUpdate`/`saveDelete`:
   при reject `load` после успешного сохранения вызывающий получает ошибку, хотя
   изменения уже в store; `create` не возвращает record, `items` остаются старыми
   (у `remove` удалённый плинт всё ещё виден). Зафиксировано тестами.
8. **`loading` отражает только `load`, а не сохранение.** Во время `saveBatchCreates`,
   `saveUpdate`, `saveDelete` `loading` остаётся `false`, отдельного saving-флага нет.
   Зафиксировано тестами.
9. **Нет проверки существования плинта в `update`/`remove` и валидации `box`/`number`.**
   Несуществующий/пустой `id` уходит в `saveUpdate`/`saveDelete` (у `remove` сначала
   считается 0 пар), после чего вызывается `load`. Пустой `number` даст метки пар
   вида `-0`; уникальность номера плинта в боксе не проверяется. Тестами не
   покрывалось (такой логики в исходнике нет).
10. **Type Safety.** В исходнике остались `as PlintRecord[]`, `as Record<string, any>`
    (в `update`), `entries` использует `Record<string, any>`; runtime-валидации данных
    из БД нет. Кандидаты на будущий Type Safety-проход.

---

## Итог массового покрытия тестами (Batch 4, Трек 1)

- **Файлов тестов:** 26, **тестов:** 616 (после части 8).
- **Покрыты все 9 composables:** `useAuth`, `useAutoSync`, `useCableBatch`,
  `useCableCoreForm`, `useCableData`, `useCableRows`, `useCross`, `useCrud`, `usePlints`.
- **Последняя задача:** часть 8 — `src/composables/usePlints.test.ts`, 50 тестов,
  коммит `test(usePlints): покрыть загрузку, создание, изменение и удаление плинтов`;
  статус: закрыта.
- **Самопроверка после части 8:** `npm run test` — 616 passed (26 файлов),
  `npm run typecheck` — 0 ошибок, `npm run lint` — 0 errors / 247 warnings.
- Тесты по плану массового покрытия завершены; дальнейшие задачи — только по
  отдельному указанию. Push и CI не выполнялись.

---

## Пересоздание `src/composables/usePlints.test.ts` после ручных исправлений `usePlints.ts`

- **Прочитано:** `src/composables/usePlints.ts` (125 строк целиком, с ручными
  правками пользователя), `git diff` по нему, использование в `src/views/PlintsView.vue`,
  контракт `saveBatchCreates`/`saveUpdate`/`saveDelete` (`src/utils/outbox.ts`),
  `docs/KNOWN-ISSUES.md`, `docs/HANDOFF-CHAT.md`.
- **Тестов:** 55 (файл создан заново после удаления пользователем, 1198 строк)
- **Коммит:** не создан — см. «Статус коммита» ниже
- **Ветка:** `chore/ai-setup`
- **CI:** не проверен (push не выполнялся)

### Что изменилось в исходнике (ручные правки пользователя, не мои)

1. `create()` теперь в начале проверяет `if (loading.value) return`, затем ставит
   `loading.value = true` на всю операцию (транзакция + `load`) и сбрасывает в `finally`.
   При `loading=true` возвращается `undefined`; тип результата стал
   `Promise<Record | undefined>`.
2. Чтение максимума `pair_number` и запись вынесены в
   `db.transaction('rw', db.plints, db.pairs, db.outbox, db.meta, db.changeLog, callback)`;
   `saveBatchCreates` вызывается внутри callback (комментарий: Dexie объединит транзакции).
3. `pair_count`: `rawCount = Number(data.pair_count)`; `NaN` или `<= 0` → 1,
   иначе `Math.min(100, rawCount)`. Дробные по-прежнему не округляются (2.5 → 3 итерации).
   В `record`/payload при этом сохраняется исходное `data.pair_count`.
4. В цикле создания пар добавлен `if (pairNumber > 99) break` — номера > 99 не создаются.
5. `load`, `update`, `remove` не менялись.

### Что покрыто (55 тестов)

| Группа | Тестов | Проверяет |
|---|---|---|
| Начальное состояние и API | 4 | пустые `items`/`loading`, зависимости (включая `transaction`) не вызываются до `load`/save; ровно 6 членов API; `items`/`loading` — настоящие Vue ref, `computed` видит `load` и `push`; независимость двух экземпляров |
| `load` — успешная загрузка | 6 | `db.plints.toArray()`, возврат `undefined`, заполнение `items`, `transaction` не вызывается; пустой результат; повторный `load` заменяет, а не дополняет; порядок БД без сортировки; `loading=true` во время запроса и `false` после; старые `items` видны, пока новый `load` ждёт ответа |
| `load` — ошибки | 4 | reject `toArray` пробрасывается, `loading` сбрасывается в `finally`, старые `items` остаются; reject не-Error как есть; восстановление после ошибки; синхронный throw из `toArray` |
| `create` — плинт и пары | 15 | точные `record`/payload/`now`/id и `saveBatchCreates(entries, now)`; `saveBatchCreates.mock.calls[0][0][0].record === record`; `type` и `pair_count: 2`; нумерация от `max(pair_number)` плинтов этого бокса + 1, другие боксы игнорируются; плинты без пар → старт 0; `pair_count` 0 и −5 → 1 пара при сыром значении в record; 101 → 100 пар; 2.5 → 3 пары; **`NaN` → минимум 1 пара (исправление бага)**; **после max 99 пары не создаются (исправление бага)**; 95 + 10 пар → 96–99 (99 разрешён, 100 — нет); два последовательных `create` продолжают нумерацию (0,1,2,3); вход не мутируется; `db.transaction('rw', db.plints, db.pairs, db.outbox, db.meta, db.changeLog, callback)` с проверкой аргументов и порядка «transaction → чтение → saveBatchCreates → load»; `loading=true` на время транзакции/сохранения, `false` в конце, `load` не вызван, пока `saveBatchCreates` pending |
| `create` — ошибки | 7 | reject запроса плинтов бокса; reject `pairs.anyOf`; reject `saveBatchCreates` (store пуст, load нет); reject `load` после сохранения (плинт и пара уже в store, `items` пусты); throw `generatePbId` для плинта (транзакция не начинается); throw `generatePbId` для пары (транзакция отклоняется, saveBatchCreates/load нет); reject `db.transaction` (чтения и сохранение не выполняются); во всех случаях `loading=false` после ошибки |
| Параллельные вызовы | 3 | два `load`: быстрый сбрасывает `loading`, затем устаревший ответ перезаписывает `items` (текущее поведение); повторный `create` во время первого `create`: `loading=true` → `undefined`, без новых `generatePbId`/транзакций/сохранений; `create` во время идущего `load`: `undefined`, транзакция не запускается |
| `update` | 8 | успех: `saveUpdate('plints', id, patch)` ровно с 3 аргументами, затем `load`, возврат `undefined`, `items` обновляются, `transaction`/`generatePbId` не вызываются; patch — тот же объект без добавленных полей; пустой патч и `undefined`-значения; `pair_count` в патче сохраняется, но пары не пересоздаются/не удаляются; reject `saveUpdate`; reject `load` после сохранения (store обновлён, `items` старые); нет оптимистичного обновления, `loading=false` во время saveUpdate; пустой id передаётся как есть |
| `remove` | 8 | без пар: `pairs.where('plint').equals(id).count()`, `saveDelete('plints', id)`, затем `load`, возврат `undefined`, плинт исчезает; есть пары → ошибка с количеством, saveDelete и load не вызываются; ошибка подсчёта; reject `saveDelete`; reject `load` после удаления (store без плинта, `items` устарели); пустой id; несуществующий id (подсчёт 0 → saveDelete + load); нет оптимистичного удаления, `loading=false` во время saveDelete |

### Моки

- `vi.mock('@/db')` — `db.plints.toArray()`, `db.plints.where('box').equals(box).toArray()`,
  `db.pairs.where('plint').equals(plintId).toArray()/.count()`,
  `db.pairs.where('plint').anyOf(ids).toArray()`, `db.transaction(...)`; таблицы-заглушки
  `db.outbox`, `db.meta`, `db.changeLog` для аргументов транзакции. In-memory
  `store.plints`/`store.pairs` через `vi.hoisted`.
- `vi.mock('@/utils/outbox')` — `saveBatchCreates` добавляет все записи в store,
  `saveUpdate` сливает патч в плинт, `saveDelete` удаляет плинт.
- `vi.mock('@/utils/id')` — `generatePbId` возвращает `id-1`, `id-2`, …
- `vi.hoisted` содержит `transaction`, `plintsByBoxToArray`, `pairsByPlintToArray`,
  `pairsByPlintCount`, `pairsByPlintsToArray`, `plintsToArray`, `save*`, `generatePbId`.
- В `beforeEach` задано
  `h.transaction.mockReset().mockImplementation(async (... , callback) => { return await callback() })` —
  мок вызывает переданный последним callback и пробрасывает его результат/ошибку.
  Поэтому reject внутри callback отклоняет транзакцию и `create`.
- Vue `ref`/`computed` — настоящие; `Date` — `vi.useFakeTimers({ toFake: ['Date'] })`
  с `NOW = '2026-01-02T03:04:05.000Z'`, сброс в `afterEach`.
- `deferred<T>()` — для проверки `loading`, guard и отсутствия оптимистичных изменений;
  `flushPromises()` — чтобы дождаться асинхронных чтений перед `saveBatchCreates`/
  `saveDelete`.

### Самопроверка

| Команда | Результат |
|---|---|
| `npx vitest run src/composables/usePlints.test.ts` | **55 passed** (первый прогон: 54 passed, 1 failed — моё неверное ожидание `ids(api)` в тесте лимита 99; исправлено в тесте) |
| `npm run typecheck` | **0 ошибок**, exit 0 — зелёный |
| `npm run lint` | **0 errors**, 247 warnings, exit 0 — зелёный |

`eslint` по `usePlints.test.ts` — 0 ошибок, 0 предупреждений. `prettier --check` по
новому файлу — чистый. `npm run test` в этой задаче не запускался (постановка просила
точечный прогон, typecheck и lint); `npm run test`, как и ранее, требует разового
расширения доступа из-за `EPERM` на `spawn` esbuild.

### Наблюдения и статус исправлений

- **Исправлено и покрыто тестами:** `pair_number` ограничен 99 (после максимума 99
  создаётся 0 пар; при max 95 и 10 парах создаются только 96–99). `pair_count = NaN`
  теперь даёт минимум 1 пару.
- **Транзакция:** чтение и запись обёрнуты в `db.transaction`; мок проверяет
  аргументы/порядок и вызывает callback. Реальная блокировка Dexie в unit-тесте не
  проверяется, но guard `loading` дополнительно предотвращает повторный `create`
  в рамках одного экземпляра.
- **Guard только у `create`:** `update`/`remove` по-прежнему не проверяют `loading`
  и не выставляют его; `update`/`remove` неатомарны с последующим `load`.
- **`loading` теперь покрывает и `create`** (в отличие от старой версии), но
  `update`/`remove` его не выставляют.
- **Осталась гонка параллельных `load()`** — тест документирует перезапись свежих
  данных устаревшим ответом. Это известная проблема № 5 из `KNOWN-ISSUES.md`.
- **`pair_count` в `record`/payload по-прежнему сырой:** `0`/`-5` → 1 пара при
  сохранённом `0`/`-5`; `101` → 100 пар при сохранённом `101`; `2.5` → 3 пары;
  `NaN` → 1 пара при сохранённом `NaN`. Тесты фиксируют факт.
- **Тихий обрыв при лимите 99:** `create` возвращает плинт без пар без ошибки и без
  предупреждения. Вызывающий код (UI) не узнает, что пары не созданы. Тест фиксирует
  0 пар и `generatePbId` 1 раз.
- **`update` с `pair_count`** сохраняет поле, но пары не пересоздаёт/не удаляет
  (как и раньше; тест есть).
- **Type Safety:** остались `as PlintRecord[]`, `as Record<string, any>`; не менялись.

### Статус коммита: ЗАБЛОКИРОВАН pre-commit-хуком

Попытка штатного коммита
`test(usePlints): пересоздать тесты под исправленный composable` отклонена:

```
ОТКЛОНЕНО: агенту разрешены только новые *.test.ts и docs/AGENT-LOG.md

Правка существующих тестов (разрешено только добавление):
  - src/composables/usePlints.test.ts
```

Причина: `src/composables/usePlints.test.ts` существует в HEAD (коммит `c2ebe94`);
пользователь удалил его только в рабочем дереве, удаление не закоммичено. После
пересоздания Git классифицирует файл как изменение (`M`), а не добавление (`A`).
Хук разрешает только новые тесты (`git diff --cached --diff-filter=A`) и
`docs/AGENT-LOG.md`, поэтому `CHANGED` содержит этот файл.

Коммит **не создан**. Файл `src/composables/usePlints.test.ts` и этот лог оставлены
в индексе. Нужен `ALLOW_PROTECTED=1 git commit ...` от человека либо сначала
закоммитить удаление файла. Агент `--no-verify`/`ALLOW_PROTECTED=1` не использовал.

---

## Пересоздание `usePlints.test.ts` под актуальный `usePlints.ts` (guard `creating`)

- **Прочитано:** `src/composables/usePlints.ts` (129 строк целиком, коммит `4e2bea7`),
  `git status`/`git log` (коммиты `8cdb5b5`, `4e2bea7`), контракт
  `saveBatchCreates`/`saveUpdate`/`saveDelete` (`src/utils/outbox.ts`), использование в
  `src/views/PlintsView.vue`, `docs/KNOWN-ISSUES.md`.
- **Тестов:** 56 (файл создан заново, 1219 строк)
- **Коммит:** не создан — см. «Статус коммита» ниже
- **Ветка:** `chore/ai-setup`
- **CI:** не проверен (push не выполнялся)

### Что изменилось в исходнике (коммит `4e2bea7`, не мои правки)

1. Добавлен отдельный `const creating = ref(false)` (в возвращаемый API не входит).
   `create()` в начале проверяет `if (creating.value) return`, затем ставит
   `creating.value = true` и `loading.value = true`; в `finally` сбрасывает оба.
2. Guard теперь смотрит на `creating`, а не на `loading`: идущий `load()` больше не
   блокирует `create()`. После ошибки `create()` флаг `creating` сбрасывается в `finally`.
3. Остальное совпадает с предыдущей версией: `create()` в `db.transaction('rw',
   db.plints, db.pairs, db.outbox, db.meta, db.changeLog, callback)`; `pair_count`
   `NaN`/`<= 0` → 1, иначе `Math.min(100, rawCount)`; в цикле `if (pairNumber > 99)
   break`; `pair_count` в `record`/payload сохраняется сырым; `update`/`remove`/`load`
   не менялись.
4. Тип результата `create` — `Promise<PlintRecord | undefined>` (при guard'е
   возвращается `undefined`).

### Что покрыто (56 тестов)

| Группа | Тестов | Проверяет |
|---|---|---|
| Начальное состояние и API | 4 | пустые `items`/`loading`, зависимости (включая `transaction`) не вызываются; ровно 6 членов API (без `creating`); `items`/`loading` — настоящие Vue ref, `computed` видит `load` и `push`; независимость экземпляров |
| `load` — успешная загрузка | 6 | `db.plints.toArray()`, возврат `undefined`, заполнение `items`, `transaction` не вызывается; пустой результат; повторный `load` заменяет; порядок БД; `loading=true` во время запроса и `false` после; старые `items` до ответа |
| `load` — ошибки | 4 | reject `toArray` пробрасывается, `loading` сбрасывается, старые `items` остаются; reject не-Error как есть; восстановление после ошибки; синхронный throw из `toArray` |
| `create` — плинт и пары | 15 | точные `record`/payload/`now`/id и `saveBatchCreates(entries, now)`; `record` — тот же объект в entries; `type` и `pair_count: 2`; нумерация от `max(pair_number)` плинтов этого бокса + 1, другие боксы игнорируются; плинты без пар → старт 0; `pair_count` 0/−5 → 1 пара при сыром значении в record; 101 → 100 пар; 2.5 → 3 пары; `NaN` → минимум 1 пара (исправление бага); после max 99 пары не создаются (исправление бага); max 95 + 10 пар → 96–99 (99 разрешён, 100 — нет); два последовательных `create` продолжают нумерацию; вход не мутируется; `db.transaction('rw', db.plints, db.pairs, db.outbox, db.meta, db.changeLog, callback)` с проверкой аргументов и порядка «transaction → чтение → saveBatchCreates → load»; `loading=true` на время создания, `false` после, `load` не вызван, пока `saveBatchCreates` pending |
| `create` — ошибки | 8 | reject запроса плинтов бокса; reject `pairs.anyOf`; reject `saveBatchCreates`; reject `load` после сохранения (плинт и пара уже в store, `items` пусты); throw `generatePbId` для плинта (транзакция не начинается); throw `generatePbId` для пары (транзакция отклоняется); reject `db.transaction`; после ошибки `saveBatchCreates` guard `creating` сбрасывается — повторный `create` работает (`id-3`, новые транзакция/сохранение). Во всех случаях `loading=false` после ошибки |
| Параллельные вызовы | 3 | два `load`: устаревший ответ перезаписывает свежие `items`, `loading=false` раньше времени (текущее поведение); повторный `create` во время первого `create`: `creating=true` → `undefined`, без новых `generatePbId`/транзакций/сохранений; `create` во время идущего `load` **не блокируется** (guard только `creating`) — создаёт запись, а затем незавершённый `load` перезаписывает `items` устаревшим результатом |
| `update` | 8 | успех: `saveUpdate('plints', id, patch)` с 3 аргументами, затем `load`, возврат `undefined`, `items` обновляются; patch — тот же объект без добавленных полей; пустой патч и `undefined`; `pair_count` в патче сохраняется, но пары не пересоздаются/не удаляются; reject `saveUpdate`; reject `load` после сохранения (store обновлён, `items` старые); нет оптимистичного обновления, `loading=false` во время saveUpdate; пустой id |
| `remove` | 8 | без пар: `pairs.where('plint').equals(id).count()`, `saveDelete('plints', id)`, затем `load`, возврат `undefined`, плинт исчезает; есть пары → ошибка с количеством, saveDelete/load не вызываются; ошибка подсчёта; reject `saveDelete`; reject `load` после удаления (store без плинта, `items` устарели); пустой id; несуществующий id; нет оптимистичного удаления, `loading=false` во время saveDelete |

### Моки

- `vi.mock('@/db')` — `db.plints.toArray()`, `db.plints.where('box').equals(box).toArray()`,
  `db.pairs.where('plint').equals(plintId).toArray()/.count()`,
  `db.pairs.where('plint').anyOf(ids).toArray()`, `db.transaction(...)`; таблицы-заглушки
  `db.outbox`, `db.meta`, `db.changeLog`. In-memory `store.plints`/`store.pairs` через
  `vi.hoisted` (`plintsByBoxToArray`, `pairsByPlintToArray`, `pairsByPlintCount`,
  `pairsByPlintsToArray`, `plintsToArray`).
- `vi.mock('@/utils/outbox')` — `saveBatchCreates` добавляет все записи в store,
  `saveUpdate` сливает патч в плинт, `saveDelete` удаляет плинт.
- `vi.mock('@/utils/id')` — `generatePbId` возвращает `id-1`, `id-2`, …
- В `beforeEach` задано `h.transaction.mockReset().mockImplementation(async (..., callback) => { return await callback() })` —
  мок вызывает переданный последним callback и пробрасывает его результат/ошибку.
- Vue `ref`/`computed` — настоящие; `Date` — `vi.useFakeTimers({ toFake: ['Date'] })`
  с `NOW = '2026-01-02T03:04:05.000Z'`, сброс в `afterEach`.
- `deferred<T>()` — для проверки `loading`, guard и отсутствия оптимистичных изменений;
  `flushPromises()` — чтобы дождаться асинхронных чтений перед `saveBatchCreates`/
  `saveDelete`.

### Самопроверка

| Команда | Результат |
|---|---|
| `npx vitest run src/composables/usePlints.test.ts` | **56 passed** |
| `npm run typecheck` | **0 ошибок**, exit 0 — зелёный |
| `npm run lint` | **0 errors**, 247 warnings, exit 0 — зелёный |

`eslint` по `usePlints.test.ts` — 0 ошибок, 0 предупреждений. `prettier --check` по
новому файлу — чистый. Точечный прогон, typecheck и lint прошли с первого раза.
`npm run test` в этой задаче не запускался (постановка просила точечный прогон,
typecheck и lint); `npm run test`, как и ранее, требует разового расширения доступа
из-за `EPERM` на `spawn` esbuild.

### Наблюдения по актуальному исходнику (не исправлялись)

1. **Guard `creating` не блокирует `create` во время `load()`.** Это соответствует
   исправлению (guard отдельный), но означает, что `create` и `load` могут идти
   одновременно и делить один `loading`: `loading` сбрасывается после create, хотя
   более ранний `load` ещё ждёт; его устаревший ответ затем перезаписывает `items`.
   Зафиксировано тестом.
2. **`loading` при create выставляется вручную и сбрасывается в `finally`**; при
   параллельном `load` возможны преждевременные `false`. `creating` наружу не
   возвращается — UI не может отличить «идёт создание» от обычной загрузки.
3. **`pair_count` в `record`/payload остаётся сырым** (`NaN`, `0`, `-5`, `101`, `2.5`),
   а фактически пар создаётся 1 / 1 / 100 / 3 соответственно. Тесты фиксируют факт.
4. **При лимите 99 создание завершается тихо:** плинт возвращается, пары не создаются,
   ошибки/предупреждения нет. Тест фиксирует 0 пар и 1 вызов `generatePbId`.
5. **`update` с `pair_count`** сохраняет поле, но пары не пересоздаёт и не удаляет.
6. **`update`/`remove` не имеют guard'а и не выставляют `loading`/`creating`** —
   повторный вызов возможен; `save*` + `load` не атомарны, при ошибке `load` после
   успешного сохранения `items` устаревают.
7. **Осталась гонка параллельных `load()`** (KNOWN-ISSUES № 5) — тест документирует.
8. **Type Safety:** остались `as PlintRecord[]`, `as Record<string, any>`; не менялись.

### Статус коммита: ЗАБЛОКИРОВАН pre-commit-хуком

Попытка штатного коммита
`test(usePlints): пересоздать тесты под guard creating и актуальные лимиты` отклонена:

```
ОТКЛОНЕНО: агенту разрешены только новые *.test.ts и docs/AGENT-LOG.md

Правка существующих тестов (разрешено только добавление):
  - src/composables/usePlints.test.ts
```

Причина: `src/composables/usePlints.test.ts` есть в HEAD (коммит `8cdb5b5`, вошёл в
историю; текущий HEAD — `4e2bea7`). Пользователь удалил файл только в рабочем дереве —
удаление не закоммичено. После пересоздания Git классифицирует файл как изменение
(`M`), а не добавление (`A`). Хук разрешает только новые тесты
(`git diff --cached --diff-filter=A`) и `docs/AGENT-LOG.md`, поэтому `CHANGED`
содержит этот файл.

Коммит **не создан**. `src/composables/usePlints.test.ts` и этот лог оставлены
в индексе. Нужен `ALLOW_PROTECTED=1 git commit ...` от человека либо сначала
закоммитить удаление файла. Агент `--no-verify`/`ALLOW_PROTECTED=1` не использовал.

---

## Повторное воссоздание `usePlints.test.ts` после удаления файла пользователем

- **Прочитано:** `src/composables/usePlints.ts` (129 строк, коммит `4e2bea7` — без
  изменений с предыдущей задачи), `git status`/`git log`, `src/utils/outbox.ts`,
  `src/views/PlintsView.vue`.
- **Тестов:** 56 (файл 1219 строк). Восстановлен в рабочем дереве из HEAD (`d9948a6`) —
  это предыдущая проверенная версия под тот же `usePlints.ts`; после восстановления
  заново прогнаны все проверки (файл в рабочем дереве был удалён, удаление лежало
  в индексе как staged `D`).
- **Коммит:** `634edcf` — `test(usePlints): восстановить тесты под актуальный composable`
  (в коммит вошёл только `docs/AGENT-LOG.md`: восстановленный `usePlints.test.ts`
  совпал с HEAD `d9948a6` байт-в-байт, поэтому изменений файла не было; сам файл
  находится в HEAD и в рабочем дереве)
- **Ветка:** `chore/ai-setup`
- **CI:** не проверен (push не выполнялся)

### Самопроверка (повторная, после восстановления)

| Команда | Результат |
|---|---|
| `npx vitest run src/composables/usePlints.test.ts` | **56 passed** |
| `npm run typecheck` | **0 ошибок**, exit 0 — зелёный |
| `npm run lint` | **0 errors**, 247 warnings, exit 0 — зелёный |

`prettier --check src/composables/usePlints.test.ts` — чисто (1219 строк, 56 `it(`).
Содержимое и покрытие соответствуют записи выше: load (успех + ошибки), create
(успех, `type`, нумерация от max+1 в боксе, `pair_count` 0/−5/101/2.5/`NaN`, лимит
`pair_number` 99, транзакция с проверкой аргументов и порядка, `loading`), guard
`creating` (повторный вызов → `undefined` без записей; после ошибки флаг
сбрасывается), `create` во время `load` не блокируется, update, remove (включая
запрет при наличии пар), ошибки и параллельные вызовы. Моки: `vi.hoisted` с
`transaction`, `plintsByBoxToArray`, `pairsByPlintToArray`, `pairsByPlintCount`,
`pairsByPlintsToArray`; `vi.mock('@/db')`, `vi.mock('@/utils/outbox')`,
`vi.mock('@/utils/id')`; в `beforeEach` `h.transaction.mockImplementation` вызывает
callback.

### Состояние индекса

В индексе на момент задачи уже находились staged-изменения пользователя: удаления
нескольких `docs/*.md` и `src/composables/usePlints.test.ts`, изменение
`docs/HANDOFF-CHAT.md`; они не откатывались и не коммитились мной. После
восстановления тест снова стал `M` относительно HEAD (файл есть в HEAD `d9948a6`).

### Статус коммита: СОЗДАН

Коммит `634edcf` — `test(usePlints): восстановить тесты под актуальный composable`
создан штатно (без `--no-verify`/`ALLOW_PROTECTED`). В него вошёл только
`docs/AGENT-LOG.md` (+46 строк): восстановленный `src/composables/usePlints.test.ts`
оказался идентичен версии из HEAD (`d9948a6`), поэтому Git не увидел изменений в
нём, и хук (разрешающий `docs/AGENT-LOG.md` и новые тесты) пропустил коммит.
Файл `usePlints.test.ts` присутствует в HEAD (`d9948a6`) и в рабочем дереве.

Остальные staged-изменения пользователя (удаления `docs/*.md`, изменение
`docs/HANDOFF-CHAT.md`) не входили в коммит и остались в индексе; `docs/QUICK-START.md`
остался неотслеживаемым. Push и CI не выполнялись.

---

## Исправление `useCrud.ts`: флаги `saving`/`deleting` и guard'ы (KNOWN-ISSUES № 4 и 10)

- **Изменён только:** `src/composables/useCrud.ts` (44 → 66 строк) — по прямому указанию
  пользователя; исходник **не закоммичен** (постановка запрещает его коммитить, это
  делает человек).
- **Прочитано:** `src/composables/useCrud.ts` (44 строки целиком),
  `src/composables/useCrud.test.ts` (только чтение, без правок),
  `docs/KNOWN-ISSUES.md` (пункты 4 и 10).
- **Diff (кратко):**
  - добавлены `const saving = ref(false)` и `const deleting = ref(false)`;
  - `create`: `if (saving.value) return; saving.value = true; try { ... } finally { saving.value = false }`;
  - `update`: `if (saving.value) return; saving.value = true; try { ... } finally { saving.value = false }`;
  - `remove`: `if (deleting.value) return; deleting.value = true; try { ... } finally { deleting.value = false }`;
  - возврат: `{ items, loading, saving, deleting, load, create, update, remove }`;
  - `load`, сигнатуры, вызовы `saveCreate`/`saveUpdate`/`saveDelete` и `load()` после них
    не менялись; гонки `load`, реактивность `collection` и `as any` не трогались.

### Проверки

| Команда | Результат |
|---|---|
| `npm run test` | **621 passed, 1 failed (622 теста, 26 файлов)** |
| `npm run typecheck` | **4 ошибки**, все в `src/composables/useCrud.test.ts` |

**Упавший тест:** `src/composables/useCrud.test.ts` → `useCrud: начальное состояние и
API > возвращает ровно шесть членов API`. Ожидает старый набор из 6 ключей, а получил
8: к `create, items, load, loading, remove, update` добавились `deleting` и `saving`.
Все остальные 43 теста `useCrud.test.ts` и остальные 25 файлов — зелёные. Тест не
менялся (запрещено постановкой); нужна отдельная задача обновления тестов.

**Ошибки typecheck** — все в `src/composables/useCrud.test.ts`, в исходниках и views
ошибок нет:
- строки 449, 450: TS18048 `'record' is possibly 'undefined'` (`record.created`,
  `record.updated`);
- строки 500, 501: TS18048 `'first' is possibly 'undefined'`, `'second' is possibly
  'undefined'` (`first.id`, `second.id`).

Причина: `create` при повторном вызове возвращает `undefined`, поэтому его тип стал
`Promise<T | undefined>`. По инструкции вызывающий код/тесты не чинил.

### Наблюдения

- Начальный `return` в `create`/`update`/`remove` возвращает `undefined` — ожидаемо.
  `update`/`remove` остались `Promise<void>`, `create` стал `Promise<T | undefined>`.
- `saving` общий для `create` и `update`: пока идёт одно, второе возвращает `undefined`.
  `deleting` отдельный для `remove`; `remove` не блокируется `saving` и наоборот.
- Флаги сбрасываются в `finally` и локальны для экземпляра `useCrud`.
- `load()` не выставляет и не проверяет `saving`/`deleting`; гонки `load` не менялись.

### Статус коммита

`src/composables/useCrud.ts` оставлен в рабочем дереве незакоммиченным (по указанию).
Запись журнала закоммичена отдельно: `docs(agent): зафиксировать guard'ы saving/deleting в useCrud`.

---

## Новый `src/composables/useCrud.test.ts` под актуальный `useCrud.ts` (saving/deleting)

- **Прочитано:** `src/composables/useCrud.ts` (64 строки, коммит `0d08a99` — guard'ы
  `saving`/`deleting`), `git log`/`git status`, `docs/KNOWN-ISSUES.md` (пункты 4 и 10).
  Старый тест удалён коммитом `6f6a0de`; файл создан заново.
- **Тестов:** 54 (новый файл `src/composables/useCrud.test.ts`, 1125 строк)
- **Коммит:** `test(useCrud): покрыть guard'ы saving/deleting и новый API`
  (создаётся этим коммитом; только новый тест + этот лог)
- **Ветка:** `chore/ai-setup`
- **CI:** не проверен (push не выполнялся)

### Что покрыто (54 теста)

| Группа | Тестов | Проверяет |
|---|---|---|
| Начальное состояние и API | 5 | `items`/`loading`/`saving`/`deleting` пусты/false, зависимости не вызываются; **наличие** всех 8 членов API через `objectContaining` и `arrayContaining` (без проверки точного количества); все четыре состояния — настоящие Vue ref, `computed` следит за `load` и `push`; независимость двух экземпляров, включая `saving`/`deleting`; `collection` фиксируется строкой |
| `load` — успешная загрузка | 7 | `db.table(collection).toArray()`, возврат `undefined`, заполнение `items`, `saving`/`deleting` остаются false; пустой результат; повторный `load` заменяет; порядок БД без сортировки; две разные коллекции; `loading=true` во время запроса и `false` после (`computed`); старые `items` видны до ответа |
| `load` — ошибки | 5 | reject `toArray` пробрасывается, `loading` сбрасывается, старые `items` остаются; reject не-Error как есть; восстановление после ошибки; синхронный throw из `db.table`; синхронный throw из `toArray` |
| `create` | 10 | точные `record`/payload/`now`/id и `saveCreate(collection, record, payload, now)`; `record` — тот же объект, payload без `created`/`updated`; `saveCreate` до `load`; `items` обновлён; пустые строки/`null`/`undefined` не нормализуются; вход не мутируется; пустой `data`; `created`/`updated` из data перезаписываются в record, но сохраняются в payload; во время `saveCreate` `saving=true`, `loading=false`, затем `saving=false`; два последовательных create (id-1, id-2); throw `generatePbId`; reject `saveCreate`; reject `load` после сохранения (record уже в store) — во всех ошибках `saving=false` |
| `update` | 9 | успех: `saveUpdate(collection, id, patch)` с 3 аргументами, затем `load`, возврат `undefined`, `items` обновляются; patch тем же объектом без добавленных полей; пустой патч и `undefined`-значения; несуществующий id; reject `saveUpdate`; reject `load` после сохранения; во время `saveUpdate` `saving=true`, `loading=false`, нет оптимистичного обновления; пустой id; два update подряд |
| `remove` | 8 | успех: `saveDelete(collection, id)`, затем `load`, возврат `undefined`, запись исчезает; порядок `saveDelete` → load; reject `saveDelete`; reject `load` после удаления (store без записи, `items` устарели); пустой id; несуществующий id; во время `saveDelete` `deleting=true`, `saving=false`, нет оптимистичного удаления; два последовательных remove |
| Guard'ы `saving`/`deleting` | 10 | повторный create во время pending `saveCreate` → `undefined`, `saveCreate` и `generatePbId` по 1 разу; повторный update во время pending `saveUpdate` → `undefined`, `saveUpdate` 1 раз; **create и update делят `saving`** в обе стороны (update во время create и create во время update возвращают `undefined`, соответствующий save* не вызывается); повторный remove во время pending `saveDelete` → `undefined`, `saveDelete` 1 раз; **remove не блокирует create** (`deleting=true`, `saving=false`, create проходит); **create не блокирует remove** (remove проходит при `saving=true`); после ошибок `saveCreate`/`saveUpdate`/`saveDelete` флаг сбрасывается в `finally` и следующий вызов проходит |

### Моки

- `vi.mock('@/db')` — `db.table(collection).toArray()`; in-memory
  `store.rowsByCollection` через `vi.hoisted`, выборки возвращают копии записей.
- `vi.mock('@/utils/outbox')` — `saveCreate` (push), `saveUpdate` (merge patch),
  `saveDelete` (filter) работают с тем же store, поэтому проверяется связка
  «сохранение → load → items».
- `vi.mock('@/utils/id')` — `generatePbId` возвращает `id-1`, `id-2`, …
- `vi.hoisted` возвращает `table`, `toArray`, `saveCreate`, `saveUpdate`, `saveDelete`,
  `generatePbId`, `db`, `store`.
- Vue `ref`/`computed` — настоящие; `Date` — `vi.useFakeTimers({ toFake: ['Date'] })`
  с `NOW = '2026-01-02T03:04:05.000Z'`, сброс в `afterEach`.
- `deferred<T>()` — pending-промисы для `saveCreate`/`saveUpdate`/`saveDelete` (проверка
  guard'ов, флагов и отсутствия оптимистичных изменений); хелперы `pushRecord`,
  `mergeRecord`, `deleteRecord`.
- `mustBeDefined<T>(value)` — вызывает `expect(value).toBeDefined()` и сужает
  `T | undefined` до `T`, чтобы не обращаться к полям `record` без проверки.

### Самопроверка

| Команда | Результат |
|---|---|
| `npx vitest run src/composables/useCrud.test.ts` | **54 passed** |
| `npm run test` | **632 passed (26 файлов)** — зелёный |
| `npm run typecheck` | **0 ошибок**, exit 0 — зелёный |

`prettier --check src/composables/useCrud.test.ts` — чисто. Точечный прогон, полный
`npm run test` и typecheck прошли с первого раза. `npm run lint` в этой задаче не
запускался (постановка требовала `npm run test` и `npm run typecheck`);
`npm run test`, как и ранее, требует разового расширения доступа из-за `EPERM` на
`spawn` esbuild.

### Наблюдения

- `create` теперь возвращает `Promise<T | undefined>`; при срабатывании guard'а —
  `undefined`. Тесты не обращаются к полям без `mustBeDefined` (`expect(...).toBeDefined()`).
- `saving` общий для `create` и `update`, `deleting` — только для `remove`; флаги
  локальны для экземпляра и сбрасываются в `finally` при ошибках.
- `load` по-прежнему не участвует в guard'ах и не выставляет `saving`/`deleting`;
  гонка параллельных `load` не входила в задачу (KNOWN-ISSUES № 5).
- Во время `saveCreate`/`saveUpdate`/`saveDelete` `loading=false`; `loading` меняется
  только внутри `load()`. Отдельные `saving`/`deleting` доступны снаружи как refs.
- `as any`/`as Record<string, any>` в `useCrud.ts` не трогались (отдельная задача).

---

## Guard от двойного клика в `useCableCoreForm.submit()` (KNOWN-ISSUES № 4)

- **Изменён только:** `src/composables/useCableCoreForm.ts` (по прямому указанию
  пользователя). Исходник **не закоммичен** — правку коммитит человек.
- **Diff:** в `async function submit(): Promise<void> {` добавлена первая строка
  `if (saving.value) return` перед проверкой `core_number`. Больше ничего не менялось:
  alert'ы, валидации `fullPairs`, `saveCreate`/`saveUpdate`, `try/finally` и `catch` —
  как были. Сигнатура `Promise<void>` не менялась (ранний `return` даёт `undefined`/void).
- **Прочитано:** `src/composables/useCableCoreForm.ts` (188 строк целиком).
- **Проверки:**

| Команда | Результат |
|---|---|
| `npm run test` | **632 passed (26 файлов)** — зелёный |
| `npm run typecheck` | **0 ошибок**, exit 0 — зелёный |

- `useCableCoreForm.test.ts` не менялся (26 тестов проходят); тесты на guard — отдельная
  задача. `npm run lint` в этой задаче не запускался (не входил в проверки).
- **Наблюдения:** при `saving=true` повторный `submit()` теперь сразу возвращает
  `undefined`, не доходя до валидаций/alert'ов и не запуская `saveCreate`/`saveUpdate`/
  `reload`. Первый вызов по-прежнему сбрасывает `saving` в `finally`. Guard локальный
  для экземпляра; `saving` не участвует в `openCreate`/`openEdit`/`cancelForm`.
- **Коммит журнала:** `docs(agent): зафиксировать guard submit в useCableCoreForm`
  (только `docs/AGENT-LOG.md`; `useCableCoreForm.ts` оставлен в рабочем дереве).

---

## Guard от двойного клика в `useCableRows`: `removeSelectedRows()` и `removeCore()`

- **Изменён только:** `src/composables/useCableRows.ts` (по прямому указанию
  пользователя). Исходник **не закоммичен** — правку коммитит человек.
- **Diff:** первыми строками обеих функций (до проверки `deps.isAdmin()`) добавлено
  по `if (deletingRows.value) return`:
  - `removeSelectedRows()` — в начало после сигнатуры;
  - `removeCore(row)` — в начало после сигнатуры.
  Больше ничего не менялось: alert'ы, confirm'ы, циклы, `try/finally`, `catch` — как были.
  Сигнатуры `Promise<void>` не менялись (ранний `return` даёт `undefined`/void).
- **Прочитано:** `src/composables/useCableRows.ts` (177 строк целиком).
- **Проверки:**

| Команда | Результат |
|---|---|
| `npm run test` | **632 passed (26 файлов)** — зелёный |
| `npm run typecheck` | **0 ошибок**, exit 0 — зелёный |

- `useCableRows.test.ts` не менялся (31 тест проходит); тесты на guard — отдельная
  задача. `npm run lint` в этой задаче не запускался (не входил в проверки).
- **Наблюдения:** при `deletingRows=true` повторный вызов любой из двух функций сразу
  возвращает `undefined` — до проверки прав, alert'ов, confirm'ов и `saveDelete`.
  Флаг общий для обеих функций: массовое удаление блокирует `removeCore` и наоборот.
  Первый вызов по-прежнему сбрасывает `deletingRows` в `finally`.
- **Коммит журнала:** `docs(agent): зафиксировать guard удаления в useCableRows`
  (только `docs/AGENT-LOG.md`; `useCableRows.ts` оставлен в рабочем дереве).

---

## Guard от двойного клика в `useCableBatch`: `submitBatch()` и `fillLegacyPairs()`

- **Изменён только:** `src/composables/useCableBatch.ts` (по прямому указанию
  пользователя). Исходник **не закоммичен** — правку коммитит человек.
- **Diff:** первыми строками обеих функций добавлено:
  - `fillLegacyPairs()` — `if (legacyFilling.value) return` перед
    `deps.getLegacyCompanions()`;
  - `submitBatch()` — `if (batchSaving.value) return` перед проверкой
    `batch.value.from_plint`.
  Больше ничего не менялось: валидации, confirm'ы, `try/finally`, логика — как были.
  Сигнатуры `Promise<void>` не менялись (ранний `return` даёт `undefined`/void).
- **Прочитано:** `src/composables/useCableBatch.ts` (321 строка, функции
  `fillLegacyPairs`/`submitBatch`).
- **Проверки:**

| Команда | Результат |
|---|---|
| `npm run test` | **632 passed (26 файлов)** — зелёный |
| `npm run typecheck` | **0 ошибок**, exit 0 — зелёный |

- `useCableBatch.test.ts` не менялся (39 тестов проходят); тесты на guard'ы —
  отдельная задача. `npm run lint` в этой задаче не запускался (не входил в проверки).
- **Наблюдения:** при `legacyFilling=true` повторный `fillLegacyPairs()` сразу
  возвращает `undefined` (не вызывает `getLegacyCompanions`, confirm, `saveBatchCreates`);
  при `batchSaving=true` повторный `submitBatch()` сразу возвращает `undefined`
  (не показывает alert'ы валидации, не читает `batchPlan`, не вызывает
  `saveBatchCreates`). Флаги разные и не блокируют друг друга; сбрасываются в `finally`.
- **Коммит журнала:** `docs(agent): зафиксировать guard'ы submitBatch и fillLegacyPairs
  в useCableBatch` (только `docs/AGENT-LOG.md`; `useCableBatch.ts` оставлен в рабочем
  дереве).

---

## Вынос глобальных стилей из `App.vue` в `src/assets/global.css`

Дата: 2026-12-29

- **Прочитано:** `src/App.vue` (441 строка целиком), `src/main.ts`,
  `src/assets/theme.css`, `.git-hooks/pre-commit`, `docs/AGENT-LOG.md` (хвост).
- **Изменения по прямому указанию пользователя:**
  - создан `src/assets/global.css` — весь блок `<style>` из `App.vue` без тегов;
  - в `src/main.ts` добавлен `import './assets/global.css'` после
    `import './assets/theme.css'`;
  - `src/App.vue` не изменялся (`git diff -- src/App.vue` пуст).
- **Замены цветов (14 вхождений; `#ffffff` в исходнике нет — 0 замен):**

| Было | Стало | Вхождений |
|---|---|---:|
| `#f5f5f5` | `var(--bg-primary)` | 1 |
| `#ffffff` | `var(--bg-secondary)` | 0 |
| `#222` | `var(--text-primary)` | 1 |
| `#475569` | `var(--text-secondary)` | 1 |
| `#e5e7eb` | `var(--border-color)` | 2 |
| `#1e40af` | `var(--accent-color)` | 3 |
| `#fee2e2` | `var(--danger-bg)` | 2 |
| `#991b1b` | `var(--danger-text)` | 2 |
| `#dcfce7` | `var(--success-bg)` | 1 |
| `#166534` | `var(--success-text)` | 1 |

- **Нюанс `#fff`:** белый в `App.vue` записан сокращением `#fff` (7 вхождений),
  а в маппинге указан только `#ffffff`. По правилу «остальные цвета оставь как есть»
  `#fff` не заменялся; кроме того, часть вхождений — белый текст сайдбара и ссылки
  входа, который должен оставаться белым. Решение по `#fff` — за человеком.
- **Diff `src/main.ts`:** были добавлены только строки импорта (в рабочем дереве до
  задачи уже был незакоммиченный `import './assets/theme.css'`; он сохранён):

```diff
 import { createApp } from 'vue'
 import App from './App.vue'
+import './assets/theme.css'
+import './assets/global.css'
 import router from './router'
```

  Заодно убран случайный BOM в начале файла (запись без BOM, как требует AGENTS.md).
- **Проверки:**

| Команда | Результат |
|---|---|
| `npm run typecheck` | **0 ошибок**, exit 0 — зелёный |
| `npm run test` | **632 passed (26 файлов)** — зелёный |

  `npm run test` в песочнице DSH падает до старта с `spawn EPERM` (esbuild), поэтому
  запускался с разовым расширением доступа — как и в предыдущих частях работы.
  `npm run lint` не запускался (в проверки задачи не входил, а скрипт делает `--fix`).
- **Не закоммичено намеренно:** `src/assets/global.css` и `src/main.ts` — их коммитит
  человек по условию задачи. Также не тронуты уже существовавшие неотслеживаемые
  `src/assets/theme.css` и пустой `src/assets/responsive.css`.
- **Коммит журнала:** `docs(agent): зафиксировать вынос глобальных стилей в global.css`
  (только `docs/AGENT-LOG.md`).
- **CI:** не проверен (push не выполнялся).
- **Статус:** выполнено, проверки зелёные.

---

## Переключатель светлой/тёмной темы в `src/App.vue`

Дата: 2026-12-29

- **Прочитано:** `src/App.vue` (441 строка целиком), `src/main.ts`,
  `src/assets/theme.css`, `src/assets/global.css` (первые/последние строки),
  `docs/AGENT-LOG.md` (хвост), состояние git.
- **Изменён только:** `src/App.vue` (по прямому указанию пользователя). Исходник
  **не закоммичен** — правку коммитит человек.
- **Что добавлено:**
  - в `<script setup>`: импорт `onMounted, ref, watch` из `vue`;
    `const theme = ref<'light' | 'dark'>('light')`;
    `onMounted` читает `localStorage.getItem('theme')` с fallback `'light'` и вызывает
    `document.documentElement.setAttribute('data-theme', theme.value)`;
    `watch(theme, ...)` обновляет `data-theme` и сохраняет значение в `localStorage`;
    функция `toggleTheme()` переключает `light` ↔ `dark`;
  - в `<header class="topbar">` сразу после `<div class="topbar-spacer"></div>` добавлена
    кнопка `.theme-toggle` с `@click="toggleTheme"`, подсказкой и иконкой 🌙/☀️;
  - в конце файла добавлен отдельный блок `<style scoped>` с правилами `.theme-toggle`
    и `.theme-toggle:hover` (цвета через `--bg-secondary`, `--border-color`,
    `--text-primary`).
- **Решение по `scoped`:** существующий в `App.vue` большой блок `<style>` остался
  без `scoped`, так как его ещё не удалили (предыдущий шаг только вынес копию в
  `global.css`). Делать его `scoped` нельзя: селекторы `body` и `*` перестали бы
  быть глобальными, а старые хардкод-цвета получили бы приоритет над `global.css`.
  Поэтому стили переключателя вынесены в новый `<style scoped>` — Vue SFC допускает
  несколько блоков `<style>`.
- **Проверки:**

| Команда | Результат |
|---|---|
| `npm run typecheck` | **0 ошибок**, exit 0 — зелёный |
| `npm run test` | **632 passed (26 файлов)** — зелёный |

  `npm run test` запускался с разовым расширением доступа из-за `spawn EPERM` (esbuild)
  в песочнице DSH. `npm run lint` не запускался (в проверки не входил, скрипт делает
  `--fix`). Тесты для UI-фичи не писались.
- **Другие файлы:** не изменялись; `src/assets/global.css`, `src/assets/theme.css`,
  `src/assets/responsive.css` и `src/main.ts` не тронуты.
- **Коммит журнала:** `docs(agent): зафиксировать переключатель темы в App.vue`
  (только `docs/AGENT-LOG.md`).
- **CI:** не проверен (push не выполнялся).
- **Статус:** выполнено, проверки зелёные.

---

## Замена оставшихся хардкод-цветов в `src/assets/global.css`

Дата: 2026-12-29

- **Прочитано:** `src/assets/global.css` (243 строки целиком), `src/assets/theme.css`
  (56 строк, включая незакоммиченные новые переменные), состояние git, хвост журнала.
- **Изменён только:** `src/assets/global.css` (по прямому указанию пользователя).
  Исходник **не закоммичен** — правку коммитит человек. Структура CSS и селекторы
  не менялись, заменены только значения цветов.
- **Таблица замен (22 hex-вхождения):**

| Было | Стало | Вхождений |
|---|---|---:|
| `#1e293b` | `var(--sidebar-bg)` | 1 |
| `#334155` | `var(--sidebar-hover)` | 2 |
| `#cbd5e1` | `var(--sidebar-text)` | 3 |
| `#fff` в сайдбаре (`aside color`, активная ссылка) | `var(--sidebar-text-active)` | 2 |
| `#fff` в фонах (`.topbar`, `.sync-issues-modal`, кнопки модалки, `.logout-btn`) | `var(--bg-secondary)` | 4 |
| `#fff` в `.login-link color` | `var(--accent-text)` | 1 |
| `#fef3c7` | `var(--warning-bg)` | 1 |
| `#92400e` | `var(--warning-text)` | 1 |
| `#fbbf24` | `var(--warning-accent)` | 1 |
| `#78350f` | `var(--warning-text-dark)` | 1 |
| `#dbeafe` | `var(--info-bg)` | 1 |
| `#1e40af` | `var(--accent-color)` (уже было заменено ранее) | 0 |
| `#e2e8f0` | `var(--border-light)` | 1 |
| `#374151` | `var(--text-muted)` | 1 |
| `#b45309` | `var(--text-orange)` | 1 |
| `#f1f5f9` | `var(--bg-hover)` | 1 |

  После замен hex-цветов в `global.css` не осталось. Два `rgba(...)`
  (фон `.modal-backdrop` и тень `.sync-issues-modal`) оставлены как есть — их в
  маппинге нет.
- **Нюансы маппинга:**
  - в `.login-link` не было `#fff` в `background` (там уже `var(--accent-color)`);
    заменён единственный `#fff` — в `color`, на `var(--accent-text)`;
  - в `.logout-btn:hover` не было `#fff`: там был `#f1f5f9`, заменённый по маппингу
    на `var(--bg-hover)`;
  - `.topbar` и кнопки модалки (`modal-heading button`, `issue-actions button`) имели
    `#fff` в `background`, хотя в списке «Важно» отдельно не перечислялись; как фоновые
    поверхности переведены на `var(--bg-secondary)`.
- **Наблюдения для человека (не исправлялись, маппинг выполнен буквально):**
  1. `.user-email { color: var(--sidebar-hover) }`: в тёмной теме `--sidebar-hover`
     (`#1e293b`) совпадает с фоном топбара `--bg-secondary` (`#1e293b`) — текст почты
     может стать невидимым. Возможно, здесь нужен `var(--text-primary)`.
  2. `#cbd5e1` в рамках кнопок (`modal-heading button`, `issue-actions button`,
     `.logout-btn`) заменён на `var(--sidebar-text)` по буквальному маппингу; в тёмной
     теме это светлый `#94a3b8`. В `theme.css` есть подходящая `--border-medium`, но она
     в маппинге не указана и осталась неиспользованной.
  3. `--info-text` также осталась неиспользованной: `.role-editor color` уже был
     `var(--accent-color)` с предыдущего шага, менять его задача не требовала.
- **Проверки:**

| Команда | Результат |
|---|---|
| `npm run typecheck` | **0 ошибок**, exit 0 — зелёный |
| `npm run test` | **632 passed (26 файлов)** — зелёный |

  `npm run test` запускался с разовым расширением доступа из-за `spawn EPERM` (esbuild)
  в песочнице DSH. `npm run lint` не запускался. Тесты не писались.
- **Другие файлы:** не изменялись. `src/assets/theme.css` уже был изменён в рабочем
  дереве до задачи (новые переменные темы) — не тронут; `src/App.vue`, `src/main.ts`,
  `src/assets/responsive.css` не трогались.
- **Коммит журнала:** `docs(agent): зафиксировать замену цветов в global.css`
  (только `docs/AGENT-LOG.md`).
- **CI:** не проверен (push не выполнялся).
- **Статус:** выполнено, проверки зелёные.

---

## CSS-спиннеры в кнопках с флагами загрузки во view

Дата: 2026-12-29

- **Прочитано:** `src/views/CableDetailView.vue` (606 строк целиком),
  `src/views/CablesView.vue` (363 строки целиком), `src/views/UsersView.vue`
  (366 строк целиком), `src/assets/global.css` (определение `.spinner`),
  состояние git, хвост журнала.
- **Изменены только:** `src/views/CableDetailView.vue`, `src/views/CablesView.vue`,
  `src/views/UsersView.vue` (по прямому указанию пользователя). Исходники
  **не закоммичены** — правки коммитит человек. Тесты не писались.
- **Что сделано:**
  - `CableDetailView.vue`:
    - кнопка сохранения жилы (`:disabled="saving"`) — добавлен
      `<span v-if="saving" class="spinner"></span>`;
    - кнопка массового создания (`:disabled="batchSaving || batchCount === 0"`) —
      добавлен `<span v-if="batchSaving" class="spinner"></span>`;
    - кнопка `legacyFilling` («Дозаполнение…») — добавлен спиннер по `v-if="legacyFilling"`;
    - кнопка `deletingRows` («Удаление…») — добавлен спиннер по `v-if="deletingRows"`;
    - остальные элементы с `:disabled="deletingRows"` (чекбоксы и `.btn-link` «Удалить»)
      не менялись: их текст при disabled не меняется.
  - `CablesView.vue`: в кнопку сохранения добавлен спиннер; fallback-текст
    заменён с «Создать» на «Добавить» согласно заданию.
  - `UsersView.vue`: в кнопку сохранения добавлен спиннер, текст при `saving`
    изменён с «Создание…» на «Сохранение…», fallback — с «Создать» на «Добавить».
- **Отклонение от буквального сниппета:** в `UsersView.vue` нет состояния
  `editingId` (форма только создаёт пользователей), поэтому ветка
  `editingId ? 'Сохранить' : ...` не добавлялась — иначе `vue-tsc` упал бы.
  Итог: `{{ saving ? 'Сохранение…' : 'Добавить' }}`.
- **Форматирование:** строки оставлены однострочными, как в задании.
  `npx prettier --check` предупреждает о длинных строках в `CableDetailView.vue`
  и `CablesView.vue`; автоформат не применялся (в CI Prettier не запускается).
- **Проверки:**

| Команда | Результат |
|---|---|
| `npm run typecheck` | **0 ошибок**, exit 0 — зелёный |
| `npm run test` | **632 passed (26 файлов)** — зелёный |
| `npx eslint` по трём view | **0 errors**, 20 warnings (все старые) |

  `npm run test` запускался с разовым расширением доступа из-за `spawn EPERM` (esbuild)
  в песочнице DSH. `npm run lint` (с `--fix`) не запускался.
- **Другие файлы:** не изменялись. `src/assets/global.css` уже был изменён в рабочем
  дереве до задачи (добавлен `.spinner`) — не тронут.
- **Коммит журнала:** `docs(agent): зафиксировать спиннеры в кнопках view`
  (только `docs/AGENT-LOG.md`).
- **CI:** не проверен (push не выполнялся).
- **Статус:** выполнено, проверки зелёные.

---

## Адаптивная вёрстка в `src/assets/responsive.css`

Дата: 2026-12-29

- **Прочитано:** `src/assets/global.css` (259 строк), `src/views/CablesView.vue`
  (363 строки целиком), классы форм/таблиц/модалок в `src/views/*.vue`,
  `src/assets/theme.css`, `src/main.ts`, `index.html`, конфиг CI/Prettier.
- **Изменён только:** `src/assets/responsive.css` (был пустым, 0 байт) — по прямому
  указанию пользователя. Vue-файлы и `src/main.ts` не менялись. Файл **не закоммичен** —
  правку коммитит человек. Тесты не писались.
- **Содержимое:**
  - `html, body { overflow-x: hidden; max-width: 100vw; }`;
  - `#app, .app-layout, .content` — `min-width: 0; max-width: 100%`;
  - `< 768px`: `.content` padding `0.75rem`; таблицы `display: block; overflow-x: auto;
    white-space: nowrap`; `.create-form`, `.form-actions` и другие формы/панели —
    колонка + `width: 100%`; текстовые поля/селекты/кнопки — `width: 100%`
    (чекбоксы и радиокнопки исключены); модалки: `.modal-backdrop` padding `0.5rem`,
    `.sync-issues-modal`/`.admin-modal` `width: 95vw; max-height: 90vh`;
  - 480–768px и <480px: отдельные уточнения отступов/переносов топбара;
  - 768–1024px: `.content` padding `1.25rem`, таблицы со скроллом, flex-панели с переносом;
  - 1024–1440px: `.content` padding `1.75rem`;
  - >1440px: `.content { width: 100%; max-width: 1600px; margin: 0 auto; padding: 2rem; }`;
  - фоны/границы — через `--bg-secondary`, `--border-color`, `--text-primary`.
- **Важно:** `src/assets/responsive.css` пока **не импортируется** в `src/main.ts`
  (там подключены только `theme.css` и `global.css`). По условию задачи менялся только
  CSS, поэтому импорт не добавлял. Чтобы стили заработали, человеку нужно добавить
  `import './assets/responsive.css'` после `import './assets/global.css'`.
- **Проверки:**

| Команда | Результат |
|---|---|
| `npm run typecheck` | **0 ошибок**, exit 0 — зелёный |
| `npm run test` | **632 passed (26 файлов)** — зелёный |
| `npx prettier --check src/assets/responsive.css` | чисто |

  `npm run test` запускался с разовым расширением доступа из-за `spawn EPERM` (esbuild)
  в песочнице DSH. `npm run lint` не запускался. Тесты не писались.
- **Другие файлы:** `src/assets/global.css` уже был изменён в рабочем дереве до задачи
  (`.spinner`) — не тронут; Vue-файлы, `theme.css`, `main.ts` не менялись.
- **Коммит журнала:** `docs(agent): зафиксировать адаптивную вёрстку в responsive.css`
  (только `docs/AGENT-LOG.md`).
- **Примечание:** заодно исправлен порядок последних четырёх разделов журнала
  (вынос стилей → переключатель темы → замена цветов → спиннеры → адаптивность);
  содержимое разделов не менялось.
- **CI:** не проверен (push не выполнялся).
- **Статус:** выполнено, проверки зелёные.

---

## Закрытие боковой панели на мобильных в `src/App.vue`

Дата: 2026-12-29

- **Прочитано:** `src/App.vue` (481 строка целиком), состояние git, хвост журнала.
- **Изменён только:** `src/App.vue` (по прямому указанию пользователя). Исходник
  **не закоммичен** — правку коммитит человек. Тесты не писались.
- **Что сделано:**
  - всем девяти `<RouterLink>` внутри `<aside>` добавлен `@click="sidebarOpen = false"`
    (ссылка «Войти» в топбаре не менялась);
  - сразу после `</aside>` и перед `<main>` добавлен
    `<div v-if="sidebarOpen" class="sidebar-overlay" @click="sidebarOpen = false"></div>`;
  - в `<style scoped>` добавлены `.sidebar-overlay` (`position: fixed; inset: 0;
    background: rgba(0, 0, 0, 0.5); z-index: 5`) и скрытие оверлея при `min-width: 769px`.
- **Иерархия слоёв:** `z-index: 5` у оверлея, `z-index: 10` у `aside` из `global.css`
  в медиазапросе `max-width: 768px` — оверлей остаётся под сайдбаром.
- **Проверки:**

| Команда | Результат |
|---|---|
| `npm run typecheck` | **0 ошибок**, exit 0 — зелёный |
| `npm run test` | **632 passed (26 файлов)** — зелёный |
| `npx prettier --check src/App.vue` | чисто |

  `npm run test` запускался с разовым расширением доступа из-за `spawn EPERM` (esbuild)
  в песочнице DSH. `npm run lint` не запускался. Тесты не писались.
- **Другие файлы:** не изменялись.
- **Коммит журнала:** `docs(agent): зафиксировать закрытие сайдбара на мобильных`
  (только `docs/AGENT-LOG.md`).
- **CI:** не проверен (push не выполнялся).
- **Статус:** выполнено, проверки зелёные.
