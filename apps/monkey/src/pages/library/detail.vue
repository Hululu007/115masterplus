<template>
  <div class="text-base-content px-(--main-content-gutter) pb-16">
    <!-- 未初始化加载态 -->
    <div
      v-if="(store.initializing || store.indexing) && !entry"
      class="flex min-h-[60vh] flex-col items-center justify-center gap-3"
    >
      <Icon :name="I.LOADING" class="text-primary animate-spin text-3xl" />
      <p class="text-base-content/65 text-sm">
        正在加载影视库资料...
      </p>
    </div>

    <!-- 未找到作品 -->
    <div
      v-else-if="!entry"
      class="flex min-h-[60vh] flex-col items-center justify-center gap-4 px-4"
    >
      <Empty description="未在本地索引中找到该作品" size="lg" />
      <Button variant="soft" class="rounded-full" @click="goBackToLibrary">
        返回影视库
      </Button>
    </div>

    <!-- 详情内容 -->
    <template v-else>
      <!-- 沉浸式模糊背景头部卡片 -->
      <section class="border-base-content/8 relative rounded-3xl border bg-[#0B0B0E]">
        <div
          aria-hidden="true"
          class="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]"
        >
          <img
            v-if="heroImageSrc"
            :src="heroImageSrc"
            alt=""
            class="size-full scale-110 object-cover opacity-55 blur-[28px] saturate-125"
          >
          <div class="absolute inset-0 bg-gradient-to-br from-[#09090B]/45 via-[#09090B]/60 to-[#09090B]/80" />
        </div>

        <!-- 右上角操作菜单入口（hover 展开，无圆形衬底） -->
        <div
          class="absolute top-4 right-4 z-20 sm:top-5 sm:right-5"
          @mouseenter="openSettingsMenu"
          @pointerenter="openSettingsMenu"
          @mouseleave="scheduleCloseSettingsMenu"
          @focusin="handleSettingsMenuFocusIn"
          @focusout="handleSettingsMenuFocusOut"
        >
          <button
            type="button"
            class="inline-flex cursor-pointer items-center justify-center rounded-lg p-1.5 text-white/75 transition-colors hover:text-white focus-visible:ring-2 focus-visible:ring-white/30 focus-visible:outline-none"
            :title="isScraping ? '刮削中...' : '更多操作'"
            aria-label="更多操作"
            aria-haspopup="menu"
            :aria-expanded="settingsMenuOpen"
            @click="toggleSettingsMenu"
          >
            <Icon
              :name="isScraping ? I.LOADING : I.MENU"
              size="md"
              :class="isScraping && 'animate-spin'"
            />
          </button>

          <Transition
            enter-active-class="transition-[opacity,transform] duration-100 ease-out"
            enter-from-class="opacity-0 scale-95"
            enter-to-class="opacity-100 scale-100"
            leave-active-class="transition-[opacity,transform] duration-150 ease-in"
            leave-from-class="opacity-100 scale-100"
            leave-to-class="opacity-0 scale-95"
          >
            <div v-if="settingsMenuOpen" class="absolute top-full right-0 pt-1.5">
              <div
                role="menu"
                aria-label="作品设置"
                class="ui-glass-floating menu min-w-44 origin-top-right rounded-2xl p-1.5 shadow-xl"
              >
                <template v-for="(group, groupIndex) in heroSettingsMenuGroups" :key="groupIndex">
                  <ul role="group">
                    <li v-for="item in group" :key="item.id" role="none">
                      <button
                        type="button"
                        role="menuitem"
                        class="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm transition-colors hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-45"
                        :disabled="item.disabled"
                        @click="selectSettingsMenuItem(item)"
                      >
                        <Icon :name="item.icon" size="sm" class="shrink-0" />
                        <span>{{ item.label }}</span>
                      </button>
                    </li>
                  </ul>
                  <hr
                    v-if="groupIndex < heroSettingsMenuGroups.length - 1"
                    class="border-base-content/10 mx-2 my-1"
                  >
                </template>
              </div>
            </div>
          </Transition>
        </div>

        <div class="relative mx-auto flex w-full max-w-7xl flex-col gap-6 px-5 py-6 sm:px-8 sm:py-7">
          <!-- 自定义编辑合集面板 -->
          <form
            v-if="isCollection && editingCollection"
            class="ui-glass-surface flex flex-col gap-3 rounded-2xl p-4"
            @submit.prevent="saveCollectionEdit"
          >
            <div class="grid gap-3 sm:grid-cols-2">
              <label class="flex flex-col gap-1 text-xs">
                <span class="text-base-content/70 font-medium">合集标题</span>
                <input
                  v-model="collectionForm.title"
                  type="text"
                  placeholder="留空则自动使用目录名称"
                  class="input input-sm input-bordered bg-base-100/80 rounded-xl text-xs"
                >
              </label>
              <label class="flex flex-col gap-1 text-xs">
                <span class="text-base-content/70 font-medium">标签 / 题材（逗号分隔）</span>
                <input
                  v-model="collectionForm.genresText"
                  type="text"
                  placeholder="例如：自拍, 系列, 收藏"
                  class="input input-sm input-bordered bg-base-100/80 rounded-xl text-xs"
                >
              </label>
            </div>
            <label class="flex flex-col gap-1 text-xs">
              <span class="text-base-content/70 font-medium">关联创作者 / 演员（逗号分隔，可选）</span>
              <input
                v-model="collectionForm.actorsText"
                type="text"
                placeholder="例如：创作者A, 创作者B"
                class="input input-sm input-bordered bg-base-100/80 rounded-xl text-xs"
              >
            </label>
            <label class="flex flex-col gap-1 text-xs">
              <span class="text-base-content/70 font-medium">合集简介</span>
              <textarea
                v-model="collectionForm.overview"
                rows="3"
                placeholder="输入合集备注或简介..."
                class="textarea textarea-bordered bg-base-100/80 rounded-xl text-xs"
              />
            </label>
            <div class="flex flex-wrap items-center justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                class="rounded-full text-xs"
                @click="editingCollection = false"
              >
                取消
              </Button>
              <Button
                type="submit"
                color="primary"
                size="sm"
                class="rounded-full px-4 text-xs"
              >
                保存修改
              </Button>
            </div>
          </form>

          <!-- 手动指定番号面板 -->
          <form
            v-if="showManualAv"
            class="ui-glass-surface flex flex-wrap items-center gap-2 rounded-2xl p-3"
            @submit.prevent="handleManualScrape"
          >
            <input
              v-model="manualAvInput"
              type="text"
              :placeholder="isCinema ? '输入正确的片名（可附年份，如 流浪地球2 2023）' : '输入正确的番号（例如 SSIS-001）'"
              class="input input-sm input-bordered bg-base-100/80 min-w-48 flex-1 rounded-full font-mono text-xs"
            >
            <Button
              type="submit"
              color="primary"
              size="sm"
              class="rounded-full px-4 text-xs"
              :disabled="!manualAvInput.trim() || isScraping"
            >
              重新匹配
            </Button>
            <Button
              v-if="!isCinema && manualAvBinding"
              type="button"
              variant="ghost"
              size="sm"
              class="rounded-full px-3 text-xs"
              :disabled="isScraping"
              @click="handleResetManualMatch"
            >
              恢复自动识别
            </Button>
            <span v-if="scrapeHint" class="text-warning text-xs">{{ scrapeHint }}</span>
          </form>

          <!-- 主封面与核心元数据 -->
          <div class="flex flex-col gap-6 md:flex-row md:items-stretch lg:gap-8">
            <!-- 主封面（自定义高清封面优先，否则直接复用海报墙 WebP 缓存图） -->
            <div
              class="group bg-base-300/70 relative shrink-0 overflow-hidden rounded-2xl shadow-lg"
              :class="isCinemaCover ? 'aspect-[2/3] h-[340px] w-auto self-start sm:h-[380px] md:h-[400px]' : 'aspect-[3/2] w-full self-start md:h-[320px] md:w-auto lg:h-[400px]'"
            >
              <img
                v-if="customCoverUrl"
                :src="customCoverUrl"
                :alt="displayTitle"
                class="relative z-1 size-full object-cover"
              >
              <img
                v-else-if="thumbUrl"
                :src="thumbUrl"
                :alt="displayTitle"
                class="relative z-1 size-full object-cover"
              >
              <div
                v-else
                class="text-base-content/35 flex size-full flex-col items-center justify-center gap-2"
              >
                <Icon :name="isCollection ? I.FOLDER_OPEN : I.LIBRARY" class="text-4xl" />
                <span v-if="isCollection" class="text-primary text-xs font-medium">合集 · {{ entry.files.length }} 个视频</span>
                <span v-else-if="entry.externalId" class="font-mono text-xs">{{ entry.externalId }}</span>
              </div>
              <button
                type="button"
                title="更换封面"
                aria-label="更换封面"
                class="btn btn-xs border-base-content/15 absolute right-2.5 bottom-2.5 z-2 gap-1 rounded-full border bg-black/75 px-2.5 text-white opacity-0 shadow-sm backdrop-blur-xs transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 hover:bg-black/90"
                @click.stop="store.openCoverPicker(mediaKey)"
              >
                <Icon :name="I.RENAME" class="text-xs" />
                <span>更换封面</span>
              </button>
            </div>

            <!-- 标题与简介元信息 -->
            <div class="flex min-w-0 flex-1 flex-col justify-between gap-4">
              <div class="flex flex-col gap-3.5">
                <div class="flex flex-col gap-2">
                  <div class="flex flex-wrap items-center gap-2 pr-11">
                    <span
                      v-if="isCollection"
                      class="badge badge-primary badge-soft text-xs font-semibold"
                    >
                      {{ isManualCollection ? '手动合集' : '目录合集' }}
                    </span>
                    <span
                      v-else-if="entry.externalId"
                      class="badge badge-primary badge-soft font-mono text-xs font-semibold"
                    >
                      {{ entry.externalId }}
                    </span>
                    <span v-if="!isCollection && entry.meta?.source" class="badge badge-ghost text-xs">
                      {{ entry.meta.source }}
                    </span>
                    <span v-if="!isCollection && manualAvBinding" class="badge badge-info badge-soft text-xs">
                      手动匹配
                    </span>
                    <span v-if="isCollection" class="badge badge-accent badge-soft text-xs">
                      {{ entry.files.length }} 个视频
                    </span>
                    <span v-else-if="entry.files.length > 1" class="badge badge-accent badge-soft text-xs">
                      {{ isEpisodeEntry ? `${entry.files.length} 集` : `${entry.files.length} 个版本` }}
                    </span>
                    <button
                      v-if="uncensoredBadge"
                      type="button"
                      :title="`${uncensoredBadge.title}（点击筛选同类）`"
                      class="inline-flex cursor-pointer items-center rounded-full px-2.5 py-0.5 font-mono text-[11px] font-bold tracking-wider shadow-xs transition-opacity hover:opacity-90"
                      :class="uncensoredBadge.badgeClass"
                      @click="openUncensoredInLibrary(entry.uncensoredKind)"
                    >
                      {{ uncensoredBadge.fullLabel }}
                    </button>
                    <button
                      v-for="label in displayTags.driveLabels"
                      :key="label.id"
                      type="button"
                      class="bg-base-content/8 text-base-content/80 hover:bg-primary/20 hover:text-primary inline-flex cursor-pointer items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs transition-colors"
                      :title="`按网盘标签「${label.name}」筛选`"
                      @click="openDriveLabelInLibrary(label.id)"
                    >
                      <span
                        class="size-2 shrink-0 rounded-full"
                        :class="!label.color ? 'border-current/40 border' : ''"
                        :style="label.color ? { backgroundColor: label.color } : undefined"
                      />
                      <span>{{ label.name }}</span>
                    </button>
                    <button
                      v-for="playlist in entryPlaylists"
                      :key="playlist.id"
                      type="button"
                      class="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[#B6F508]/25 bg-[#B6F508]/10 px-2.5 py-0.5 text-xs font-medium text-[#B6F508] transition-colors hover:bg-[#B6F508]/20"
                      :title="`前往片单「${playlist.name}」`"
                      @click="openPlaylistInLibrary(playlist.id)"
                    >
                      <Icon :name="I.PLAYLIST" class="text-xs" />
                      <span>{{ playlist.name }}</span>
                    </button>
                  </div>
                  <div class="flex items-start gap-2">
                    <h1 class="text-base-content min-w-0 text-xl leading-snug font-bold sm:text-2xl lg:text-[26px]">
                      {{ displayTitle }}
                    </h1>
                    <Button
                      v-if="!isCollection && activeFile"
                      variant="ghost"
                      shape="circle"
                      size="sm"
                      class="text-base-content/55 hover:text-base-content mt-0.5 shrink-0"
                      title="重命名文件（修改文件名后自动重新刮削）"
                      aria-label="重命名文件"
                      @click="handleRenameActiveFile"
                    >
                      <Icon :name="I.RENAME" class="text-base" />
                    </Button>
                  </div>

                  <!-- 片名备注（可同步写入 115 文件原生备注） -->
                  <div class="flex flex-col gap-1.5">
                    <div
                      v-if="editingMediaNote"
                      class="bg-base-100/50 border-base-content/10 flex flex-col gap-2 rounded-2xl border p-3"
                      @focusout="handleMediaNoteFocusOut"
                    >
                      <input
                        v-model="mediaNoteDraft"
                        type="text"
                        class="input input-sm input-bordered w-full rounded-xl"
                        placeholder="输入片名备注（留空即清除）"
                        @keydown.enter.prevent="saveMediaNote"
                        @keydown.esc.prevent="saveMediaNote"
                      >
                      <div class="flex flex-wrap items-center justify-between gap-2">
                        <label class="text-base-content/75 flex cursor-pointer items-center gap-2 text-xs">
                          <input
                            v-model="mediaNoteSyncToDrive"
                            type="checkbox"
                            class="checkbox checkbox-xs"
                          >
                          <span>同步写入 115 文件原生备注（自动保留打点）</span>
                        </label>
                        <div class="flex items-center gap-1.5">
                          <button
                            type="button"
                            class="btn btn-ghost btn-xs rounded-lg"
                            :disabled="savingMediaNote"
                            @mousedown.prevent
                            @click="cancelEditMediaNote"
                          >
                            取消
                          </button>
                          <button
                            type="button"
                            class="btn btn-primary btn-xs rounded-lg"
                            :disabled="savingMediaNote"
                            @mousedown.prevent
                            @click="saveMediaNote"
                          >
                            {{ savingMediaNote ? '保存中...' : '保存' }}
                          </button>
                        </div>
                      </div>
                    </div>
                    <div
                      v-else-if="mediaNote"
                      class="bg-primary/10 border-primary/20 flex items-center justify-between gap-3 rounded-xl border px-3 py-1.5 text-xs"
                    >
                      <div class="flex min-w-0 items-center gap-2">
                        <span class="badge badge-primary badge-xs shrink-0 font-medium">备注</span>
                        <span class="text-base-content/90 break-words">{{ mediaNote }}</span>
                      </div>
                      <button
                        type="button"
                        class="text-primary hover:text-primary/80 shrink-0 cursor-pointer font-medium"
                        @click="startEditMediaNote"
                      >
                        编辑
                      </button>
                    </div>
                    <div v-else>
                      <button
                        type="button"
                        class="text-base-content/50 hover:text-base-content/80 cursor-pointer text-xs transition-colors"
                        @click="startEditMediaNote"
                      >
                        + 添加片名备注（可同步至 115 文件备注）
                      </button>
                    </div>
                  </div>
                  <p
                    v-if="entry.meta?.overview"
                    class="text-base-content/75 line-clamp-5 text-xs leading-relaxed sm:text-sm"
                  >
                    {{ entry.meta.overview }}
                  </p>
                </div>

                <!-- 关键指标 -->
                <div class="text-base-content/75 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs sm:text-sm">
                  <span v-if="entry.meta?.releaseDate" class="flex items-center gap-1.5">
                    <Icon :name="I.CALENDAR" class="text-base-content/50 text-base" />
                    <span>{{ entry.meta.releaseDate }}</span>
                  </span>
                  <span v-if="countriesDisplay" class="flex items-center gap-1.5" title="制片国家/地区">
                    <Icon :name="I.GLOBE" class="text-base-content/50 text-base" />
                    <span>{{ countriesDisplay }}</span>
                  </span>
                  <span v-if="durationDisplay" class="flex items-center gap-1.5">
                    <Icon :name="I.HISTORY" class="text-base-content/50 text-base" />
                    <span>{{ durationDisplay }}</span>
                  </span>
                  <span class="flex items-center gap-1.5">
                    <Icon :name="I.SORT_DATABASE" class="text-base-content/50 text-base" />
                    <span>{{ format.fileSize(entry.totalSize) }}</span>
                  </span>
                </div>

                <!-- 独立评分展示（大字分数 + 小字「分」，无五角星、无灰底） -->
                <div
                  v-if="entry.meta?.rating"
                  class="flex items-baseline gap-1 text-white"
                >
                  <span class="text-2xl leading-none font-bold tracking-tight tabular-nums">{{ entry.meta.rating }}</span>
                  <span class="text-xs leading-none font-medium text-white/80">分</span>
                  <span v-if="entry.meta.ratingCount" class="ml-1.5 text-xs text-[#71717A] tabular-nums">
                    {{ entry.meta.ratingCount.toLocaleString() }} 人评价
                  </span>
                </div>

                <!-- 导演 -->
                <div v-if="entry.meta?.directors.length" class="flex flex-wrap items-center gap-2 text-xs">
                  <span class="text-base-content/50">导演</span>
                  <button
                    v-for="director in entry.meta.directors"
                    :key="director"
                    type="button"
                    class="badge badge-ghost hover:badge-primary cursor-pointer rounded-full transition-colors"
                    @click="openDirectorInLibrary(director)"
                  >
                    {{ director }}
                  </button>
                </div>

                <!-- 片商 -->
                <div v-if="publisherLabel" class="flex flex-wrap items-center gap-2 text-xs">
                  <span class="text-base-content/50">片商</span>
                  <button
                    type="button"
                    class="badge badge-ghost hover:badge-primary cursor-pointer rounded-full transition-colors"
                    @click="openPublisherInLibrary(publisherLabel)"
                  >
                    {{ publisherLabel }}
                  </button>
                </div>

                <!-- 题材标签胶囊 -->
                <div v-if="displayTags.genres.length" class="flex flex-wrap gap-1.5">
                  <button
                    v-for="genre in displayTags.genres"
                    :key="genre"
                    type="button"
                    class="badge badge-ghost hover:badge-primary cursor-pointer rounded-full text-xs transition-colors"
                    @click="openGenreInLibrary(genre)"
                  >
                    {{ genre }}
                  </button>
                </div>
              </div>

              <!-- 快捷播放与轻量操作按钮 -->
              <div v-if="activeFile" class="flex flex-wrap items-center gap-2 pt-2">
                <Button
                  color="primary"
                  class="gap-2 rounded-full px-6"
                  @click="playAt(activeFile.pickCode)"
                >
                  <Icon :name="I.PLAY" class="text-lg" />
                  <span>MASTER 播放</span>
                </Button>
                <Button
                  variant="soft"
                  shape="circle"
                  :title="activeFile.starred ? '取消星标' : '星标收藏'"
                  :aria-label="activeFile.starred ? '取消星标' : '星标收藏'"
                  :class="activeFile.starred ? 'fav-icon-active' : ''"
                  @click="fileActions.toggleStar(activeFile)"
                >
                  <Icon :name="activeFile.starred ? I.STAR_FILL : I.STAR" class="text-lg" />
                </Button>
                <Button
                  variant="soft"
                  shape="circle"
                  title="打标签"
                  aria-label="打标签"
                  @click="fileActions.editTags(activeFile)"
                >
                  <Icon :name="I.TAG" class="text-lg" />
                </Button>
                <Button
                  variant="soft"
                  shape="circle"
                  :title="entryPlaylists.length > 0 ? `已加入 ${entryPlaylists.length} 个片单（点击管理）` : '加入片单'"
                  aria-label="加入片单"
                  :class="entryPlaylists.length > 0 ? 'bg-[#B6F508]/15 text-[#B6F508] ring-1 ring-[#B6F508]/40' : ''"
                  @click="entry && store.openAddToPlaylistDialog([entry])"
                >
                  <Icon :name="I.PLAYLIST" class="text-lg" />
                </Button>
                <Button
                  variant="soft"
                  shape="circle"
                  :title="activeVideoMeta?.keep ? '已开启去重铁保（点击取消）' : '去重铁保：智能去重永不自动勾选删除'"
                  aria-label="去重铁保"
                  :class="activeVideoMeta?.keep ? 'bg-[#B6F508]/15 text-[#B6F508] ring-1 ring-[#B6F508]/40' : ''"
                  @click="toggleKeepProtect"
                >
                  <Icon :name="activeVideoMeta?.keep ? I.SHIELD_FILL : I.SHIELD" class="text-lg" />
                </Button>
                <div
                  class="flex items-center gap-0.5 rounded-full bg-white/5 px-2 py-1"
                  title="个人评分（写入 115 文件备注，再次点击当前星级可清除）"
                >
                  <button
                    v-for="n in 5"
                    :key="n"
                    type="button"
                    class="cursor-pointer p-0.5 transition-transform hover:scale-110"
                    :aria-label="`评分 ${n} 星`"
                    @click="setPersonalRating(n)"
                  >
                    <Icon
                      :name="(activeVideoMeta?.rate ?? 0) >= n ? I.STAR_FILL : I.STAR"
                      class="text-sm"
                      :class="(activeVideoMeta?.rate ?? 0) >= n ? 'text-yellow-400' : 'text-base-content/40'"
                    />
                  </button>
                </div>
                <span
                  v-if="compressionBadgeText"
                  class="text-base-content/70 rounded-full bg-white/5 px-2.5 py-1 text-[11px]"
                  title="来自 115 文件备注的编码/压制记录"
                >
                  {{ compressionBadgeText }}
                </span>
                <Button
                  variant="soft"
                  shape="circle"
                  title="更多文件操作"
                  aria-label="更多文件操作"
                  @click="openFileMenu($event, activeFile)"
                >
                  <Icon :name="I.MORE" class="text-lg" />
                </Button>
              </div>
            </div>
          </div>
        </div>
      </section>

      <div class="mx-auto flex w-full max-w-7xl flex-col gap-8 pt-6">
        <!-- 演员横排 -->
        <DetailActorsRow
          :actors="entry.meta?.actors ?? []"
          :media-key="entry.mediaKey"
          :is-cinema="isCinemaCover"
          @open-actor="(name: string, event?: MouseEvent) => openActorInLibrary(name, event)"
        />

        <!-- 版本与网盘文件列表 -->
        <DetailFileListSection
          ref="fileListSectionRef"
          v-model:collection-sort-by="collectionSortBy"
          :entry="entry"
          :displayed-files="displayedFiles"
          :active-file="activeFile"
          :is-collection="isCollection"
          :can-remove-from-collection="isManualCollection"
          @select-file="selectActiveFile"
          @play-at="playAt"
          @reset-active-file="activeFileIndex = 0"
          @remove-from-collection="handleRemoveFromManualCollection"
        />

        <!-- 时间分段截图、播放打点与官方剧照画廊 -->
        <DetailMarkersAndGallery
          :media-key="entry.mediaKey"
          :active-file="activeFile"
          :previews="entry.meta?.previews"
          :detail-url="entry.meta?.detailUrl"
          @play-at="playAt"
        />

        <!-- 多源站外热评聚合 -->
        <MediaCommentsSection :entry="entry" />
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import type { IconValue } from '@/icons'
import type { LibraryFileItem, PosterThumbResource, UncensoredKind } from '@/utils/mediaIndex'
import { Button, Empty } from '@115master/ui'
import { format } from '@115master/utils'
import { useTitle } from '@vueuse/core'
import { computed, onMounted, onUnmounted, reactive, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAppDialog } from '@/app/dialog'
import { useToast } from '@/components'
import { formatTime } from '@/components/XPlayer/utils/time'
import { I, Icon } from '@/icons'
import { useCoStarSearch } from '@/pages/library/useCoStarSearch'
import { useLibraryFileActions } from '@/pages/library/useLibraryFileActions'
import { useMediaLibraryStore } from '@/store/mediaLibrary'
import { useFolderPathLabels } from '@/utils/driveFolderPath'
import {
  dedupeEntryDisplayTags,
  getCoverCandidates,
  getUncensoredBadgeMeta,
  isSameFolderEpisodeGroup,
  loadCachedPosterThumbUrl,
  loadCustomFullCoverUrl,
  needsCinemaMetaEnrichment,
  normalizeCollectionTags,
  parseCollectionMediaKey,
} from '@/utils/mediaIndex'
import DetailActorsRow from './components/detail/DetailActorsRow.vue'
import DetailFileListSection from './components/detail/DetailFileListSection.vue'
import DetailMarkersAndGallery from './components/detail/DetailMarkersAndGallery.vue'
import { sortAndGroupEpisodeFiles } from './components/detail/episodeGrouping'
import MediaCommentsSection from './components/MediaCommentsSection.vue'

