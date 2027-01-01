<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import {
  ChevronLeft,
  ChevronRight,
  X,
  ZoomIn,
  ZoomOut,
  Check,
  Trash2,
  Phone,
  Pencil,
  CheckCircle2,
  PackageCheck,
  Banknote,
  CreditCard,
  Camera,
  ImagePlus,
  Loader2,
  Image as ImageIcon
} from 'lucide-vue-next'
import { compressImageFile } from '../services/imageCompressor'
import { deleteSinglePhoto, updateOrder } from '../services/photoLogRepository'
import {
  formatCollateralText,
  formatDateShort,
  formatVND,
  getOrderStatusInfo,
  toDateKey
} from '../utils/formatters'

const props = defineProps({
  open: {
    type: Boolean,
    default: false
  },
  order: {
    type: Object,
    default: null
  },
  initialIndex: {
    type: Number,
    default: 0
  }
})

const emit = defineEmits([
  'close',
  'changed',
  'delete-order',
  'mark-renting',
  'request-return',
  'toast'
])

const currentIndex = ref(0)
const zoomed = ref(false)
const currentUrl = ref('')
const mobileEditExpanded = ref(false)
const saving = ref(false)
const addingPhoto = ref(false)
const touchStartX = ref(0)

const cameraInputRef = ref(null)
const galleryInputRef = ref(null)

// Form đồng bộ trực tiếp trong cùng 1 giao diện xem & sửa
const form = reactive({
  customer_name: '',
  customer_phone: '',
  rent_date: '',
  due_date: '',
  collateral_type: 'cash',
  deposit_amount: '',
  cccd_note: '',
  status: 'renting',
  note: '',
  photo_note: ''
})

const photos = computed(() => props.order?.photos || [])
const currentPhoto = computed(() => photos.value[currentIndex.value] || null)
const statusInfo = computed(() => (props.order ? getOrderStatusInfo(props.order, toDateKey()) : null))

function syncFormFromOrder(order, photo) {
  if (!order) return
  form.customer_name = order.customer_name || ''
  form.customer_phone = order.customer_phone || ''
  form.rent_date = order.rent_date || ''
  form.due_date = order.due_date || ''
  form.collateral_type = order.collateral_type || 'cash'
  form.deposit_amount = order.deposit_amount ? String(order.deposit_amount) : ''
  form.cccd_note = order.cccd_note || ''
  form.status = order.status || 'renting'
  form.note = order.note || ''
  form.photo_note = photo?.note || ''
}

const isDirty = computed(() => {
  const o = props.order
  if (!o) return false
  const photoNoteChanged = currentPhoto.value ? form.photo_note !== (currentPhoto.value.note || '') : false
  return (
    photoNoteChanged ||
    form.customer_name !== (o.customer_name || '') ||
    form.customer_phone !== (o.customer_phone || '') ||
    form.rent_date !== (o.rent_date || '') ||
    form.due_date !== (o.due_date || '') ||
    form.collateral_type !== (o.collateral_type || 'cash') ||
    String(form.deposit_amount || '') !== (o.deposit_amount ? String(o.deposit_amount) : '') ||
    form.cccd_note !== (o.cccd_note || '') ||
    form.note !== (o.note || '')
  )
})

function revokeUrl() {
  if (currentUrl.value && currentUrl.value.startsWith('blob:')) {
    URL.revokeObjectURL(currentUrl.value)
  }
  currentUrl.value = ''
}

watch(
  () => [props.open, props.initialIndex, props.order?.id],
  ([isOpen, idx]) => {
    if (isOpen) {
      currentIndex.value = Math.min(Math.max(0, idx), Math.max(0, photos.value.length - 1))
      zoomed.value = false
      mobileEditExpanded.value = false
      syncFormFromOrder(props.order, currentPhoto.value)
    } else {
      revokeUrl()
    }
  },
  { immediate: true }
)

watch(
  () => [props.open, props.order, currentPhoto.value],
  ([isOpen, order, photo]) => {
    revokeUrl()
    if (isOpen && order) {
      syncFormFromOrder(order, photo)
      if (photo) {
        if (photo.full_url || photo.thumb_url) {
          currentUrl.value = photo.full_url || photo.thumb_url
        } else {
          const blob = photo.full_blob || photo.thumb_blob
          if (blob instanceof Blob) {
            currentUrl.value = URL.createObjectURL(blob)
          }
        }
      }
    }
  },
  { immediate: true }
)

