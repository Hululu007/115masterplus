import type { useDataFileInfo } from './useDataFileInfo'
import { Api } from '@115master/drive115'

import { shallowRef, watch } from 'vue'
import { drive115 } from '@/utils/drive115Instance'

export interface UseMarkOptions {
  resolveFid?: () => string
  resolveInitialStarred?: () => boolean | undefined
}

export interface ToggleMarkResult {
  ok: boolean
  starred: boolean
  fid: string
  error?: string
}

/** 解析 115 接口返回的星标标记，兼容字符串 / 数字 / 布尔值 */
export function parseMarkFlag(raw: unknown): boolean | null {
  if (raw === undefined || raw === null || raw === '')
    return null
  if (raw === true || raw === 1)
    return true
  const text = String(raw).trim()
  if (!text)
    return null
  return text === Api.FileApi.Req.MarkStatus.Mark
}

/** 收藏 */
export function useMark(
  DataFileInfo: ReturnType<typeof useDataFileInfo>,
  options?: UseMarkOptions,
) {
  const isMark = shallowRef<boolean | null>(null)

  const resolveTargetFid = (): string => {
    const direct = DataFileInfo.state.file_id ? String(DataFileInfo.state.file_id).trim() : ''
    if (direct)
      return direct
    return options?.resolveFid?.()?.trim() || ''
  }

  /** 切换收藏状态 */
  const toggleMark = async (): Promise<ToggleMarkResult> => {
    const targetFid = resolveTargetFid()
    const currentStarred = Boolean(isMark.value)
    if (!targetFid) {
      return {
        ok: false,
        starred: currentStarred,
        fid: '',
        error: '文件信息尚未就绪，无法收藏',
      }
    }

    const nextStarred = !currentStarred
    try {
      const res = await drive115.file.starFiles({
        file_id: [targetFid],
        star: nextStarred ? Api.FileApi.Req.MarkStatus.Mark : Api.FileApi.Req.MarkStatus.Unmark,
      })
      if (res.state) {
        isMark.value = nextStarred
        DataFileInfo.state.is_mark = nextStarred
          ? Api.FileApi.Req.MarkStatus.Mark
          : Api.FileApi.Req.MarkStatus.Unmark
        return {
          ok: true,
          starred: nextStarred,
          fid: targetFid,
        }
      }
      return {
        ok: false,
        starred: currentStarred,
        fid: targetFid,
        error: res.message || '115 星标同步失败',
      }
    }
    catch (error) {
      return {
        ok: false,
        starred: currentStarred,
        fid: targetFid,
        error: error instanceof Error ? error.message : '115 星标同步失败',
      }
    }
  }

  /** 同步文件收藏状态（优先以接口为准，缺失时回退影视库索引状态） */
  watch(
    [() => DataFileInfo.state.is_mark, () => options?.resolveInitialStarred?.()],
    ([remoteMark, storeStarred]) => {
      const parsed = parseMarkFlag(remoteMark)
      if (parsed !== null) {
        isMark.value = parsed
        return
      }
      isMark.value = typeof storeStarred === 'boolean' ? storeStarred : null
    },
    { immediate: true },
  )

  return {
    toggleMark,
    isMark,
  }
}