const route = useRoute('library-detail')
const router = useRouter()
const store = useMediaLibraryStore()
const { appendActorToKeyword } = useCoStarSearch()
const dialog = useAppDialog()
const toast = useToast()
const fileActions = useLibraryFileActions()
const folderPaths = useFolderPathLabels()
const fileListSectionRef = ref<InstanceType<typeof DetailFileListSection>>()

const mediaKey = computed(() => String(route.params.mediaKey ?? ''))
const entry = computed(() => store.getEntry(mediaKey.value))
const isCollection = computed(() => entry.value?.kind === 'collection')
const isCinema = computed(() => entry.value?.kind === 'movie' || entry.value?.kind === 'tv')
const isCinemaCover = computed(() =>
  isCinema.value || entry.value?.collectionScope === 'cinema',
)
const isEpisodeEntry = computed(() =>
  Boolean(entry.value && (entry.value.kind === 'tv' || isSameFolderEpisodeGroup(entry.value.files))),
)

function openFileMenu(event: MouseEvent, file: LibraryFileItem) {
  fileListSectionRef.value?.openFileMenu(event, file)
}

const manualAvBinding = computed(() => store.getManualAvBinding(mediaKey.value))
const entryPlaylists = computed(() =>
  entry.value ? store.getEntryPlaylists(entry.value.mediaKey) : [],
)
function openPlaylistInLibrary(playlistId: string) {
  void router.push({ name: 'library', query: { view: `playlist:${playlistId}` } })
}
const parsedCollectionKey = computed(() =>
  isCollection.value ? parseCollectionMediaKey(mediaKey.value) : null,
)
const isManualCollection = computed(() => parsedCollectionKey.value?.kind === 'manual')
const manualCollection = computed(() =>
  parsedCollectionKey.value?.kind === 'manual'
    ? store.manualCollections.find(item => item.id === parsedCollectionKey.value?.id)
    : undefined,
)
const collectionCid = computed(() =>
  parsedCollectionKey.value?.kind === 'folder' ? parsedCollectionKey.value.id : '',
)

