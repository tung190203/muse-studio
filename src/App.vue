<script setup>
import { computed, onMounted, ref } from 'vue'
import {
  Camera,
  Plus,
  Search,
  X,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  AlertTriangle,
  Clock,
  CalendarClock,
  ShoppingBag,
  LayoutGrid
} from 'lucide-vue-next'
import BlobImage from './components/BlobImage.vue'
import MiniCalendar from './components/MiniCalendar.vue'
import AddPhotoModal from './components/AddPhotoModal.vue'
import PhotoLightbox from './components/PhotoLightbox.vue'
import ToastHost from './components/ToastHost.vue'
import { compressImageFile } from './services/imageCompressor'
import {
  deleteOrder,
  isCloudConnected,
  listOrdersWithPhotos,
  updateOrderStatus
} from './services/photoLogRepository'
import {
  formatCollateralText,
  formatDateFull,
  formatDateShort,
  getOrderStatusInfo,
  normalizeSearchText,
  toDateKey
} from './utils/formatters'

const orders = ref([])
const loading = ref(true)
const cloudConnected = isCloudConnected()
const searchQuery = ref('')
const selectedDate = ref('')
const statusFilter = ref('all')
const mobileCalendarOpen = ref(false)

// Chụp nhanh 1 chạm -> mở camera ngay
const quickCameraInputRef = ref(null)
const quickCapturing = ref(false)
const capturedInitialPhotos = ref([])

// Modal Tạo / Sửa đơn
const formModalOpen = ref(false)
const formDefaultDate = ref('')
const editingOrder = ref(null)

// Lightbox toàn màn hình (chạm ảnh mở thẳng ảnh + toàn bộ thông tin & thao tác)
const lightboxOpen = ref(false)
const lightboxOrderId = ref(null)
const lightboxIndex = ref(0)

// Xác nhận trả đồ / xóa đơn
const confirmReturnOrder = ref(null)
const confirmDeleteOrder = ref(null)

// Toast
const toasts = ref([])
let toastSeq = 0

function pushToast({ type = 'info', message, duration = 2600 }) {
  const id = ++toastSeq
  toasts.value.push({ id, type, message })
  setTimeout(() => dismissToast(id), duration)
}

function dismissToast(id) {
  toasts.value = toasts.value.filter((t) => t.id !== id)
}

async function loadOrders() {
  try {
    orders.value = await listOrdersWithPhotos()
  } catch (err) {
    pushToast({ type: 'error', message: err.message || 'Không thể tải danh sách đơn' })
  }
}

onMounted(async () => {
  loading.value = true
  try {
    await loadOrders()
  } finally {
    loading.value = false
  }
})

const todayStr = computed(() => toDateKey())

const countsByDate = computed(() => {
  const map = {}
  for (const o of orders.value) {
    if (!o.rent_date) continue
    map[o.rent_date] = (map[o.rent_date] || 0) + 1
  }
  return map
})

const statusCounts = computed(() => {
  const c = { all: orders.value.length, overdue: 0, due_today: 0, booked: 0, renting: 0, returned: 0 }
  for (const o of orders.value) {
    const info = getOrderStatusInfo(o, todayStr.value)
    if (info.isOverdue) c.overdue++
    if (info.isDueToday) c.due_today++
    if (o.status === 'booked') c.booked++
    else if (o.status === 'renting') c.renting++
    else if (o.status === 'returned') c.returned++
  }
  return c
})

const statusChips = computed(() => [
  { key: 'all', label: 'Tất cả', count: statusCounts.value.all, icon: LayoutGrid, iconClass: 'text-[#756A61]' },
  { key: 'overdue', label: 'Quá hạn', count: statusCounts.value.overdue, icon: AlertTriangle, iconClass: 'text-[#A63A2B]', urgent: true },
  { key: 'due_today', label: 'Trả hôm nay', count: statusCounts.value.due_today, icon: Clock, iconClass: 'text-[#B47219]', warn: true },
  { key: 'booked', label: 'Chờ lấy', count: statusCounts.value.booked, icon: CalendarClock, iconClass: 'text-[#3B5978]' },
  { key: 'renting', label: 'Đang thuê', count: statusCounts.value.renting, icon: ShoppingBag, iconClass: 'text-[#6F4E37]' },
  { key: 'returned', label: 'Đã trả', count: statusCounts.value.returned, icon: CheckCircle2, iconClass: 'text-[#3F6A4F]' }
])

