<template>
  <div class="flex min-h-0 flex-1 flex-col pt-5">
    <!-- 右上角顶格返回原生 115 角标 -->
    <Tooltip content="返回原生 115" placement="right">
      <button
        type="button"
        aria-label="返回原生 115"
        class="absolute top-0 right-0 z-10 block cursor-pointer overflow-hidden rounded-tr-2xl rounded-bl-xl opacity-90 shadow-sm transition-all duration-150 hover:opacity-100 hover:brightness-95 active:scale-95"
        @click="backToNative"
      >
        <svg
          class="block size-7"
          viewBox="0 0 24 24"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
        >
          <path d="M0 0H24V24H12C5.37258 24 0 18.6274 0 12V0Z" fill="white" />
          <path d="M16.8567 5.16672C17.0085 5.16059 17.1034 5.2836 17.0335 5.42585C16.8147 5.87127 16.58 6.31243 16.3593 6.75706C16.2483 6.98809 16.041 7.19222 15.7917 7.27025C15.5289 7.35246 15.1805 7.32606 14.901 7.32554L14.1626 7.32503L12.1312 7.32562C11.2969 7.32491 10.8246 7.23196 10.4656 8.0984C10.4363 8.16914 10.3796 8.26914 10.3436 8.34056C10.2072 8.61561 10.0684 8.88949 9.92726 9.1622C10.1556 9.21891 10.4533 9.26665 10.6903 9.31758C11.5199 9.49594 12.2974 9.66753 13.0775 10.016C14.4231 10.617 15.5373 11.6299 16.0694 13.0243C16.5285 14.2175 16.4934 15.5446 15.9718 16.7118C15.3717 18.043 14.1593 19.0409 12.809 19.5505C11.6729 19.9793 10.2465 20.1316 9.05147 19.9072C8.56692 19.8172 8.09559 19.6667 7.64851 19.4593C7.55277 19.4132 7.47778 19.3752 7.38526 19.322C7.46755 19.3349 7.55007 19.3462 7.6328 19.356C9.23138 19.5492 11.0782 19.1517 12.3675 18.1654C13.8879 17.0019 14.4158 14.898 13.1394 13.322C11.9269 11.8248 10.152 11.3319 8.32312 11.0284C7.88234 10.9577 7.39484 10.9156 6.94336 10.8626C7.16625 10.4374 7.38507 9.98268 7.60012 9.55156L8.76448 7.2195L9.21159 6.31964C9.29175 6.15839 9.36553 5.97446 9.47133 5.82856C9.58315 5.67434 9.76212 5.55804 9.94226 5.50042C10.1922 5.42044 11.1635 5.4544 11.4748 5.45449L13.7222 5.45529L14.8989 5.45547C15.7251 5.45536 16.0798 5.44575 16.8567 5.16672Z" fill="#2877F8" />
        </svg>
      </button>
    </Tooltip>

    <!-- 顶部品牌 -->
    <div class="flex items-center px-1 pb-3">
      <RouterLink
        to="/library"
        class="flex items-center gap-2 no-underline"
        @click="store.setTagRailOpen(false)"
      >
        <LogoMark aria-hidden="true" class="size-7 shrink-0 text-[#F4F4F5]" />
        <span class="inline-flex items-center gap-1">
          <span class="text-[16px] leading-none font-bold tracking-tight text-[#F4F4F5]">115Master</span>
          <span class="inline-flex items-center rounded-[4px] bg-[#FF9000] px-1.5 py-[3px] text-[13px] leading-none font-extrabold text-[#000000]">{{ t('nav.libraryBadge') }}</span>
        </span>
      </RouterLink>
    </div>

    <div class="mb-2.5 h-px w-full shrink-0 bg-white/[0.06]" />

    <!-- 离线下载主入口 -->
    <Button
      size="sm"
      class="mb-2.5 shrink-0 gap-2 rounded-lg border-none bg-[#B6F508] font-semibold text-[#09090B] hover:bg-[#c6ff29]"
      @click="openCloudDownload"
    >
      <Icon :name="I.ADD_LINK" class="text-lg" />
      <span>{{ t('nav.cloudDownload') }}</span>
    </Button>

    <!-- 主导航与片单滚动区 -->
    <div class="flex min-h-0 flex-1 flex-col overflow-y-auto pr-0.5">
      <!-- 主导航菜单 -->
      <ul class="flex shrink-0 flex-col gap-0.5">
        <li>
          <button
            type="button"
            class="flex h-9 w-full items-center justify-between rounded-lg px-3 text-sm transition-colors"
            :class="isAllWorksActive
              ? 'bg-[#18181B] font-semibold text-[#F4F4F5]'
              : 'text-[#A1A1AA] hover:bg-white/[0.05] hover:text-[#F4F4F5]'"
            @click="selectAllWorks"
            @contextmenu.prevent="openNavMenu($event, { kind: 'all' })"
          >
            <span class="flex items-center gap-2.5">
              <svg
                v-if="isAllWorksActive"
                class="size-[1em] shrink-0 text-lg text-[#B6F508]"
                viewBox="0 0 16 16"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M6.10645 0.885437C6.34064 0.419037 6.88987 0.215724 7.36621 0.403992H7.36816C7.38752 0.410078 7.44336 0.427426 7.49609 0.445007C7.61095 0.483338 7.77963 0.545351 7.95996 0.644226C8.29454 0.827849 8.71139 1.16678 8.91406 1.74677C9.03762 1.57678 9.18549 1.414 9.36523 1.27313C10.0153 0.764153 10.8305 0.710249 11.3164 0.727234L11.3154 0.72821C11.4405 0.731527 11.5645 0.753951 11.6816 0.79657L11.7998 0.847351L11.9121 0.910828C11.9846 0.957465 12.0519 1.01242 12.1123 1.07391L12.1973 1.17059L12.2715 1.27606C12.3164 1.34889 12.353 1.42756 12.3809 1.50848L12.416 1.63348L12.4375 1.76044C12.4508 1.88383 12.4434 2.00975 12.417 2.13153L12.418 2.13251C12.363 2.39463 12.26 2.74739 12.0732 3.09735C12.2599 3.17687 12.444 3.27482 12.6201 3.39423L12.915 3.612C14.3942 4.79637 15.9148 7.41532 14.3262 10.8786C13.6312 12.3935 12.3989 13.4246 11.2598 14.1003C10.1168 14.7781 8.98865 15.1452 8.37109 15.3024C8.15966 15.3562 7.93534 15.3395 7.73438 15.2546C6.90159 14.9017 4.93987 14.1418 2.8623 12.2585C0.713278 10.3095 0.159927 6.55547 2.6123 3.81122C3.70756 2.58587 5.18165 2.28454 6.4248 2.33368C6.60058 2.34067 6.77458 2.35675 6.94531 2.37665C6.9213 2.36643 6.89478 2.35302 6.86328 2.34247C6.83117 2.33176 6.80988 2.32551 6.76758 2.31219C6.75062 2.30685 6.72329 2.29764 6.69531 2.28778C6.67258 2.27976 6.6153 2.25903 6.55176 2.22723C6.05822 1.97966 5.85905 1.37904 6.10645 0.885437ZM9.62109 3.75751C9.48735 3.41468 9.10072 3.24512 8.75781 3.3786C8.10258 3.63402 6.5909 4.21278 5.77246 5.96747C4.89903 7.83976 5.57847 9.51253 5.72754 10.1511C5.8112 10.5096 6.16976 10.7328 6.52832 10.6491C6.8866 10.5652 7.10901 10.2067 7.02539 9.84833C6.82433 8.98678 6.35036 7.88309 6.98047 6.53192V6.53094C7.56083 5.28666 8.61493 4.8653 9.24219 4.62079C9.58495 4.48691 9.75476 4.10041 9.62109 3.75751Z"
                  fill="currentColor"
                />
              </svg>
              <svg
                v-else
                class="size-[1em] shrink-0 text-lg"
                viewBox="0 0 16 16"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M6.10645 0.885071C6.34059 0.418547 6.88981 0.215334 7.36621 0.403625H7.36816C7.38706 0.40957 7.44291 0.426908 7.49609 0.444641C7.61096 0.482959 7.77937 0.544844 7.95996 0.64386C8.22224 0.787724 8.53557 1.02689 8.75684 1.40265C8.87266 1.26321 9.00648 1.13046 9.16016 1.01007C9.89447 0.434947 10.794 0.378187 11.3076 0.39386L11.3086 0.392883C11.3123 0.392997 11.3167 0.393777 11.3203 0.39386C11.323 0.39392 11.3265 0.393769 11.3291 0.39386L11.3281 0.394836C11.4883 0.399396 11.6469 0.42813 11.7969 0.482727L11.9492 0.548157L12.0938 0.630188C12.1867 0.690032 12.2731 0.760335 12.3506 0.839172L12.46 0.964172L12.5557 1.10089C12.6428 1.24196 12.7058 1.3973 12.7422 1.55988C12.7892 1.77049 12.7886 1.98872 12.7432 2.19952L12.7451 2.2005C12.688 2.47305 12.5783 2.85571 12.373 3.24347C12.4567 3.28952 12.5401 3.33899 12.6211 3.39386L12.916 3.61163C14.3953 4.79588 15.9161 7.4145 14.3271 10.8782C13.6321 12.3934 12.4 13.4242 11.2607 14.0999C10.1176 14.7779 8.98955 15.1449 8.37207 15.3021C8.16046 15.3559 7.93644 15.3393 7.73535 15.2542C6.90252 14.9013 4.941 14.1417 2.86328 12.2581C0.7142 10.3091 0.160763 6.55513 2.61328 3.81085C3.70856 2.58533 5.18256 2.28417 6.42578 2.33331C6.60135 2.34028 6.77479 2.35546 6.94531 2.37531C6.92128 2.3651 6.89481 2.35262 6.86328 2.3421C6.83104 2.33135 6.81021 2.32525 6.76758 2.31183C6.75052 2.30646 6.72346 2.29734 6.69531 2.28741C6.67252 2.27937 6.61549 2.2588 6.55176 2.22687C6.05815 1.97926 5.85888 1.37872 6.10645 0.885071ZM6.34668 4.33234C5.46008 4.29731 4.66565 4.516 4.10449 5.14386C2.41588 7.03348 2.8363 9.53367 4.20703 10.7767L4.54395 11.0716C6.00897 12.3146 7.36027 12.9217 8.19238 13.2737C8.71287 13.1162 9.47832 12.8326 10.2412 12.3802C11.182 11.8222 12.0443 11.0568 12.5088 10.0443C13.7124 7.42069 12.4264 5.67847 11.499 5.04913C11.234 4.86952 10.8347 4.77762 10.3682 4.7796C9.90546 4.78169 9.50976 4.87649 9.35645 4.93488C9.35543 4.93526 9.35355 4.93449 9.35254 4.93488C8.73213 5.17692 7.8012 5.56211 7.2832 6.67316C6.71363 7.89419 7.13649 8.85537 7.35059 9.77277C7.4758 10.3103 7.14101 10.8483 6.60352 10.9739C6.06596 11.0992 5.52808 10.7652 5.40234 10.2278C5.26643 9.64535 4.53644 7.83024 5.4707 5.82745C5.76031 5.2064 6.1315 4.72332 6.52246 4.34503C6.46405 4.34055 6.40555 4.33467 6.34668 4.33234ZM10.3936 2.58429C10.3922 2.58536 10.3901 2.58618 10.3887 2.58722C10.39 2.58639 10.3923 2.58622 10.3936 2.58527C10.3949 2.58415 10.3961 2.58245 10.3975 2.58136C10.3962 2.5823 10.3948 2.58336 10.3936 2.58429Z"
                  fill="currentColor"
                />
              </svg>
              <span>{{ t('nav.allWorks') }}</span>
            </span>
            <span
              class="text-xs tabular-nums"
              :class="isAllWorksActive ? 'text-[#B6F508]' : 'text-[#71717A]'"
            >{{ store.visibleEntryCount }}</span>
          </button>
        </li>
        <li
          v-for="section in store.customSections"
          :key="section.id"
        >
          <button
            type="button"
            class="flex h-9 w-full items-center justify-between rounded-lg px-3 text-sm transition-colors"
            :class="isSectionActive(section.id)
              ? 'bg-[#18181B] font-semibold text-[#F4F4F5]'
              : 'text-[#A1A1AA] hover:bg-white/[0.05] hover:text-[#F4F4F5]'"
            :title="`${section.name}（${scrapeModeLabel(section.scrapeMode)}）`"
            @click="selectView(`section:${section.id}`)"
            @contextmenu.prevent="openNavMenu($event, { kind: 'section', sectionId: section.id })"
          >
            <span class="flex min-w-0 items-center gap-2.5">
              <Icon
                :name="I.FOLDER_OPEN"
                :filled="isSectionActive(section.id)"
                class="shrink-0 text-lg"
                :class="isSectionActive(section.id) ? 'text-[#B6F508]' : ''"
              />
              <span class="truncate">{{ section.name }}</span>
            </span>
            <span
              class="shrink-0 text-xs tabular-nums"
              :class="isSectionActive(section.id) ? 'text-[#B6F508]' : 'text-[#71717A]'"
            >{{ store.sectionCounts[section.id] ?? 0 }}</span>
          </button>
        </li>
        <li
          v-for="playlist in pinnedPlaylists"
          :key="`pinned-${playlist.id}`"
        >
          <button
            type="button"
            class="flex h-9 w-full items-center justify-between rounded-lg px-3 text-sm transition-colors"
            :class="isPlaylistActive(playlist.id)
              ? 'bg-[#18181B] font-semibold text-[#F4F4F5]'
              : 'text-[#A1A1AA] hover:bg-white/[0.05] hover:text-[#F4F4F5]'"
            :title="playlist.description ? `${playlist.name}（已置顶片单）— ${playlist.description}` : `${playlist.name}（已置顶片单）`"
            @click="selectView(`playlist:${playlist.id}`)"
            @contextmenu.prevent="openNavMenu($event, { kind: 'playlist', playlistId: playlist.id })"
          >
            <span class="flex min-w-0 items-center gap-2.5">
              <Icon
                :name="I.PLAYLIST"
                class="shrink-0 text-lg"
                :class="isPlaylistActive(playlist.id) ? 'text-[#B6F508]' : ''"
              />
              <span class="truncate">{{ playlist.name }}</span>
            </span>
            <span
              class="shrink-0 text-xs tabular-nums"
              :class="isPlaylistActive(playlist.id) ? 'text-[#B6F508]' : 'text-[#71717A]'"
            >{{ store.playlistCounts[playlist.id] ?? 0 }}</span>
          </button>
        </li>
        <li>
          <button
            type="button"
            class="flex h-9 w-full items-center justify-between rounded-lg px-3 text-sm transition-colors"
            :class="isActorsActive
              ? 'bg-[#18181B] font-semibold text-[#F4F4F5]'
              : 'text-[#A1A1AA] hover:bg-white/[0.05] hover:text-[#F4F4F5]'"
            @click="openActorsWall"
          >
            <span class="flex items-center gap-2.5">
              <Icon
                :name="I.PEOPLE"
                :filled="isActorsActive"
                class="text-lg"
                :class="isActorsActive ? 'text-[#B6F508]' : ''"
              />
              <span>{{ t('nav.actors') }}</span>
            </span>
            <span
              class="text-xs tabular-nums"
              :class="isActorsActive ? 'text-[#B6F508]' : 'text-[#71717A]'"
            >{{ visibleActorCount }}</span>
          </button>
        </li>
        <li>
          <button
            type="button"
            class="flex h-9 w-full items-center justify-between rounded-lg px-3 text-sm transition-colors"
            :class="isStarredActive
              ? 'bg-[#18181B] font-semibold text-[#F4F4F5]'
              : 'text-[#A1A1AA] hover:bg-white/[0.05] hover:text-[#F4F4F5]'"
            @click="selectView('starred')"
          >
            <span class="flex items-center gap-2.5">
              <Icon
                :name="I.STAR"
                :filled="isStarredActive"
                class="text-lg"
                :class="isStarredActive ? 'text-[#B6F508]' : ''"
              />
              <span>{{ t('nav.starred') }}</span>
            </span>
            <span
              class="text-xs tabular-nums"
              :class="isStarredActive ? 'text-[#B6F508]' : 'text-[#71717A]'"
            >{{ store.starredCount }}</span>
          </button>
        </li>
        <li>
          <button
            type="button"
            class="flex h-9 w-full items-center justify-between rounded-lg px-3 text-sm transition-colors"
            :class="isMarkedActive
              ? 'bg-[#18181B] font-semibold text-[#F4F4F5]'
              : 'text-[#A1A1AA] hover:bg-white/[0.05] hover:text-[#F4F4F5]'"
            @click="selectView('marked')"
          >
            <span class="flex items-center gap-2.5">
              <Icon
                :name="I.MARKER"
                :filled="isMarkedActive"
                class="text-lg"
                :class="isMarkedActive ? 'text-[#B6F508]' : ''"
              />
              <span>{{ t('nav.marked') }}</span>
            </span>
            <span
              class="text-xs tabular-nums"
              :class="isMarkedActive ? 'text-[#B6F508]' : 'text-[#71717A]'"
            >{{ store.markedCount }}</span>
          </button>
        </li>
        <li>
          <button
            type="button"
            class="flex h-9 w-full items-center justify-between rounded-lg px-3 text-sm transition-colors"
            :class="isHistoryActive
              ? 'bg-[#18181B] font-semibold text-[#F4F4F5]'
              : 'text-[#A1A1AA] hover:bg-white/[0.05] hover:text-[#F4F4F5]'"
            @click="selectView('history')"
            @contextmenu.prevent="openNavMenu($event, { kind: 'history' })"
          >
            <span class="flex items-center gap-2.5">
              <Icon
                :name="I.HISTORY"
                :filled="isHistoryActive"
                class="text-lg"
                :class="isHistoryActive ? 'text-[#B6F508]' : ''"
              />
              <span>{{ t('nav.history') }}</span>
            </span>
            <span
              class="text-xs tabular-nums"
              :class="isHistoryActive ? 'text-[#B6F508]' : 'text-[#71717A]'"
            >{{ store.historyCount }}</span>
          </button>
        </li>
        <li>
          <button
            type="button"
            :aria-label="t('nav.tagsAria')"
            :aria-expanded="store.tagRailOpen"
            class="flex h-9 w-full items-center justify-between rounded-lg px-3 text-sm transition-colors"
            :class="isTagsActive
              ? 'bg-[#18181B] font-semibold text-[#F4F4F5]'
              : 'text-[#A1A1AA] hover:bg-white/[0.05] hover:text-[#F4F4F5]'"
            @click="toggleTagRail"
          >
            <span class="flex items-center gap-2.5">
              <Icon
                :name="I.TAG"
                :filled="isTagsActive"
                class="text-lg"
                :class="isTagsActive ? 'text-[#B6F508]' : ''"
              />
              <span>{{ t('nav.tags') }}</span>
            </span>
            <span
              v-if="tagCount > 0"
              class="text-xs tabular-nums"
              :class="isTagsActive ? 'text-[#B6F508]' : 'text-[#71717A]'"
            >
              {{ tagCount }}
            </span>
          </button>
        </li>
      </ul>

      <!-- 院线影视独立分组（与 AV 导航视觉隔离） -->
      <template v-if="store.enableCinemaLibrary">
        <div class="my-2 h-px w-full shrink-0 bg-white/[0.06]" />
        <ul class="flex shrink-0 flex-col gap-0.5">
          <li>
            <button
              type="button"
              class="flex h-9 w-full items-center justify-between rounded-lg px-3 text-sm transition-colors"
              :class="isCinemaActive
                ? 'bg-[#18181B] font-semibold text-[#F4F4F5]'
                : 'text-[#A1A1AA] hover:bg-white/[0.05] hover:text-[#F4F4F5]'"
              @click="selectView('cinema')"
              @contextmenu.prevent="openNavMenu($event, { kind: 'cinema' })"
            >
              <span class="flex items-center gap-2.5">
                <Icon
                  :name="I.FILE_VIDEO"
                  :filled="isCinemaActive"
                  class="text-lg"
                  :class="isCinemaActive ? 'text-[#B6F508]' : ''"
                />
                <span>{{ t('nav.cinema') }}</span>
              </span>
              <span
                class="text-xs tabular-nums"
                :class="isCinemaActive ? 'text-[#B6F508]' : 'text-[#71717A]'"
              >{{ store.cinemaCount }}</span>
            </button>
          </li>
        </ul>
      </template>

      <!-- 自定义片单 / 收藏夹（新建入口统一置于侧栏下半栏） -->
      <template v-if="unpinnedPlaylists.length > 0">
        <div class="my-2 h-px w-full shrink-0 bg-white/[0.06]" />
        <div class="flex shrink-0 items-center px-3 py-1">
          <span class="text-[11px] font-medium tracking-wide text-[#71717A]">{{ t('nav.playlists') }}</span>
        </div>
        <ul class="flex shrink-0 flex-col gap-0.5">
          <li
            v-for="playlist in unpinnedPlaylists"
            :key="playlist.id"
          >
            <button
              type="button"
              class="flex h-9 w-full items-center justify-between rounded-lg px-3 text-sm transition-colors"
              :class="isPlaylistActive(playlist.id)
                ? 'bg-[#18181B] font-semibold text-[#F4F4F5]'
                : 'text-[#A1A1AA] hover:bg-white/[0.05] hover:text-[#F4F4F5]'"
              :title="playlist.description ? `${playlist.name} — ${playlist.description}` : playlist.name"
              @click="selectView(`playlist:${playlist.id}`)"
              @contextmenu.prevent="openNavMenu($event, { kind: 'playlist', playlistId: playlist.id })"
            >
              <span class="flex min-w-0 items-center gap-2.5">
                <Icon
                  :name="I.PLAYLIST"
                  class="shrink-0 text-lg"
                  :class="isPlaylistActive(playlist.id) ? 'text-[#B6F508]' : ''"
                />
                <span class="truncate">{{ playlist.name }}</span>
              </span>
              <span
                class="shrink-0 text-xs tabular-nums"
                :class="isPlaylistActive(playlist.id) ? 'text-[#B6F508]' : 'text-[#71717A]'"
              >{{ store.playlistCounts[playlist.id] ?? 0 }}</span>
            </button>
          </li>
        </ul>
      </template>
    </div>

    <div class="mt-auto shrink-0 pt-3">
      <div class="mb-2 h-px w-full shrink-0 bg-white/[0.06]" />

      <LibrarySiderSyncPanel />
    </div>

    <ActionMenu
      :aria-label="t('nav.menuAria')"
      :groups="navMenuGroups"
      :open="navMenuOpen"
      :position="navMenuPosition"
      @update:open="navMenuOpen = $event"
    />
  </div>