const collectionSortBy = shallowRef<'name' | 'mtime' | 'size' | 'duration'>('name')
const displayedFiles = computed(() => {
  const files = entry.value?.files ?? []
  if (!isCollection.value) {
    if (isEpisodeEntry.value && files.length > 1)
      return sortAndGroupEpisodeFiles(files).orderedFiles
    return files
  }
  return [...files].sort((a, b) => {
    if (collectionSortBy.value === 'mtime')
      return b.mtime - a.mtime || b.size - a.size
    if (collectionSortBy.value === 'size')
      return b.size - a.size || b.mtime - a.mtime
    if (collectionSortBy.value === 'duration')
      return b.duration - a.duration || b.mtime - a.mtime
    return a.name.localeCompare(b.name, 'zh-CN', { numeric: true })
  })
})

watch(
  () => entry.value?.files,
  (files) => {
    if (files?.length)
      folderPaths.prefetch(files.map(file => file.cid))
  },
  { immediate: true },
)

const activeFileIndex = shallowRef(0)
const activeFile = computed(() => displayedFiles.value[activeFileIndex.value] ?? displayedFiles.value[0])

const activeVideoMeta = computed(() => {
  const fid = activeFile.value?.fid
  return fid ? store.videoMetaMap[fid] ?? null : null
})