function prevPhoto() {
  if (photos.value.length <= 1) return
  zoomed.value = false
  currentIndex.value = (currentIndex.value - 1 + photos.value.length) % photos.value.length
}

function nextPhoto() {
  if (photos.value.length <= 1) return
  zoomed.value = false
  currentIndex.value = (currentIndex.value + 1) % photos.value.length
}

function onKeyDown(e) {
  if (!props.open) return
  const tag = e.target?.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA') {
    if (e.key === 'Escape') e.target.blur()
    return
  }
  if (e.key === 'Escape') emit('close')
  else if (e.key === 'ArrowLeft') prevPhoto()
  else if (e.key === 'ArrowRight') nextPhoto()
}

onMounted(() => window.addEventListener('keydown', onKeyDown))
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeyDown)
  revokeUrl()
})

function onTouchStart(e) {
  if (zoomed.value) return
  touchStartX.value = e.changedTouches[0]?.screenX || 0
}

function onTouchEnd(e) {
  if (zoomed.value) return
  const endX = e.changedTouches[0]?.screenX || 0
  const delta = endX - touchStartX.value
  if (Math.abs(delta) > 48) {
    if (delta > 0) prevPhoto()
    else nextPhoto()
  }
}

async function saveAllChanges() {
  if (!props.order) return
  if (!form.customer_name.trim() || !form.customer_phone.trim()) {
    emit('toast', { type: 'warning', message: 'Tên khách và SĐT không được để trống' })
    return
  }
  if (form.collateral_type === 'cash' && (!form.deposit_amount || Number(form.deposit_amount) <= 0)) {
    emit('toast', { type: 'warning', message: 'Vui lòng nhập số tiền cọc' })
    return
  }
  if (!form.rent_date || !form.due_date || form.due_date < form.rent_date) {
    emit('toast', { type: 'warning', message: 'Ngày trả không hợp lệ' })
    return
  }

  saving.value = true
  try {
    const updatedPhotoNotes = {}
    if (currentPhoto.value) {
      updatedPhotoNotes[currentPhoto.value.id] = form.photo_note
    }

    await updateOrder(
      props.order.id,
      {
        customer_name: form.customer_name.trim(),
        customer_phone: form.customer_phone.trim(),
        rent_date: form.rent_date,
        due_date: form.due_date,
        collateral_type: form.collateral_type,
        deposit_amount:
          form.collateral_type === 'cash' ? Number(String(form.deposit_amount).replace(/\D/g, '')) || 0 : 0,
        cccd_note: form.collateral_type === 'cccd' ? form.cccd_note.trim() : '',
        note: form.note.trim()
      },
      { updatedPhotoNotes }
    )
    mobileEditExpanded.value = false
    emit('changed')
    emit('toast', { type: 'success', message: 'Đã lưu thay đổi' })
  } catch (err) {
    emit('toast', { type: 'error', message: err.message || 'Không thể lưu thay đổi' })
  } finally {
    saving.value = false
  }
}

async function handleAddPhotos(event) {
  const files = Array.from(event.target?.files || [])
  if (!files.length || !props.order) return

  addingPhoto.value = true
  try {
    const added = []
    for (const file of files) {
      const c = await compressImageFile(file)
      added.push({
        note: '',
        thumb_blob: c.thumb_blob,
        full_blob: c.full_blob,
        original_size_bytes: c.original_size_bytes,
        compressed_size_bytes: c.compressed_size_bytes
      })
    }
    const prevLen = photos.value.length
    await updateOrder(props.order.id, {}, { addedPhotos: added })
    emit('changed')
    currentIndex.value = prevLen
    emit('toast', { type: 'success', message: `Đã thêm ${added.length} ảnh` })
  } catch (err) {
    emit('toast', { type: 'error', message: err.message || 'Không thể thêm ảnh' })
  } finally {
    addingPhoto.value = false
    if (event.target) event.target.value = ''
  }
}

