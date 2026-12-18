<script setup lang="ts">
import { ref, onMounted, watch } from 'vue'
import { useRouter } from 'vue-router'
import { db } from '@/db'
import { downloadCabinetJournal } from '@/utils/journalXlsx'
import { downloadCabinetJournalPdf } from '@/utils/journalPdf'

interface BoxWithRack {
  box: any
  rack: any
  boxLabel: string
}

const router = useRouter()

const cabinets = ref<any[]>([])
const selectedCabinet = ref<string>('')
const boxesWithRack = ref<BoxWithRack[]>([])
const loadingCabinets = ref(false)
const loadingBoxes = ref(false)
const generating = ref(false)
const generatingPdf = ref(false)

const useSavePicker = ref(false)
const useTemplate = ref(false)
const includeCover = ref(false)
const includeSchedule = ref(false)

function extractNumber(value: any): string {
  if (value === null || value === undefined || value === '') return '?'
  const s = String(value)
  const m = s.match(/(\d+)\s*$/)
  return m ? m[1] : s
}

function firstFilled(...values: any[]): any {
  for (const v of values) {
    if (v !== null && v !== undefined && v !== '') return v
  }
  return null
}

onMounted(async () => {
  loadingCabinets.value = true
  try {
    cabinets.value = await db.cabinets.toArray()
    cabinets.value.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')))
  } finally {
    loadingCabinets.value = false
  }
})

watch(selectedCabinet, async (cabinetId) => {
  boxesWithRack.value = []
  if (!cabinetId) return
  loadingBoxes.value = true
  try {
    const racks = await db.racks.where('cabinet').equals(cabinetId).toArray()
    const rackById = new Map(racks.map((r: any) => [r.id, r]))
    const rackIds = racks.map((r: any) => r.id)
    const boxes = rackIds.length
      ? await db.boxes.where('rack').anyOf(rackIds).toArray()
      : []

    const items: BoxWithRack[] = boxes.map((box: any) => {
      const rack = rackById.get(box.rack)
      const rackNum = extractNumber(firstFilled(rack?.number, rack?.name))
      const boxNum = extractNumber(firstFilled(box?.number, box?.name))
      return { box, rack, boxLabel: `${rackNum}.${boxNum}` }
    })
    items.sort((a, b) => {
      const ar = parseInt(a.boxLabel.split('.')[0], 10)
      const br = parseInt(b.boxLabel.split('.')[0], 10)
      if (!isNaN(ar) && !isNaN(br) && ar !== br) return ar - br
      const ab = parseInt(a.boxLabel.split('.')[1], 10)
      const bb = parseInt(b.boxLabel.split('.')[1], 10)
      if (!isNaN(ab) && !isNaN(bb) && ab !== bb) return ab - bb
      return a.boxLabel.localeCompare(b.boxLabel, undefined, { numeric: true })
    })
    boxesWithRack.value = items
  } finally {
    loadingBoxes.value = false
  }
})

async function generate() {
  if (!selectedCabinet.value) { alert('Выберите шкаф.'); return }
  if (!boxesWithRack.value.length) { alert('В выбранном шкафу нет боксов.'); return }
  generating.value = true
  try {
    await downloadCabinetJournal(
      selectedCabinet.value,
      useSavePicker.value,
      useTemplate.value,
      includeCover.value,
      includeSchedule.value
    )
  } catch (e: any) {
    alert(`Ошибка генерации Excel: ${e?.message || e}`)
    console.error(e)
  } finally {
    generating.value = false
  }
}

async function generatePdf() {
  if (!selectedCabinet.value) { alert('Выберите шкаф.'); return }
  if (!boxesWithRack.value.length) { alert('В выбранном шкафу нет боксов.'); return }
  generatingPdf.value = true
  try {
    await downloadCabinetJournalPdf(selectedCabinet.value)
  } catch (e: any) {
    alert(`Ошибка генерации PDF: ${e?.message || e}`)
    console.error(e)
  } finally {
    generatingPdf.value = false
  }
}
</script>

