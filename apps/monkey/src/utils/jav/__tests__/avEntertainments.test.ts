// @vitest-environment jsdom

import type { JavInfo } from '../jav'
import { describe, expect, it } from 'vitest'
import { detectFileUncensoredKind } from '@/utils/mediaIndex/uncensoredDetector'
import { AVEntertainments, isAvEntertainmentsAvNumber } from '../avEntertainments'
import { JAV_SOURCE } from '../jav'
import { mergeJavInfo } from '../loadInfo'

const SAMPLE_DETAIL_HTML = `
<html>
  <head>
    <meta property="og:title" content="メルシーボークー 16 | AVエンターテインメント" />
  </head>
  <body>
    <div class="product-details-content">
      <video poster="https://imgs02.aventertainments.com/new/bigcover/dvd1mcbd-16.webp"></video>
      <span class="grid-gallery">
        <a class="lightbox" href="https://imgs02.aventertainments.com/new/bigcover/dvd1mcbd-16.webp">ジャケット画像</a>
      </span>
      <h3>メルシーボークー 16 極上S級女優達23名 名作スーパーBEST3時間</h3>
      <div class="product-info-block-rev mt-20">
        <div class="single-info">
          <span class="title">商品番号</span>
          <span class="tag-title">DVD1MCBD-16</span>
        </div>
        <div class="single-info">
          <span class="title">主演女優</span>
          <span class="value">
            <a href="https://www.aventertainments.com/dvd/idoldetail?lang=2&cat=29&idol=mihono">みほの</a>
            <a href="https://www.aventertainments.com/dvd/idoldetail?lang=2&cat=29&idol=hatano">波多野結衣</a>
            <a href="https://www.aventertainments.com/dvd/idoldetail?lang=2&cat=29&idol=shinoda">篠田あゆみ</a>
            <a href="https://www.aventertainments.com/dvd/idoldetail?lang=2&cat=29&idol=etc">総勢23名</a>
          </span>
        </div>
        <div class="single-info">
          <span class="title">スタジオ</span>
          <span class="value"><a href="https://www.aventertainments.com/dvd/studio?lang=2&cat=29&studio=1317">メルシーボークー</a></span>
        </div>
        <div class="single-info">
          <span class="title">シリーズ</span>
          <span class="value"><a href="https://www.aventertainments.com/dvd/series?lang=2&cat=29&series=7356">メルシーボークー (Blu-ray)</a></span>
        </div>
        <div class="single-info">
          <span class="title">カテゴリ</span>
          <span class="value-category">
            <a href="https://www.aventertainments.com/dvd/dept?lang=2&cat=29&subcat=27">完全無修正</a>
            <a href="https://www.aventertainments.com/dvd/dept?lang=2&cat=29&subcat=125">サンプル動画上映中</a>
            <a href="https://www.aventertainments.com/dvd/dept?lang=2&cat=39&subcat=1974">メルシーボークー (BD) $13.50</a>
          </span>
        </div>
        <div class="single-info">
          <span class="title">発売日</span>
          <span class="value">08/19/2016 <span class="text-warning">(在庫切れです)</span></span>
        </div>
        <div class="single-info">
          <span class="title">収録時間</span>
          <span class="value">Apx. 180 Min</span>
        </div>
      </div>
      <div class="grid-gallery">
        <div class="item">
          <a class="lightbox" href="https://imgs02.aventertainments.com/vodimages/screenshot/large/MCBD-16/001.webp">
            <img src="https://imgs02.aventertainments.com/vodimages/screenshot/large/MCBD-16/001.webp" />
          </a>
        </div>
        <div class="item">
          <a class="lightbox" href="https://imgs02.aventertainments.com/vodimages/screenshot/large/MCBD-16/002.webp">
            <img src="https://imgs02.aventertainments.com/vodimages/screenshot/large/MCBD-16/002.webp" />
          </a>
        </div>
      </div>
    </div>
  </body>
</html>
`

