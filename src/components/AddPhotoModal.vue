<script setup>
import { computed, reactive, ref, watch } from 'vue'
import {
  Camera,
  ImagePlus,
  X,
  Trash2,
  Loader2,
  Banknote,
  CreditCard
} from 'lucide-vue-next'
import BlobImage from './BlobImage.vue'
import { compressImageFile } from '../services/imageCompressor'
import { createOrder, updateOrder } from '../services/photoLogRepository'
import { addDays, formatVND, toDateKey } from '../utils/formatters'

const props = defineProps({
  open: {
    type: Boolean,
    default: false
  },
  defaultDate: {
    type: String,
    default: ''
  },
  editingOrder: {
    type: Object,
    default: null
  },
  initialPhotos: {
    type: Array,
    default: () => []
  }
})

const emit = defineEmits(['close', 'saved', 'toast'])

const isEditMode = computed(() => Boolean(props.editingOrder?.id))

const cameraInputRef = ref(null)
const galleryInputRef = ref(null)
const nameInputRef = ref(null)

const compressing = ref(false)
const saving = ref(false)
const formError = ref('')

const existingPhotos = ref([])
const removedPhotoIds = ref([])
const draftPhotos = ref([])

const form = reactive({
  customer_name: '',
  customer_phone: '',
  rent_date: toDateKey(),
  due_date: addDays(toDateKey(), 3),
  collateral_type: '',
  deposit_amount: '',
  cccd_note: '',
  status: 'renting',
  note: ''
})

function resetForm() {
  const baseDate = props.defaultDate || toDateKey()
  formError.value = ''
  removedPhotoIds.value = []

  if (props.editingOrder) {
    form.customer_name = props.editingOrder.customer_name || ''
    form.customer_phone = props.editingOrder.customer_phone || ''
    form.rent_date = props.editingOrder.rent_date || baseDate
    form.due_date = props.editingOrder.due_date || addDays(baseDate, 3)
    form.collateral_type = props.editingOrder.collateral_type || 'cash'
    form.deposit_amount = props.editingOrder.deposit_amount ? String(props.editingOrder.deposit_amount) : ''
    form.cccd_note = props.editingOrder.cccd_note || ''
    form.status = props.editingOrder.status || 'renting'
    form.note = props.editingOrder.note || ''
    existingPhotos.value = (props.editingOrder.photos || []).map((p) => ({ ...p }))
    draftPhotos.value = []
  } else {
    form.customer_name = ''
    form.customer_phone = ''
    form.rent_date = baseDate
    form.due_date = addDays(baseDate, 3)
    form.collateral_type = ''
    form.deposit_amount = ''
    form.cccd_note = ''
    form.status = baseDate > toDateKey() ? 'booked' : 'renting'
    form.note = ''
    existingPhotos.value = []
    draftPhotos.value = (props.initialPhotos || []).map((p) => ({ ...p }))
  }
}

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) {
      resetForm()
      setTimeout(() => nameInputRef.value?.focus?.(), 120)
    }
  }
)

function setQuickDue(days) {
  const base = form.rent_date || toDateKey()
  form.due_date = addDays(base, days)
}