async function handleDeleteCurrentPhoto() {
  if (!currentPhoto.value) return
  await deleteSinglePhoto(currentPhoto.value.id)
  emit('changed')
  emit('toast', { type: 'info', message: 'Đã xóa ảnh này' })
  if (currentIndex.value >= photos.value.length - 1) {
    currentIndex.value = Math.max(0, photos.value.length - 2)
  }
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open && order"
      class="fixed inset-0 z-[70] flex flex-col bg-[#141210] text-white lg:flex-row animate-fade-in"
      role="dialog"
      aria-modal="true"
    >
      <!-- Input thêm ảnh trực tiếp ngay trong màn hình xem/sửa -->
      <input
        ref="cameraInputRef"
        type="file"
        accept="image/*"
        capture="environment"
        class="hidden"
        @change="handleAddPhotos"
      />
      <input
        ref="galleryInputRef"
        type="file"
        accept="image/*"
        multiple
        class="hidden"
        @change="handleAddPhotos"
      />

      <!-- CỘT TRÁI: ẢNH TOÀN MÀN HÌNH -->
      <div class="relative flex min-h-0 flex-1 flex-col bg-black">
        <!-- Thanh điều khiển trên ảnh -->
        <div class="flex items-center justify-between gap-2 px-3 py-2.5 safe-pt lg:px-5">
          <div class="flex items-center gap-2 text-xs font-medium text-white/85">
            <span v-if="photos.length > 0" class="rounded bg-white/15 px-2 py-1 tabular-nums">
              {{ currentIndex + 1 }} / {{ photos.length }}
            </span>
            <span v-if="statusInfo" class="rounded border px-2 py-0.5 text-[11px] font-semibold" :class="statusInfo.badgeClass">
              {{ statusInfo.label }}
            </span>
          </div>

          <div class="flex items-center gap-1.5">
            <button
              type="button"
              :disabled="addingPhoto"
              class="flex h-9 items-center gap-1 rounded-md bg-white/15 px-2.5 text-xs font-medium text-white hover:bg-white/25"
              title="Chụp thêm ảnh"
              @click="cameraInputRef?.click()"
            >
              <Loader2 v-if="addingPhoto" class="h-3.5 w-3.5 animate-spin" />
              <Camera v-else class="h-3.5 w-3.5" />
              <span class="hidden sm:inline">Chụp thêm</span>
            </button>

            <button
              type="button"
              :disabled="addingPhoto"
              class="flex h-9 items-center gap-1 rounded-md bg-white/15 px-2.5 text-xs font-medium text-white hover:bg-white/25"
              title="Chọn thêm ảnh từ máy"
              @click="galleryInputRef?.click()"
            >
              <ImagePlus class="h-3.5 w-3.5" />
              <span class="hidden sm:inline">Thêm ảnh</span>
            </button>

            <button
              v-if="currentPhoto"
              type="button"
              class="flex h-9 items-center gap-1 rounded-md bg-white/15 px-2.5 text-xs font-medium text-white hover:bg-white/25"
              @click="zoomed = !zoomed"
            >
              <ZoomOut v-if="zoomed" class="h-4 w-4" />
              <ZoomIn v-else class="h-4 w-4" />
              <span>{{ zoomed ? '1x' : '2x' }}</span>
            </button>

            <button
              type="button"
              class="flex h-9 w-9 items-center justify-center rounded-md bg-white/15 text-white hover:bg-white/25"
              aria-label="Đóng"
              @click="emit('close')"
            >
              <X class="h-5 w-5" />
            </button>
          </div>
        </div>

        <!-- Vùng hiển thị ảnh -->
        <div
          class="relative flex flex-1 items-center justify-center overflow-auto"
          @touchstart="onTouchStart"
          @touchend="onTouchEnd"
        >
          <div
            v-if="currentUrl"
            class="flex items-center justify-center p-2"
            :class="zoomed ? 'cursor-zoom-out' : 'cursor-zoom-in'"
            @click="zoomed = !zoomed"
          >
            <img
              :src="currentUrl"
              :alt="currentPhoto?.note || order.customer_name"
              class="select-none transition-all duration-200"
              :class="
                zoomed
                  ? 'w-[190vw] max-w-none lg:w-[1100px]'
                  : mobileEditExpanded
                    ? 'max-h-[30vh] max-w-full object-contain lg:max-h-[85vh]'
                    : 'max-h-[58vh] max-w-full object-contain lg:max-h-[85vh]'
              "
            />
          </div>

          <div v-else class="flex flex-col items-center justify-center py-8 text-white/40">
            <ImageIcon class="mb-2 h-9 w-9" />
            <p class="text-xs">Chưa có ảnh đính kèm</p>
          </div>

          <button
            v-if="photos.length > 1 && !zoomed"
            type="button"
            class="absolute left-2.5 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-md bg-black/60 text-white hover:bg-black/85"
            @click.stop="prevPhoto"
          >
            <ChevronLeft class="h-6 w-6" />
          </button>
          <button
            v-if="photos.length > 1 && !zoomed"
            type="button"
            class="absolute right-2.5 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-md bg-black/60 text-white hover:bg-black/85"
            @click.stop="nextPhoto"
          >
            <ChevronRight class="h-6 w-6" />
          </button>
        </div>

        <!-- PANEL DƯỚI TRÊN MOBILE (< lg): Xem nhanh HOẶC mở rộng sửa ngay tại chỗ -->
        <div class="max-h-[64dvh] overflow-y-auto border-t border-white/10 bg-[#1D1A18] px-4 pt-3 safe-pb lg:hidden">
          <!-- Chế độ xem gọn -->
          <template v-if="!mobileEditExpanded">
            <div class="flex items-center justify-between gap-2">
              <div class="min-w-0">
                <h3 class="truncate text-base font-bold text-white">{{ order.customer_name }}</h3>
                <p class="text-xs text-white/70 tabular-nums">
                  {{ order.customer_phone }} · {{ formatDateShort(order.rent_date) }} → {{ formatDateShort(order.due_date) }}
                </p>
              </div>
              <a
                v-if="order.customer_phone"
                :href="`tel:${order.customer_phone}`"
                class="flex h-9 shrink-0 items-center gap-1.5 rounded-md bg-[#3F6A4F] px-3 text-xs font-semibold text-white"
              >
                <Phone class="h-3.5 w-3.5" />
                <span>Gọi</span>
              </a>
            </div>

            <div class="mt-2 flex flex-wrap items-center gap-2 text-xs text-[#E3C9AE]">
              <span class="inline-flex items-center gap-1 rounded bg-white/10 px-2 py-0.5 font-semibold">
                <CreditCard v-if="order.collateral_type === 'cccd'" class="h-3.5 w-3.5" />
                <Banknote v-else class="h-3.5 w-3.5" />
                {{ formatCollateralText(order) }}
              </span>
              <span v-if="currentPhoto?.note" class="truncate text-white/90">{{ currentPhoto.note }}</span>
              <span v-else-if="order.note" class="truncate text-white/75">{{ order.note }}</span>
            </div>

            <div class="mt-3 flex items-center gap-2">
              <button
                type="button"
                class="flex h-10 items-center gap-1.5 rounded-md bg-white/12 px-3 text-xs font-semibold text-white"
                @click="mobileEditExpanded = true"
              >
                <Pencil class="h-3.5 w-3.5" />
                Sửa
              </button>
              <button
                type="button"
                class="flex h-10 w-10 items-center justify-center rounded-md bg-[#A63A2B]/25 text-[#F5B7AE]"
                title="Xóa đơn"
                @click="emit('delete-order', order)"
              >
                <Trash2 class="h-4 w-4" />
              </button>

              <button
                v-if="order.status === 'booked'"
                type="button"
                class="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-md bg-white text-xs font-bold text-[#231F1D]"
                @click="emit('mark-renting', order)"
              >
                <PackageCheck class="h-4 w-4" />
                Đã giao đồ
              </button>
              <button
                v-else-if="order.status === 'renting'"
                type="button"
                class="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-md bg-[#6F4E37] text-xs font-bold text-white"
                @click="emit('request-return', order)"
              >
                <CheckCircle2 class="h-4 w-4" />
                Xác nhận trả đồ
              </button>
              <div
                v-else
                class="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-md bg-[#3F6A4F]/25 text-xs font-semibold text-[#86C59C]"
              >
                <CheckCircle2 class="h-4 w-4" />
                Đã trả đồ
              </div>
            </div>
          </template>

          <!-- Chế độ sửa trực tiếp ngay trong cùng màn hình mobile -->
          <div v-else class="space-y-3">
            <div class="flex items-center justify-between">
              <span class="text-xs font-bold text-white">Chỉnh sửa thông tin đơn</span>
              <button
                type="button"
                class="text-xs text-white/65"
                @click="mobileEditExpanded = false; syncFormFromOrder(order, currentPhoto)"
              >
                Thu gọn
              </button>
            </div>

            <div v-if="currentPhoto" class="space-y-1">
              <div class="flex items-center justify-between">
                <label class="text-[11px] text-white/60">Note ảnh hiện tại</label>
                <button type="button" class="text-[11px] text-[#F5B7AE]" @click="handleDeleteCurrentPhoto">
                  Xóa ảnh này
                </button>
              </div>
              <input
                v-model="form.photo_note"
                type="text"
                placeholder="Ghi note lên ảnh..."
                class="h-9 w-full rounded-md border border-white/15 bg-white/10 px-2.5 text-xs text-white focus:border-[#C9A686] focus:outline-none"
              />
            </div>

            <div class="grid grid-cols-2 gap-2">
              <input
                v-model="form.customer_name"
                type="text"
                placeholder="Tên khách"
                class="h-9 rounded-md border border-white/15 bg-white/10 px-2.5 text-xs text-white focus:border-[#C9A686] focus:outline-none"
              />
              <input
                v-model="form.customer_phone"
                type="tel"
                inputmode="tel"
                placeholder="SĐT"
                class="h-9 rounded-md border border-white/15 bg-white/10 px-2.5 text-xs text-white focus:border-[#C9A686] focus:outline-none"
              />
            </div>

            <div class="grid grid-cols-2 rounded-md bg-white/10 p-0.5">
              <button
                type="button"
                class="h-8 rounded text-xs font-semibold"
                :class="form.collateral_type === 'cash' ? 'bg-white text-[#231F1D]' : 'text-white/70'"
                @click="form.collateral_type = 'cash'"
              >
                Tiền cọc
              </button>
              <button
                type="button"
                class="h-8 rounded text-xs font-semibold"
                :class="form.collateral_type === 'cccd' ? 'bg-white text-[#231F1D]' : 'text-white/70'"
                @click="form.collateral_type = 'cccd'"
              >
                Giữ CCCD
              </button>
            </div>

            <input
              v-if="form.collateral_type === 'cash'"
              v-model="form.deposit_amount"
              type="number"
              inputmode="numeric"
              placeholder="Số tiền cọc"
              class="h-9 w-full rounded-md border border-white/15 bg-white/10 px-2.5 text-xs text-white focus:border-[#C9A686] focus:outline-none"
            />
            <input
              v-else
              v-model="form.cccd_note"
              type="text"
              placeholder="4 số cuối CCCD / ghi chú"
              class="h-9 w-full rounded-md border border-white/15 bg-white/10 px-2.5 text-xs text-white focus:border-[#C9A686] focus:outline-none"
            />

            <div class="grid grid-cols-2 gap-2">
              <input
                v-model="form.rent_date"
                type="date"
                class="h-9 rounded-md border border-white/15 bg-white/10 px-2 text-xs text-white focus:border-[#C9A686] focus:outline-none"
              />
              <input
                v-model="form.due_date"
                type="date"
                class="h-9 rounded-md border border-white/15 bg-white/10 px-2 text-xs text-white focus:border-[#C9A686] focus:outline-none"
              />
            </div>

            <input
              v-model="form.note"
              type="text"
              placeholder="Ghi chú chung..."
              class="h-9 w-full rounded-md border border-white/15 bg-white/10 px-2.5 text-xs text-white focus:border-[#C9A686] focus:outline-none"
            />

            <button
              type="button"
              :disabled="saving"
              class="flex h-10 w-full items-center justify-center gap-1.5 rounded-md bg-[#6F4E37] text-xs font-bold text-white"
              @click="saveAllChanges"
            >
              <Check class="h-4 w-4" />
              Lưu thay đổi
            </button>
          </div>
        </div>
      </div>

      <!-- CỘT PHẢI TRÊN MÁY TÍNH (>= lg): XEM & SỬA TRỰC TIẾP TRONG CÙNG 1 GIAO DIỆN -->
      <aside class="hidden w-[380px] shrink-0 flex-col border-l border-[#2F2A26] bg-white text-[#2B2522] lg:flex">
        <div class="flex items-center justify-between border-b border-[#EFE8DF] px-5 py-3.5">
          <h3 class="text-sm font-bold text-[#2B2522]">Chi tiết & Sửa đơn</h3>
          <a
            v-if="form.customer_phone"
            :href="`tel:${form.customer_phone}`"
            class="inline-flex h-8 items-center gap-1.5 rounded-md bg-[#3F6A4F] px-3 text-xs font-semibold text-white hover:bg-[#31553E]"
          >
            <Phone class="h-3.5 w-3.5" />
            Gọi ngay
          </a>
        </div>

        <div class="flex-1 space-y-3.5 overflow-y-auto p-5">
          <!-- Note trực tiếp trên ảnh đang xem -->
          <div v-if="currentPhoto" class="space-y-1.5">
            <div class="flex items-center justify-between">
              <label class="text-xs font-semibold text-[#5C534C]">Note trên ảnh này</label>
              <button
                type="button"
                class="text-[11px] font-medium text-[#A63A2B] hover:underline"
                @click="handleDeleteCurrentPhoto"
              >
                Xóa ảnh này
              </button>
            </div>
            <textarea
              v-model="form.photo_note"
              rows="2"
              placeholder="Ghi chú tình trạng đồ, vết lỗi, phụ kiện..."
              class="w-full resize-none rounded-md border border-[#DDD3C7] bg-[#FAF7F2] p-2.5 text-xs text-[#2B2522] focus:border-[#6F4E37] focus:bg-white focus:outline-none"
            />
          </div>

          <!-- Tên & SĐT -->
          <div class="grid grid-cols-2 gap-2.5">
            <div>
              <label class="mb-1 block text-xs font-medium text-[#756A61]">Tên khách</label>
              <input
                v-model="form.customer_name"
                type="text"
                class="h-9 w-full rounded-md border border-[#DDD3C7] bg-white px-2.5 text-sm text-[#2B2522] focus:border-[#6F4E37] focus:outline-none"
              />
            </div>
            <div>
              <label class="mb-1 block text-xs font-medium text-[#756A61]">Số điện thoại</label>
              <input
                v-model="form.customer_phone"
                type="tel"
                class="h-9 w-full rounded-md border border-[#DDD3C7] bg-white px-2.5 text-sm text-[#2B2522] focus:border-[#6F4E37] focus:outline-none"
              />
            </div>
          </div>

          <!-- Thế chấp: Segmented control -->
          <div class="space-y-2">
            <label class="block text-xs font-medium text-[#756A61]">Thế chấp</label>
            <div class="grid grid-cols-2 rounded-md bg-[#F2ECE3] p-1">
              <button
                type="button"
                class="flex h-8 items-center justify-center gap-1.5 rounded text-xs font-semibold transition"
                :class="form.collateral_type === 'cash' ? 'bg-white text-[#2B2522] shadow-xs' : 'text-[#756A61]'"
                @click="form.collateral_type = 'cash'"
              >
                <Banknote class="h-3.5 w-3.5" />
                <span>Tiền cọc</span>
              </button>
              <button
                type="button"
                class="flex h-8 items-center justify-center gap-1.5 rounded text-xs font-semibold transition"
                :class="form.collateral_type === 'cccd' ? 'bg-white text-[#2B2522] shadow-xs' : 'text-[#756A61]'"
                @click="form.collateral_type = 'cccd'"
              >
                <CreditCard class="h-3.5 w-3.5" />
                <span>Giữ CCCD</span>
              </button>
            </div>

            <div v-if="form.collateral_type === 'cash'" class="space-y-1.5">
              <input
                v-model="form.deposit_amount"
                type="number"
                min="0"
                step="10000"
                placeholder="Số tiền cọc"
                class="h-9 w-full rounded-md border border-[#DDD3C7] bg-white px-2.5 text-sm font-semibold text-[#2B2522] focus:border-[#6F4E37] focus:outline-none"
              />
              <div class="flex gap-1">
                <button
                  v-for="preset in [100000, 200000, 300000, 500000]"
                  :key="preset"
                  type="button"
                  class="flex-1 rounded bg-[#F3EDE4] py-1 text-[10px] font-medium text-[#5C534C] hover:bg-[#E7DDD0]"
                  @click="form.deposit_amount = String(preset)"
                >
                  {{ formatVND(preset) }}
                </button>
              </div>
            </div>

            <input
              v-else
              v-model="form.cccd_note"
              type="text"
              placeholder="4 số cuối CCCD / ghi chú..."
              class="h-9 w-full rounded-md border border-[#DDD3C7] bg-white px-2.5 text-xs text-[#2B2522] focus:border-[#6F4E37] focus:outline-none"
            />
          </div>

          <!-- Ngày thuê & Hẹn trả -->
          <div class="grid grid-cols-2 gap-2.5">
            <div>
              <label class="mb-1 block text-xs font-medium text-[#756A61]">Ngày thuê</label>
              <input
                v-model="form.rent_date"
                type="date"
                class="h-9 w-full rounded-md border border-[#DDD3C7] bg-white px-2 text-xs font-semibold text-[#2B2522] focus:border-[#6F4E37] focus:outline-none"
              />
            </div>
            <div>
              <label class="mb-1 block text-xs font-medium text-[#756A61]">Hẹn trả</label>
              <input
                v-model="form.due_date"
                type="date"
                class="h-9 w-full rounded-md border border-[#DDD3C7] bg-white px-2 text-xs font-semibold text-[#2B2522] focus:border-[#6F4E37] focus:outline-none"
              />
            </div>
          </div>

          <!-- Ghi chú chung -->
          <div>
            <label class="mb-1 block text-xs font-medium text-[#756A61]">Ghi chú thêm</label>
            <input
              v-model="form.note"
              type="text"
              placeholder="Không bắt buộc..."
              class="h-9 w-full rounded-md border border-[#DDD3C7] bg-white px-2.5 text-xs text-[#2B2522] focus:border-[#6F4E37] focus:outline-none"
            />
          </div>

          <!-- Nút lưu thay đổi (chỉ nổi bật khi có chỉnh sửa) -->
          <button
            type="button"
            :disabled="!isDirty || saving"
            class="flex h-9 w-full items-center justify-center gap-1.5 rounded-md bg-[#2B2522] text-xs font-semibold text-white transition hover:bg-[#433A35] disabled:cursor-not-allowed disabled:bg-[#EAE2D7] disabled:text-[#9A8E83]"
            @click="saveAllChanges"
          >
            <Check class="h-3.5 w-3.5" />
            <span>{{ isDirty ? 'Lưu thay đổi' : 'Chưa có thay đổi' }}</span>
          </button>
        </div>

        <!-- Footer trạng thái & Xóa đơn -->
        <div class="flex items-center gap-2 border-t border-[#EFE8DF] bg-[#FAF7F2] px-5 py-3">
          <button
            type="button"
            class="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-[#E7BAB0] bg-[#FDF1EE] text-[#A63A2B] hover:bg-[#F9E3DD]"
            title="Xóa đơn này"
            @click="emit('delete-order', order)"
          >
            <Trash2 class="h-4 w-4" />
          </button>

          <button
            v-if="order.status === 'booked'"
            type="button"
            class="flex h-9 flex-1 items-center justify-center gap-1.5 rounded-md bg-[#2B2522] text-xs font-semibold text-white hover:bg-[#3F3733]"
            @click="emit('mark-renting', order)"
          >
            <PackageCheck class="h-4 w-4" />
            Đã giao đồ
          </button>
          <button
            v-else-if="order.status === 'renting'"
            type="button"
            class="flex h-9 flex-1 items-center justify-center gap-1.5 rounded-md bg-[#6F4E37] text-xs font-semibold text-white hover:bg-[#5A3D29]"
            @click="emit('request-return', order)"
          >
            <CheckCircle2 class="h-4 w-4" />
            Xác nhận trả đồ
          </button>
          <div
            v-else
            class="flex h-9 flex-1 items-center justify-center gap-1.5 rounded-md bg-[#EEF5F0] text-xs font-semibold text-[#2E573D]"
          >
            <CheckCircle2 class="h-4 w-4" />
            Đã hoàn tất trả đồ
          </div>
        </div>
      </aside>
    </div>
  </Teleport>
</template>