describe('aVEntertainments', () => {
  it('recognizes uncensored AVEntertainments series prefixes', () => {
    expect(isAvEntertainmentsAvNumber('MCBD-16')).toBe(true)
    expect(isAvEntertainmentsAvNumber('MKD-S64')).toBe(true)
    expect(isAvEntertainmentsAvNumber('CWPBD-100')).toBe(true)
    expect(isAvEntertainmentsAvNumber('SKYHD-001')).toBe(true)
    expect(isAvEntertainmentsAvNumber('HEYZO-1234')).toBe(true)
    expect(detectFileUncensoredKind('MKD-S64.mpg', { externalId: 'MKD-S64' })).toBe('native')

    expect(isAvEntertainmentsAvNumber('SSIS-001')).toBe(false)
    expect(isAvEntertainmentsAvNumber('FC2-PPV-123456')).toBe(false)
  })

  it('parses detail HTML including screenshots, studio, series, categories, and full actor list', async () => {
    const client = new AVEntertainments()
    client.detailUrl = 'https://www.aventertainments.com/dvd/detail?pro=100924&lang=2&cat=29'

    const info = await client.parseInfo(SAMPLE_DETAIL_HTML)
    expect(info).toBeDefined()
    expect(info!.source).toBe(JAV_SOURCE.AVENTERTAINMENTS)
    expect(info!.avNumber).toBe('MCBD-16')
    expect(info!.title).toBe('メルシーボークー 16 極上S級女優達23名 名作スーパーBEST3時間')
    expect(info!.cover?.url).toBe('https://imgs02.aventertainments.com/new/bigcover/dvd1mcbd-16.webp')
    expect(info!.coverSingle?.url).toBe('https://imgs02.aventertainments.com/new/jacket_images/dvd1mcbd-16.webp')
    expect(info!.preview).toHaveLength(2)
    expect(info!.actors?.map(a => a.name)).toEqual(['みほの', '波多野結衣', '篠田あゆみ'])
    expect(info!.studio?.map(s => s.name)).toEqual(['メルシーボークー'])
    expect(info!.series?.map(s => s.name)).toEqual(['メルシーボークー (Blu-ray)'])
    expect(info!.category?.map(c => c.name)).toEqual(['完全無修正'])
    expect(info!.duration).toBe(180)
    expect(info!.date).toBeGreaterThan(0)
  })

  it('picks the more complete actor list between JavBus and AVEntertainments and inherits avatars', () => {
    const javBusInfo: JavInfo = {
      source: JAV_SOURCE.JAVBUS,
      baseUrl: 'https://www.javbus.com',
      searchUrl: 'https://www.javbus.com/search/MCBD-16',
      detailUrl: 'https://www.javbus.com/MCBD-16',
      avNumber: 'MCBD-16',
      title: 'JavBus Title',
      cover: { url: 'https://www.javbus.com/cover.jpg' },
      actors: [
        { name: '波多野結衣', face: 'https://www.javbus.com/hatano.jpg' },
        { name: 'みほの', face: 'https://www.javbus.com/mihono.jpg' },
      ],
      preview: [{ raw: 'https://www.javbus.com/p1.jpg' }],
    }

    const aveInfo: JavInfo = {
      source: JAV_SOURCE.AVENTERTAINMENTS,
      baseUrl: 'https://www.aventertainments.com',
      searchUrl: 'https://www.aventertainments.com/dvd/search?keyword=MCBD-16',
      detailUrl: 'https://www.aventertainments.com/dvd/detail?pro=100924&lang=2&cat=29',
      avNumber: 'MCBD-16',
      title: 'AVE Title',
      cover: { url: 'https://imgs02.aventertainments.com/new/bigcover/dvd1mcbd-16.webp' },
      actors: [
        { name: 'みほの', url: 'https://ave/1' },
        { name: '波多野結衣', url: 'https://ave/2' },
        { name: '篠田あゆみ', url: 'https://ave/3' },
        { name: '宮崎愛莉', url: 'https://ave/4' },
        { name: '真野ゆりあ', url: 'https://ave/5' },
      ],
      preview: [
        { raw: 'https://imgs02.aventertainments.com/001.webp' },
        { raw: 'https://imgs02.aventertainments.com/002.webp' },
        { raw: 'https://imgs02.aventertainments.com/003.webp' },
      ],
    }

    const merged = mergeJavInfo('MCBD-16', [javBusInfo, aveInfo])
    expect(merged?.actors?.map(a => a.name)).toEqual([
      'みほの',
      '波多野結衣',
      '篠田あゆみ',
      '宮崎愛莉',
      '真野ゆりあ',
    ])
    expect(merged?.actors?.find(a => a.name === '波多野結衣')?.face).toBe('https://www.javbus.com/hatano.jpg')
    expect(merged?.actors?.find(a => a.name === 'みほの')?.face).toBe('https://www.javbus.com/mihono.jpg')
    expect(merged?.preview).toHaveLength(3)

    /** When JavBus has more actors, keep JavBus's actor list */
    const shortAveInfo: JavInfo = {
      ...aveInfo,
      actors: [{ name: 'みほの' }],
    }
    const keptJavBus = mergeJavInfo('MCBD-16', [javBusInfo, shortAveInfo])
    expect(keptJavBus?.actors?.map(a => a.name)).toEqual(['波多野結衣', 'みほの'])
  })
})
