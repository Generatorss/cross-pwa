# Передача контекста для нового диалога с агентом

## 📊 Текущее состояние проекта

**Дата:** 25 декабря 2026  
**Ветка:** `chore/ai-setup` (синхронизирована с `main`)  
**Последний коммит:** `c2ebe94` — `test(usePlints): покрыть загрузку, создание, изменение и удаление плинтов`

### Статистика
- **Тестов:** 616 (26 файлов)
- **Рост:** с 104 до 616 (в 6 раз)
- **Покрыты:** все утилиты (`src/utils/*.ts`) и все composables (`src/composables/*.ts`)
- **Типобезопасность:** убраны `any` из `journalData.ts` и `templates.ts`
- **Критические баги исправлены:** `templates.ts` (дубликаты, удаление активного), `pocketbase.ts` (unhandled rejection), `labels.ts` (trim строк, сохранение букв)

### Инфраструктура
- ✅ Двойная защита хуков: `.git-hooks/pre-commit` + `.git/hooks/pre-commit`
- ✅ `postinstall` в `package.json` автоматически настраивает `core.hooksPath`
- ✅ CI на GitHub работает для веток `main`, `chore/ai-setup`, `agent/**`
- ✅ `docs/KNOWN-ISSUES.md` — бэклог улучшений с приоритетами 🔴🟡🟢

---

## 🎯 Что сделано (краткая сводка)

### Batch 1 (A1-A4): 53 теста
- `journalData.test.ts` (32 теста)
- `resolve.test.ts` (20 тестов)
- `id.test.ts` (8 тестов)
- `upgrade.test.ts` (4 теста)

### Batch 2 (B1-B4): 91 тест
- `journalData.test.ts` (32 теста)
- `resolve.test.ts` (20 тестов)
- `settings.test.ts` + `settings.errors.test.ts` (24 теста)
- `cableLabels.extra.test.ts` (15 тестов)

### Batch 3 (D1-D4): 116 тестов
- `templates.test.ts` (58 тестов)
- `useAuth.test.ts` (20 тестов)
- `labels.extra.test.ts` (23 теста)
- `pocketbase.test.ts` (15 тестов)

### Трек 2: Исправление багов (человеком)
- `labels.ts`: `firstFilled` теперь возвращает trimmed-строку, `boxShortLabel` сохраняет буквы
- `pocketbase.ts`: добавлен `.catch()` для `switchUserDatabase`
- `templates.ts`: добавлены проверки дубликатов, удаления активного, несуществующего id

### Трек 3: Type Safety (человеком)
- `journalData.ts`: заменены все `any` на строгие типы (интерфейсы `PairRecord`, `PlintRecord` и т.д.)
- `templates.ts`: заменены все `any` на `TemplateRecord` и строгие типы PocketBase

### Трек 1: Тесты для composables (агентом)
- `useAuth.test.ts` (20 тестов)
- `useAutoSync.test.ts` (34 теста)
- `useCableBatch.test.ts` (39 тестов)
- `useCableCoreForm.test.ts` (26 тестов)
- `useCableData.test.ts` (22 теста)
- `useCableRows.test.ts` (31 тест)
- `useCross.test.ts` (39 тестов)
- `useCrud.test.ts` (44 теста)
- `usePlints.test.ts` (50 тестов)

**Итого:** 616 тестов в 26 файлах

---

## 🚀 Следующие задачи (План Б → План А)

### План Б: Исправление критических багов (приоритет 🔴)

Все замечания собраны в `docs/KNOWN-ISSUES.md`. Приоритеты:

#### 🔴 P0: `usePlints.ts` — нарушение бизнес-правил
1. **Баг 1:** `pair_number` не ограничен 00–99 (создаются 100, 101 — против `PROJECT-RULES.md`)
2. **Баг 2:** `pair_count = NaN` создаёт 0 пар (должен быть минимум 1)

#### 🔴 P1: Guard'ы от повторного клика
Функции `submitBatch`, `fillLegacyPairs`, `removeSelectedRows`, `removeCore`, `submit`, `create`, `update`, `remove` не проверяют флаги `saving`/`deleting`/`loading`. Двойной клик может создать две записи.

#### 🔴 P2: Параллельные `create` в `usePlints` могут дать одинаковые `pair_number`
Чтение максимума `pair_number` и запись новых пар не в одной транзакции.

### План А: Разработка нового функционала
После исправления критических багов переходим к разработке новых фич. Агент будет писать код + тесты одновременно (TDD-подобный подход).

---

## 📋 Правила работы

### Для агента
- **Правила:** см. `AGENTS.md` в корне проекта
- **Запрещено:** менять существующие файлы `.ts` / `.vue` (кроме случаев, когда человек явно разрешает через `ALLOW_PROTECTED=1`)
- **Разрешено:** создавать новые `*.test.ts`, дописывать `docs/AGENT-LOG.md`
- **Самопроверка:** `npm run test`, `npm run typecheck`, `npm run lint` перед каждым коммитом

### Для человека
- **Коммит изменений в исходники:** `$env:ALLOW_PROTECTED='1'; git commit -m "..."; Remove-Item Env:\ALLOW_PROTECTED`
- **Сброс контекста агента:** после каждых 3-4 composable (или после завершения крупного блока)
- **Синхронизация веток:** периодически выполнять `git checkout main; git merge chore/ai-setup; git push origin main; git checkout chore/ai-setup`

---

## 🧠 Важные замечания

### Сброс контекста агента
Агент работает в режиме длинного контекста. После 3-4 composable подряд контекст накапливается, и агент может начать делать мелкие ошибки. **Рекомендуется сбрасывать контекст** (New Chat / Reset Context) и передавать этот файл (`HANDOFF.md`) как промпт для нового диалога.

### Тесты — это средство, а не цель
После завершения массового покрытия тестами (все composables покрыты) **не пишем тесты ради процента покрытия**. Пишем тесты только для нового кода (TDD-подобный подход).

### Известные проблемы
Все замечания агента собраны в `docs/KNOWN-ISSUES.md`. Исправляем по приоритетам: 🔴 критические → 🟡 важные → 🟢 мелкие.

---

## 📝 Формат промпта для нового диалога

При создании нового диалога с агентом используйте этот шаблон:

```text
Проект: cross-pwa (Vue 3 + Vite + PWA + PocketBase, offline-first).
Ветка: `chore/ai-setup`. Правила: см. `AGENTS.md` в корне проекта.

### Сводка:
- Сейчас: **616 тестов (26 файлов)**
- Все composables покрыты тестами
- Синхронизация `main` с `chore/ai-setup` выполнена
- Создан `docs/KNOWN-ISSUES.md` с бэклогом улучшений

### Следующая задача: [опишите конкретную задачу]

[Детали задачи, что нужно сделать, какие файлы затронуть]

### Правила:
- См. `AGENTS.md`
- Самопроверка: `npm run test`, `npm run typecheck`, `npm run lint`
- Если нужно изменить существующий файл — остановись и доложи

Начинай.