const compressionBadgeText = computed(() => {
  const meta = activeVideoMeta.value
  if (!meta || (!meta.enc && !meta.codec && meta.br === undefined))
    return ''
  const parts: string[] = []
  if (meta.enc)
    parts.push(`已压制 ${meta.enc}`)
  if (meta.codec)
    parts.push(meta.codec.toUpperCase())
  if (meta.res)
    parts.push(meta.res)
  if (meta.br !== undefined)
    parts.push(`${meta.br}M`)
  if (meta.vmaf !== undefined)
    parts.push(`VMAF ${meta.vmaf}`)
  return parts.join(' · ')
})

async function saveVideoMetaPatch(patch: Parameters<typeof store.updateVideoMeta>[1], successText: string) {
  const fid = activeFile.value?.fid
  if (!fid)
    return
  const res = await store.updateVideoMeta(fid, patch)
  if (res.truncated)
    toast.warning('115 文件备注已达长度上限，本次仅保存在本地')
  else if (!res.ok)
    toast.warning('已保存到本地，写入 115 备注失败')
  else
    toast.success(successText)
}

function setPersonalRating(n: number) {
  const current = activeVideoMeta.value?.rate
  const next = current === n ? undefined : n
  void saveVideoMetaPatch({ rate: next }, next ? `已评分 ${next} 星` : '已清除评分')
}

