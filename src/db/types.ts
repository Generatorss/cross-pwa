export type ChangeLogOp = 'create' | 'update' | 'delete'

export interface ChangeLogEntry {
  id: string
  entity: string
  entity_id: string
  op: ChangeLogOp
  before: Record<string, unknown> | null
  after: Record<string, unknown> | null
  user_id: string
  user_email?: string        // ← NEW
  device_id: string
  comment?: string
  created?: string
}