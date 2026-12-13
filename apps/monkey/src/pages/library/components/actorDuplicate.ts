import type { MarkerDoc } from '@/utils/markers/types'
import type { DuplicateGroup, IndexedVideo, LibraryEntry, ManualMultiPartMap } from '@/utils/mediaIndex'
import { analyzeDuplicateGroups } from '@/utils/mediaIndex'

/**
 * 仅在指定演员名下的作品条目范围内分析可去重文件组
 */
export function analyzeActorDuplicateGroups(
  actorEntries: LibraryEntry[],
  allVideos: IndexedVideo[],
  markerDocs?: Record<string, MarkerDoc>,
  manualMultiPartMap?: ManualMultiPartMap,
  manualNotMultiPartKeys?: string[],
): DuplicateGroup[] {
  if (actorEntries.length === 0)
    return []

  const actorFidSet = new Set<string>()
  for (const entry of actorEntries) {
    for (const file of entry.files)
      actorFidSet.add(file.fid)
  }
  if (actorFidSet.size < 2)
    return []

  const scopedVideos = allVideos.filter(video => actorFidSet.has(video.fid))
  if (scopedVideos.length < 2)
    return []

  return analyzeDuplicateGroups(scopedVideos, actorEntries, markerDocs, {
    manualMultiPartMap,
    manualNotMultiPartKeys,
  })
}
