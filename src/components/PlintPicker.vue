<script setup lang="ts">
import { ref, onMounted, computed } from 'vue'
import { db } from '@/db'
import { pb } from '@/api/pocketbase'

interface PlintPath {
  object: string
  cabinet: string
  rack: string
  box: string
  plint: string
}

const props = defineProps<{ modelValue: string; disabled?: boolean; persistKey?: string }>()
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()
const persistKey = computed(() => props.persistKey || 'default')

function getStorageKey(key: string): string {
  const uid = pb.authStore.model?.id || 'guest'
  return `plintPicker:${uid}:${key}`
}
function getPersisted(key: string): PlintPath {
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
function savePersisted(key: string, path: PlintPath) {
  try {
    localStorage.setItem(getStorageKey(key), JSON.stringify(path))
  } catch {}
}

const objects = ref<any[]>([])
const cabinets = ref<any[]>([])
const racks = ref<any[]>([])
const boxes = ref<any[]>([])
const plints = ref<any[]>([])

const saved = getPersisted(persistKey.value)
const selObject = ref(saved.object)
const selCabinet = ref(saved.cabinet)
const selRack = ref(saved.rack)
const selBox = ref(saved.box)
const selPlint = ref(saved.plint)

function persistPath() {
  savePersisted(persistKey.value, {
    object: selObject.value || '',
    cabinet: selCabinet.value || '',
    rack: selRack.value || '',
    box: selBox.value || '',
    plint: selPlint.value || '',
  })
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
  persistPath()
  // Эмитим актуальный плинт — чтобы родитель (v-model) получил значение
  // после восстановления из localStorage. Без этого watch в родителе не сработает,
  // и списки пар (from/to) останутся пустыми.
  emit('update:modelValue', selPlint.value || '')
}

async function resolveFromModelValue() {
  if (!props.modelValue) return
  const plint = await db.plints.get(props.modelValue)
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

  await loadCabinets()
  await loadRacks()
  await loadBoxes()
  await loadPlints()
  persistPath()
}

onMounted(async () => {
  objects.value = await db.objects.toArray()
  objects.value.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')))
  if (props.modelValue) await resolveFromModelValue()
  else if (selObject.value) await restoreFromPersisted()
})

async function onObjectChange() {
  selCabinet.value = ''
  selRack.value = ''
  selBox.value = ''
  selPlint.value = ''
  cabinets.value = racks.value = boxes.value = plints.value = []
  emit('update:modelValue', '')
  persistPath()
  if (selObject.value) await loadCabinets()
}
async function onCabinetChange() {
  selRack.value = ''
  selBox.value = ''
  selPlint.value = ''
  racks.value = boxes.value = plints.value = []
  emit('update:modelValue', '')
  persistPath()
  if (selCabinet.value) await loadRacks()
}
async function onRackChange() {
  selBox.value = ''
  selPlint.value = ''
  boxes.value = plints.value = []
  emit('update:modelValue', '')
  persistPath()
  if (selRack.value) await loadBoxes()
}
async function onBoxChange() {
  selPlint.value = ''
  plints.value = []
  emit('update:modelValue', '')
  persistPath()
  if (selBox.value) await loadPlints()
}
function onPlintChange() {
  emit('update:modelValue', selPlint.value || '')
  persistPath()
}
</script>

<template>
  <div class="plint-picker">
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
  </div>
</template>

<style scoped>
.plint-picker {
  display: flex;
  flex-wrap: wrap;
  gap: 0.4rem;
}
.plint-picker select {
  padding: 0.3rem 0.5rem;
  border: 1px solid #cbd5e1;
  border-radius: 6px;
  font-size: 0.85rem;
  min-width: 110px;
}
</style>