async function handleFiles(event) {
  const files = Array.from(event.target?.files || [])
  if (!files.length) return

  compressing.value = true
  try {
    for (const file of files) {
      const compressed = await compressImageFile(file)
      draftPhotos.value.push({
        tempId: `tmp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        note: '',
        thumb_blob: compressed.thumb_blob,
        full_blob: compressed.full_blob,
        original_size_bytes: compressed.original_size_bytes,
        compressed_size_bytes: compressed.compressed_size_bytes,
        full_size_bytes: compressed.full_size_bytes,
        savings_percent: compressed.savings_percent
      })
    }
  } catch (err) {
    emit('toast', { type: 'error', message: err.message || 'Không thể đọc ảnh' })
  } finally {
    compressing.value = false
    if (event.target) event.target.value = ''
  }
}

function removeExistingPhoto(id) {
  existingPhotos.value = existingPhotos.value.filter((p) => p.id !== id)
  if (!removedPhotoIds.value.includes(id)) removedPhotoIds.value.push(id)
}

function removeDraftPhoto(tempId) {
  draftPhotos.value = draftPhotos.value.filter((p) => p.tempId !== tempId)
}

async function handleSave() {
  formError.value = ''

  if (!form.customer_name.trim()) {
    formError.value = 'Nhập tên khách hàng.'
    return
  }
  if (!form.customer_phone.trim()) {
    formError.value = 'Nhập số điện thoại.'
    return
  }
  if (!form.collateral_type) {
    formError.value = 'Vui lòng chọn Tiền cọc hoặc Giữ CCCD.'
    return
  }
  if (form.collateral_type === 'cash' && (!form.deposit_amount || Number(form.deposit_amount) <= 0)) {
    formError.value = 'Nhập số tiền cọc.'
    return
  }
  if (!form.rent_date || !form.due_date || form.due_date < form.rent_date) {
    formError.value = 'Kiểm tra lại ngày thuê / ngày trả.'
    return
  }

  saving.value = true
  try {
    const payload = {
      customer_name: form.customer_name.trim(),
      customer_phone: form.customer_phone.trim(),
      rent_date: form.rent_date,
      due_date: form.due_date,
      collateral_type: form.collateral_type,
      deposit_amount:
        form.collateral_type === 'cash' ? Number(String(form.deposit_amount).replace(/\D/g, '')) || 0 : 0,
      cccd_note: form.collateral_type === 'cccd' ? form.cccd_note.trim() : '',
      status: form.status,
      note: form.note.trim()
    }

    if (isEditMode.value) {
      const updatedPhotoNotes = {}
      for (const p of existingPhotos.value) {
        updatedPhotoNotes[p.id] = p.note || ''
      }
      const updated = await updateOrder(props.editingOrder.id, payload, {
        addedPhotos: draftPhotos.value,
        removedPhotoIds: removedPhotoIds.value,
        updatedPhotoNotes
      })
      emit('saved', { order: updated, mode: 'edit' })
    } else {
      const created = await createOrder(payload, draftPhotos.value)
      emit('saved', { order: created, mode: 'create' })
    }
    emit('close')
  } catch (err) {
    emit('toast', { type: 'error', message: err.message || 'Không thể lưu đơn' })
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      class="fixed inset-0 z-50 flex items-end justify-center bg-[#231F1D]/45 backdrop-blur-[2px] sm:items-center sm:p-4 animate-fade-in"
      @click.self="emit('close')"
    >
      <div
        class="flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-xl bg-white shadow-2xl sm:rounded-lg border border-[#EAE2D7] animate-sheet-up"
      >
        <!-- Header -->
        <div class="flex items-center justify-between border-b border-[#EFE8DF] px-5 py-3.5">
          <h2 class="text-[15px] font-bold text-[#2B2522]">
            {{ isEditMode ? 'Sửa đơn thuê' : 'Tạo đơn mới' }}
          </h2>
          <button
            type="button"
            class="flex h-8 w-8 items-center justify-center rounded-md text-[#8A7E74] transition hover:bg-[#F3EDE4] hover:text-[#2B2522]"
            aria-label="Đóng"
            @click="emit('close')"
          >
            <X class="h-4 w-4" />
          </button>
        </div>

        <form class="flex-1 space-y-4 overflow-y-auto px-5 py-4" @submit.prevent="handleSave">
          <!-- 1. Ảnh đính kèm (header gọn + 2 nút phụ nhỏ nằm cùng hàng) -->
          <div class="space-y-2">
            <div class="flex items-center justify-between">
              <span class="text-xs font-semibold text-[#5C534C]">
                Ảnh đồ
                <span class="font-normal text-[#9A8E83]">({{ existingPhotos.length + draftPhotos.length }})</span>
              </span>
              <div class="flex items-center gap-1.5">
                <button
                  type="button"
                  :disabled="compressing"
                  class="inline-flex h-7 items-center gap-1 rounded-md bg-[#F3EDE4] px-2.5 text-[11px] font-semibold text-[#4A413B] transition hover:bg-[#E7DDD0] active:scale-[0.98]"
                  @click="cameraInputRef?.click()"
                >
                  <Loader2 v-if="compressing" class="h-3.5 w-3.5 animate-spin" />
                  <Camera v-else class="h-3.5 w-3.5" />
                  <span>Chụp</span>
                </button>
                <button
                  type="button"
                  :disabled="compressing"
                  class="inline-flex h-7 items-center gap-1 rounded-md bg-[#F3EDE4] px-2.5 text-[11px] font-semibold text-[#4A413B] transition hover:bg-[#E7DDD0] active:scale-[0.98]"
                  @click="galleryInputRef?.click()"
                >
                  <ImagePlus class="h-3.5 w-3.5" />
                  <span>Thư viện</span>
                </button>
              </div>
              <input
                ref="cameraInputRef"
                type="file"
                accept="image/*"
                capture="environment"
                class="hidden"
                @change="handleFiles"
              />
              <input
                ref="galleryInputRef"
                type="file"
                accept="image/*"
                multiple
                class="hidden"
                @change="handleFiles"
              />
            </div>

            <div v-if="existingPhotos.length + draftPhotos.length > 0" class="space-y-2">
              <div
                v-for="p in existingPhotos"
                :key="p.id"
                class="flex items-center gap-2.5 rounded-md border border-[#EFE8DF] bg-[#FAF7F2] p-1.5"
              >
                <div class="h-11 w-11 shrink-0 overflow-hidden rounded bg-[#EFE8DF]">
                  <BlobImage :src="p.thumb_url" :blob="p.thumb_blob" alt="Ảnh thuê" />
                </div>
                <input
                  v-model="p.note"
                  type="text"
                  placeholder="Ghi note lên ảnh..."
                  class="h-8 min-w-0 flex-1 rounded bg-white px-2.5 text-xs text-[#2B2522] border border-[#E6DDD2] focus:border-[#6F4E37] focus:outline-none"
                />
                <button
                  type="button"
                  class="flex h-8 w-8 shrink-0 items-center justify-center rounded text-[#9A8E83] hover:text-[#A63A2B]"
                  @click="removeExistingPhoto(p.id)"
                >
                  <Trash2 class="h-3.5 w-3.5" />
                </button>
              </div>

              <div
                v-for="p in draftPhotos"
                :key="p.tempId"
                class="flex items-center gap-2.5 rounded-md border border-[#E6D6C5] bg-[#FAF5EE] p-1.5"
              >
                <div class="h-11 w-11 shrink-0 overflow-hidden rounded bg-[#EFE8DF]">
                  <BlobImage :blob="p.thumb_blob" alt="Ảnh mới" />
                </div>
                <input
                  v-model="p.note"
                  type="text"
                  placeholder="Ghi note lên ảnh..."
                  class="h-8 min-w-0 flex-1 rounded bg-white px-2.5 text-xs text-[#2B2522] border border-[#E6DDD2] focus:border-[#6F4E37] focus:outline-none"
                />
                <button
                  type="button"
                  class="flex h-8 w-8 shrink-0 items-center justify-center rounded text-[#9A8E83] hover:text-[#A63A2B]"
                  @click="removeDraftPhoto(p.tempId)"
                >
                  <Trash2 class="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>

          <!-- 2. Khách hàng -->
          <div class="grid grid-cols-2 gap-3">
            <div>
              <label class="mb-1 block text-xs font-medium text-[#756A61]">Tên khách</label>
              <input
                ref="nameInputRef"
                v-model="form.customer_name"
                type="text"
                placeholder="VD: Chị Lan"
                class="h-9 w-full rounded-md border border-[#DDD3C7] bg-white px-3 text-sm text-[#2B2522] placeholder:text-[#B0A499] focus:border-[#6F4E37] focus:outline-none"
              />
            </div>
            <div>
              <label class="mb-1 block text-xs font-medium text-[#756A61]">Số điện thoại</label>
              <input
                v-model="form.customer_phone"
                type="tel"
                inputmode="tel"
                placeholder="0908xxxxxx"
                class="h-9 w-full rounded-md border border-[#DDD3C7] bg-white px-3 text-sm text-[#2B2522] placeholder:text-[#B0A499] focus:border-[#6F4E37] focus:outline-none"
              />
            </div>
          </div>

          <!-- 3. Cọc: Segmented control chuẩn -->
          <div class="space-y-2">
            <label class="block text-xs font-medium text-[#756A61]">Cọc</label>
            <div class="grid grid-cols-2 rounded-md bg-[#F2ECE3] p-1">
              <button
                type="button"
                class="flex h-8 items-center justify-center gap-1.5 rounded text-xs font-semibold transition"
                :class="
                  form.collateral_type === 'cash'
                    ? 'bg-white text-[#2B2522] shadow-xs'
                    : 'text-[#756A61] hover:text-[#2B2522]'
                "
                @click="form.collateral_type = 'cash'"
              >
                <Banknote class="h-3.5 w-3.5" />
                <span>Tiền cọc</span>
              </button>

              <button
                type="button"
                class="flex h-8 items-center justify-center gap-1.5 rounded text-xs font-semibold transition"
                :class="
                  form.collateral_type === 'cccd'
                    ? 'bg-white text-[#2B2522] shadow-xs'
                    : 'text-[#756A61] hover:text-[#2B2522]'
                "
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
                inputmode="numeric"
                min="0"
                step="10000"
                placeholder="Nhập số tiền cọc (VD: 300000)"
                class="h-9 w-full rounded-md border border-[#DDD3C7] bg-white px-3 text-sm font-semibold text-[#2B2522] focus:border-[#6F4E37] focus:outline-none"
              />
              <div class="flex gap-1.5">
                <button
                  v-for="preset in [100000, 200000, 300000, 500000]"
                  :key="preset"
                  type="button"
                  class="rounded bg-[#F3EDE4] px-2.5 py-1 text-[11px] font-medium text-[#5C534C] hover:bg-[#E7DDD0]"
                  @click="form.deposit_amount = String(preset)"
                >
                  {{ formatVND(preset) }}
                </button>
              </div>
            </div>

            <input
              v-else-if="form.collateral_type === 'cccd'"
              v-model="form.cccd_note"
              type="text"
              placeholder="4 số cuối CCCD / ghi chú (không bắt buộc)"
              class="h-9 w-full rounded-md border border-[#DDD3C7] bg-white px-3 text-sm text-[#2B2522] placeholder:text-[#B0A499] focus:border-[#6F4E37] focus:outline-none"
            />
          </div>

          <!-- 4. Ngày thuê & Hẹn trả -->
          <div class="space-y-2">
            <div class="grid grid-cols-2 gap-3">
              <div>
                <label class="mb-1 block text-xs font-medium text-[#756A61]">Ngày thuê</label>
                <input
                  v-model="form.rent_date"
                  type="date"
                  class="h-9 w-full rounded-md border border-[#DDD3C7] bg-white px-2.5 text-xs font-semibold text-[#2B2522] focus:border-[#6F4E37] focus:outline-none"
                />
              </div>
              <div>
                <label class="mb-1 block text-xs font-medium text-[#756A61]">Hẹn trả</label>
                <input
                  v-model="form.due_date"
                  type="date"
                  class="h-9 w-full rounded-md border border-[#DDD3C7] bg-white px-2.5 text-xs font-semibold text-[#2B2522] focus:border-[#6F4E37] focus:outline-none"
                />
              </div>
            </div>

            <div class="flex items-center justify-between gap-2 pt-0.5">
              <div class="flex items-center gap-1">
                <button
                  v-for="d in [1, 2, 3, 7]"
                  :key="d"
                  type="button"
                  class="rounded px-2 py-1 text-[11px] font-medium text-[#756A61] transition hover:bg-[#F3EDE4] hover:text-[#2B2522]"
                  @click="setQuickDue(d)"
                >
                  +{{ d }}d
                </button>
              </div>

              <div class="inline-flex rounded-md bg-[#F2ECE3] p-0.5">
                <button
                  type="button"
                  class="rounded px-2.5 py-1 text-[11px] font-semibold transition"
                  :class="form.status === 'booked' ? 'bg-white text-[#2B2522] shadow-2xs' : 'text-[#756A61]'"
                  @click="form.status = 'booked'"
                >
                  Chờ lấy
                </button>
                <button
                  type="button"
                  class="rounded px-2.5 py-1 text-[11px] font-semibold transition"
                  :class="form.status === 'renting' ? 'bg-white text-[#2B2522] shadow-2xs' : 'text-[#756A61]'"
                  @click="form.status = 'renting'"
                >
                  Đang thuê
                </button>
              </div>
            </div>
          </div>

          <!-- 5. Ghi chú -->
          <div>
            <label class="mb-1 block text-xs font-medium text-[#756A61]">Ghi chú thêm</label>
            <input
              v-model="form.note"
              type="text"
              placeholder="Không bắt buộc..."
              class="h-9 w-full rounded-md border border-[#DDD3C7] bg-white px-3 text-xs text-[#2B2522] placeholder:text-[#B0A499] focus:border-[#6F4E37] focus:outline-none"
            />
          </div>

          <p
            v-if="formError"
            class="rounded-md bg-[#FDF1EE] px-3 py-2 text-xs font-medium text-[#A63A2B]"
          >
            {{ formError }}
          </p>
        </form>

        <!-- Footer gọn, phân cấp rõ (Hủy + Lưu) -->
        <div class="flex items-center justify-end gap-2 border-t border-[#EFE8DF] bg-[#FAF7F2] px-5 py-3 safe-pb">
          <button
            type="button"
            class="h-9 rounded-md px-3.5 text-xs font-semibold text-[#756A61] transition hover:bg-[#EFE8DF] hover:text-[#2B2522]"
            @click="emit('close')"
          >
            Hủy
          </button>
          <button
            type="button"
            :disabled="saving || compressing"
            class="flex h-9 items-center justify-center gap-1.5 rounded-md bg-[#2B2522] px-5 text-xs font-semibold text-white transition hover:bg-[#433A35] active:scale-[0.98] disabled:opacity-60"
            @click="handleSave"
          >
            <Loader2 v-if="saving" class="h-3.5 w-3.5 animate-spin" />
            <span>{{ isEditMode ? 'Lưu thay đổi' : 'Tạo đơn' }}</span>
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
