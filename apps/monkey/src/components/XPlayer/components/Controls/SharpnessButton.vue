<template>
  <Button
    ref="buttonRef"
    variant="ghost"
    size="sm"
    :class="[
      sharpnessValue > 0 ? [styles.btnText.root, 'text-primary! gap-1'] : styles.btn.root,
    ]"
    :title="sharpnessTip"
    aria-label="画面锐化"
    @click="toggleMenu"
  >
    <Icon :class="sharpnessValue > 0 ? 'size-4' : styles.btn.icon" :name="I.SHARPNESS" />
    <span v-if="sharpnessValue > 0" class="tabular-nums">{{ sharpnessValue }}</span>
  </Button>

  <Popup
    v-model:visible="menuVisible"
    :trigger="buttonRef"
    placement="top"
    :class="[styles.popup]"
  >
    <div class="card card-sm w-64">
      <div class="card-body gap-3 p-3.5">
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <h3 class="text-sm font-semibold text-white/92">
              画面锐化
            </h3>
            <span
              class="badge badge-xs border-0 font-medium"
              :class="engineBadgeClass"
            >
              {{ engineBadgeLabel }}
            </span>
          </div>
          <Button
            variant="ghost"
            size="xs"
            shape="circle"
            class="text-white/70 hover:bg-white/12 hover:text-white"
            title="重置锐化"
            @click="resetSharpness"
          >
            <Icon :name="I.RESTART" class="size-4" />
          </Button>
        </div>

        <!-- 一键档位预设 -->
        <div class="grid grid-cols-4 gap-1.5">
          <button
            v-for="preset in presets"
            :key="preset.id"
            type="button"
            class="cursor-pointer rounded-lg border px-1.5 py-1.5 text-center text-xs font-medium transition-colors"
            :class="sharpnessValue === preset.value
              ? 'border-primary/60 bg-primary/20 text-primary'
              : 'border-white/10 bg-white/5 text-white/75 hover:bg-white/10 hover:text-white'"
            :title="preset.hint"
            @click="applyPreset(preset.value)"
          >
            {{ preset.label }}
          </button>
        </div>

        <!-- 精细滑块 -->
        <fieldset class="fieldset gap-1.5">
          <legend class="fieldset-legend w-full text-xs font-medium text-white/75">
            锐化强度
            <span class="badge badge-xs border-0 bg-white/12 text-white/85 tabular-nums">
              {{ sharpnessValue }}
            </span>
          </legend>
          <input
            type="range"
            class="range range-xs range-primary w-full [--range-fill:0]"
            :value="sharpnessValue"
            :min="0"
            :max="100"
            :step="1"
            @input="handleRangeInput"
          >
        </fieldset>

        <!-- 引擎模式切换 -->
        <div class="flex items-center justify-between gap-2 border-t border-white/10 pt-2.5 text-[11px]">
          <span class="text-white/60">渲染引擎</span>
          <div class="flex items-center gap-1">
            <button
              type="button"
              class="cursor-pointer rounded px-2 py-0.5 transition-colors"
              :class="engineSetting === 'auto'
                ? 'bg-primary/20 text-primary font-medium'
                : 'text-white/60 hover:bg-white/10 hover:text-white'"
              @click="engineSetting = 'auto'"
            >
              自动 (CAS)
            </button>
            <button
              type="button"
              class="cursor-pointer rounded px-2 py-0.5 transition-colors"
              :class="engineSetting === 'svg'
                ? 'bg-primary/20 text-primary font-medium'
                : 'text-white/60 hover:bg-white/10 hover:text-white'"
              @click="engineSetting = 'svg'"
            >
              仅 SVG
            </button>
          </div>
        </div>

        <p
          v-if="casStatus === 'fallback-svg' && sharpnessValue > 0"
          class="text-[11px] leading-4 text-amber-300/85"
        >
          当前片源受跨域限制，已自动切换为 SVG 锐化
        </p>
      </div>
    </div>
  </Popup>
</template>

<script setup lang="ts">
import { Button } from '@115master/ui'
import { computed, shallowRef } from 'vue'
import Popup from '@/components/XPlayer/components/Popup/index.vue'
import { usePlayerContext } from '@/components/XPlayer/hooks/usePlayerProvide'
import { controlStyles } from '@/components/XPlayer/styles/common'
import { I, Icon } from '@/icons'
import { clsx } from '@/utils/clsx'

const styles = clsx({
  ...controlStyles,
  popup: [
    'p-1',
    'select-none',
  ],
})

const buttonRef = shallowRef<HTMLElement>()
const menuVisible = shallowRef(false)
function toggleMenu() {
  menuVisible.value = !menuVisible.value
}

const { videoEnhance, shortcuts } = usePlayerContext()
const presets = videoEnhance.SHARPNESS_PRESETS
const sharpnessRef = videoEnhance.enhanceParams.values.sharpness
const sharpnessValue = computed(() => sharpnessRef.value)
const engineSetting = videoEnhance.sharpnessEngine
const casStatus = videoEnhance.casStatus
const activeEngine = videoEnhance.activeSharpnessEngine

const engineBadgeLabel = computed(() => {
  if (activeEngine.value === 'cas')
    return 'WebGL CAS'
  if (activeEngine.value === 'svg')
    return 'SVG 锐化'
  return '已关闭'
})

const engineBadgeClass = computed(() => {
  if (activeEngine.value === 'cas')
    return 'bg-emerald-500/20 text-emerald-300'
  if (activeEngine.value === 'svg')
    return 'bg-sky-500/20 text-sky-300'
  return 'bg-white/10 text-white/60'
})

const sharpnessTip = computed(() => {
  const tip = shortcuts.getShortcutsTip('sharpnessUp', 'sharpnessDown')
  const mode = activeEngine.value === 'cas'
    ? ' · WebGL CAS'
    : activeEngine.value === 'svg'
      ? ' · SVG'
      : ''
  return `画面锐化${mode}${tip}`
})

function applyPreset(value: number) {
  videoEnhance.applySharpnessPreset(value)
}

function resetSharpness() {
  videoEnhance.enhanceParams.reset('sharpness')
}

function handleRangeInput(event: Event) {
  sharpnessRef.value = (event.target as HTMLInputElement).valueAsNumber
}
</script>