const filteredOrders = computed(() => {
  const q = normalizeSearchText(searchQuery.value)
  const digits = searchQuery.value.replace(/\D/g, '')

  return orders.value.filter((o) => {
    if (selectedDate.value && o.rent_date !== selectedDate.value) return false

    if (statusFilter.value !== 'all') {
      const info = getOrderStatusInfo(o, todayStr.value)
      if (statusFilter.value === 'overdue' && !info.isOverdue) return false
      if (statusFilter.value === 'due_today' && !info.isDueToday) return false
      if (statusFilter.value === 'booked' && o.status !== 'booked') return false
      if (statusFilter.value === 'renting' && o.status !== 'renting') return false
      if (statusFilter.value === 'returned' && o.status !== 'returned') return false
    }

    if (q) {
      const nameMatch = normalizeSearchText(o.customer_name).includes(q)
      const phoneClean = String(o.customer_phone || '').replace(/\D/g, '')
      const phoneMatch = digits ? phoneClean.includes(digits) : phoneClean.includes(q)
      const noteMatch = normalizeSearchText(o.note).includes(q)
      const cccdMatch = normalizeSearchText(o.cccd_note).includes(q)
      const photoNoteMatch = (o.photos || []).some((p) => normalizeSearchText(p.note).includes(q))
      if (!nameMatch && !phoneMatch && !noteMatch && !cccdMatch && !photoNoteMatch) return false
    }

    return true
  })
})

function shortDayHeading(dateKey) {
  const today = todayStr.value
  if (dateKey === today) return `Hôm nay · ${formatDateShort(dateKey)}`
  const [y, m, d] = today.split('-').map(Number)
  const tomorrow = toDateKey(new Date(y, m - 1, d + 1))
  if (dateKey === tomorrow) return `Ngày mai · ${formatDateShort(dateKey)}`
  const yesterday = toDateKey(new Date(y, m - 1, d - 1))
  if (dateKey === yesterday) return `Hôm qua · ${formatDateShort(dateKey)}`
  return formatDateFull(dateKey)
}

const groupedByDate = computed(() => {
  const today = todayStr.value
  const map = new Map()
  for (const o of filteredOrders.value) {
    const key = o.rent_date || today
    if (!map.has(key)) map.set(key, [])
    map.get(key).push(o)
  }
  return Array.from(map.entries())
    .sort(([a], [b]) => {
      const aUpcoming = a >= today
      const bUpcoming = b >= today
      if (aUpcoming && bUpcoming) return a.localeCompare(b)
      if (aUpcoming && !bUpcoming) return -1
      if (!aUpcoming && bUpcoming) return 1
      return b.localeCompare(a)
    })
    .map(([dateKey, items]) => ({
      dateKey,
      heading: shortDayHeading(dateKey),
      items
    }))
})

const lightboxOrder = computed(() => orders.value.find((o) => o.id === lightboxOrderId.value) || null)

function triggerInstantCameraCreate() {
  quickCameraInputRef.value?.click()
}

