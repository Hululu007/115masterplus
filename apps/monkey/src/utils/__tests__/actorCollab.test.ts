import { describe, expect, it } from 'vitest'
import { canAssignDistinctActors, formatKeywordToken, joinKeywordTokens, splitKeywordTokens } from '../actorCollab'

describe('actorCollab', () => {
  it('按空格分词并支持引号保留含空格的名字', () => {
    expect(splitKeywordTokens('三上 波多')).toEqual(['三上', '波多'])
    expect(splitKeywordTokens('"Angela White" 三上')).toEqual(['Angela White', '三上'])
    expect(splitKeywordTokens('  ')).toEqual([])
  })

  it('含空白的名字写回时加引号，可往返', () => {
    expect(formatKeywordToken('Angela White')).toBe('"Angela White"')
    expect(splitKeywordTokens(joinKeywordTokens(['Angela White', '三上']))).toEqual(['Angela White', '三上'])
  })

  it('互不相同演员分配', () => {
    expect(canAssignDistinctActors([[0], [1]])).toBe(true)
    expect(canAssignDistinctActors([[0], [0]])).toBe(false)
    expect(canAssignDistinctActors([[0, 1], [0]])).toBe(true)
  })
})
