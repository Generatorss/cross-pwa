<script setup lang="ts">
import { ref, onMounted, computed } from 'vue'
import { db } from '@/db'
import { pb } from '@/api/pocketbase'

interface PairPickerPath {
  object: string
  cabinet: string
  rack: string
  box: string
  plint: string
}

function getStorageKey(key: string): string {
  const uid = pb.authStore.model?.id || 'guest'
  return `pairPicker:${uid}:${key}`
}

function getPersisted(key: string): { object: string; cabinet: string; rack: string; box: string; plint: string } {
  try {
    const raw = localStorage.getItem(getStorageKey(key))
    if (raw) {
      const p = JSON.parse(raw)
      return {
        object: p.object || '',
        cabinet: p.cabinet || '',
        rack: p.rack || '',
        box: p.box || '',
        plint: p.plint || '',
      }
    }
  } catch {}
  return { object: '', cabinet: '', rack: '', box: '', plint: '' }
}

function savePersisted(key: string, path: { object: string; cabinet: string; rack: string; box: string; plint: string }) {
  try {
    localStorage.setItem(getStorageKey(key), JSON.stringify(path))
  } catch {}
}

const props = defineProps<{ modelValue: string; disabled?: boolean; persistKey?: string }>()
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()
const persistKey = computed(() => props.persistKey || 'default')

const objects = ref<any[]>([])
const cabinets = ref<any[]>([])
const racks = ref<any[]>([])
const boxes = ref<any[]>([])
const plints = ref<any[]>([])
const pairs = ref<any[]>([])

const saved = getPersisted(persistKey.value)
const selObject = ref(saved.object)
const selCabinet = ref(saved.cabinet)
const selRack = ref(saved.rack)
const selBox = ref(saved.box)
const selPlint = ref(saved.plint)
const selPair = ref('')

function persistPath() {
  savePersisted(persistKey.value, {
    object: selObject.value || '',
    cabinet: selCabinet.value || '',
    rack: selRack.value || '',
    box: selBox.value || '',
    plint: selPlint.value || '',
  })
}

function extractNumber(v: any): string {
  if (v === null || v === undefined || v === '') return '?'
  const s = String(v)
  const m = s.match(/(\d+)\s*$/)
  return m ? m[1] : s
}
function firstFilled(...values: any[]): any {
  for (const v of values) { if (v !== null && v !== undefined && v !== '') return v }
  return null
}
function pairLabel(pair: any): string {
  const plint = plints.value.find(p => p.id === pair.plint)
  const box = boxes.value.find(b => b.id === plint?.box)
  const rack = racks.value.find(r => r.id === box?.rack)
  const rackNum = extractNumber(firstFilled(rack?.number, rack?.name))
  const boxNum = extractNumber(firstFilled(box?.number, box?.name))
  const plintNum = parseInt(plint?.number, 10) || 0
  const globalNum = plintNum * 10 + Number(pair.pair_number || 0)
  return `${rackNum}.${boxNum}-${String(globalNum).padStart(2, '0')}`
}

async function loadCabinets() {
  cabinets.value = selObject.value
    ? await db.cabinets.where('object').equals(selObject.value).toArray()
    : []
}
async function loadRacks() {
  racks.value = selCabinet.value
    ? await db.racks.where('cabinet').equals(selCabinet.value).toArray()
    : []
}
async function loadBoxes() {
  boxes.value = selRack.value
    ? await db.boxes.where('rack').equals(selRack.value).toArray()
    : []
}
async function loadPlints() {
  plints.value = selBox.value
    ? await db.plints.where('box').equals(selBox.value).toArray()
    : []
  plints.value.sort((a, b) => (parseInt(a.number, 10) || 0) - (parseInt(b.number, 10) || 0))
}
async function loadPairs() {
  pairs.value = selPlint.value
    ? await db.pairs.where('plint').equals(selPlint.value).toArray()
    : []
  pairs.value.sort((a, b) => Number(a.pair_number || 0) - Number(b.pair_number || 0))
}

async function restoreFromPersisted() {
  if (selObject.value) {
    await loadCabinets()
    if (selCabinet.value && !cabinets.value.some(c => c.id === selCabinet.value)) selCabinet.value = ''
  }
  if (selCabinet.value) {
    await loadRacks()
    if (selRack.value && !racks.value.some(r => r.id === selRack.value)) selRack.value = ''
  }
  if (selRack.value) {
    await loadBoxes()
    if (selBox.value && !boxes.value.some(b => b.id === selBox.value)) selBox.value = ''
  }
  if (selBox.value) {
    await loadPlints()
    if (selPlint.value && !plints.value.some(p => p.id === selPlint.value)) selPlint.value = ''
  }
  if (selPlint.value) {
    await loadPairs()
  }
  persistPath()
}

