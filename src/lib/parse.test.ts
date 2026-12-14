import { describe, expect, it } from 'vitest'
import { audioUrlOf, cleanPosts, extractPosts, profileOf, thumbUrlOf } from './parse'

// 結構照 2026-10 實際觀察到的主播主頁 graphql 回應（網址為假）
const manifest =
  '<MPD><Period><AdaptationSet contentType="video"><Representation codecs="vp09"><BaseURL>https://scontent.cdninstagram.com/v.mp4?a=1&amp;b=2</BaseURL></Representation></AdaptationSet>' +
  '<AdaptationSet contentType="audio"><Representation codecs="mp4a"><BaseURL>https://scontent.cdninstagram.com/a.mp4?x=1&amp;y=2</BaseURL></Representation></AdaptationSet></Period></MPD>'
const response = {
  data: {
    xdt_api__v1__feed__user_timeline_graphql_connection: {
      edges: [
        { node: { code: 'AAA', media_type: 2, taken_at: 100, caption: { text: '開場三秒' }, user: { username: 'Coach', full_name: '教練' },
            video_versions: [{ url: 'https://scontent.cdninstagram.com/full.mp4' }], video_dash_manifest: manifest } },
        { node: { code: 'BBB', media_type: 1, taken_at: 90, caption: null, user: { username: 'coach' } } },
        { node: { code: 'CCC', media_type: 2, user: { username: 'someone_else' } } },
      ],
    },
  },
}

describe('profileOf', () => {
  it('只認主播主頁', () => {
    expect(profileOf('/Coach/')).toBe('coach')
    expect(profileOf('/coach')).toBe('coach')
    expect(profileOf('/coach/reels/')).toBeNull()
    expect(profileOf('/explore/')).toBeNull()
    expect(profileOf('/p/AAA/')).toBeNull()
  })
})

describe('audioUrlOf', () => {
  it('取音軌、還原 &amp;', () => expect(audioUrlOf(manifest)).toBe('https://scontent.cdninstagram.com/a.mp4?x=1&y=2'))
  it('沒有 manifest', () => expect(audioUrlOf(undefined)).toBeUndefined())
})

describe('extractPosts', () => {
  it('只收這位主播的貼文，帶出文案、時間、音軌', () => {
    const msg = extractPosts(response, 'coach')!
    expect(msg.fullName).toBe('教練')
    expect(msg.posts.map((p) => p.code)).toEqual(['AAA', 'BBB'])
    expect(msg.posts[0]).toMatchObject({ caption: '開場三秒', takenAt: 100, audioUrl: 'https://scontent.cdninstagram.com/a.mp4?x=1&y=2' })
    expect(msg.posts[1]).toMatchObject({ caption: '', audioUrl: undefined })
  })
  it('沒有這位主播的貼文就回 null', () => expect(extractPosts(response, 'nobody')).toBeNull())
})

it('合作貼文：發文者是別人、主播是共同作者，也要收', () => {
  const collab = { data: { items: [
    { code: 'COL', media_type: 2, taken_at: 50, user: { username: 'partner' }, coauthor_producers: [{ username: 'Coach' }] },
    { code: 'OWN', media_type: 1, taken_at: 40, user: { username: 'coach', full_name: '教練' } },
    { code: 'OTHER', media_type: 1, user: { username: 'partner' }, coauthor_producers: [] },
  ] } }
  const msg = extractPosts(collab, 'coach')!
  expect(msg.posts.map((p) => p.code)).toEqual(['COL', 'OWN'])
  expect(msg.fullName).toBe('教練')
})

it('互動數字：播放數取第一個有的欄位；沒有數字就不帶 stats', () => {
  const res = { data: { items: [
    { code: 'V', media_type: 2, user: { username: 'coach' }, like_count: 120, comment_count: 8, ig_play_count: 5000 },
    { code: 'I', media_type: 1, user: { username: 'coach' } },
  ] } }
  const [v, i] = extractPosts(res, 'coach')!.posts
  expect(v.stats).toEqual({ likes: 120, comments: 8, plays: 5000 })
  expect('stats' in i).toBe(false)
})

it('縮圖網址：挑寬度至少 150 裡最小的；輪播用第一張；沒有就不帶', () => {
  const c = [{ url: 'big', width: 1080 }, { url: 'tiny', width: 100 }, { url: 'small', width: 320 }]
  expect(thumbUrlOf({ image_versions2: { candidates: c } })).toBe('small')
  expect(thumbUrlOf({ carousel_media: [{ image_versions2: { candidates: [{ url: 'x', width: 90 }] } }] })).toBe('x')
  expect(thumbUrlOf({})).toBeUndefined()
})

it('不是 IG 伺服器的網址不收：頁面上別的程式送來的不下載', () => {
  const evil = { code: 'EVL', media_type: 2, user: { username: 'coach' }, video_versions: [{ url: 'https://evil.example/a.mp4' }],
    image_versions2: { candidates: [{ url: 'https://evil.example.fbcdn.net.attacker.io/t.jpg', width: 320 }] } }
  const p = extractPosts({ items: [evil] }, 'coach')!.posts[0]
  expect(p.videoUrl).toBeUndefined()
  expect('thumbUrl' in p).toBe(false)
})

describe('cleanPosts', () => {
  it('偽造的訊息：別處的網址拿掉、怪的貼文代碼整則丟掉、創作者以訊息為準', () => {
    const out = cleanPosts([
      { code: 'AAA', creator: 'other', takenAt: 5, caption: '文案', audioUrl: 'https://evil.example/a.mp3', thumbUrl: 'https://scontent.cdninstagram.com/t.jpg' },
      { code: '../x)', caption: '壞代碼' },
      { code: 'BBB', takenAt: 'x', caption: 3 },
    ], 'coach')
    expect(out).toEqual([
      { code: 'AAA', creator: 'coach', takenAt: 5, caption: '文案', thumbUrl: 'https://scontent.cdninstagram.com/t.jpg' },
      { code: 'BBB', creator: 'coach', takenAt: 0, caption: '' },
    ])
    expect(cleanPosts('不是陣列', 'coach')).toEqual([])
  })
})
