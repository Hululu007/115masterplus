<template>
  <section class="flex flex-col gap-3">
    <h2 class="text-base-content text-base font-semibold">
      演员
    </h2>
    <div class="flex flex-wrap items-center gap-3">
      <div
        v-for="actor in displayActors"
        :key="actor.name"
        class="group bg-base-200/60 hover:bg-base-200 inline-flex items-center gap-1 border py-1.5 pr-2.5 pl-1.5 transition-colors"
        :class="[
          actor.aliases.length > 0 ? 'rounded-2xl' : 'rounded-full',
          isActorHidden(actor.name) ? 'border-warning/35 opacity-65' : 'border-base-content/6',
        ]"
        @contextmenu.prevent="openActorMenu($event, actor)"
      >
        <button
          type="button"
          class="flex items-center gap-2.5 text-left"
          @click="emit('openActor', actor.name, $event)"
        >
          <img
            v-if="getActorAvatar(actor)"
            :src="getActorAvatar(actor)"
            :alt="actor.name"
            referrerpolicy="no-referrer"
            class="size-9 shrink-0 rounded-full object-cover object-top"
            @error="markActorAvatarFailed(actor, getActorAvatar(actor))"
          >
          <span
            v-else
            class="bg-base-content/10 text-base-content/65 flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
          >
            {{ actor.name.slice(0, 1) }}
          </span>
          <span class="flex min-w-0 flex-col gap-0.5 pr-1">
            <span class="inline-flex items-center gap-1 text-sm leading-tight font-medium">
              <span>{{ actor.name }}</span>
              <Icon
                v-if="isActorFavorite(actor.name)"
                :name="I.HEART_FILL"
                class="text-error text-xs"
                title="已收藏演员"
              />
            </span>
            <span
              v-if="actor.aliases.length > 0"
              class="flex flex-wrap items-center gap-1"
              :title="`曾用名：${actor.aliases.join('、')}`"
            >
              <span
                v-for="alias in actor.aliases.slice(0, 2)"
                :key="alias"
                class="bg-base-content/8 text-base-content/65 max-w-24 truncate rounded-full px-1.5 py-0.25 text-[10px] leading-tight"
              >
                {{ alias }}
              </span>
              <span
                v-if="actor.aliases.length > 2"
                class="text-base-content/50 text-[10px] leading-tight"
              >
                +{{ actor.aliases.length - 2 }}
              </span>
            </span>
          </span>
        </button>
      </div>

      <!-- 手动添加演员入口与输入联想 -->
      <div v-if="!addingActor" class="inline-flex">
        <button
          type="button"
          class="text-base-content/55 hover:text-primary hover:border-primary/45 border-base-content/20 inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-full border border-dashed px-3.5 text-xs font-medium transition-colors"
          title="手动添加参演演员（支持输入多个，逗号分隔）"
          @click="startAddActor"
        >
          <Icon :name="I.PLUS" class="text-sm" />
          <span>添加演员</span>
        </button>
      </div>
      <div v-else class="relative inline-flex items-center gap-1.5">
        <input
          v-model="actorDraft"
          type="text"
          class="input input-sm input-bordered bg-base-100/80 w-48 rounded-full px-3.5 text-xs sm:w-56"
          placeholder="输入演员名（逗号分隔可填多个）"
          autofocus
          @keydown.enter.prevent="commitManualActors"
          @keydown.esc.prevent="cancelAddActor"
          @blur="handleInputBlur"
        >
        <button
          type="button"
          class="btn btn-primary btn-sm rounded-full px-3 text-xs"
          @mousedown.prevent
          @click="commitManualActors"
        >
          添加
        </button>
        <button
          type="button"
          class="btn btn-ghost btn-sm btn-circle text-base-content/60"
          aria-label="取消添加演员"
          @mousedown.prevent
          @click="cancelAddActor"
        >
          <Icon :name="I.CLOSE" class="text-xs" />
        </button>

        <div
          v-if="actorSuggestions.length > 0"
          class="bg-base-200 border-base-content/10 absolute top-full left-0 z-30 mt-1.5 flex w-64 flex-col gap-0.5 rounded-2xl border p-1.5 shadow-xl"
        >
          <button
            v-for="stat in actorSuggestions"
            :key="stat.key"
            type="button"
            class="hover:bg-base-content/10 flex cursor-pointer items-center gap-2 rounded-xl px-2 py-1.5 text-left text-xs transition-colors"
            @mousedown.prevent
            @click="selectSuggestion(stat.name)"
          >
            <img
              v-if="stat.avatarUrl"
              :src="stat.avatarUrl"
              :alt="stat.name"
              referrerpolicy="no-referrer"
              class="size-6 shrink-0 rounded-full object-cover object-top"
            >
            <span
              v-else
              class="bg-base-content/10 text-base-content/65 flex size-6 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold"
            >
              {{ stat.name.slice(0, 1) }}
            </span>
            <span class="min-w-0 flex-1 truncate font-medium">{{ stat.name }}</span>
            <span class="text-base-content/45 shrink-0 text-[10px] tabular-nums">{{ stat.count }} 部</span>
          </button>
        </div>
      </div>
    </div>

    <ActionMenu
      aria-label="演员操作"
      :groups="actorMenuGroups"
      :open="actorMenuOpen"
      :position="actorMenuPosition"
      @update:open="actorMenuOpen = $event"
    />
  </section>
