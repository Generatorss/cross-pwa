import { computed, ref } from 'vue'
import { pb } from '@/api/pocketbase'

/**
 * Матрица ролей из формальной спецификации:
 * - admin: структура, справочники, операционные данные и удаление;
 * - editor: только операционные данные, без удаления;
 * - viewer: только чтение.
 * Та же матрица продублирована правилами коллекций PocketBase.
 */

function readRole(): string | undefined {
  const model = pb.authStore.model as { role?: string } | null
  return model?.role
}

// pb.authStore — обычный объект, не реактивный. computed(() => pb.authStore.model?.role)
// не имеет реактивных зависимостей, поэтому считается один раз и кешируется навсегда:
// после логина роль не обновлялась. Держим роль в ref и обновляем по подписке —
// один раз на всё приложение, все вьюхи получают одно и то же состояние.
const role = ref<string | undefined>(readRole())

pb.authStore.onChange(() => {
  role.value = readRole()
})

const isAdmin = computed(() => role.value === 'admin')
const isEditor = computed(() => role.value === 'editor')
const isViewer = computed(() => role.value === 'viewer' || !role.value)
const canEdit = computed(() => isAdmin.value || isEditor.value)

export function useAuth() {
  return {
    role,
    isAdmin,
    isEditor,
    isViewer,
    canEdit,
    canEditOperational: canEdit,
    canManageStructure: isAdmin,
    canManageDictionaries: isAdmin,
    canDelete: isAdmin,
  }
}