async function resolveFromModelValue() {
  if (!props.modelValue) return
  const pair = await db.pairs.get(props.modelValue)
  if (!pair) return
  const plint = await db.plints.get(pair.plint)
  if (!plint) return
  const box = await db.boxes.get(plint.box)
  if (!box) return
  const rack = await db.racks.get(box.rack)
  if (!rack) return
  const cabinet = await db.cabinets.get(rack.cabinet)
  if (!cabinet) return

  selObject.value = cabinet.object || ''
  selCabinet.value = cabinet.id || ''
  selRack.value = rack.id || ''
  selBox.value = box.id || ''
  selPlint.value = plint.id || ''
  selPair.value = pair.id || ''

  await loadCabinets()
  await loadRacks()
  await loadBoxes()
  await loadPlints()
  await loadPairs()
  persistPath()
}

onMounted(async () => {
  objects.value = await db.objects.toArray()
  objects.value.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')))

  if (props.modelValue) {
    await resolveFromModelValue()
  } else if (selObject.value) {
    await restoreFromPersisted()
  }
})

async function onObjectChange() {
  selCabinet.value = ''
  selRack.value = ''
  selBox.value = ''
  selPlint.value = ''
  selPair.value = ''
  cabinets.value = racks.value = boxes.value = plints.value = pairs.value = []
  emit('update:modelValue', '')
  persistPath()
  if (selObject.value) await loadCabinets()
}
async function onCabinetChange() {
  selRack.value = ''
  selBox.value = ''
  selPlint.value = ''
  selPair.value = ''
  racks.value = boxes.value = plints.value = pairs.value = []
  emit('update:modelValue', '')
  persistPath()
  if (selCabinet.value) await loadRacks()
}
async function onRackChange() {
  selBox.value = ''
  selPlint.value = ''
  selPair.value = ''
  boxes.value = plints.value = pairs.value = []
  emit('update:modelValue', '')
  persistPath()
  if (selRack.value) await loadBoxes()
}
async function onBoxChange() {
  selPlint.value = ''
  selPair.value = ''
  plints.value = pairs.value = []
  emit('update:modelValue', '')
  persistPath()
  if (selBox.value) await loadPlints()
}
async function onPlintChange() {
  selPair.value = ''
  pairs.value = []
  emit('update:modelValue', '')
  persistPath()
  if (selPlint.value) await loadPairs()
}
function onPairChange() {
  emit('update:modelValue', selPair.value || '')
}
</script>

<template>
  <div class="pair-picker">
    <select v-model="selObject" :disabled="disabled" @change="onObjectChange">
      <option value="">Объект</option>
      <option v-for="o in objects" :key="o.id" :value="o.id">{{ o.name || o.id }}</option>
    </select>
    <select v-model="selCabinet" :disabled="disabled || !selObject" @change="onCabinetChange">
      <option value="">Шкаф</option>
      <option v-for="c in cabinets" :key="c.id" :value="c.id">{{ c.name || c.id }}</option>
    </select>
    <select v-model="selRack" :disabled="disabled || !selCabinet" @change="onRackChange">
      <option value="">Стойка</option>
      <option v-for="r in racks" :key="r.id" :value="r.id">{{ r.name || r.id }}</option>
    </select>
    <select v-model="selBox" :disabled="disabled || !selRack" @change="onBoxChange">
      <option value="">Бокс</option>
      <option v-for="b in boxes" :key="b.id" :value="b.id">{{ b.number || b.name || b.id }}</option>
    </select>
    <select v-model="selPlint" :disabled="disabled || !selBox" @change="onPlintChange">
      <option value="">Плинт</option>
      <option v-for="p in plints" :key="p.id" :value="p.id">Плинт {{ p.number }}</option>
    </select>
    <select v-model="selPair" :disabled="disabled || !selPlint" @change="onPairChange">
      <option value="">Пара</option>
      <option v-for="p in pairs" :key="p.id" :value="p.id">{{ pairLabel(p) }}</option>
    </select>
  </div>
</template>

<style scoped>
.pair-picker { display: flex; flex-wrap: wrap; gap: 0.4rem; }
.pair-picker select {
  padding: 0.3rem 0.5rem;
  border: 1px solid #cbd5e1;
  border-radius: 6px;
  font-size: 0.85rem;
  min-width: 110px;
}
</style>