</template>

<script setup lang="ts">
import type { ActionMenuGroup } from '@115master/ui'
import type { LibraryView } from '@/utils/mediaIndex'
import type { CustomScrapeMode } from '@/utils/userSettings'
import { ActionMenu, Button, Tooltip } from '@115master/ui'
import { computed, h, shallowRef } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { useAppDialog } from '@/app/dialog'
import LogoMark from '@/assets/logo-mark.svg?component'
import { useToast } from '@/components'
import { useCloudDownloadAction } from '@/hooks/useDriveAction/useCloudDownloadAction'
import { t } from '@/i18n'
import { I, Icon } from '@/icons'
import { useLibraryFileActions } from '@/pages/library/useLibraryFileActions'
import { useMediaLibraryStore } from '@/store/mediaLibrary'
import { useTagStore } from '@/store/tagList'
import { buildNativeFolderUrl } from '@/utils/userSettings'
import LibrarySiderSyncPanel from './LibrarySiderSyncPanel.vue'

function backToNative() {
  window.location.href = buildNativeFolderUrl('0')
}

const route = useRoute()
const router = useRouter()
const store = useMediaLibraryStore()
const tagStore = useTagStore()
const cloudAction = useCloudDownloadAction()
const fileActions = useLibraryFileActions()
const dialog = useAppDialog()
const toast = useToast()

