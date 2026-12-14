export interface ChangeLogEntry {
  id: string;              // generatePbId()
  entity: string;          // 'objects' | 'cabinets' | 'racks' | 'boxes' | 'plints' | 'pairs' | 'crosses'
  entity_id: string;       // ID изменённой записи
  op: ChangeLogOp;
  before: Record<string, unknown> | null;
  after:  Record<string, unknown> | null;
  user_id: string;
  device_id: string;
  comment?: string;
  created?: string;        // PB заполнит сам после sync
}

// === change_log ===
export type ChangeLogOp = 'create' | 'update' | 'delete'

export interface ChangeLogEntry {
  id: string
  entity: string
  entity_id: string
  op: ChangeLogOp
  before: Record<string, unknown> | null
  after: Record<string, unknown> | null
  user_id: string
  device_id: string
  comment?: string
  created?: string
}