function toggleKeepProtect() {
  const next = !activeVideoMeta.value?.keep
  void saveVideoMetaPatch({ keep: next ? true : undefined }, next ? '已开启去重铁保' : '已取消去重铁保')
}

const mediaNote = computed(() => store.getMediaNote(mediaKey.value))
const editingMediaNote = shallowRef(false)
const mediaNoteDraft = shallowRef('')
const mediaNoteSyncToDrive = shallowRef(true)
const savingMediaNote = shallowRef(false)
let lastSyncedNoteKey = ''

watch(
  [mediaKey, () => activeFile.value?.fid],
  ([key, fid]) => {
    editingMediaNote.value = false
    if (!key || !fid)
      return
    const token = `${key}:${fid}`
    if (token === lastSyncedNoteKey)
      return
    lastSyncedNoteKey = token
    void store.syncMediaNoteFromDrive(key, fid)
  },
  { immediate: true },
)

function startEditMediaNote() {
  mediaNoteDraft.value = mediaNote.value
  editingMediaNote.value = true
}

function cancelEditMediaNote() {
  editingMediaNote.value = false
}

function handleMediaNoteFocusOut(event: FocusEvent) {
  const currentTarget = event.currentTarget as HTMLElement | null
  const related = event.relatedTarget as Node | null
  if (currentTarget && related && currentTarget.contains(related))
    return
  void saveMediaNote()
}

async function saveMediaNote() {
  if (!editingMediaNote.value || !mediaKey.value || savingMediaNote.value)
    return
  savingMediaNote.value = true
  try {
    const fileIds = mediaNoteSyncToDrive.value
      ? (entry.value?.files.map(file => file.fid) ?? [])
      : []
    const res = await store.setMediaNote(mediaKey.value, mediaNoteDraft.value, {
      syncToDriveFileIds: fileIds,
      background: true,
      onSynced: (syncRes) => {
        if (syncRes.truncated)
          toast.warning('本地备注已保存，但超出 115 文件备注长度上限未能同步远端')
        else if (syncRes.failedCount > 0)
          toast.warning('本地备注已保存，部分文件同步 115 备注失败')
        else if (syncRes.syncedCount > 0)
          toast.success('已同步片名备注至 115 文件备注')
      },
    })
    editingMediaNote.value = false
    if (res.queued)
      toast.info('已保存片名备注，正在后台同步至 115 备注')
    else
      toast.success(mediaNoteDraft.value.trim() ? '已保存片名备注' : '已清除片名备注')
  }
  finally {
    savingMediaNote.value = false
  }
}