<template>
  <div class="journal-view">
    <h2>Кроссовый журнал</h2>
    <p class="hint">Выберите шкаф — журнал будет сформирован по одной странице на каждый бокс.</p>

    <div class="controls">
      <label>
        Шкаф:
        <select v-model="selectedCabinet" :disabled="loadingCabinets || generating || generatingPdf">
          <option value="">— выберите —</option>
          <option v-for="c in cabinets" :key="c.id" :value="c.id">
            {{ c.name || c.id }}
          </option>
        </select>
      </label>
    </div>

    <div v-if="loadingBoxes" class="status">Загрузка боксов…</div>

    <div v-else-if="selectedCabinet && !boxesWithRack.length" class="status">
      В выбранном шкафу нет боксов.
    </div>

    <template v-else-if="boxesWithRack.length">
      <div class="status">
        Боксов: <strong>{{ boxesWithRack.length }}</strong>
      </div>
      <ul class="boxes-list">
        <li v-for="item in boxesWithRack" :key="item.box.id">
          Бокс <strong>{{ item.boxLabel }}</strong>
        </li>
      </ul>

      <div class="options">
        <label class="picker-option">
          <input type="checkbox" v-model="includeCover" :disabled="generating || generatingPdf" />
          Добавить обложку
        </label>
        <label class="picker-option">
          <input type="checkbox" v-model="includeSchedule" :disabled="generating || generatingPdf" />
          Добавить расписание
        </label>
        <label class="picker-option">
          <input type="checkbox" v-model="useTemplate" :disabled="generating || generatingPdf" />
          Применить шаблон пользователя
        </label>
        <label class="picker-option">
          <input type="checkbox" v-model="useSavePicker" />
          Выбирать папку при сохранении (диалог «Сохранить как»)
        </label>
        <button
          type="button"
          class="template-edit-btn"
          @click="router.push('/settings?tab=templates')"
        >
          Редактировать шаблон
        </button>
      </div>

      <div class="actions-row">
        <button
          class="generate-btn"
          :disabled="generating || generatingPdf"
          @click="generate"
        >
          {{ generating ? 'Формирование…' : 'Сформировать Excel' }}
        </button>
        <button
          class="generate-btn generate-pdf"
          :disabled="generating || generatingPdf"
          @click="generatePdf"
        >
          {{ generatingPdf ? 'Формирование…' : 'Сформировать PDF' }}
        </button>
      </div>
    </template>
  </div>
</template>

<style scoped>
.journal-view { display: flex; flex-direction: column; gap: 1rem; }
.hint { color: #64748b; font-size: 0.9rem; }
.controls { display: flex; gap: 1rem; align-items: center; }
.controls select { padding: 0.4rem 0.6rem; border: 1px solid #cbd5e1; border-radius: 6px; min-width: 240px; }
.status { color: #334155; font-size: 0.9rem; }
.boxes-list { list-style: none; display: flex; flex-direction: column; gap: 0.25rem; padding: 0.5rem 0; }
.boxes-list li { padding: 0.25rem 0; }
.options {
  display: flex; flex-direction: column; gap: 0.5rem;
  padding: 0.75rem; background: #f8fafc; border-radius: 8px;
  align-items: flex-start;
}
.picker-option {
  display: flex; align-items: center; gap: 0.4rem;
  font-size: 0.85rem; color: #334155; cursor: pointer;
}
.template-edit-btn {
  padding: 0.3rem 0.7rem;
  background: #fff;
  color: #1e40af;
  border: 1px solid #1e40af;
  border-radius: 6px;
  cursor: pointer;
  font-size: 0.85rem;
}
.template-edit-btn:hover { background: #eff6ff; }
.actions-row { display: flex; gap: 0.6rem; }
.generate-btn {
  padding: 0.5rem 1rem;
  background: #1e40af; color: #fff;
  border: none; border-radius: 6px;
  cursor: pointer; font-size: 0.95rem;
}
.generate-btn:disabled { opacity: 0.5; cursor: wait; }
.generate-btn:hover:not(:disabled) { background: #1d4ed8; }
.generate-pdf { background: #b91c1c; }
.generate-pdf:hover:not(:disabled) { background: #991b1b; }
</style>