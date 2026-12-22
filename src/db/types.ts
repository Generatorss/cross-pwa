// src/db/types.ts
// Типы данных для локальной базы Dexie. Синхронизированы со схемой PocketBase.

export type ChangeLogOp = 'create' | 'update' | 'delete'

export interface ChangeLogEntry {
  id: string
  entity: string
  entity_id: string
  op: ChangeLogOp
  before: Record<string, unknown> | null
  after: Record<string, unknown> | null
  user_id: string
  user_email?: string
  device_id: string
  comment?: string
  created?: string
}

export interface DbObject {
  id: string
  name: string
  description?: string
  created?: string
  updated?: string
}

export interface Cabinet {
  id: string
  object_id: string
  name: string
  created?: string
  updated?: string
}

export interface Rack {
  id: string
  cabinet_id: string
  name: string
  created?: string
  updated?: string
}

export interface Box {
  id: string
  rack_id: string
  name: string
  created?: string
  updated?: string
}

export interface Plint {
  id: string
  box_id: string
  name: string
  created?: string
  updated?: string
}

export interface Pair {
  id: string
  plint_id: string
  pair_number: number // 0 означает blank в PocketBase
  created?: string
  updated?: string
}

export interface Core {
  id: string
  cable_id: string
  core_number: number
  core_letter: 'А' | 'Б' | ''
  from_pair: string // ID пары или ''
  to_pair: string   // ID пары или ''
  created?: string
  updated?: string
}

export interface CrossConnection {
  id: string
  pair_id: string
  from_core_id: string
  to_core_id: string
  connection_type: string
  created?: string
  updated?: string
}

export interface Fault {
  id: string
  pair_id: string
  fault_type_id: string
  status: 'open' | 'resolved'
  description?: string
  created?: string
  updated?: string
}

export interface Setting {
  id: string
  key: string
  value: string
  created?: string
  updated?: string
}