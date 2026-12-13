import { useRouter } from 'vue-router'
import { useMediaLibraryStore } from '@/store/mediaLibrary'
import { joinKeywordTokens, splitKeywordTokens } from '@/utils/actorCollab'

/** 多演员合作搜索：把演员写入搜索关键词（空格分隔、含空格的名字自动加引号） */
export function useCoStarSearch() {
  const store = useMediaLibraryStore()
  const router = useRouter()

  /** 切回影视库墙，保证合作结果可见 */
  function ensureWallRoute() {
    if (router.currentRoute.value.name !== 'library') {
      store.scrollTop = 0
      void router.push({ name: 'library' })
    }
  }

  /** 以这些演员作为合作条件重新搜索（会清掉单演员筛选） */
  function searchTogether(names: readonly string[]) {
    const unique = Array.from(new Set(names.map(name => name.trim()).filter(Boolean)))
    if (unique.length === 0)
      return
    store.filter.actor = undefined
    store.filter.keyword = joinKeywordTokens(unique)
    ensureWallRoute()
  }

  /** 把一位演员追加到当前搜索条件；已有单演员筛选时先并入关键词 */
  function appendActorToKeyword(name: string) {
    const tokens = splitKeywordTokens(store.filter.keyword)
    if (store.filter.actor && !tokens.includes(store.filter.actor))
      tokens.unshift(store.filter.actor)
    if (!tokens.some(token => token.toLowerCase() === name.trim().toLowerCase()))
      tokens.push(name.trim())
    searchTogether(tokens)
  }

  return { searchTogether, appendActorToKeyword }
}
