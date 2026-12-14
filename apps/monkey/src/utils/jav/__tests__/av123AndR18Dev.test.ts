// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { Av123 } from '../av123'
import { buildAvNumberQueryVariants, isSameAvNumber, JAV_SOURCE } from '../jav'
import { R18Dev } from '../r18Dev'
import { createJavInfoSources } from '../sources'

describe('mgs 3-digit prefix fallback', () => {
  it('appends stripped prefix variants after the full AV number', () => {
    const variants = buildAvNumberQueryVariants('259LUXU-971')
    expect(variants[0]).toBe('259LUXU-971')
    expect(variants).toContain('LUXU-971')
  })

  it('treats MGS prefixed and unprefixed AV numbers as the same work', () => {
    expect(isSameAvNumber('259LUXU-971', 'LUXU-971')).toBe(true)
    expect(isSameAvNumber('LUXU-971', '259LUXU-971')).toBe(true)
    expect(isSameAvNumber('200GANA-1234', 'GANA-1234')).toBe(true)
    expect(isSameAvNumber('259LUXU-971', '259LUXU-972')).toBe(false)
  })
})

describe('av123 parser', () => {
  it('parses metadata and icdn.123av.me cover from watch HTML', async () => {
    const html = `
      <html>
        <body>
          <div class="player" style="background-image:url('https://icdn.123av.me/img2/s500/a3/259luxu-971/cover.jpg?6b1b6830')"></div>
          <h1 class="watch__title">259LUXU-971 — 「ラグジュTv 951」</h1>
          <dl class="watch__info">
            <div class="watch__info-row"><dt>コード</dt><dd>259LUXU-971</dd></div>
            <div class="watch__info-row"><dt>発売日</dt><dd>2018-05-25</dd></div>
            <div class="watch__info-row"><dt>再生時間</dt><dd>1:09:37</dd></div>
            <div class="watch__info-row"><dt>出演者</dt><dd class="chips"><a class="chip" href="/ja/actresses/27-62">木下リサ</a></dd></div>
            <div class="watch__info-row"><dt>メーカー</dt><dd class="chips"><a class="chip" href="/ja/makers/tv">ナンパTv</a></dd></div>
            <div class="watch__info-row"><dt>シリーズ</dt><dd class="chips"><a class="chip" href="/ja/series/tv">ラグジュTv</a></dd></div>
            <div class="watch__info-row"><dt>ジャンル</dt><dd class="chips"><a class="chip" href="/ja/genres/amateur">素人</a><a class="chip" href="/ja/genres/big-tits">巨乳</a></dd></div>
          </dl>
        </body>
      </html>
    `
    const source = new Av123()
    const info = await source.parseInfo(html)

    expect(info?.source).toBe(JAV_SOURCE.AV123)
    expect(info?.avNumber).toBe('259LUXU-971')
    expect(info?.title).toBe('「ラグジュTv 951」')
    expect(info?.duration).toBe(70)
    expect(info?.cover).toEqual({
      url: 'https://icdn.123av.me/img2/s500/a3/259luxu-971/cover.jpg?6b1b6830',
      referer: 'https://123av.com/',
    })
    expect(info?.actors).toEqual([{ name: '木下リサ', url: 'https://123av.com/ja/actresses/27-62' }])
    expect(info?.studio).toEqual([{ name: 'ナンパTv', url: 'https://123av.com/ja/makers/tv' }])
    expect(info?.series).toEqual([{ name: 'ラグジュTv', url: 'https://123av.com/ja/series/tv' }])
    expect(info?.category?.map(item => item.name)).toEqual(['素人', '巨乳'])
    expect(info?.date).toBeTypeOf('number')
  })
})

describe('r18Dev API client', () => {
  it('fetches lookup then combined JSON and maps fields cleanly', async () => {
    const source = new R18Dev()
    const getSpy = vi.spyOn(source.request, 'get')
      .mockResolvedValueOnce(new Response(JSON.stringify({ content_id: 'ssis00001' }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        content_id: 'ssis00001',
        dvd_id: 'SSIS-001',
        title_ja: 'テストタイトル',
        release_date: '2021-02-19',
        runtime_mins: 150,
        jacket_full_url: 'https://pics.dmm.co.jp/digital/video/ssis00001/ssis00001pl.jpg',
        jacket_thumb_url: 'https://pics.dmm.co.jp/digital/video/ssis00001/ssis00001ps.jpg',
        maker_name_ja: 'S1 NO.1 STYLE',
        label_name_ja: 'S1',
        actresses: [{ name_kanji: '葵つかさ', image_url: 'aoi_tukasa.jpg' }],
        directors: [{ name_kanji: '監督A' }],
        categories: [{ name_ja: '美乳' }],
        gallery: [{ image_full: 'https://pics.dmm.co.jp/1.jpg', image_thumb: 'https://pics.dmm.co.jp/1s.jpg' }],
      }), { status: 200 }))

    const info = await source.getInfoByAvNumber('SSIS-001')

    expect(getSpy).toHaveBeenCalledTimes(2)
    expect(info?.source).toBe(JAV_SOURCE.R18DEV)
    expect(info?.avNumber).toBe('SSIS-001')
    expect(info?.title).toBe('テストタイトル')
    expect(info?.duration).toBe(150)
    expect(info?.cover?.url).toBe('https://pics.dmm.co.jp/digital/video/ssis00001/ssis00001pl.jpg')
    expect(info?.coverSingle?.url).toBe('https://pics.dmm.co.jp/digital/video/ssis00001/ssis00001ps.jpg')
    expect(info?.actors).toEqual([{
      name: '葵つかさ',
      face: 'https://pics.dmm.co.jp/mono/actjpgs/aoi_tukasa.jpg',
    }])
    expect(info?.director).toEqual([{ name: '監督A' }])
    expect(info?.studio).toEqual([{ name: 'S1 NO.1 STYLE' }])
    expect(info?.publisher).toEqual([{ name: 'S1' }])
    expect(info?.category).toEqual([{ name: '美乳' }])
    expect(info?.preview).toEqual([{
      raw: 'https://pics.dmm.co.jp/1.jpg',
      thumbnail: 'https://pics.dmm.co.jp/1s.jpg',
    }])
  })
})

describe('fc2-ppv source ordering', () => {
  it('prioritizes 123AV and skips non-FC2 sources', () => {
    const sources = createJavInfoSources('FC2-PPV-2257439').map(item => item.source)
    expect(sources).toEqual([
      JAV_SOURCE.FD2PPV,
      JAV_SOURCE.FC2OFFICIAL,
      JAV_SOURCE.AV123,
      JAV_SOURCE.JAVDB,
      JAV_SOURCE.MISSAV,
      JAV_SOURCE.JAV321,
      JAV_SOURCE.AVBASE,
    ])
  })
})