function selectActiveFile(file: LibraryFileItem) {
  const idx = displayedFiles.value.findIndex(item => item.fid === file.fid)
  activeFileIndex.value = idx >= 0 ? idx : 0
}

const editingCollection = shallowRef(false)
const collectionForm = reactive({
  title: '',
  overview: '',
  genresText: '',
  actorsText: '',
})

function toggleEditCollection() {
  editingCollection.value = !editingCollection.value
  if (!editingCollection.value || !isCollection.value)
    return
  if (isManualCollection.value && manualCollection.value) {
    collectionForm.title = manualCollection.value.title
    collectionForm.overview = manualCollection.value.overview ?? ''
    collectionForm.genresText = (manualCollection.value.genres ?? []).join(', ')
    collectionForm.actorsText = (manualCollection.value.actors ?? []).join(', ')
    return
  }
  const custom = store.customCollections[collectionCid.value]
  collectionForm.title = custom?.title ?? ''
  collectionForm.overview = custom?.overview ?? ''
  collectionForm.genresText = (custom?.genres ?? []).join(', ')
  collectionForm.actorsText = (custom?.actors ?? []).join(', ')
}

function saveCollectionEdit() {
  if (isManualCollection.value && parsedCollectionKey.value) {
    store.updateManualCollectionMeta(parsedCollectionKey.value.id, {
      title: collectionForm.title,
      overview: collectionForm.overview,
      genres: normalizeCollectionTags(collectionForm.genresText),
      actors: normalizeCollectionTags(collectionForm.actorsText),
    })
    editingCollection.value = false
    toast.success('已保存合集信息')
    return
  }
  if (!collectionCid.value)
    return
  store.saveCollectionMeta(collectionCid.value, {
    title: collectionForm.title,
    overview: collectionForm.overview,
    genres: normalizeCollectionTags(collectionForm.genresText),
    actors: normalizeCollectionTags(collectionForm.actorsText),
  })
  editingCollection.value = false
  toast.success('已保存合集信息')
}

async function handleDissolveManualCollection() {
  if (!isManualCollection.value || !parsedCollectionKey.value)
    return
  const confirmed = await dialog.confirm({
    title: '解散合集',
    content: '确定解散该手动合集吗？解散后各影片会恢复为独立卡片，原有刮削元数据与打点不受影响。',
    confirmText: '确认解散',
    cancelText: '取消',
  })
  if (!confirmed)
    return
  store.dissolveManualCollection(parsedCollectionKey.value.id)
  toast.success('已解散合集')
  void router.push({ name: 'library' })
}

async function handleRemoveFromManualCollection(file: LibraryFileItem) {
  if (!isManualCollection.value || !parsedCollectionKey.value)
    return
  const stillExists = store.removeFilesFromManualCollection(parsedCollectionKey.value.id, [file.fid])
  if (!stillExists) {
    toast.info('已移出最后一个视频，合集已自动解散')
    void router.push({ name: 'library' })
    return
  }
  if (activeFileIndex.value >= (entry.value?.files.length ?? 0))
    activeFileIndex.value = 0
  toast.success(`已将「${file.name}」移出此合集`)
}

async function handleUngroupCollection() {
  if (!collectionCid.value)
    return
  const confirmed = await dialog.confirm({
    title: '拆分为独立视频',
    content: '确定将该目录合集拆分为独立视频卡片吗？拆分后可在任意视频详情页随时恢复合集。',
    confirmText: '确认拆分',
    cancelText: '取消',
  })
  if (!confirmed)
    return
  const firstFid = displayedFiles.value[0]?.fid
  store.setCollectionUngrouped(collectionCid.value, true)
  toast.success('已拆分为独立视频')
  if (firstFid && store.getEntry(`file:${firstFid}`)) {
    void router.replace({ name: 'library-detail', params: { mediaKey: `file:${firstFid}` } })
    return
  }
  void router.push({ name: 'library' })
}

const canRestoreCollection = computed(() => {
  if (isCollection.value)
    return false
  const cid = activeFile.value?.cid
  return Boolean(cid && store.isCollectionUngrouped(cid))
})

function handleRestoreCollection() {
  const cid = activeFile.value?.cid
  if (!cid)
    return
  store.setCollectionUngrouped(cid, false)
  const nextKey = `collection:${cid}`
  if (store.getEntry(nextKey)) {
    toast.success('已恢复为目录合集')
    void router.replace({ name: 'library-detail', params: { mediaKey: nextKey } })
    return
  }
  toast.info('已取消该目录的拆分标记')
}

const customCoverUrl = shallowRef('')
const thumbUrl = shallowRef('')
const showManualAv = shallowRef(false)
const manualAvInput = shallowRef('')
const scrapeHint = shallowRef('')

let thumbController: AbortController | null = null
let thumbResource: PosterThumbResource | null = null
let customCoverResource: PosterThumbResource | null = null
let customCoverRequestId = 0

const displayTitle = computed(() =>
  entry.value?.meta?.title
  || (entry.value ? store.libraryIndex.workTitleByMediaKey.get(entry.value.mediaKey) : undefined)
  || entry.value?.externalId
  || activeFile.value?.name
  || '影片详情',
)

const isScraping = computed(() => store.scrapingKeys.has(mediaKey.value))

const durationDisplay = computed(() => {
  if (entry.value?.maxDuration && entry.value.maxDuration > 0)
    return formatTime(entry.value.maxDuration)
  if (entry.value?.meta?.duration)
    return format.duration(entry.value.meta.duration)
  return ''
})

const countriesDisplay = computed(() => {
  if (entry.value?.kind !== 'movie' && entry.value?.kind !== 'tv')
    return ''
  const list = entry.value?.meta?.countries?.filter(Boolean)
  return list?.length ? list.join(' / ') : ''
})

useTitle(computed(() => `${displayTitle.value} · 影视库`))

const coverCandidates = computed(() => getCoverCandidates(entry.value?.meta))

const heroImageSrc = computed(() => customCoverUrl.value || thumbUrl.value || entry.value?.meta?.coverUrl || '')

interface HeroSettingsMenuItem {
  id: string
  label: string
  icon: IconValue
  disabled?: boolean
  onSelect: () => void
}