async function handleQuickCameraCaptured(event) {
  const files = Array.from(event.target?.files || [])
  if (!files.length) return
  quickCapturing.value = true
  try {
    const compressedList = []
    for (const file of files) {
      const c = await compressImageFile(file)
      compressedList.push({
        tempId: `cam_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        note: '',
        thumb_blob: c.thumb_blob,
        full_blob: c.full_blob,
        original_size_bytes: c.original_size_bytes,
        compressed_size_bytes: c.compressed_size_bytes,
        full_size_bytes: c.full_size_bytes,
        savings_percent: c.savings_percent
      })
    }
    capturedInitialPhotos.value = compressedList
    editingOrder.value = null
    formDefaultDate.value = selectedDate.value || todayStr.value
    formModalOpen.value = true
  } catch (err) {
    pushToast({ type: 'error', message: err.message || 'Không thể đọc ảnh vừa chụp' })
  } finally {
    quickCapturing.value = false
    if (event.target) event.target.value = ''
  }
}

function openCreateModal(dateStr = '') {
  capturedInitialPhotos.value = []
  editingOrder.value = null
  formDefaultDate.value = dateStr || selectedDate.value || todayStr.value
  formModalOpen.value = true
}

function openEditModal(order) {
  lightboxOpen.value = false
  capturedInitialPhotos.value = []
  editingOrder.value = order
  formDefaultDate.value = order.rent_date
  formModalOpen.value = true
}

async function handleSaved({ order, mode }) {
  await loadOrders()
  pushToast({
    type: 'success',
    message: mode === 'edit' ? `Đã cập nhật: ${order.customer_name}` : `Đã tạo đơn: ${order.customer_name}`
  })
}

async function handleMarkRenting(order) {
  await updateOrderStatus(order.id, 'renting')
  await loadOrders()
  pushToast({ type: 'success', message: `Đã giao đồ cho ${order.customer_name}` })
}

async function executeReturn() {
  if (!confirmReturnOrder.value) return
  const order = confirmReturnOrder.value
  await updateOrderStatus(order.id, 'returned')
  confirmReturnOrder.value = null
  await loadOrders()
  pushToast({
    type: 'success',
    message: `Đã trả đồ · ${order.customer_name}`
  })
}

async function executeDelete() {
  if (!confirmDeleteOrder.value) return
  const order = confirmDeleteOrder.value
  await deleteOrder(order.id)
  confirmDeleteOrder.value = null
  lightboxOpen.value = false
  await loadOrders()
  pushToast({ type: 'info', message: `Đã xóa đơn của ${order.customer_name}` })
}

function openOrderLightbox(order, idx = 0) {
  lightboxOrderId.value = order.id
  lightboxIndex.value = idx
  lightboxOpen.value = true
}

function handleSelectDate(dateKey) {
  selectedDate.value = dateKey
  mobileCalendarOpen.value = false
}

function statusIconMeta(order) {
  const info = getOrderStatusInfo(order, todayStr.value)
  if (info.key === 'overdue') {
    return { icon: AlertTriangle, bg: 'bg-[#A63A2B]/90', title: info.label }
  }
  if (info.key === 'due_today') {
    return { icon: Clock, bg: 'bg-[#B47219]/90', title: info.label }
  }
  if (info.key === 'booked') {
    return { icon: CalendarClock, bg: 'bg-[#3B5978]/90', title: info.label }
  }
  if (info.key === 'returned') {
    return { icon: CheckCircle2, bg: 'bg-[#3F6A4F]/90', title: info.label }
  }
  return { icon: ShoppingBag, bg: 'bg-[#6F4E37]/90', title: info.label }
}
</script>

<template>
  <div class="min-h-dvh bg-[#FAF7F2] text-[#2B2522] lg:flex">
    <!-- Input camera ẩn: bấm Chụp tạo đơn trên điện thoại là mở cam ngay -->
    <input
      ref="quickCameraInputRef"
      type="file"
      accept="image/*"
      capture="environment"
      class="hidden"
      @change="handleQuickCameraCaptured"
    />

    <!-- SIDEBAR TRÁI (Máy tính >= lg) -->
    <aside class="hidden lg:sticky lg:top-0 lg:flex lg:h-dvh lg:w-[256px] lg:shrink-0 lg:flex-col lg:border-r lg:border-[#EAE2D7] lg:bg-white">
      <div class="border-b border-[#F2ECE3] px-5 py-4">
        <h1 class="brand-title text-2xl font-bold leading-none text-[#2B2522]">Tiệm Nàng Thơ</h1>
        <p class="mt-1 text-[10px] font-medium tracking-[0.18em] uppercase text-[#9A8E83]">
          Boho · Maxi · Vintage
        </p>
      </div>

      <div class="flex-1 space-y-5 overflow-y-auto px-3.5 py-4">
        <nav class="space-y-0.5">
          <button
            v-for="chip in statusChips"
            :key="chip.key"
            type="button"
            class="flex w-full items-center justify-between rounded-md px-2.5 py-2 text-[13px] transition"
            :class="
              statusFilter === chip.key
                ? 'bg-[#F3EDE4] font-semibold text-[#2B2522]'
                : 'font-medium text-[#6B6158] hover:bg-[#FAF7F2]'
            "
            @click="statusFilter = chip.key"
          >
            <span class="flex items-center gap-2">
              <component :is="chip.icon" class="h-3.5 w-3.5 shrink-0" :class="chip.iconClass" />
              <span>{{ chip.label }}</span>
            </span>
            <span
              class="text-xs tabular-nums"
              :class="
                chip.urgent && chip.count > 0
                  ? 'font-bold text-[#A63A2B]'
                  : chip.warn && chip.count > 0
                    ? 'font-bold text-[#9A5B13]'
                    : 'text-[#9A8E83]'
              "
            >
              {{ chip.count }}
            </span>
          </button>
        </nav>

        <div class="border-t border-[#F2ECE3] pt-4 px-1">
          <MiniCalendar
            :selected-date="selectedDate"
            :counts-by-date="countsByDate"
            @select-date="handleSelectDate"
          />
        </div>
      </div>

      <div class="border-t border-[#F2ECE3] px-5 py-2.5 text-[11px] font-medium text-[#8A7E74]">
        {{ cloudConnected ? 'Đang đồng bộ Supabase Cloud' : 'Lưu cục bộ (chưa nối Supabase)' }}
      </div>
    </aside>

    <!-- KHU VỰC CHÍNH -->
    <div class="flex min-w-0 flex-1 flex-col">
      <!-- Top Bar Desktop (>= lg) -->
      <header class="sticky top-0 z-20 hidden h-14 items-center justify-between gap-4 border-b border-[#EAE2D7] bg-[#FAF7F2]/95 px-6 backdrop-blur-md lg:flex">
        <div class="flex items-center gap-2.5">
          <h2 class="text-sm font-bold text-[#2B2522]">
            {{ selectedDate ? formatDateFull(selectedDate) : statusChips.find((c) => c.key === statusFilter)?.label }}
          </h2>
          <span class="rounded bg-[#EFE8DF] px-2 py-0.5 text-xs font-semibold text-[#6B6158]">
            {{ filteredOrders.length }}
          </span>
          <button
            v-if="selectedDate || statusFilter !== 'all' || searchQuery"
            type="button"
            class="text-xs font-medium text-[#6F4E37] hover:underline"
            @click="selectedDate = ''; statusFilter = 'all'; searchQuery = ''"
          >
            Xóa lọc
          </button>
        </div>

        <div class="flex items-center gap-2">
          <div class="relative w-64">
            <Search class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9A8E83]" />
            <input
              v-model="searchQuery"
              type="search"
              placeholder="Tìm tên, SĐT, note..."
              class="h-9 w-full rounded-md border border-[#E6DDD2] bg-white pl-9 pr-8 text-sm text-[#2B2522] placeholder:text-[#A89C91] focus:border-[#6F4E37] focus:outline-none"
            />
            <button
              v-if="searchQuery"
              type="button"
              class="absolute right-2 top-1/2 -translate-y-1/2 text-[#9A8E83]"
              @click="searchQuery = ''"
            >
              <X class="h-4 w-4" />
            </button>
          </div>

          <button
            type="button"
            class="flex h-9 items-center gap-1.5 rounded-md bg-[#6F4E37] px-3.5 text-xs font-semibold text-white transition hover:bg-[#5A3D29]"
            @click="openCreateModal()"
          >
            <Plus class="h-4 w-4" />
            <span>Tạo đơn</span>
          </button>
        </div>
      </header>

      <!-- Header Mobile (< lg) — góc vuông sắc nét, gọn gàng -->
      <header class="sticky top-0 z-20 border-b border-[#EAE2D7] bg-[#FAF7F2]/95 px-3 pt-2.5 pb-2 backdrop-blur-md safe-pt lg:hidden">
        <div class="mb-2 flex items-center justify-between gap-2">
          <div class="flex items-baseline gap-2">
            <h1 class="brand-title text-xl font-bold leading-none text-[#2B2522]">Tiệm Nàng Thơ</h1>
            <span class="text-[11px] font-medium text-[#8A7E74]">{{ orders.length }} đơn</span>
          </div>
          <button
            type="button"
            class="flex h-8 items-center gap-1 rounded-md border px-2.5 text-xs font-semibold"
            :class="
              selectedDate || mobileCalendarOpen
                ? 'border-[#C9A686] bg-[#F5EBE1] text-[#5A3D29]'
                : 'border-[#E6DDD2] bg-white text-[#5C534C]'
            "
            @click="mobileCalendarOpen = !mobileCalendarOpen"
          >
            <CalendarDays class="h-3.5 w-3.5" />
            <span>{{ selectedDate ? formatDateShort(selectedDate) : 'Lịch' }}</span>
          </button>
        </div>

        <div class="relative">
          <Search class="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#9A8E83]" />
          <input
            v-model="searchQuery"
            type="search"
            placeholder="Tìm tên, SĐT, note..."
            class="h-9 w-full rounded-md border border-[#E6DDD2] bg-white pl-8 pr-8 text-xs text-[#2B2522] placeholder:text-[#A89C91] focus:border-[#6F4E37] focus:outline-none"
          />
          <button
            v-if="searchQuery"
            type="button"
            class="absolute right-2 top-1/2 -translate-y-1/2 text-[#9A8E83]"
            @click="searchQuery = ''"
          >
            <X class="h-3.5 w-3.5" />
          </button>
        </div>

        <div class="no-scrollbar mt-2 flex items-center gap-1.5 overflow-x-auto">
          <button
            v-for="chip in statusChips"
            :key="chip.key"
            type="button"
            class="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border px-2.5 text-[11px] font-semibold transition"
            :class="
              statusFilter === chip.key
                ? 'border-[#2B2522] bg-[#2B2522] text-white'
                : 'border-[#E6DDD2] bg-white text-[#5C534C]'
            "
            @click="statusFilter = chip.key"
          >
            <component
              :is="chip.icon"
              class="h-3 w-3 shrink-0"
              :class="statusFilter === chip.key ? 'text-white' : chip.iconClass"
            />
            <span>{{ chip.label }}</span>
            <span class="opacity-70">{{ chip.count }}</span>
          </button>
        </div>

        <div v-if="mobileCalendarOpen" class="mt-2 rounded-lg border border-[#EAE2D7] bg-white p-3 shadow-sm">
          <MiniCalendar
            :selected-date="selectedDate"
            :counts-by-date="countsByDate"
            @select-date="handleSelectDate"
          />
        </div>
      </header>

      <!-- LƯỚI ẢNH LỚN KIỂU IPHONE PHOTOS — CHIA THEO NGÀY -->
      <main class="flex-1 pb-24 lg:p-5 lg:pb-10">
        <!-- Trạng thái trống từ 0 -->
        <div
          v-if="!loading && orders.length === 0"
          class="mx-auto mt-14 flex max-w-sm flex-col items-center justify-center rounded-lg border border-dashed border-[#DDD2C5] bg-white px-6 py-10 text-center"
        >
          <div class="mb-3 flex h-12 w-12 items-center justify-center rounded-md bg-[#F5EBE1] text-[#6F4E37]">
            <ClipboardList class="h-6 w-6" />
          </div>
          <h3 class="text-sm font-bold text-[#2B2522]">Chưa có đơn thuê nào</h3>
          <p class="mt-1 text-xs text-[#756A61]">
            Bấm chụp ảnh để tạo đơn ngay lập tức, hoặc nhập tay không cần ảnh.
          </p>
          <div class="mt-5 flex w-full gap-2">
            <button
              type="button"
              class="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-md bg-[#6F4E37] text-xs font-semibold text-white hover:bg-[#5A3D29]"
              @click="triggerInstantCameraCreate"
            >
              <Camera class="h-4 w-4" />
              Chụp tạo đơn
            </button>
            <button
              type="button"
              class="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-md border border-[#DFD5C9] bg-white text-xs font-semibold text-[#3E3733] hover:bg-[#FAF7F2]"
              @click="openCreateModal()"
            >
              <Plus class="h-4 w-4" />
              Nhập tay
            </button>
          </div>
        </div>

        <!-- Không khớp bộ lọc -->
        <div
          v-else-if="!loading && groupedByDate.length === 0"
          class="mx-auto mt-10 max-w-sm rounded-lg border border-dashed border-[#DDD2C5] bg-white p-8 text-center"
        >
          <p class="text-xs font-semibold text-[#5C534C]">Không có đơn nào khớp bộ lọc</p>
          <button
            type="button"
            class="mt-3 h-8 rounded-md border border-[#E2D9CE] px-3 text-xs font-semibold text-[#6F4E37]"
            @click="selectedDate = ''; searchQuery = ''; statusFilter = 'all'"
          >
            Xem tất cả
          </button>
        </div>

        <!-- Các nhóm ngày (Lưới ảnh to kiểu iPhone Photos, ấn vào ảnh mở thẳng thông tin) -->
        <div v-else class="space-y-5">
          <section v-for="group in groupedByDate" :key="group.dateKey">
            <!-- Dòng ngày gọn 1 hàng kèm gạch phân chia rõ ràng -->
            <div class="flex items-center gap-2.5 px-3 py-2.5 lg:px-0">
              <h3 class="shrink-0 text-xs font-bold uppercase tracking-wide text-[#5C534C]">{{ group.heading }}</h3>
              <span class="shrink-0 text-[11px] font-medium text-[#9A8E83]">· {{ group.items.length }} đơn</span>
              <div class="h-px flex-1 bg-[#E4DBD0]" />
            </div>

            <!-- Lưới ảnh lớn tràn sát nhau kiểu Apple Photos (3 cột mobile, 4-6 cột desktop) -->
            <div class="grid grid-cols-3 gap-0.5 sm:grid-cols-4 md:grid-cols-5 xl:grid-cols-6 lg:gap-1.5">
              <button
                v-for="order in group.items"
                :key="order.id"
                type="button"
                class="group relative aspect-square w-full overflow-hidden bg-[#EFE8DF] text-left focus:outline-none lg:rounded-md"
                @click="openOrderLightbox(order, 0)"
              >
                <!-- Ảnh lớn chiếm toàn bộ ô -->
                <BlobImage
                  v-if="order.photos?.length"
                  :src="order.photos[0].thumb_url"
                  :blob="order.photos[0].thumb_blob"
                  :alt="order.customer_name"
                  img-class="h-full w-full object-cover transition duration-200 group-hover:scale-[1.03]"
                />

                <!-- Nếu đơn không chụp ảnh: ô màu kem sạch hiện tên & cọc -->
                <div
                  v-else
                  class="flex h-full w-full flex-col justify-end bg-[#F3EDE4] p-2.5 text-[#2B2522]"
                >
                  <div>
                    <p class="truncate text-xs font-bold">{{ order.customer_name }}</p>
                    <p class="mt-0.5 truncate text-[10px] text-[#756A61]">{{ formatCollateralText(order) }}</p>
                  </div>
                </div>

                <!-- Icon trạng thái đồng nhất ở góc trên trái của mỗi ảnh -->
                <span
                  class="absolute left-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded text-white shadow-xs"
                  :class="statusIconMeta(order).bg"
                  :title="statusIconMeta(order).title"
                >
                  <component :is="statusIconMeta(order).icon" class="h-3.5 w-3.5" />
                </span>

                <!-- Số ảnh nếu có nhiều hơn 1 ảnh -->
                <span
                  v-if="order.photos?.length > 1"
                  class="absolute right-1 top-1 rounded bg-black/65 px-1.5 py-0.5 text-[10px] font-semibold text-white"
                >
                  +{{ order.photos.length - 1 }}
                </span>

                <!-- Dải tên siêu mỏng ở chân ảnh -->
                <div
                  v-if="order.photos?.length"
                  class="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 via-black/30 to-transparent px-2 pb-1.5 pt-5"
                >
                  <span class="block truncate text-[11px] font-semibold text-white drop-shadow-xs">
                    {{ order.customer_name }}
                  </span>
                </div>
              </button>
            </div>
          </section>
        </div>
      </main>

      <!-- 1 nút + duy nhất trên Mobile (< lg) -->
      <div class="fixed bottom-4 right-4 z-30 safe-pb lg:hidden">
        <button
          type="button"
          class="flex h-12 w-12 items-center justify-center rounded-lg bg-[#6F4E37] text-white shadow-lg shadow-[#6F4E37]/25 transition active:scale-95 active:bg-[#5A3D29]"
          aria-label="Tạo đơn mới"
          @click="openCreateModal()"
        >
          <Plus class="h-6 w-6" />
        </button>
      </div>
    </div>

    <!-- Modal Tạo / Sửa đơn -->
    <AddPhotoModal
      :open="formModalOpen"
      :default-date="formDefaultDate"
      :editing-order="editingOrder"
      :initial-photos="capturedInitialPhotos"
      @close="formModalOpen = false"
      @saved="handleSaved"
      @toast="pushToast"
    />

    <!-- Lightbox toàn màn hình (Xem & Sửa trực tiếp trong cùng 1 giao diện) -->
    <PhotoLightbox
      :open="lightboxOpen"
      :order="lightboxOrder"
      :initial-index="lightboxIndex"
      @close="lightboxOpen = false"
      @changed="loadOrders"
      @delete-order="confirmDeleteOrder = $event"
      @mark-renting="handleMarkRenting"
      @request-return="confirmReturnOrder = $event"
      @toast="pushToast"
    />

    <!-- Dialog xác nhận trả đồ nhanh (không cần chụp ảnh) -->
    <Teleport to="body">
      <div
        v-if="confirmReturnOrder"
        class="fixed inset-0 z-[80] flex items-center justify-center bg-[#231F1D]/55 p-4 backdrop-blur-[2px] animate-fade-in"
        @click.self="confirmReturnOrder = null"
      >
        <div class="w-full max-w-sm rounded-lg border border-[#EAE2D7] bg-white p-5 shadow-2xl">
          <h3 class="text-base font-bold text-[#2B2522]">Xác nhận đã trả đồ?</h3>
          <p class="mt-1 text-sm text-[#756A61]">
            Khách: <strong class="text-[#2B2522]">{{ confirmReturnOrder.customer_name }}</strong>
          </p>
          <div
            class="mt-3 rounded-md px-3 py-2 text-xs font-semibold"
            :class="
              confirmReturnOrder.collateral_type === 'cccd'
                ? 'bg-[#F5EBE1] text-[#61412A]'
                : 'bg-[#EEF5F0] text-[#2E573D]'
            "
          >
            Nhớ hoàn trả: {{ formatCollateralText(confirmReturnOrder) }}
          </div>
          <div class="mt-4 flex justify-end gap-2">
            <button
              type="button"
              class="h-9 rounded-md px-3.5 text-xs font-semibold text-[#756A61] hover:bg-[#F3EDE4]"
              @click="confirmReturnOrder = null"
            >
              Hủy
            </button>
            <button
              type="button"
              class="flex h-9 items-center gap-1.5 rounded-md bg-[#3F6A4F] px-4 text-xs font-semibold text-white hover:bg-[#31553E]"
              @click="executeReturn"
            >
              <CheckCircle2 class="h-4 w-4" />
              Xác nhận
            </button>
          </div>
        </div>
      </div>
    </Teleport>

    <!-- Dialog xác nhận xóa đơn -->
    <Teleport to="body">
      <div
        v-if="confirmDeleteOrder"
        class="fixed inset-0 z-[80] flex items-center justify-center bg-[#231F1D]/55 p-4 backdrop-blur-[2px] animate-fade-in"
        @click.self="confirmDeleteOrder = null"
      >
        <div class="w-full max-w-sm rounded-lg border border-[#EAE2D7] bg-white p-5 shadow-2xl">
          <h3 class="text-base font-bold text-[#2B2522]">Xóa đơn này?</h3>
          <p class="mt-1 text-xs text-[#756A61]">
            Đơn của <strong class="text-[#2B2522]">{{ confirmDeleteOrder.customer_name }}</strong> sẽ bị xóa khỏi máy.
          </p>
          <div class="mt-4 flex justify-end gap-2">
            <button
              type="button"
              class="h-9 rounded-md px-3.5 text-xs font-semibold text-[#756A61] hover:bg-[#F3EDE4]"
              @click="confirmDeleteOrder = null"
            >
              Hủy
            </button>
            <button
              type="button"
              class="h-9 rounded-md bg-[#A63A2B] px-4 text-xs font-semibold text-white hover:bg-[#8B2F22]"
              @click="executeDelete"
            >
              Xóa hẳn
            </button>
          </div>
        </div>
      </div>
    </Teleport>

    <ToastHost :toasts="toasts" @dismiss="dismissToast" />
  </div>
</template>
