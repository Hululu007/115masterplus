import { useStorage } from '@vueuse/core'
import { computed } from 'vue'

export const LIBRARY_SEARCH_HISTORY_STORAGE_KEY = '115Master_library_search_history'
export const LIBRARY_SEARCH_HISTORY_LIMIT = 12
export const LIBRARY_SEARCH_HISTORY_VISIBLE_LIMIT = 8

const CJK_CHAR_RE = /[\u3040-\u30FF\u3400-\u9FFF]/

/** 标准化搜索历史词条：去除首尾空白并折叠连续空白 */
export function normalizeSearchHistoryTerm(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ')
}

/** 防抖自动记录门槛：避免单个 ASCII 字母输入中途被误记 */
export function shouldAutoRecordSearchTerm(raw: string): boolean {
  const normalized = normalizeSearchHistoryTerm(raw)
  if (!normalized)
    return false
  return normalized.length >= 2 || CJK_CHAR_RE.test(normalized)
}

/** 添加搜索历史词条：大小写不敏感去重并置顶，截断至上限 */
export function addSearchHistoryItem(
  list: readonly string[],
  rawTerm: string,
  limit = LIBRARY_SEARCH_HISTORY_LIMIT,
): string[] {
  const normalized = normalizeSearchHistoryTerm(rawTerm)
  if (!normalized)
    return [...list]
  const lower = normalized.toLowerCase()
  const filtered = list.filter(item => normalizeSearchHistoryTerm(item).toLowerCase() !== lower)
  return [normalized, ...filtered].slice(0, Math.max(1, limit))
}

/** 移除指定搜索历史词条（大小写不敏感） */
export function removeSearchHistoryItem(list: readonly string[], target: string): string[] {
  const lower = normalizeSearchHistoryTerm(target).toLowerCase()
  if (!lower)
    return [...list]
  return list.filter(item => normalizeSearchHistoryTerm(item).toLowerCase() !== lower)
}

/** 根据当前输入过滤历史搜索候选词 */
export function filterSearchHistory(
  list: readonly string[],
  query: string,
  limit = LIBRARY_SEARCH_HISTORY_VISIBLE_LIMIT,
): string[] {
  const normalizedQuery = normalizeSearchHistoryTerm(query)
  if (!normalizedQuery)
    return list.slice(0, limit)

  const queryLower = normalizedQuery.toLowerCase()
  return list
    .filter((item) => {
      const itemLower = normalizeSearchHistoryTerm(item).toLowerCase()
      return itemLower.includes(queryLower) && itemLower !== queryLower
    })
    .slice(0, limit)
}

const storedHistoryRef = useStorage<string[]>(LIBRARY_SEARCH_HISTORY_STORAGE_KEY, [])

/** 影视库搜索历史单例 composable */
export function useLibrarySearchHistory() {
  const history = computed(() =>
    Array.isArray(storedHistoryRef.value)
      ? storedHistoryRef.value.filter((item): item is string => typeof item === 'string' && normalizeSearchHistoryTerm(item).length > 0)
      : [],
  )

  function add(term: string) {
    const normalized = normalizeSearchHistoryTerm(term)
    if (!normalized)
      return
    storedHistoryRef.value = addSearchHistoryItem(history.value, normalized)
  }

  function remove(term: string) {
    storedHistoryRef.value = removeSearchHistoryItem(history.value, term)
  }

  function clear() {
    storedHistoryRef.value = []
  }

  return {
    history,
    add,
    remove,
    clear,
  }
}