const settingsMenuOpen = shallowRef(false)
let settingsMenuCloseTimer: ReturnType<typeof setTimeout> | null = null
let settingsMenuOpenedAt = 0

function clearSettingsMenuCloseTimer() {
  if (settingsMenuCloseTimer !== null) {
    clearTimeout(settingsMenuCloseTimer)
    settingsMenuCloseTimer = null
  }
}

function openSettingsMenu() {
  clearSettingsMenuCloseTimer()
  if (!settingsMenuOpen.value)
    settingsMenuOpenedAt = Date.now()
  settingsMenuOpen.value = true
}

function scheduleCloseSettingsMenu() {
  clearSettingsMenuCloseTimer()
  settingsMenuCloseTimer = setTimeout(() => {
    settingsMenuOpen.value = false
    settingsMenuCloseTimer = null
  }, 120)
}

function toggleSettingsMenu() {
  clearSettingsMenuCloseTimer()
  if (!settingsMenuOpen.value) {
    openSettingsMenu()
    return
  }
  if (Date.now() - settingsMenuOpenedAt > 300)
    settingsMenuOpen.value = false
}

function handleSettingsMenuFocusIn(event: FocusEvent) {
  const target = event.target as HTMLElement | null
  if (target?.matches?.(':focus-visible'))
    openSettingsMenu()
}

function handleSettingsMenuFocusOut(event: FocusEvent) {
  const container = event.currentTarget as HTMLElement | null
  const nextTarget = event.relatedTarget as Node | null
  if (!container || !nextTarget || !container.contains(nextTarget)) {
    clearSettingsMenuCloseTimer()
    settingsMenuOpen.value = false
  }
}

function selectSettingsMenuItem(item: HeroSettingsMenuItem) {
  if (item.disabled)
    return
  clearSettingsMenuCloseTimer()
  settingsMenuOpen.value = false
  item.onSelect()
}

const heroSettingsMenuGroups = computed<HeroSettingsMenuItem[][]>(() => {
  const primaryGroup: HeroSettingsMenuItem[] = isCollection.value
    ? [
        {
          id: 'edit-collection',
          label: editingCollection.value ? '收起编辑' : '编辑合集',
          icon: I.RENAME,
          onSelect: toggleEditCollection,
        },
        ...(isManualCollection.value
          ? [{
              id: 'dissolve-manual-collection',
              label: '解散合集',
              icon: I.FOLDER_OPEN,
              onSelect: () => {
                void handleDissolveManualCollection()
              },
            }]
          : collectionCid.value
            ? [{
                id: 'ungroup-collection',
                label: '拆分为独立视频',
                icon: I.FOLDER_OPEN,
                onSelect: () => {
                  void handleUngroupCollection()
                },
              }]
            : []),
      ]
    : [
        {
          id: 'rescrape',
          label: isScraping.value ? '刮削中...' : '重新刮削',
          icon: I.RESTART,
          disabled: isScraping.value,
          onSelect: () => {
            void handleRescrape()
          },
        },
        {
          id: 'manual-av',
          label: isCinema.value ? '指定片名' : '指定番号',
          icon: I.RENAME,
          onSelect: toggleManualAv,
        },
        ...(canRestoreCollection.value
          ? [{
              id: 'restore-collection',
              label: '恢复为目录合集',
              icon: I.FOLDER_OPEN,
              onSelect: () => {
                void handleRestoreCollection()
              },
            }]
          : []),
      ]

  const secondaryGroup: HeroSettingsMenuItem[] = [
    {
      id: 'add-to-playlist',
      label: entryPlaylists.value.length > 0 ? `加入 / 管理片单 (${entryPlaylists.value.length})` : '加入片单',
      icon: I.PLAYLIST,
      onSelect: () => {
        if (entry.value)
          store.openAddToPlaylistDialog([entry.value])
      },
    },
    {
      id: 'change-cover',
      label: '更换封面',
      icon: I.UPLOAD,
      onSelect: () => store.openCoverPicker(mediaKey.value),
    },
    ...(entry.value?.meta?.detailUrl
      ? [{
          id: 'open-detail-url',
          label: '原站详情',
          icon: I.ADD_LINK,
          onSelect: () => window.open(entry.value!.meta!.detailUrl!, '_blank', 'noopener,noreferrer'),
        }]
      : []),
  ]

  return [primaryGroup, secondaryGroup]
})

function cleanupCustomCover() {
  customCoverResource?.dispose()
  customCoverResource = null
  customCoverUrl.value = ''
}

async function refreshCustomCover() {
  customCoverRequestId += 1
  const currentId = customCoverRequestId
  cleanupCustomCover()

  const key = entry.value?.mediaKey || mediaKey.value
  if (!key || !store.customCoverKeys.has(key))
    return

  const resource = await loadCustomFullCoverUrl(key).catch(() => null)
  if (currentId !== customCoverRequestId) {
    resource?.dispose()
    return
  }
  if (resource) {
    customCoverResource = resource
    customCoverUrl.value = resource.url
  }
}

function cleanupThumb() {
  thumbController?.abort()
  thumbController = null
  thumbResource?.dispose()
  thumbResource = null
  thumbUrl.value = ''
}

async function refreshThumb() {
  cleanupThumb()
  if (!entry.value)
    return

  const controller = new AbortController()
  thumbController = controller
  try {
    const resource = await loadCachedPosterThumbUrl(
      entry.value.mediaKey,
      coverCandidates.value,
      controller.signal,
      { hasCustomCover: store.customCoverKeys.has(entry.value.mediaKey) },
    )
    if (controller.signal.aborted) {
      resource?.dispose()
      return
    }
    if (resource) {
      thumbResource = resource
      thumbUrl.value = resource.url
    }
  }
  catch {
    // 取消或缩略图加载失败时交由高清封面或占位视图处理
  }
}

watch(
  mediaKey,
  () => {
    activeFileIndex.value = 0
    showManualAv.value = false
    scrapeHint.value = ''
  },
)

watch(
  [
    () => entry.value?.mediaKey,
    () => entry.value?.meta?.coverUrl,
    () => entry.value?.meta?.updatedAt,
    () => store.customCoverVersions[mediaKey.value],
  ],
  () => {
    void refreshCustomCover()
    void refreshThumb()
  },
  { immediate: true },
)

watch(
  () => entry.value?.mediaKey,
  () => {
    if (entry.value && isCinema.value && needsCinemaMetaEnrichment(entry.value.meta))
      void store.enrichCinemaMeta(entry.value.mediaKey)
  },
  { immediate: true },
)

