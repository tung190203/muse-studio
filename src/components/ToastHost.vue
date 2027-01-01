<script setup>
import { CheckCircle2, AlertTriangle, Info, X } from 'lucide-vue-next'

defineProps({
  toasts: {
    type: Array,
    default: () => []
  }
})

const emit = defineEmits(['dismiss'])
</script>

<template>
  <div
    class="pointer-events-none fixed inset-x-0 top-3 z-[75] mx-auto flex max-w-[440px] flex-col gap-2 px-3 safe-pt"
    aria-live="polite"
  >
    <TransitionGroup
      enter-active-class="transition duration-200 ease-out"
      enter-from-class="opacity-0 -translate-y-2 scale-95"
      enter-to-class="opacity-100 translate-y-0 scale-100"
      leave-active-class="transition duration-150 ease-in"
      leave-from-class="opacity-100 translate-y-0 scale-100"
      leave-to-class="opacity-0 -translate-y-2 scale-95"
    >
      <div
        v-for="toast in toasts"
        :key="toast.id"
        class="pointer-events-auto flex items-center gap-2.5 rounded-lg border px-3.5 py-2.5 text-sm font-medium shadow-lg backdrop-blur-md"
        :class="{
          'border-[#3F6A4F]/40 bg-[#253B2D]/95 text-[#F6FAF7]': toast.type === 'success',
          'border-[#C9A686]/50 bg-[#5C3D28]/95 text-[#FAF7F2]': toast.type === 'warning',
          'border-[#A63A2B]/50 bg-[#6B231A]/95 text-[#FDF1EE]': toast.type === 'error',
          'border-[#3D3530] bg-[#231F1D]/95 text-[#FAF7F2]': !toast.type || toast.type === 'info'
        }"
      >
        <CheckCircle2 v-if="toast.type === 'success'" class="h-5 w-5 shrink-0 text-[#86C59C]" />
        <AlertTriangle
          v-else-if="toast.type === 'warning' || toast.type === 'error'"
          class="h-5 w-5 shrink-0 text-[#E6C892]"
        />
        <Info v-else class="h-5 w-5 shrink-0 text-[#D5B495]" />

        <span class="flex-1 leading-snug">{{ toast.message }}</span>

        <button
          type="button"
          class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-white/70 hover:bg-white/10 hover:text-white"
          aria-label="Đóng thông báo"
          @click="emit('dismiss', toast.id)"
        >
          <X class="h-4 w-4" />
        </button>
      </div>
    </TransitionGroup>
  </div>
</template>
