/**
 * 多演员合作搜索的公共工具：关键词分词与「互不相同演员」分配判断。
 */

/** 把搜索关键词拆成词元；支持用英文双引号或「」包住含空格的名字（如 "Angela White"） */
export function splitKeywordTokens(raw: string): string[] {
  const tokens: string[] = []
  const re = /"([^"]+)"|「([^」]+)」|(\S+)/g
  for (const match of raw.matchAll(re)) {
    const token = (match[1] ?? match[2] ?? match[3] ?? '').trim()
    if (token)
      tokens.push(token)
  }
  return tokens
}

/** 把名字写回关键词时，含空白则加引号，保证再次分词不被拆开 */
export function formatKeywordToken(name: string): string {
  const trimmed = name.trim()
  return /\s/.test(trimmed) ? `"${trimmed}"` : trimmed
}

/** 把词元数组重新拼成关键词字符串 */
export function joinKeywordTokens(tokens: readonly string[]): string {
  return tokens.map(formatKeywordToken).join(' ')
}

/** 为每个 token 在其候选演员下标集合中选出互不相同的演员（回溯，token 数极小） */
export function canAssignDistinctActors(candidates: readonly (readonly number[])[], index = 0, used = new Set<number>()): boolean {
  if (index >= candidates.length)
    return true
  for (const actorIdx of candidates[index]) {
    if (used.has(actorIdx))
      continue
    used.add(actorIdx)
    if (canAssignDistinctActors(candidates, index + 1, used))
      return true
    used.delete(actorIdx)
  }
  return false
}
