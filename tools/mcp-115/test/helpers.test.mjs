import assert from 'node:assert/strict'
// eslint-disable-next-line test/no-import-node-test
import { describe, it } from 'node:test'
import {
  buildCreateFolderForm,
  buildMoveForm,
  buildRenameForm,
  buildStarForm,
  buildTrashForm,
  listFavoriteActors,
  queryLibraryByActor,
  searchLibraryIndex,
} from '../helpers.mjs'

describe('mcp-115 写操作参数构造与安全护栏', () => {
  it('buildTrashForm 构造 fid[i] 表单并拒绝根目录 0', () => {
    assert.deepEqual(buildTrashForm(['101', 102], '999'), {
      'fid[0]': '101',
      'fid[1]': '102',
      'pid': '999',
      'ignore_warn': '1',
    })
    assert.throws(() => buildTrashForm(['0']), /根目录/)
    assert.throws(() => buildTrashForm([]), /不能为空/)
  })

  it('buildMoveForm 拒绝将目录移动到自身或操作根目录', () => {
    assert.deepEqual(buildMoveForm(['11', '22'], '88'), {
      'pid': '88',
      'fid[0]': '11',
      'fid[1]': '22',
    })
    assert.throws(() => buildMoveForm(['88'], '88'), /自身/)
    assert.throws(() => buildMoveForm(['0'], '88'), /根目录/)
  })

  it('buildRenameForm 构造 files_new_name[id] 并拦截非法文件名字符', () => {
    assert.deepEqual(
      buildRenameForm([
        { id: '123', new_name: 'ABP-001.mp4' },
        { id: 456, new_name: '合集' },
      ]),
      {
        'files_new_name[123]': 'ABP-001.mp4',
        'files_new_name[456]': '合集',
      },
    )
    assert.throws(() => buildRenameForm([{ id: '0', new_name: 'abc' }]), /根目录/)
    assert.throws(() => buildRenameForm([{ id: '123', new_name: 'a/b' }]), /非法字符/)
  })

  it('buildCreateFolderForm 校验目录名', () => {
    assert.deepEqual(buildCreateFolderForm('10', '新片'), { pid: '10', cname: '新片' })
    assert.throws(() => buildCreateFolderForm('10', 'a\\b'), /非法字符/)
  })

  it('buildStarForm 构造逗号分隔的 file_id', () => {
    assert.deepEqual(buildStarForm(['1', '2'], true), { file_id: '1,2', star: '1' })
    assert.deepEqual(buildStarForm(['1'], false), { file_id: '1', star: '0' })
  })
})

describe('mcp-115 刮削索引查询', () => {
  const sampleIndex = {
    version: 1,
    updatedAt: 1700000000,
    actorAliases: {
      三上悠亚: ['鬼头桃菜'],
    },
    actorGenders: {
      三上悠亚: 'female',
      吉村卓: 'male',
    },
    favoriteActors: ['三上悠亚'],
    entries: [
      {
        mediaKey: 'jav:SSIS-001',
        externalId: 'SSIS-001',
        title: 'SSIS-001 示例',
        kind: 'jav',
        year: 2023,
        actors: ['鬼头桃菜', '吉村卓'],
        genres: ['单体作品', '高画质'],
        starred: true,
        marked: true,
        markerCount: 4,
        files: [{ fid: '101', cid: '10', pickCode: 'pc101', name: 'SSIS-001.mp4', size: 2_500_000_000 }],
      },
      {
        mediaKey: 'jav:ABP-002',
        externalId: 'ABP-002',
        title: 'ABP-002 示例',
        kind: 'jav',
        year: 2022,
        actors: ['桃乃木かな'],
        genres: ['美少女'],
        starred: false,
        marked: true,
        files: [{ fid: '202', cid: '20', pickCode: 'pc202', name: 'ABP-002.mp4', size: 1_200_000_000 }],
      },
    ],
  }

  it('queryLibraryByActor 支持规范名与曾用名反向匹配', () => {
    const res = queryLibraryByActor(sampleIndex, { actor: '三上悠亚' })
    assert.equal(res.totalEntries, 1)
    assert.equal(res.entries[0].externalId, 'SSIS-001')
    assert.deepEqual(res.matchedActors, ['鬼头桃菜'])
  })

  it('searchLibraryIndex 支持多关键词交集与星标/打点过滤', () => {
    const res1 = searchLibraryIndex(sampleIndex, { keyword: '鬼头 单体' })
    assert.equal(res1.totalEntries, 1)
    assert.equal(res1.entries[0].mediaKey, 'jav:SSIS-001')

    const res2 = searchLibraryIndex(sampleIndex, { onlyMarked: true })
    assert.equal(res2.totalEntries, 2)
    assert.equal(res2.entries[0].markerCount, 4)
    assert.equal(res2.entries[1].markerCount, 1)

    const res3 = searchLibraryIndex(sampleIndex, { onlyFavoriteActors: true })
    assert.equal(res3.totalEntries, 1)
    assert.equal(res3.entries[0].mediaKey, 'jav:SSIS-001')

    const res4 = searchLibraryIndex(sampleIndex, { actorGender: 'male' })
    assert.equal(res4.totalEntries, 1)
    assert.equal(res4.entries[0].mediaKey, 'jav:SSIS-001')

    const res5 = searchLibraryIndex(sampleIndex, { actorGender: 'female' })
    assert.equal(res5.totalEntries, 1)
    assert.equal(res5.entries[0].mediaKey, 'jav:SSIS-001')
  })

  it('listFavoriteActors 统计收藏演员关联作品数（联动别名）、性别与打点数', () => {
    const res = listFavoriteActors(sampleIndex)
    assert.equal(res.totalFavoriteActors, 1)
    assert.deepEqual(res.favoriteActors[0], {
      name: '三上悠亚',
      gender: 'female',
      entryCount: 1,
      markedCount: 1,
      totalSizeBytes: 2_500_000_000,
    })
  })
})
