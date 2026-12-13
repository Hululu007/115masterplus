import type { AutoTagId, LibraryEntry, LibraryView, UncensoredKind } from '@/utils/mediaIndex'
import { t } from '@/i18n'
import { getAutoTagLabel } from '@/utils/mediaIndex/autoTags'

/** 解析详情页面包屑末尾显示标题（院线影视/合集优先片名，避免显示 tmdb/douban 原始 ID） */
export function resolveDetailBreadcrumbLabel(
  entry?: Pick<LibraryEntry, 'kind' | 'externalId' | 'meta' | 'files'> | null,
): string {
  if (!entry)
    return t('nav.detail')
  if (entry.kind === 'movie' || entry.kind === 'tv' || entry.kind === 'collection')
    return entry.meta?.title || entry.files[0]?.name || t('nav.detail')
  return entry.externalId || entry.meta?.title || entry.files[0]?.name || t('nav.detail')
}

export type BreadcrumbScopeKey = 'view' | 'driveLabel' | 'autoTag' | 'actor' | 'genre' | 'director' | 'publisher' | 'uncensoredKind'

export type BreadcrumbTarget
  = | { kind: 'root' }
    | { kind: 'actors' }
    | { kind: 'wall' }
    | { kind: 'scope', keep: BreadcrumbScopeKey[] }

export interface LibraryBreadcrumbItem {
  key: string
  label: string
  title?: string
  count?: number
  current: boolean
  target?: BreadcrumbTarget
}

export interface LibraryBreadcrumbContext {
  routeName: string
  view: LibraryView
  breadcrumbOrigin?: 'default' | 'actors'
  sectionName?: string
  playlistName?: string
  actor?: string
  genre?: string
  director?: string
  publisher?: string
  uncensoredKind?: UncensoredKind
  driveLabelId?: string
  driveLabelName?: string
  autoTag?: AutoTagId
  detailLabel?: string
  count?: number
}

function getViewLabel(view: 'cinema' | 'starred' | 'marked' | 'history'): string {
  switch (view) {
    case 'cinema':
      return t('nav.cinema')
    case 'starred':
      return t('nav.starred')
    case 'marked':
      return t('nav.marked')
    case 'history':
      return t('nav.history')
  }
}

function getUncensoredLabel(kind: UncensoredKind): string {
  switch (kind) {
    case 'ltx':
      return t('breadcrumb.uncensored.ltx')
    case 'lada':
      return t('breadcrumb.uncensored.lada')
    case 'native':
      return t('breadcrumb.uncensored.native')
    case 'cracked':
      return t('breadcrumb.uncensored.cracked')
  }
}

/**
 * 构建影视库顶部面包屑导航链路：
 * - 番号影视（顶层首页）
 * - 模块或筛选层级（如 星标收藏 / 有打点 / 标签 / 演员 / 题材 / 导演）
 * - 作品详情
 */
