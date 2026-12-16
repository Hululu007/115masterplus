<template>
  <div
    class="relative grid grid-cols-6 gap-2.5"
    @click="focusInput"
  >
    <div
      v-for="index in props.length"
      :key="index"
      class="flex h-11 items-center justify-center rounded-xl border transition-all select-none"
      :class="[
        isFocused && index - 1 === model.length
          ? 'border-primary bg-base-100 ring-primary/25 ring-2'
          : index - 1 < model.length
            ? (isFocused && model.length === props.length && index - 1 === props.length - 1
              ? 'border-primary/60 bg-base-100 ring-primary/15 ring-2'
              : 'border-base-content/35 bg-base-100')
            : 'border-base-content/20 bg-base-200/50',
      ]"
    >
      <span
        v-if="index - 1 < model.length"
        class="bg-base-content size-2.5 rounded-full"
      />
      <span
        v-else-if="isFocused && index - 1 === model.length"
        class="bg-primary h-5 w-0.5 animate-pulse rounded-full"
      />
    </div>

    <input
      ref="inputRef"
      :value="model"
      type="tel"
      inputmode="numeric"
      autocomplete="off"
      :maxlength="props.length"
      :aria-label="props.ariaLabel"
      class="absolute inset-0 h-full w-full cursor-text opacity-0"
      @input="handleInput"
      @focus="handleFocus"
      @blur="isFocused = false"
    >
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'

const props = withDefaults(defineProps<{
  length?: number
  ariaLabel?: string
}>(), {
  length: 6,
  ariaLabel: '115 回收站 6 位安全密码',
})

const model = defineModel<string>({ default: '' })

const inputRef = ref<HTMLInputElement | null>(null)
const isFocused = ref(false)

function moveCaretToEnd() {
  const el = inputRef.value
  if (!el)
    return
  const len = model.value.length
  el.setSelectionRange(len, len)
}

function focusInput() {
  const el = inputRef.value
  if (!el)
    return
  el.focus()
  moveCaretToEnd()
}

function handleFocus() {
  isFocused.value = true
  moveCaretToEnd()
}

function handleInput(event: Event) {
  const target = event.target as HTMLInputElement
  const digits = target.value.replace(/\D/g, '').slice(0, props.length)
  model.value = digits
  if (target.value !== digits)
    target.value = digits
}

onMounted(() => {
  requestAnimationFrame(() => {
    focusInput()
  })
})
</script>
