<script setup>
import { computed, ref, watch } from 'vue'
import { ChevronLeft, ChevronRight } from 'lucide-vue-next'
import { parseDateKey, toDateKey } from '../utils/formatters'

const props = defineProps({
  selectedDate: {
    type: String,
    default: ''
  },
  countsByDate: {
    type: Object,
    default: () => ({})
  }
})

const emit = defineEmits(['select-date'])

const todayStr = toDateKey()
const now = new Date()
const viewYear = ref(now.getFullYear())
const viewMonth = ref(now.getMonth())

watch(
  () => props.selectedDate,
  (val) => {
    if (!val) return
    const d = parseDateKey(val)
    if (d) {
      viewYear.value = d.getFullYear()
      viewMonth.value = d.getMonth()
    }
  }
)

const WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN']

const monthLabel = computed(() => `Tháng ${viewMonth.value + 1}, ${viewYear.value}`)

const cells = computed(() => {
  const firstDay = new Date(viewYear.value, viewMonth.value, 1)
  const daysInMonth = new Date(viewYear.value, viewMonth.value + 1, 0).getDate()
  const offset = (firstDay.getDay() + 6) % 7
  const list = []

  for (let i = 0; i < offset; i++) {
    list.push({ empty: true, key: `e_${i}` })
  }

  for (let day = 1; day <= daysInMonth; day++) {
    const dateKey = `${viewYear.value}-${String(viewMonth.value + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
    const count = props.countsByDate[dateKey] || 0
    list.push({
      empty: false,
      key: dateKey,
      day,
      dateKey,
      count,
      isToday: dateKey === todayStr,
      isSelected: dateKey === props.selectedDate
    })
  }
  return list
})

function prevMonth() {
  if (viewMonth.value === 0) {
    viewMonth.value = 11
    viewYear.value -= 1
  } else {
    viewMonth.value -= 1
  }
}

function nextMonth() {
  if (viewMonth.value === 11) {
    viewMonth.value = 0
    viewYear.value += 1
  } else {
    viewMonth.value += 1
  }
}

function handleDayClick(dateKey) {
  emit('select-date', props.selectedDate === dateKey ? '' : dateKey)
}
</script>

<template>
  <div>
    <div class="mb-2.5 flex items-center justify-between">
      <span class="text-xs font-semibold text-[#2B2522]">{{ monthLabel }}</span>
      <div class="flex items-center gap-0.5">
        <button
          type="button"
          class="flex h-7 w-7 items-center justify-center rounded-md text-[#756A61] transition hover:bg-[#F3EDE4] hover:text-[#2B2522]"
          aria-label="Tháng trước"
          @click="prevMonth"
        >
          <ChevronLeft class="h-4 w-4" />
        </button>
        <button
          type="button"
          class="flex h-7 w-7 items-center justify-center rounded-md text-[#756A61] transition hover:bg-[#F3EDE4] hover:text-[#2B2522]"
          aria-label="Tháng sau"
          @click="nextMonth"
        >
          <ChevronRight class="h-4 w-4" />
        </button>
      </div>
    </div>

    <div class="mb-1 grid grid-cols-7 text-center">
      <span v-for="wd in WEEKDAYS" :key="wd" class="text-[10px] font-medium text-[#9A8E83]">
        {{ wd }}
      </span>
    </div>

    <div class="grid grid-cols-7 gap-0.5 text-center">
      <template v-for="cell in cells" :key="cell.key">
        <div v-if="cell.empty" class="h-8" />
        <button
          v-else
          type="button"
          class="relative flex h-8 w-full flex-col items-center justify-center rounded-md text-xs transition"
          :class="[
            cell.isSelected
              ? 'bg-[#6F4E37] font-semibold text-white'
              : cell.isToday
                ? 'bg-[#F3E8DC] font-semibold text-[#6F4E37]'
                : cell.count > 0
                  ? 'font-semibold text-[#2B2522] hover:bg-[#F3EDE4]'
                  : 'font-normal text-[#756A61] hover:bg-[#F3EDE4]'
          ]"
          :title="cell.count > 0 ? `${cell.count} đơn thuê` : undefined"
          @click="handleDayClick(cell.dateKey)"
        >
          <span class="leading-none">{{ cell.day }}</span>
          <span
            v-if="cell.count > 0"
            class="absolute bottom-1 h-1 w-1 rounded-full"
            :class="cell.isSelected ? 'bg-[#F3E8DC]' : 'bg-[#6F4E37]'"
          />
        </button>
      </template>
    </div>

    <div class="mt-2.5 flex items-center justify-between border-t border-[#EFE8DF] pt-2 text-[11px]">
      <button
        type="button"
        class="font-medium transition"
        :class="!selectedDate ? 'text-[#2B2522] underline underline-offset-4' : 'text-[#756A61] hover:text-[#2B2522]'"
        @click="emit('select-date', '')"
      >
        Tất cả ngày
      </button>
      <button
        type="button"
        class="font-medium text-[#6F4E37] hover:underline underline-offset-4"
        @click="emit('select-date', todayStr)"
      >
        Hôm nay
      </button>
    </div>
  </div>
</template>
