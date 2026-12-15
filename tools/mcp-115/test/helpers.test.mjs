import assert from 'node:assert/strict'
// eslint-disable-next-line test/no-import-node-test
import { describe, it } from 'node:test'
import {
  buildCreateFolderForm,
  buildMoveForm,
  buildRenameForm,
  buildStarForm,
  buildTrashForm,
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
