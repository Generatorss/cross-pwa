import { computed } from 'vue'
import { pb } from '@/api/pocketbase'

/**
 * Role matrix from the formal specification:
 * - admin: structure, dictionaries, operational data and deletion;
 * - editor: operational data only; no deletion;
 * - viewer: read-only.
 * The same matrix is enforced by PocketBase collection rules.
 */
export function useAuth() {
  const role = computed<string | undefined>(() => (pb.authStore.model as any)?.role)
  const isAdmin = computed(() => role.value === 'admin')
  const isEditor = computed(() => role.value === 'editor')
  const isViewer = computed(() => role.value === 'viewer' || !role.value)
  const canEdit = computed(() => role.value === 'admin' || role.value === 'editor')
  const canEditOperational = canEdit
  const canManageStructure = isAdmin
  const canManageDictionaries = isAdmin
  const canDelete = isAdmin
  return {
    role,
    isAdmin,
    isEditor,
    isViewer,
    canEdit,
    canEditOperational,
    canManageStructure,
    canManageDictionaries,
    canDelete,
  }
}