const isWallRoute = computed(() => route.name === 'library')
const isActorsActive = computed(() => route.name === 'library-actors')
const visibleActorCount = computed(() =>
  store.libraryIndex.actorStats.filter(actor => !store.isActorHidden(actor.key)).length,
)
const isTagsActive = computed(() =>
  store.tagRailOpen
  || route.name === 'library-tags'
  || Boolean(store.filter.driveLabel)
  || Boolean(store.filter.autoTag),
)
const tagCount = computed(() => {
  const officialCount = tagStore.tags.length > 0 ? tagStore.tags.length : store.libraryIndex.driveLabels.length
  return officialCount + store.libraryIndex.autoTags.length
})
const isAllWorksActive = computed(() =>
  isWallRoute.value && !store.tagRailOpen && store.filter.view === 'all' && !store.filter.actor && !store.filter.genre && !store.filter.publisher && !store.filter.uncensoredKind && !store.filter.driveLabel && !store.filter.autoTag,
)
const isCinemaActive = computed(() =>
  isWallRoute.value && store.filter.view === 'cinema' && !store.filter.actor && !store.filter.genre && !store.filter.publisher && !store.filter.uncensoredKind && !store.filter.driveLabel && !store.filter.autoTag,
)
function isSectionActive(sectionId: string): boolean {
  return isWallRoute.value && store.filter.view === `section:${sectionId}` && !store.filter.actor && !store.filter.genre && !store.filter.publisher && !store.filter.uncensoredKind && !store.filter.driveLabel && !store.filter.autoTag
}
const pinnedPlaylists = computed(() => store.playlists.filter(item => item.pinnedToSider))
const unpinnedPlaylists = computed(() => store.playlists.filter(item => !item.pinnedToSider))