onMounted(async () => {
  await store.init()
  if (!entry.value)
    return
  if (
    entry.value.meta === null
    && (entry.value.kind === 'jav' || entry.value.kind === 'movie' || entry.value.kind === 'tv')
  ) {
    store.enqueueScrape(entry.value.mediaKey)
    return
  }
  if (isCinema.value && needsCinemaMetaEnrichment(entry.value.meta))
    void store.enrichCinemaMeta(entry.value.mediaKey)
})

onUnmounted(() => {
  clearSettingsMenuCloseTimer()
  customCoverRequestId += 1
  cleanupCustomCover()
  cleanupThumb()
})

function getManualInputFallbackName(): string {
  return activeFile.value?.name || entry.value?.files[0]?.name || ''
}

function toggleManualAv() {
  showManualAv.value = !showManualAv.value
  scrapeHint.value = ''
  if (showManualAv.value) {
    manualAvInput.value = isCinema.value
      ? (entry.value?.meta?.title || getManualInputFallbackName())
      : (getManualInputFallbackName() || manualAvBinding.value || entry.value?.externalId || '')
  }
}

async function handleRenameActiveFile() {
  const file = activeFile.value
  if (!file)
    return

  await fileActions.renameFile(file, {
    onRenamed: (renamedFile) => {
      const updatedEntry = store.entries.find(item => item.files.some(f => f.fid === renamedFile.fid))
      if (!updatedEntry)
        return
      if (updatedEntry.mediaKey !== mediaKey.value) {
        void router.replace({
          name: 'library-detail',
          params: { mediaKey: updatedEntry.mediaKey },
        })
      }
      if (!updatedEntry.meta)
        void store.rescrape(updatedEntry.mediaKey)
    },
  })
}

async function handleRescrape() {
  scrapeHint.value = ''
  if (!isCinema.value && !entry.value?.externalId) {
    showManualAv.value = true
    manualAvInput.value = getManualInputFallbackName() || manualAvBinding.value || ''
    scrapeHint.value = '未能自动识别番号，请手动输入番号进行匹配'
    return
  }
  const result = await store.rescrape(mediaKey.value)
  if (!result) {
    scrapeHint.value = '未获取到新的刮削结果'
    if (!showManualAv.value)
      toast.warning(scrapeHint.value)
    return
  }
  toast.success('已重新拉取最新资料')
}

async function handleManualScrape() {
  const target = manualAvInput.value.trim()
  if (!target)
    return
  scrapeHint.value = ''
  const result = await store.rescrape(mediaKey.value, target)
  if (!result) {
    scrapeHint.value = isCinema.value
      ? `未找到片名「${target}」的院线资料`
      : `未找到番号「${target}」的资料`
    return
  }
  showManualAv.value = false
  toast.success(
    isCinema.value
      ? '已更新院线匹配资料'
      : `已绑定并匹配番号 ${result.externalId}`,
  )
}

async function handleResetManualMatch() {
  scrapeHint.value = ''
  manualAvInput.value = ''
  showManualAv.value = false
  await store.resetManualMatch(mediaKey.value)
  if (entry.value?.kind === 'jav' && entry.value.meta === null)
    store.enqueueScrape(entry.value.mediaKey)
  toast.success('已恢复自动识别')
}

function goBackToLibrary() {
  if (isCinemaCover.value) {
    void router.push({ name: 'library', query: { view: 'cinema' } })
    return
  }
  void router.push({ name: 'library' })
}

function openActorInLibrary(name: string, event?: MouseEvent) {
  if (event && (event.ctrlKey || event.metaKey)) {
    appendActorToKeyword(name)
    return
  }
  if (isCinemaCover.value) {
    store.setView('cinema')
    store.filter.actor = name
    store.scrollTop = 0
    void router.push({ name: 'library', query: { view: 'cinema' } })
    return
  }
  const keepActorsOrigin = store.breadcrumbOrigin === 'actors'
  store.resetFilters()
  if (keepActorsOrigin)
    store.setBreadcrumbOrigin('actors')
  store.selectActor(name)
  store.scrollTop = 0
  void router.push({ name: 'library' })
}

function openGenreInLibrary(name: string) {
  if (isCinemaCover.value) {
    store.setView('cinema')
    store.filter.genre = name
    store.scrollTop = 0
    void router.push({ name: 'library', query: { view: 'cinema' } })
    return
  }
  store.resetFilters()
  store.selectGenre(name)
  store.scrollTop = 0
  void router.push({ name: 'library' })
}

const publisherLabel = computed(() => entry.value?.meta?.publisher || entry.value?.meta?.studio || '')
const uncensoredBadge = computed(() => getUncensoredBadgeMeta(entry.value?.uncensoredKind))
const displayTags = computed(() =>
  dedupeEntryDisplayTags({
    uncensoredKind: entry.value?.uncensoredKind,
    driveLabels: entry.value?.driveLabels ?? [],
    genres: entry.value?.meta?.genres ?? [],
  }),
)

function openDirectorInLibrary(name: string) {
  if (isCinemaCover.value) {
    store.setView('cinema')
    store.filter.director = name
    store.scrollTop = 0
    void router.push({ name: 'library', query: { view: 'cinema' } })
    return
  }
  store.resetFilters()
  store.filter.director = name
  store.scrollTop = 0
  void router.push({ name: 'library' })
}

function openPublisherInLibrary(name: string) {
  if (isCinemaCover.value) {
    store.setView('cinema')
    store.filter.publisher = name
    store.scrollTop = 0
    void router.push({ name: 'library', query: { view: 'cinema' } })
    return
  }
  store.resetFilters()
  store.filter.publisher = name
  store.scrollTop = 0
  void router.push({ name: 'library' })
}

function openUncensoredInLibrary(kind?: UncensoredKind) {
  if (!kind)
    return
  store.resetFilters()
  store.filter.uncensoredKind = kind
  store.scrollTop = 0
  void router.push({ name: 'library' })
}

function openDriveLabelInLibrary(labelId: string) {
  store.resetFilters()
  store.selectDriveLabel(labelId)
  store.setTagRailOpen(true)
  store.scrollTop = 0
  void router.push({ name: 'library', query: { tags: '1' } })
}

function playAt(pickCode: string, seconds = 0, options?: { markersOnly?: boolean }) {
  const t = Math.max(0, Math.floor(seconds))
  store.openPlayerOverlay(pickCode, t > 0 ? t : undefined, { markersOnly: options?.markersOnly })
}
</script>
