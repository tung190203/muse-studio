<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'

const props = defineProps({
  blob: {
    type: [Blob, Object, null],
    default: null
  },
  src: {
    type: String,
    default: ''
  },
  alt: {
    type: String,
    default: 'Ảnh đơn thuê'
  },
  imgClass: {
    type: String,
    default: 'w-full h-full object-cover'
  }
})

const objectUrl = ref('')

function revokeCurrent() {
  if (objectUrl.value) {
    URL.revokeObjectURL(objectUrl.value)
    objectUrl.value = ''
  }
}

watch(
  () => [props.blob, props.src],
  ([newBlob, newSrc]) => {
    revokeCurrent()
    if (!newSrc && newBlob instanceof Blob) {
      objectUrl.value = URL.createObjectURL(newBlob)
    }
  },
  { immediate: true }
)

const resolvedSrc = computed(() => props.src || objectUrl.value)

onBeforeUnmount(() => {
  revokeCurrent()
})
</script>

<template>
  <img v-if="resolvedSrc" :src="resolvedSrc" :alt="alt" :class="imgClass" loading="lazy" />
</template>
