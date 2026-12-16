import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  buildCurlOssUploadArgs,
  buildNvencScaleArgs,
  buildRateControlArgs,
  decideCleanupAction,
  decideDownloadAction,
} from '../src/resumablePolicy.mjs'

describe('resumablePolicy - 断点续传与按成功清理策略', () => {
  it('本地无文件时走全量下载 fresh', () => {
    assert.deepEqual(
      decideDownloadAction({ existingBytes: 0, expectedBytes: 1000 }),
      { action: 'fresh', startByte: 0, rangeHeader: null },
    )
  })

  it('本地文件与远端大小一致时直接跳过 skip', () => {
    assert.deepEqual(
      decideDownloadAction({ existingBytes: 1000, expectedBytes: 1000 }),
      { action: 'skip', startByte: 1000, rangeHeader: null },
    )
  })

  it('本地已有部分字节时走 HTTP Range 断点续传 resume', () => {
    assert.deepEqual(
      decideDownloadAction({ existingBytes: 350, expectedBytes: 1000 }),
      { action: 'resume', startByte: 350, rangeHeader: 'bytes=350-' },
    )
  })

  it('本地文件异常超过期望大小时重新下载 fresh', () => {
    assert.deepEqual(
      decideDownloadAction({ existingBytes: 1200, expectedBytes: 1000 }),
      { action: 'fresh', startByte: 0, rangeHeader: null },
    )
  })

  it('仅在云端替换校验通过后才删除原片与压缩片缓存', () => {
    assert.deepEqual(
      decideCleanupAction({ replacedVerified: false }),
      { deleteOrig: false, deleteComp: false },
    )
    assert.deepEqual(
      decideCleanupAction({ replacedVerified: true, keepCache: true }),
      { deleteOrig: false, deleteComp: false },
    )
    assert.deepEqual(
      decideCleanupAction({ replacedVerified: true, keepCache: false }),
      { deleteOrig: true, deleteComp: true },
    )
  })

  it('buildNvencScaleArgs 支持 GPU 1080p 缩放、CPU 回退、同分辨率及高帧率限制', () => {
    assert.deepEqual(
      buildNvencScaleArgs({ targetHeight: 1080, useGpuScale: true, fps: 29.97 }),
      {
        inputArgs: ['-hwaccel', 'cuda', '-hwaccel_output_format', 'cuda'],
        vfArgs: ['-vf', 'scale_cuda=-2:1080:interp_algo=lanczos:format=p010le'],
        fpsArgs: [],
        omitPixFmt: true,
      },
    )

    assert.deepEqual(
      buildNvencScaleArgs({ targetHeight: 1080, useGpuScale: false, fps: 60 }),
      {
        inputArgs: [],
        vfArgs: ['-vf', 'scale=-2:1080:flags=lanczos'],
        fpsArgs: ['-r', '30'],
        omitPixFmt: false,
      },
    )

    assert.deepEqual(
      buildNvencScaleArgs({ targetHeight: null, useGpuScale: true, fps: 24 }),
      {
        inputArgs: ['-hwaccel', 'cuda', '-hwaccel_output_format', 'cuda'],
        vfArgs: [],
        fpsArgs: [],
        omitPixFmt: true,
      },
    )
  })

  it('buildCurlOssUploadArgs 生成包含全部 OSS 表单字段和超时限速参数的 curl 参数', () => {
    const args = buildCurlOssUploadArgs({
      oss: {
        host: 'https://oss-cn-shenzhen.aliyuncs.com',
        object: 'obj-key',
        policy: 'pol-val',
        accessid: 'ak-id',
        callback: 'cb-val',
        signature: 'sig-val',
      },
      filePath: 'F:\\work\\video-compressor\\sdsi040\\comp.mp4',
      uploadFileName: 'SDSI-040.__hevc_1080p_L1__.mp4',
    })

    assert.ok(args.includes('--connect-timeout'))
    assert.ok(args.includes('30'))
    assert.ok(args.includes('--speed-limit'))
    assert.ok(args.includes('10240'))
    assert.ok(args.includes('--speed-time'))
    assert.ok(args.includes('120'))
    assert.ok(args.includes('name=SDSI-040.__hevc_1080p_L1__.mp4'))
    assert.ok(args.includes('key=obj-key'))
    assert.ok(args.includes('policy=pol-val'))
    assert.ok(args.includes('OSSAccessKeyId=ak-id'))
    assert.ok(args.includes('success_action_status=200'))
    assert.ok(args.includes('callback=cb-val'))
    assert.ok(args.includes('signature=sig-val'))
    assert.ok(args.includes('file=@"F:\\work\\video-compressor\\sdsi040\\comp.mp4";filename="SDSI-040.__hevc_1080p_L1__.mp4";type=video/mp4'))
    assert.equal(args[args.length - 1], 'https://oss-cn-shenzhen.aliyuncs.com')
  })

  it('buildRateControlArgs 支持封顶 CQ 模式与受限 VBR 模式', () => {
    assert.deepEqual(
      buildRateControlArgs({
        rateControlMode: 'capped-cq',
        cq: 29,
        targetVideoMbps: 1.9,
        maxrateMbps: 3.5,
        bufsizeMbps: 5,
      }),
      ['-cq', '29', '-b:v', '0', '-maxrate', '3.5M', '-bufsize', '5M'],
    )

    assert.deepEqual(
      buildRateControlArgs({
        rateControlMode: 'constrained-vbr',
        cq: null,
        targetVideoMbps: 4.2,
        maxrateMbps: 6.3,
        bufsizeMbps: 8.4,
      }),
      ['-b:v', '4.2M', '-maxrate', '6.3M', '-bufsize', '8.4M'],
    )
  })
})