</template>

<script setup lang="ts">
import type { ActionMenuGroup, ActionMenuItem } from '@115master/ui'
import type { MediaActor } from '@/utils/mediaIndex'
import { ActionMenu } from '@115master/ui'
import { computed, h, ref, shallowRef, watch } from 'vue'
import { useToast } from '@/components'
import { I, Icon } from '@/icons'
import { useMediaLibraryStore } from '@/store/mediaLibrary'
import { dedupeMediaActors, normalizeActressName } from '@/utils/actressNameMatcher'

const props = defineProps<{
  actors: MediaActor[]
  mediaKey: string
  isCinema?: boolean
}>()

const emit = defineEmits<{
  openActor: [name: string, event?: MouseEvent]
}>()

const store = useMediaLibraryStore()
const toast = useToast()

const failedAvatarUrls = ref(new Set<string>())
const actorMenuOpen = shallowRef(false)
const actorMenuTarget = shallowRef<MediaActor | null>(null)
const actorMenuPosition = shallowRef({ x: 0, y: 0 })
const addingActor = shallowRef(false)
const actorDraft = shallowRef('')

interface DisplayActorItem extends MediaActor {
  aliases: string[]
}

const displayActors = computed<DisplayActorItem[]>(() => {
  const deduped = dedupeMediaActors(props.actors)
  if (props.isCinema)
    return deduped.map(actor => ({ ...actor, aliases: [] }))

  const stats = store.libraryIndex.actorStats
  const seenKeys = new Set<string>()
  const result: DisplayActorItem[] = []

  for (const actor of deduped) {
    const normalized = normalizeActressName(actor.name) || actor.name.trim().toLowerCase()
    const matched = stats.find(stat =>
      stat.name === actor.name
      || stat.key === normalized
      || stat.aliases.includes(actor.name),
    )
    const canonicalName = matched?.name || actor.name
    const dedupeKey = matched?.key || normalized
    if (seenKeys.has(dedupeKey))
      continue
    seenKeys.add(dedupeKey)
    const aliases = (matched?.aliases ?? []).filter(item => item !== canonicalName)
    result.push({
      ...actor,
      name: canonicalName,
      avatarUrl: actor.avatarUrl || matched?.avatarUrl,
      aliases,
    })
  }

  return result
})

watch(
  [displayActors, () => props.isCinema],
  ([actors, isCinema]) => {
    if (!isCinema && actors.length > 0)
      store.ensureActorAvatarsMatched(actors.map(actor => actor.name))
  },
  { immediate: true },
)

watch(() => props.mediaKey, () => {
  failedAvatarUrls.value = new Set()
  addingActor.value = false
  actorDraft.value = ''
})

watch(() => store.customAvatarUrls, () => {
  failedAvatarUrls.value = new Set()
})

function getActorAvatar(actor: MediaActor): string {
  const candidates = store.getActorAvatarCandidates({
    ...actor,
    scope: props.isCinema ? 'cinema' : 'jav',
  })
  return candidates.find(url => !failedAvatarUrls.value.has(url)) ?? ''
}

function markActorAvatarFailed(actor: MediaActor, url: string) {
  if (!url)
    return
  const nextFailed = new Set(failedAvatarUrls.value)
  nextFailed.add(url)
  failedAvatarUrls.value = nextFailed

  const scopedActor = {
    ...actor,
    scope: props.isCinema ? 'cinema' as const : 'jav' as const,
  }
  const hasNextCandidate = store.getActorAvatarCandidates(scopedActor).some(candidate => !nextFailed.has(candidate))
  if (!hasNextCandidate)
    void store.proxyFailedActorAvatar(scopedActor, url)
}

function resolveActorKey(actorName: string): string {
  const normalized = normalizeActressName(actorName) || actorName.trim().toLowerCase()
  const stat = store.libraryIndex.actorStats.find(item =>
    item.name === actorName
    || item.key === normalized
    || item.aliases.includes(actorName),
  )
  return stat?.key ?? normalized
}

function isActorFavorite(actorName: string): boolean {
  if (props.isCinema)
    return false
  return store.isActorFavorite(resolveActorKey(actorName))
}

function isActorHidden(actorName: string): boolean {
  if (props.isCinema)
    return false
  return store.isActorHidden(resolveActorKey(actorName))
}

function handleToggleActorFavorite(actorName: string) {
  const favorited = store.toggleFavoriteActor(resolveActorKey(actorName))
  toast.success(favorited ? `已收藏「${actorName}」` : `已取消收藏「${actorName}」`)
}

function handleToggleActorHidden(actorName: string) {
  const key = resolveActorKey(actorName)
  if (store.isActorHidden(key)) {
    store.unhideActor(key)
    toast.success(`已取消隐藏「${actorName}」`)
    return
  }
  store.hideActor(key)
  toast.success(`已隐藏「${actorName}」，可在演员页「隐藏」标签查看`)
}