export function buildLibraryBreadcrumbs(ctx: LibraryBreadcrumbContext): LibraryBreadcrumbItem[] {
  const root: LibraryBreadcrumbItem = {
    key: 'root',
    label: t('nav.allWorks'),
    current: false,
    target: { kind: 'root' },
  }

  if (ctx.routeName === 'library-actors') {
    return [
      {
        key: 'actors',
        label: t('nav.actors'),
        count: ctx.count,
        current: true,
      },
    ]
  }

  if (ctx.routeName === 'library-tags') {
    return [
      root,
      {
        key: 'tags',
        label: t('nav.tagsManage'),
        count: ctx.count,
        current: true,
      },
    ]
  }

  if (ctx.routeName === 'library-cleanup') {
    return [
      root,
      {
        key: 'cleanup',
        label: t('nav.cleanup'),
        count: ctx.count,
        current: true,
      },
    ]
  }

  const isCinemaRoot = ctx.view === 'cinema'
  const isActorsRoot = !isCinemaRoot && ctx.breadcrumbOrigin === 'actors' && Boolean(ctx.actor)
  const rootItem: LibraryBreadcrumbItem = isCinemaRoot
    ? {
        key: 'view:cinema',
        label: getViewLabel('cinema'),
        current: false,
        target: { kind: 'scope', keep: ['view'] },
      }
    : isActorsRoot
      ? {
          key: 'actors',
          label: t('nav.actors'),
          current: false,
          target: { kind: 'actors' },
        }
      : root

  const items: LibraryBreadcrumbItem[] = [rootItem]
  const kept: BreadcrumbScopeKey[] = isCinemaRoot ? ['view'] : []

  if (ctx.view !== 'all' && !isCinemaRoot) {
    kept.push('view')
    const viewLabel = ctx.view.startsWith('section:')
      ? (ctx.sectionName || '自建栏目')
      : ctx.view.startsWith('playlist:')
        ? (ctx.playlistName ? `片单：${ctx.playlistName}` : '自定义片单')
        : getViewLabel(ctx.view as 'cinema' | 'starred' | 'marked' | 'history')
    items.push({
      key: `view:${ctx.view}`,
      label: viewLabel,
      current: false,
      target: { kind: 'scope', keep: [...kept] },
    })
  }

  if (ctx.driveLabelId) {
    const label = ctx.driveLabelName || ctx.driveLabelId
    kept.push('driveLabel')
    items.push({
      key: `driveLabel:${ctx.driveLabelId}`,
      label,
      title: `标签：${label}`,
      current: false,
      target: { kind: 'scope', keep: [...kept] },
    })
  }

  if (ctx.autoTag) {
    const label = getAutoTagLabel(ctx.autoTag)
    kept.push('autoTag')
    items.push({
      key: `autoTag:${ctx.autoTag}`,
      label,
      title: `智能标签：${label}`,
      current: false,
      target: { kind: 'scope', keep: [...kept] },
    })
  }

  if (ctx.actor) {
    kept.push('actor')
    items.push({
      key: `actor:${ctx.actor}`,
      label: ctx.actor,
      title: `演员：${ctx.actor}`,
      current: false,
      target: { kind: 'scope', keep: [...kept] },
    })
  }

  if (ctx.genre) {
    kept.push('genre')
    items.push({
      key: `genre:${ctx.genre}`,
      label: ctx.genre,
      title: `题材：${ctx.genre}`,
      current: false,
      target: { kind: 'scope', keep: [...kept] },
    })
  }

  if (ctx.director) {
    kept.push('director')
    items.push({
      key: `director:${ctx.director}`,
      label: ctx.director,
      title: `导演：${ctx.director}`,
      current: false,
      target: { kind: 'scope', keep: [...kept] },
    })
  }

  if (ctx.publisher) {
    kept.push('publisher')
    items.push({
      key: `publisher:${ctx.publisher}`,
      label: ctx.publisher,
      title: `片商：${ctx.publisher}`,
      current: false,
      target: { kind: 'scope', keep: [...kept] },
    })
  }

  if (ctx.uncensoredKind) {
    kept.push('uncensoredKind')
    const label = getUncensoredLabel(ctx.uncensoredKind) ?? ctx.uncensoredKind
    items.push({
      key: `uncensoredKind:${ctx.uncensoredKind}`,
      label,
      title: `版本：${label}`,
      current: false,
      target: { kind: 'scope', keep: [...kept] },
    })
  }

  if (ctx.routeName === 'library-detail') {
    if (isCinemaRoot ? kept.length === 1 : kept.length === 0)
      rootItem.target = { kind: 'wall' }

    const detailLabel = ctx.detailLabel || t('nav.detail')
    items.push({
      key: 'detail',
      label: detailLabel,
      title: detailLabel,
      current: true,
    })
    return items
  }

  const last = items[items.length - 1]
  last.current = true
  last.count = ctx.count
  delete last.target
  return items
}
