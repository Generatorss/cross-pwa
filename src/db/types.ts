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
  address?: string
  notes?: string
  created?: string
  updated?: string
}

export interface Cabinet {
  id: string
  object: string
  name: string
  location?: string
  notes?: string
  created?: string
  updated?: string
}

export interface Rack {
  id: string
  cabinet: string
  name: string
  position?: string
  created?: string
  updated?: string
}

export interface Box {
  id: string
  rack: string
  number: string
  type?: string
  notes?: string
  created?: string
  updated?: string
}

export interface Plint {
  id: string
  box: string
  number: string
  type?: string
  pair_count: number
  created?: string
  updated?: string
}

export interface Pair {
  id: string
  plint: string
  pair_number: number
  line?: string
  cable_connected?: boolean | string
  created?: string
  updated?: string
}

export interface Cable {
  id: string
  name: string
  from_object?: string
  to_object?: string
  from_cabinet?: string
  to_cabinet?: string
  created?: string
  updated?: string
}

export interface Core {
  id: string
  cable: string
  core_number: number
  from_pair?: string
  to_pair?: string
  created?: string
  updated?: string
}

export interface CrossConnection {
  id: string
  from_pair?: string
  to_pair?: string
  wire?: string
  to_equipment?: string
  to_cable?: string
  line_name?: string
  fault?: string
  created?: string
  updated?: string
}

export interface FaultType {
  id: string
  name: string
  created?: string
  updated?: string
}

export interface Fault {
  id: string
  pair: string
  wire?: string
  status: 'open' | 'resolved'
  fault_type?: string
  created?: string
  updated?: string
}

export interface LocalEquipment {
  id: string
  object?: string
  connected_pair?: string
  created?: string
  updated?: string
}

export interface SettingEntry {
  id: string
  key: string
  value: string
  created?: string
  updated?: string
}
