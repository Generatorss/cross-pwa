<script setup lang="ts">
import { db } from '@/db'
import { pb } from '@/api/pocketbase'
import { ref, onMounted, computed, watch } from 'vue'
import { boxShortLabel } from '@/utils/labels'
import { MAX_CORES_PER_PAIR } from '@/utils/cableAccounting'
// ...

const props = defineProps<{
  modelValue: string
  disabled?: boolean
  /** Режим редактирования существующей жилы: показываем и блокируем путь, не даём менять пары. */
  locked?: boolean
  /** Показывать строку «занято 1/2» у пар в выпадающем списке. */
  showLoad?: boolean
  persistKey?: string
  disabledPairs?: Set<string>
  pairLoads?: Map<string, number>
  restrictToCabinet?: string
}>()
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()
const persistKey = computed(() => props.persistKey || 'default')

function getStorageKey(key: string): string {
  const uid = pb.authStore.model?.id || 'guest'
  return `pairPicker:${uid}:${key}`
}

function getPersisted(key: string): {
  object: string
  cabinet: string
  rack: string
  box: string
  plint: string
} {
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

function savePersisted(
  key: string,
  path: { object: string; cabinet: string; rack: string; box: string; plint: string }
) {
  try {
    localStorage.setItem(getStorageKey(key), JSON.stringify(path))
  } catch {}
}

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

function pairLabel(pair: any): string {
  const plint = plints.value.find((p) => p.id === pair.plint)
  const box = boxes.value.find((b) => b.id === plint?.box)
  const rack = racks.value.find((r) => r.id === box?.rack)
  const globalNum = Number(pair.pair_number || 0)
  return `${boxShortLabel(rack, box)}-${String(globalNum).padStart(2, '0')}`
}

function isDisabled(pair: any): boolean {
  return !!props.disabledPairs && props.disabledPairs.has(pair.id)
}

function pairUsageLabel(pair: any): string {
  if (props.showLoad === false) return ''
  const load = props.pairLoads?.get(pair.id) || 0
  if (isDisabled(pair)) return ` — занята (${MAX_CORES_PER_PAIR}/${MAX_CORES_PER_PAIR})`
  return load > 0 ? ` — занято ${load}/${MAX_CORES_PER_PAIR}` : ''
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
  boxes.value = selRack.value ? await db.boxes.where('rack').equals(selRack.value).toArray() : []
}
async function loadPlints() {
  plints.value = selBox.value ? await db.plints.where('box').equals(selBox.value).toArray() : []
  plints.value.sort((a, b) => (parseInt(a.number, 10) || 0) - (parseInt(b.number, 10) || 0))
}
async function loadPairs() {
  pairs.value = selPlint.value ? await db.pairs.where('plint').equals(selPlint.value).toArray() : []
  pairs.value.sort((a, b) => Number(a.pair_number || 0) - Number(b.pair_number || 0))
}

async function restoreFromPersisted() {
  if (selObject.value) {
    await loadCabinets()
    if (selCabinet.value && !cabinets.value.some((c) => c.id === selCabinet.value))
      selCabinet.value = ''
  }
  if (selCabinet.value) {
    await loadRacks()
    if (selRack.value && !racks.value.some((r) => r.id === selRack.value)) selRack.value = ''
  }
  if (selRack.value) {
    await loadBoxes()
    if (selBox.value && !boxes.value.some((b) => b.id === selBox.value)) selBox.value = ''
  }
  if (selBox.value) {
    await loadPlints()
    if (selPlint.value && !plints.value.some((p) => p.id === selPlint.value)) selPlint.value = ''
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

  // Ограничение по шкафу: если задан restrictToCabinet — фиксируем объект и шкаф.
  if (props.restrictToCabinet) {
    const cab = await db.cabinets.get(props.restrictToCabinet)
    if (cab) {
      selObject.value = cab.object || ''
      selCabinet.value = cab.id || ''
      await loadCabinets()
      await loadRacks()
      // Восстанавливаем путь до стойки/бокса/плинта, если был
      if (props.modelValue) {
        await resolveFromModelValue()
      } else if (selRack.value) {
        await loadBoxes()
        if (selBox.value) await loadPlints()
        if (selPlint.value) await loadPairs()
      }
      persistPath()
      return
    }
  }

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

async function applyCabinetRestriction() {
  const cab = props.restrictToCabinet ? await db.cabinets.get(props.restrictToCabinet) : null
  if (!cab) return false
  selObject.value = cab.object || ''
  selCabinet.value = cab.id || ''
  selRack.value = ''
  selBox.value = ''
  selPlint.value = ''
  selPair.value = ''
  racks.value = []
  boxes.value = []
  plints.value = []
  pairs.value = []
  await loadCabinets()
  await loadRacks()
  persistPath()
  return true
}

// Наблюдатель размещён после всех объявлений: setup не должен трогать ref/props до создания.
watch(
  () => props.restrictToCabinet,
  async (newCab) => {
    if (!newCab) return
    if (await applyCabinetRestriction()) emit('update:modelValue', '')
  }
)

// Внешний modelValue (открытие другой жилы в той же форме) должен отображаться в полях.
watch(
  () => props.modelValue,
  async (pairId) => {
    if (!pairId) return
    selPair.value = pairId
    if (selPlint.value && pairs.value.some((p) => p.id === pairId)) return
    await resolveFromModelValue()
  },
  { flush: 'post' }
)
</script>

<template>
  <div class="pair-picker">
    <select v-model="selObject" :disabled="disabled || locked" @change="onObjectChange">
      <option value="">Объект</option>
      <option v-for="o in objects" :key="o.id" :value="o.id">{{ o.name || o.id }}</option>
    </select>
    <select
      v-model="selCabinet"
      :disabled="disabled || locked || !selObject"
      @change="onCabinetChange"
    >
      <option value="">Шкаф</option>
      <option v-for="c in cabinets" :key="c.id" :value="c.id">{{ c.name || c.id }}</option>
    </select>
    <select v-model="selRack" :disabled="disabled || locked || !selCabinet" @change="onRackChange">
      <option value="">Стойка</option>
      <option v-for="r in racks" :key="r.id" :value="r.id">{{ r.name || r.id }}</option>
    </select>
    <select v-model="selBox" :disabled="disabled || locked || !selRack" @change="onBoxChange">
      <option value="">Бокс</option>
      <option v-for="b in boxes" :key="b.id" :value="b.id">{{ b.number || b.name || b.id }}</option>
    </select>
    <select v-model="selPlint" :disabled="disabled || locked || !selBox" @change="onPlintChange">
      <option value="">Плинт</option>
      <option v-for="p in plints" :key="p.id" :value="p.id">Плинт {{ p.number }}</option>
    </select>
    <select v-model="selPair" :disabled="disabled || locked || !selPlint" @change="onPairChange">
      <option value="">Пара</option>
      <option v-for="p in pairs" :key="p.id" :value="p.id" :disabled="isDisabled(p)">
        {{ pairLabel(p) }}{{ pairUsageLabel(p) }}
      </option>
    </select>
  </div>
</template>

<style scoped>
.pair-picker {
  display: flex;
  flex-wrap: wrap;
  gap: 0.4rem;
}
.pair-picker select {
  padding: 0.3rem 0.5rem;
  border: 1px solid #cbd5e1;
  border-radius: 6px;
  font-size: 0.85rem;
  min-width: 110px;
}
</style>
