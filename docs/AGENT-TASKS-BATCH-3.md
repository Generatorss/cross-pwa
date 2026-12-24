# AGENT-TASKS-BATCH-3 — Тесты для утилит и композаблов

## Правила (те же, что и в AGENTS.md)

1. Создавать **ТОЛЬКО НОВЫЕ** файлы `*.test.ts`.
2. Менять существующие файлы `.ts` или `.vue` **КАТЕГОРИЧЕСКИ ЗАПРЕЩЕНО**.
3. Если тестируемый файл импортирует `@/db` или `@/api/pocketbase`, использовать `vi.mock` по образцу `journalLegend.test.ts`.
4. Обязательная самопроверка: `npm run test`, `npm run typecheck`, `npm run lint`.
5. Если тесты падают — исправлять **только свой тестовый файл**.
6. После каждой задачи — коммит и запись в `docs/AGENT-LOG.md`.

## Задачи

### D1: `src/utils/templates.test.ts` (~25 тестов)

Прочитать `src/utils/templates.ts` целиком. Создать НОВЫЙ файл `src/utils/templates.test.ts`.

Покрыть:
- `listTemplates`: сортировка, фильтрация по типу, пустой список
- `uploadTemplate`: успешная загрузка, дубликат имени, невалидный тип файла
- `setActiveTemplate`: активация, деактивация старого, несуществующий id
- `deleteTemplate`: удаление активного шаблона (с предупреждением), несуществующий id
- `downloadTemplateFile`: успешное скачивание, 404, сетевая ошибка
- `downloadSampleTemplate`: генерация примера

Моки: `vi.mock('@/db')`, `vi.mock('@/api/pocketbase')`.

### D2: `src/composables/useAuth.test.ts` (~15 тестов)

Прочитать `src/composables/useAuth.ts` целиком. Создать НОВЫЙ файл `src/composables/useAuth.test.ts`.

Покрыть:
- Инициализация роли из `pb.authStore.model`
- Обновление роли при `onChange` (симулировать вызов колбэка)
- `isAdmin`: true для 'admin', false для других
- `isEditor`: true для 'editor', false для других
- `isViewer`: true для 'viewer' и undefined
- `canEdit`: true для admin и editor, false для viewer
- `canDelete`: true только для admin
- Разные сценарии: логин/логаут, смена роли

Моки: `vi.mock('@/api/pocketbase')` с контролируемым `authStore`.

### D3: `src/utils/labels.extra.test.ts` (~15 тестов)

Существующий `src/utils/labels.test.ts` (18 тестов) **НЕ ТРОГАТЬ**. Создать НОВЫЙ файл `src/utils/labels.extra.test.ts`.

Покрыть:
- `boxShortLabel`: полный номер, короткий номер, отсутствие rack, undefined rack
- `firstFilled`: первое непустое значение, все пустые, undefined, пробелы
- Граничные случаи: пустые строки, null, числа как строки

### D4: `src/api/pocketbase.test.ts` (~10 тестов)

Прочитать `src/api/pocketbase.ts` целиком. Создать НОВЫЙ файл `src/api/pocketbase.test.ts`.

Покрыть:
- Инициализация клиента (экспорт `pb`)
- Обработка ошибок подключения (если есть)
- Мок `authStore` для тестирования реактивности

**Примечание:** этот файл сложнее мокать, так как он создаёт реальный экземпляр PocketBase. Если возникнут проблемы — остановись и доложи.

## Итого: ~65 тестов

После завершения Batch 3 общее количество тестов в проекте будет ~260.