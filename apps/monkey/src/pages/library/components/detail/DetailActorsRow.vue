<template>
  <section v-if="displayActors.length" class="flex flex-col gap-3">
    <h2 class="text-base-content text-base font-semibold">
      演员
    </h2>
    <div class="flex flex-wrap gap-3">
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
import type { ActionMenuGroup } from '@115master/ui'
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

const actorMenuGroups = computed<ActionMenuGroup[]>(() => {
  const target = actorMenuTarget.value
  if (!target)
    return []
  if (props.isCinema) {
    return [
      [
        {
          id: 'open-actor-works',
          label: '查看该演员参演院线作品',
          leading: actorActionIcon(I.LIBRARY),
          onSelect: () => emit('openActor', target.name),
        },
      ],
    ]
  }
  const favorited = isActorFavorite(target.name)
  const hidden = isActorHidden(target.name)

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
    [
      {
        id: 'toggle-actor-hidden',
        label: hidden ? '取消隐藏' : '隐藏演员',
        leading: actorActionIcon(hidden ? I.VIEW : I.PREVIEW_OFF),
        onSelect: () => handleToggleActorHidden(target.name),
      },
    ],
  ]
})
</script>