function isPlaylistActive(playlistId: string): boolean {
  return isWallRoute.value && store.filter.view === `playlist:${playlistId}` && !store.filter.actor && !store.filter.genre && !store.filter.publisher && !store.filter.uncensoredKind && !store.filter.driveLabel && !store.filter.autoTag
}
function scrapeModeLabel(mode: CustomScrapeMode): string {
  if (mode === 'jav')
    return t('nav.scrapeMode.jav')
  if (mode === 'cinema')
    return t('nav.scrapeMode.cinema')
  if (mode === 'folder_collection')
    return t('nav.scrapeMode.folderCollection')
  return t('nav.scrapeMode.none')
}

type NavMenuTarget
  = | { kind: 'all' }
    | { kind: 'cinema' }
    | { kind: 'history' }
    | { kind: 'section', sectionId: string }
    | { kind: 'playlist', playlistId: string }
const navMenuOpen = shallowRef(false)
const navMenuPosition = shallowRef({ x: 0, y: 0 })
const navMenuTarget = shallowRef<NavMenuTarget | null>(null)

function openNavMenu(event: MouseEvent, target: NavMenuTarget) {
  navMenuTarget.value = target
  navMenuPosition.value = { x: event.clientX, y: event.clientY }
  navMenuOpen.value = true
}

