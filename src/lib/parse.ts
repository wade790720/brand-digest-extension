import type { CollectMessage, Post } from '@/types'

type Item = Record<string, any>

/** 目前頁面若是主播主頁（instagram.com/<帳號>/），回傳帳號；其他頁面回傳 null。
 *  只在主頁收集：Reels 分頁的資料沒有影片與文案；首頁動態、探索頁是別人的貼文，不收。 */
export function profileOf(pathname: string): string | null {
  const m = pathname.match(/^\/([A-Za-z0-9._]+)\/?$/)
  const reserved = ['explore', 'reels', 'direct', 'accounts', 'stories', 'p', 'reel']
  return m && !reserved.includes(m[1]) ? m[1].toLowerCase() : null
}

export function audioUrlOf(manifest?: string): string | undefined {
  if (!manifest) return undefined
  for (const set of manifest.split('<AdaptationSet').slice(1)) {
    const head = set.slice(0, set.indexOf('>'))
    const isAudio = /contentType="audio"|mimeType="audio/.test(head) || /<Representation[^>]*mimeType="audio/.test(set)
    const url = set.match(/<BaseURL>([^<]+)<\/BaseURL>/)?.[1]
    if (isAudio && url) return url.replace(/&amp;/g, '&')
  }
  return undefined
}

/** 訊息來自 IG 頁面，頁面上別的程式也能偽造：只收 IG 的圖片、影片伺服器網址 */
export const igCdn = (url?: string) => (url && /^https:\/\/[^/]+\.(fbcdn\.net|cdninstagram\.com)\//.test(url) ? url : undefined)

const num = (v: unknown) => (typeof v === 'number' && v >= 0 ? v : undefined)

/** IG 貼文資料裡的互動數字。播放數在不同回應裡欄位名不同，取第一個有的 */
export function statsOf(it: Item): Post['stats'] {
  const s = {
    likes: num(it.like_count),
    comments: num(it.comment_count),
    plays: num(it.play_count) ?? num(it.ig_play_count) ?? num(it.view_count) ?? num(it.video_view_count),
  }
  return Object.values(s).some((v) => v !== undefined) ? s : undefined
}

export function thumbUrlOf(it: Item): string | undefined {
  const list: Item[] = (it.image_versions2 ?? it.carousel_media?.[0]?.image_versions2)?.candidates ?? []
  const c = list.filter((x) => typeof x?.url === 'string').sort((a, b) => (a.width ?? 0) - (b.width ?? 0))
  return (c.find((x) => x.width >= 150) ?? c.at(-1))?.url
}

const CODE = /^[\w-]{1,64}$/

/** 背景程式收到的貼文來自 IG 頁面，頁面上任何程式都能偽造：只留格式對的貼文代碼和 IG 伺服器的網址 */
export function cleanPosts(posts: unknown, creator: string): CollectMessage['posts'] {
  return (Array.isArray(posts) ? posts : []).flatMap((p: Item) => {
    if (typeof p?.code !== 'string' || !CODE.test(p.code)) return []
    const { audioUrl, videoUrl, thumbUrl, ...rest } = p
    return [{
      ...rest, code: p.code, creator, takenAt: num(p.takenAt) ?? 0, caption: typeof p.caption === 'string' ? p.caption : '',
      ...(igCdn(audioUrl) && { audioUrl }), ...(igCdn(videoUrl) && { videoUrl }), ...(igCdn(thumbUrl) && { thumbUrl }),
    } as CollectMessage['posts'][number]]
  })
}

/** 找這位主播的頭像網址。貼文裡的 user 通常沒有頭像，它在另一段主播資料裡，所以整份找 username 相符的物件 */
export function avatarOf(json: unknown, creator: string): string | undefined {
  let found: string | undefined
  ;(function walk(o: unknown) {
    if (found || !o || typeof o !== 'object') return
    const it = o as Item
    if (typeof it.username === 'string' && it.username.toLowerCase() === creator) found = igCdn(it.profile_pic_url)
    for (const v of Object.values(it)) walk(v)
  })(json)
  return found
}

/** 從 IG 頁面自己收到的 graphql 回應中，挑出這位主播的貼文。
 *  回應格式不固定，所以遞迴找「有 code 和 media_type 的物件」。 */
export function extractPosts(json: unknown, creator: string): CollectMessage | null {
  const items: Item[] = []
  ;(function walk(o: unknown) {
    if (!o || typeof o !== 'object') return
    const it = o as Item
    if (typeof it.code === 'string' && 'media_type' in it && it.user?.username) {
      items.push(it)
      return
    }
    for (const v of Object.values(it)) walk(v)
  })(json)

  const isCreator = (u: Item | undefined) => u?.username?.toLowerCase() === creator
  const mine = items.filter((it) => [it.user, ...(it.coauthor_producers ?? []), ...(it.invited_coauthor_producers ?? [])].some(isCreator))
  if (!mine.length) return null
  return {
    type: 'collect',
    creator,
    fullName: mine.find((it) => isCreator(it.user))?.user.full_name ?? '',
    posts: mine.map((it) => ({
      code: it.code,
      creator,
      takenAt: it.taken_at ?? 0,
      caption: it.caption?.text ?? '',
      audioUrl: igCdn(audioUrlOf(it.video_dash_manifest)),
      videoUrl: igCdn(it.video_versions?.[0]?.url),
      ...(statsOf(it) && { stats: statsOf(it) }),
      ...(igCdn(thumbUrlOf(it)) && { thumbUrl: igCdn(thumbUrlOf(it)) }),
    })),
  }
}
