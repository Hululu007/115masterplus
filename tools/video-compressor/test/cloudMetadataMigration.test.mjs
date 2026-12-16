import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  exportReplacedMigrations,
  extractCloudMetadataFromItem,
  migrateCloudMetadata,
  resolveLabelIds,
} from '../src/cloudMetadataMigration.mjs'

describe('cloudMetadataMigration - 云端星标与标签迁移及账本导出', () => {
  it('extractCloudMetadataFromItem 正确提取星标与标签 ID/名称', () => {
    assert.deepEqual(
      extractCloudMetadataFromItem({
        m: 1,
        fl: [{ id: '101', name: 'LTX' }, { id: 202, name: '精选' }],
      }),
      {
        starred: true,
        labelIds: ['101', '202'],
        labelNames: ['LTX', '精选'],
      },
    )
  })

  it('resolveLabelIds 通过 /label/list 将标签名解析为 ID', async () => {
    const req = {
      async get() {
        return {
          async json() {
            return { state: true, data: { list: [{ id: '999', name: 'LTX' }, { id: '888', name: '其他' }] } }
          },
        }
      },
    }
    const ids = await resolveLabelIds({ req, labelNames: ['LTX'] })
    assert.deepEqual(ids, ['999'])
  })

  it('migrateCloudMetadata 依次迁移星标与标签并校验返回 state', async () => {
    const calls = []
    const req = {
      async get() {
        return {
          async json() {
            return { state: true, data: { list: [{ id: '999', name: 'LTX' }] } }
          },
        }
      },
      async post(url, opts) {
        calls.push({ url, body: opts.body })
        return {
          async json() {
            return { state: true }
          },
        }
      },
    }

    const res = await migrateCloudMetadata({
      req,
      newFid: 'new-fid-1',
      starred: true,
      labelNames: ['LTX'],
    })

    assert.deepEqual(res, { starredMigrated: true, labelIdsMigrated: ['999'] })
    assert.equal(calls.length, 2)
    assert.equal(calls[0].url, 'https://webapi.115.com/files/star')
    assert.equal(calls[0].body, 'file_id=new-fid-1&star=1')
    assert.equal(calls[1].url, 'https://webapi.115.com/files/edit')
    assert.equal(calls[1].body, 'fid=new-fid-1&file_label=999')
  })

  it('exportReplacedMigrations 从账本导出精简替换映射 JSON', () => {
    const out = exportReplacedMigrations({
      entries: {
        a: { fid: 'old1', newFid: 'new1', cid: 'c1', name: 'A.mp4', utime: 1795969138, starred: true, labels: ['LTX'], status: 'replaced' },
        b: { fid: 'old2', cid: 'c2', name: 'B.mp4', status: 'pending' },
      },
    })
    assert.equal(out.schemaVersion, 1)
    assert.equal(out.count, 1)
    assert.deepEqual(out.migrations, [
      { oldFid: 'old1', newFid: 'new1', cid: 'c1', name: 'A.mp4', utime: 1795969138, starred: true, labels: ['LTX'] },
    ])
  })
})