function openActorMenu(event: MouseEvent, actor: MediaActor) {
  actorMenuTarget.value = actor
  actorMenuPosition.value = { x: event.clientX, y: event.clientY }
  actorMenuOpen.value = true
}

function actorActionIcon(name: (typeof I)[keyof typeof I]) {
  return () => h(Icon, { name, class: 'text-base' })
}

function startAddActor() {
  actorDraft.value = ''
  addingActor.value = true
}

function cancelAddActor() {
  addingActor.value = false
  actorDraft.value = ''
}

function commitManualActors() {
  const names = actorDraft.value
    .split(/[,，、]/)
    .map(item => item.trim())
    .filter(Boolean)
  if (names.length === 0) {
    cancelAddActor()
    return
  }
  const added = store.addEntryActors(props.mediaKey, names)
  cancelAddActor()
  if (added.length > 0)
    toast.success(`已添加参演演员：${added.join('、')}`)
  else
    toast.info('该演员已在参演列表中')
}

function selectSuggestion(name: string) {
  const added = store.addEntryActors(props.mediaKey, [name])
  cancelAddActor()
  if (added.length > 0)
    toast.success(`已添加参演演员：${added.join('、')}`)
  else
    toast.info('该演员已在参演列表中')
}

function handleInputBlur() {
  if (!actorDraft.value.trim())
    cancelAddActor()
}

const existingActorKeySet = computed(() =>
  new Set(
    displayActors.value
      .map(actor => normalizeActressName(actor.name) || actor.name.trim().toLowerCase())
      .filter(Boolean),
  ),
)

const manualActorKeySet = computed(() =>
  new Set(
    store.getEntryManualActors(props.mediaKey)
      .map(name => normalizeActressName(name) || name.trim().toLowerCase())
      .filter(Boolean),
  ),
)

const actorSuggestions = computed(() => {
  if (props.isCinema)
    return []
  const raw = actorDraft.value.trim().toLowerCase()
  if (!raw)
    return []
  const parts = raw.split(/[,，、]/)
  const activeQuery = (parts[parts.length - 1] ?? '').trim()
  if (!activeQuery)
    return []
  const normalized = normalizeActressName(activeQuery)
  return store.libraryIndex.actorStats
    .filter((stat) => {
      if (existingActorKeySet.value.has(stat.key))
        return false
      const names = [stat.name, ...stat.aliases]
      return names.some((name) => {
        if (name.toLowerCase().includes(activeQuery))
          return true
        return Boolean(normalized) && normalizeActressName(name).includes(normalized)
      })
    })
    .slice(0, 8)
})

function handleRemoveManualActor(actorName: string) {
  if (store.removeEntryManualActor(props.mediaKey, actorName))
    toast.success(`已移除手动演员「${actorName}」`)
}

const actorMenuGroups = computed<ActionMenuGroup[]>(() => {
  const target = actorMenuTarget.value
  if (!target)
    return []
  const targetNormalized = normalizeActressName(target.name) || target.name.trim().toLowerCase()
  const isManual = manualActorKeySet.value.has(targetNormalized)

  if (props.isCinema) {
    const cinemaItems: ActionMenuItem[] = [
      {
        id: 'open-actor-works',
        label: '查看该演员参演院线作品',
        leading: actorActionIcon(I.LIBRARY),
        onSelect: () => emit('openActor', target.name),
      },
    ]
    if (isManual) {
      return [
        cinemaItems,
        [
          {
            id: 'remove-manual-actor',
            label: '移除手动演员',
            tone: 'destructive',
            leading: actorActionIcon(I.DELETE),
            onSelect: () => handleRemoveManualActor(target.name),
          },
        ],
      ]
    }
    return [cinemaItems]
  }
  const favorited = isActorFavorite(target.name)
  const hidden = isActorHidden(target.name)

  const secondaryGroup = [
    {
      id: 'toggle-actor-hidden',
      label: hidden ? '取消隐藏' : '隐藏演员',
      leading: actorActionIcon(hidden ? I.VIEW : I.PREVIEW_OFF),
      onSelect: () => handleToggleActorHidden(target.name),
    },
    ...(isManual
      ? [{
          id: 'remove-manual-actor',
          label: '移除手动演员',
          tone: 'destructive' as const,
          leading: actorActionIcon(I.DELETE),
          onSelect: () => handleRemoveManualActor(target.name),
        }]
      : []),
  ]

  return [
    [
      {
        id: 'open-actor-works',
        label: '查看名下作品',
        leading: actorActionIcon(I.LIBRARY),
        onSelect: () => emit('openActor', target.name),
      },
      {
        id: 'toggle-actor-favorite',
        label: favorited ? '取消收藏' : '收藏演员',
        leading: actorActionIcon(favorited ? I.HEART_FILL : I.HEART),
        onSelect: () => handleToggleActorFavorite(target.name),
      },
      {
        id: 'change-actor-avatar',
        label: '更换头像',
        leading: actorActionIcon(I.RENAME),
        onSelect: () => store.openAvatarPicker({ name: target.name, avatarUrl: target.avatarUrl }),
      },
    ],
    secondaryGroup,
  ]
})
</script>
