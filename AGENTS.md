# cross-pwa — правила для ИИ-агента

Общение, комментарии, коммиты: русский.
Среда: Windows 11, PowerShell 5.1. Разделитель команд `;`, НЕ `&&`.

## Стек
Vue 3 (script setup) + TypeScript 5.6 + Vite 5 + vite-plugin-pwa.
Локально: Dexie 4 (IndexedDB, БД на пользователя). Сервер: PocketBase 0.40.x.
Экспорт: exceljs, jspdf. Алиас `@` → `src/`.

## Команды (только эти)
npm ci
npm run dev
npm run build            # vue-tsc + сборка = единственная автоматическая проверка
node scripts/check-migrations.mjs
Тестов в проекте НЕТ. Не утверждай, что тесты пройдены.

## Источник истины по требованиям
1. docs/PROJECT-RULES.md — действующие договорённости и реализованное поведение. Главный документ.
2. docs/TZ-Std-v1.1.md — целевое ТЗ (v1.1, 08.12.2026). Читать ТОЛЬКО нужный раздел по оглавлению.
3. docs/PROJECT-REMARKS.md — бэклог: открытые замечания и история исправлений.
docs/TZ-Std.md, TZ-Spec.md, TZ-v1.* — АРХИВ. Не реализовывать по ним, не цитировать как актуальные.
Конфликт RULES ↔ ТЗ:RULES описывает как есть, ТЗ — как должно быть. Спросить, что делать.

## Карта: задача → файлы
Иерархия/CRUD      → src/views/{Objects,Cabinets,Racks,Boxes,Plints,Pairs}View.vue, src/composables/useCrud.ts
Жилы кабелей       → src/utils/cableAccounting.ts, src/views/CableDetailView.vue, components/PairPicker.vue
Кроссировки        → src/views/PairDetailView.vue, src/utils/resolve.ts
Синхронизация      → src/sync/engine.ts, src/utils/outbox.ts, src/composables/useAutoSync.ts
Схема локальной БД → src/db/index.ts (версии Dexie), pb_migrations/*.js
Журнал Excel/PDF   → src/utils/journal{Data,Legend,Xlsx,Pdf,Template}.ts
Аудит              → src/utils/audit*.ts, src/views/AuditLogView.vue
Каскадное удаление → src/utils/cascade.ts
Роли/пользователи  → src/views/UsersView.vue, pb_migrations/*users*.js

## Инварианты предметной области (не нарушать)
- Пара плинта: сверху МАКСИМУМ 2 жилы кабеля (контакты А, Б), снизу — кроссировки.
  Этажи независимы: пара может быть занята сверху и снизу одновременно.
- Загрузка пары считается суммарно по from_pair и to_pair ВСЕХ кабелей (MAX_CORES_PER_PAIR = 2).
- Адрес пары: <стойка>.<бокс>-<pair_number>, нумерация сквозная по боксу, не по плинту.
- Иерархия: Объект → Шкаф → Стойка → Бокс → Плинт → Пара.

## Архитектурные запреты (из PROJECT-RULES §2)
- ID: generatePbId(), 15 символов [a-z0-9]. UUID нельзя.
- created/updated не отправлять в payload PB — сервер ставит сам.
- Пустые relation и text — '' , не null.
- 404 при delete = успех.
- change_log: append-only, pull только upsert, без удаления сирот.
- PB change_log ↔ Dexie changeLog (dexieTableName в engine.ts).
- View-коллекции (pairs_view, cores_view, cross_connections_view) — только админка,
  не в COLLECTIONS, не синхронизировать.
- JS-хуки PB — только pb_hooks/*.pb.js, не в pb_migrations/.
- Ответы PB API не кэшировать service worker'ом (утечка данных между аккаунтами).
- pullChanges не перезаписывает записи с pending/failed/conflicted в outbox.

## Запреты по файлам
- НЕ читать/выводить .env, .env.local.
- НЕ редактировать применённые pb_migrations/*.js — только новая миграция с новым timestamp.
- НЕ менять версии Dexie задним числом; новая версия = новый .version(N) + upgrade.
- НЕ трогать package-lock.json вручную.
- НЕ добавлять зависимости без согласования.

## Workflow
1. Прочитай раздел PROJECT-RULES по теме + 2–3 файла из карты. Не читай ТЗ целиком.
2. План: файлы, что меняется, риски для синхронизации и офлайна. Жди «ок».
3. Минимальный дифф. Одна подзадача за проход.
4. Проверка: npm run build; при правках миграций — node scripts/check-migrations.mjs.
5. Отчёт: что изменено, что проверено, что НЕ проверено (нет автотестов — указывай явно).
6. Обнови docs/PROJECT-REMARKS.md (если правил замечание) и PROJECT-RULES.md (если изменилось поведение).

## STOP — остановиться и спросить
- Правка > 5 файлов или меняет схему Dexie / правила доступа PB.
- Затрагивает конфликт-резолвинг, потерю данных, идемпотентность outbox.
- Требование есть в ТЗ v1.1, но не в PROJECT-RULES (значит не согласовано).
- Тесты/сборка падают по причине вне текущей задачи.

## Формат ответа
Кратко, по-русски. Диффы или изменённые функции, не файл целиком.
Не пересказывать содержимое прочитанных файлов. Без «сейчас я сделаю».