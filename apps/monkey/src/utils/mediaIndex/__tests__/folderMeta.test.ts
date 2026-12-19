import { describe, expect, it } from 'vitest'
import {
  decodeFolderRuleFromDesc,
  encodeFolderRuleIntoDesc,
  extractUserNoteFromFolderDesc,
  MAX_FOLDER_DESC_LENGTH,
  resolveEffectiveFolderRule,
  resolveInheritedFolderLabels,
} from '../folderMeta'

describe('folderMeta codec & inheritance', () => {
  it('encodes and decodes folder rules while preserving user handwritten notes', () => {
    const existing = '这是我手写的导演合集备注\n第二行说明'
    const encoded = encodeFolderRuleIntoDesc(existing, {
      mode: 'collection',
      notJunk: true,
      actor: '城先梨乃',
      title: '个人精选集',
      overview: '第一行简介\n第二行简介',
      updatedAt: 1700000000,
    })

    expect(encoded).toContain('这是我手写的导演合集备注\n第二行说明')
    expect(encoded).toContain('[115M:FOLDER:v1]')
    expect(encoded.length).toBeLessThanOrEqual(MAX_FOLDER_DESC_LENGTH)
    expect(extractUserNoteFromFolderDesc(encoded)).toBe(existing)

    const decoded = decodeFolderRuleFromDesc(encoded)
    expect(decoded).toEqual({
      mode: 'collection',
      notJunk: true,
      actor: '城先梨乃',
      title: '个人精选集',
      overview: '第一行简介\n第二行简介',
      updatedAt: 1700000000,
    })

    expect(encodeFolderRuleIntoDesc(encoded, null)).toBe(existing)
  })

  it('inherits labels along ancestor chain without duplicates', () => {
    const folderLabels = {
      rootFav: [{ id: 'l1', name: '4K' }, { id: 'l2', name: '流出' }],
      subDir: [{ id: 'l2', name: '流出' }, { id: 'l3', name: '中字' }],
    }
    const lookup = () => ({ ancestorCids: ['0', 'rootFav', 'subDir'] })

    expect(resolveInheritedFolderLabels('subDir', folderLabels, lookup)).toEqual([
      { id: 'l1', name: '4K' },
      { id: 'l2', name: '流出' },
      { id: 'l3', name: '中字' },
    ])
  })

  it('resolves effective folder rules with child override, ignore, notJunk, and collection anchor', () => {
    const rules = {
      parentDir: { mode: 'cinema' as const, notJunk: true, actor: '演员A' },
      childDir: { mode: 'collection' as const, title: '子目录合集' },
      ignoredDir: { mode: 'ignore' as const },
    }
    const lookup = (cid: string) => {
      if (cid === 'childDir')
        return { ancestorCids: ['0', 'parentDir', 'childDir'] }
      if (cid === 'ignoredDir')
        return { ancestorCids: ['0', 'parentDir', 'ignoredDir'] }
      return undefined
    }

    const effective = resolveEffectiveFolderRule('childDir', rules, lookup)
    expect(effective.ignored).toBe(false)
    expect(effective.notJunk).toBe(true)
    expect(effective.collectionAnchorCid).toBe('childDir')
    expect(effective.rule).toMatchObject({
      mode: 'collection',
      notJunk: true,
      actor: '演员A',
      title: '子目录合集',
    })

    const ignored = resolveEffectiveFolderRule('ignoredDir', rules, lookup)
    expect(ignored.ignored).toBe(true)
  })
})