function menuIcon(name: (typeof I)[keyof typeof I]) {
  return () => h(Icon, { name, class: 'text-base' })
}

const navMenuGroups = computed<ActionMenuGroup[]>(() => {
  const target = navMenuTarget.value
  if (!target)
    return []

  if (target.kind === 'all') {
    return [[
      {
        id: 'config-jav-folders',
        label: '配置 AV 扫描目录',
        leading: menuIcon(I.FOLDER_OPEN),
        onSelect: () => {
          void store.configureCategoryFolders('jav')
        },
      },
      {
        id: 'resync-all',
        label: '全量重建索引',
        leading: menuIcon(I.RESET_ALL),
        onSelect: () => {
          void store.syncIndex('full')
        },
      },
    ]]
  }

  if (target.kind === 'cinema') {
    return [
      [
        {
          id: 'config-cinema-folders',
          label: '配置院线扫描目录',
          leading: menuIcon(I.FOLDER_OPEN),
          onSelect: () => {
            void store.configureCategoryFolders('cinema')
          },
        },
        {
          id: 'resync-cinema',
          label: '全量重建索引',
          leading: menuIcon(I.RESET_ALL),
          onSelect: () => {
            void store.syncIndex('full')
          },
        },
      ],
      [
        {
          id: 'hide-cinema',
          label: '隐藏院线影视栏目',
          leading: menuIcon(I.PREVIEW_OFF),
          onSelect: () => {
            store.enableCinemaLibrary = false
            void store.syncIndex('full')
          },
        },
      ],
    ]
  }

  if (target.kind === 'history') {
    if (store.historyCount === 0)
      return []
    return [[
      {
        id: 'clear-watch-history',
        label: '清空观看历史',
        leading: menuIcon(I.DELETE),
        tone: 'destructive',
        onSelect: async () => {
          const confirmed = await dialog.confirm({
            title: '清空观看历史',
            content: '确定清空全部本地观看历史记录吗？不会删除网盘原文件或 115 云端播放进度。',
            confirmText: '确认清空',
            cancelText: '取消',
          })
          if (!confirmed)
            return
          store.clearWatchHistory()
          toast.success('已清空观看历史')
        },
      },
    ]]
  }

  if (target.kind === 'playlist') {
    const playlist = store.playlists.find(item => item.id === target.playlistId)
    if (!playlist)
      return []
    return [
      [
        {
          id: 'edit-playlist',
          label: '编辑片单与排序',
          leading: menuIcon(I.RENAME),
          onSelect: () => {
            store.openEditPlaylistDialog(playlist.id)
          },
        },
        {
          id: 'toggle-pin-playlist',
          label: playlist.pinnedToSider ? '取消置顶到主栏目区' : '置顶到主栏目区',
          leading: menuIcon(I.TOP),
          onSelect: () => {
            const pinned = store.togglePlaylistPinned(playlist.id)
            toast.success(
              pinned
                ? `已将片单「${playlist.name}」置顶到主栏目区`
                : `已取消置顶片单「${playlist.name}」`,
            )
          },
        },
        ...(store.getPlaylistEntries(playlist.id).length > 0
          ? [{
              id: 'materialize-playlist',
              label: '整理到物理目录…',
              leading: menuIcon(I.FOLDER_OPEN),
              onSelect: () => {
                void fileActions.materializePlaylistToFolder(playlist, store.getPlaylistEntries(playlist.id))
              },
            }]
          : []),
        ...(playlist.items.length > 0
          ? [{
              id: 'clear-playlist',
              label: '清空片单作品',
              leading: menuIcon(I.RESET_ALL),
              onSelect: async () => {
                const confirmed = await dialog.confirm({
                  title: '清空片单作品',
                  content: `确定清空片单「${playlist.name}」内的全部作品吗？不会删除网盘原文件。`,
                  confirmText: '确认清空',
                  cancelText: '取消',
                })
                if (!confirmed)
                  return
                store.clearPlaylistItems(playlist.id)
                toast.success(`已清空片单「${playlist.name}」`)
              },
            }]
          : []),
      ],
      [
        {
          id: 'delete-playlist',
          label: '删除该片单',
          leading: menuIcon(I.DELETE),
          tone: 'destructive',
          onSelect: async () => {
            const confirmed = await dialog.confirm({
              title: '删除片单',
              content: `确定删除片单「${playlist.name}」吗？仅移除片单本身，不会删除网盘原文件。`,
              confirmText: '确认删除',
              cancelText: '取消',
            })
            if (!confirmed)
              return
            store.deletePlaylist(playlist.id)
            toast.success(`已删除片单「${playlist.name}」`)
          },
        },
      ],
    ]
  }

  const sectionId = target.sectionId
  const section = store.customSections.find(item => item.id === sectionId)
  return [
    [
      {
        id: 'edit-section',
        label: '编辑栏目与刮削规则',
        leading: menuIcon(I.RENAME),
        onSelect: () => {
          void store.editCustomSection(sectionId)
        },
      },
      ...(section
        ? [{
            id: 'save-section-as-playlist',
            label: '存为自定义片单',
            leading: menuIcon(I.PLAYLIST),
            onSelect: () => {
              const sectionEntries = store.getSectionEntries(sectionId)
              if (sectionEntries.length === 0) {
                toast.info('该栏目暂无作品可收录')
                return
              }
              store.openCreatePlaylistDialog({
                initialName: `${section.name} 精选`,
                initialDescription: `由物理栏目「${section.name}」派生`,
                initialEntries: sectionEntries,
              })
            },
          }]
        : []),
      {
        id: 'resync-section',
        label: '全量重建索引',
        leading: menuIcon(I.RESET_ALL),
        onSelect: () => {
          void store.syncIndex('full')
        },
      },
    ],
    [
      {
        id: 'delete-section',
        label: '删除该栏目',
        leading: menuIcon(I.DELETE),
        tone: 'destructive',
        onSelect: () => {
          void store.deleteCustomSection(sectionId)
        },
      },
    ],
  ]
})
const isStarredActive = computed(() => isWallRoute.value && store.filter.view === 'starred')
const isMarkedActive = computed(() => isWallRoute.value && store.filter.view === 'marked')
const isHistoryActive = computed(() => isWallRoute.value && store.filter.view === 'history')

function ensureLibraryWall(view: LibraryView = 'all') {
  store.setTagRailOpen(false)
  const targetView = view === 'all' ? undefined : view
  const currentView = Array.isArray(route.query.view) ? route.query.view[0] : route.query.view
  const hasTagsQuery = Boolean(route.query.tags)
  if (route.name !== 'library' || currentView !== targetView || hasTagsQuery) {
    if (route.name !== 'library') {
      store.scrollTop = 0
      if (store.filter.view !== view)
        store.setView(view)
    }
    void router.push({
      name: 'library',
      query: targetView ? { view: targetView } : {},
    })
    return
  }
  if (store.filter.view !== view)
    store.setView(view)
}

function selectAllWorks() {
  store.selectActor(undefined)
  store.selectGenre(undefined)
  store.selectPublisher(undefined)
  store.selectUncensoredKind(undefined)
  store.selectDriveLabel(undefined)
  store.selectAutoTag(undefined)
  ensureLibraryWall('all')
}

function selectView(view: LibraryView) {
  store.selectDriveLabel(undefined)
  store.selectAutoTag(undefined)
  ensureLibraryWall(view)
}

function openActorsWall() {
  store.setTagRailOpen(false)
  if (route.name !== 'library-actors')
    void router.push({ name: 'library-actors' })
}

function toggleTagRail() {
  if (store.tagRailOpen) {
    store.setTagRailOpen(false)
    return
  }
  if (route.name === 'library-actors') {
    store.setTagRailOpen(true)
    return
  }
  store.selectActor(undefined)
  if (route.name !== 'library' || route.query.tags !== '1' || route.query.view) {
    if (route.name !== 'library')
      store.scrollTop = 0
    void router.push({ name: 'library', query: { tags: '1' } })
    return
  }
  if (store.filter.view !== 'all')
    store.setView('all')
  store.setTagRailOpen(true)
}

async function openCloudDownload() {
  const ok = await cloudAction.cloudDownload()
  if (!ok)
    return
  toast.info('离线任务已提交，稍后将自动增量同步并刮削新入库作品')
  store.scheduleOfflineIncrementalSync({
    onSynced: ({ addedCount, queuedScrapeCount }) => {
      toast.success(
        queuedScrapeCount > 0
          ? `已增量入库 ${addedCount} 部新作品，正在自动刮削 ${queuedScrapeCount} 部`
          : `已增量入库 ${addedCount} 部新作品`,
      )
    },
  })
}
</script>
