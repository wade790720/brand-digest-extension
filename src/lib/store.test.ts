import { beforeEach, expect, it, vi } from 'vitest'
import { mem } from './test-storage'
import { getCreators, importAll, mergeCollected, saveAvatar } from './store'

vi.mock('./image', () => ({ toJpeg: async () => 'data:image/jpeg;base64,AA' }))

beforeEach(() => mem.clear())

it('收集合併：已萃取的結果保留、網址更新；清單依發文時間新的在前（含這批沒有的舊貼文）', async () => {
  mem.set('post:OLD', { code: 'OLD', creator: 'coach', takenAt: 50, caption: '', collectedAt: 0, status: 'new' })
  mem.set('post:A', { code: 'A', creator: 'coach', takenAt: 100, caption: '', collectedAt: 0, status: 'done', digest: { topic: 't' }, audioUrl: 'old' })
  mem.set('creator:coach', { name: 'coach', fullName: '', codes: ['A', 'OLD'] })
  await mergeCollected('coach', '教練', [
    { code: 'NEW', creator: 'coach', takenAt: 200, caption: '' },
    { code: 'A', creator: 'coach', takenAt: 100, caption: '', audioUrl: 'fresh' },
  ])
  expect(mem.json('creator:coach').codes).toEqual(['NEW', 'A', 'OLD'])
  expect(mem.json('post:A')).toMatchObject({ status: 'done', digest: { topic: 't' }, audioUrl: 'fresh' })
  expect(mem.json('post:NEW').status).toBe('new')
  expect((await getCreators()).map((c) => c.name)).toEqual(['coach'])
})

it('匯入備份：本機較新的知識庫和手冊不會被舊備份蓋掉；已完成的貼文保留；貼文清單取聯集', async () => {
  mem.set('kb:coach', { markdown: '新', updatedAt: 200, postCount: 2 })
  mem.set('playbook:coach', { markdown: '新', updatedAt: 200, postCount: 2 })
  mem.set('post:A', { code: 'A', status: 'done' })
  mem.set('creator:coach', { name: 'coach', fullName: '', codes: ['A'] })
  const n = await importAll({ app: 'brand-digest', data: {
    'kb:coach': { markdown: '舊', updatedAt: 100, postCount: 1 },
    'playbook:coach': { markdown: '更新', updatedAt: 300, postCount: 3 },
    'post:A': { code: 'A', status: 'new' },
    'creator:coach': { name: 'coach', fullName: '', codes: ['B'] },
  } })
  expect(n).toBe(1)
  expect(mem.json('kb:coach').markdown).toBe('新')
  expect(mem.json('playbook:coach').markdown).toBe('更新')
  expect(mem.json('post:A').status).toBe('done')
  expect(mem.json('creator:coach').codes.sort()).toEqual(['A', 'B'])
})

it('同時收到兩批收集：誰呼叫都依序合併，兩批的貼文都留在清單裡', async () => {
  await Promise.all([
    mergeCollected('coach', '', [{ code: 'P1', creator: 'coach', takenAt: 1, caption: '' }]),
    mergeCollected('coach', '', [{ code: 'P2', creator: 'coach', takenAt: 2, caption: '' }]),
  ])
  expect(mem.json('creator:coach').codes.sort()).toEqual(['P1', 'P2'])
})

it('備份裡的主播缺少貼文清單：說明不是正確的備份檔，什麼都不寫入', async () => {
  mem.set('creator:coach', { name: 'coach', fullName: '', codes: ['A'] })
  const err = await importAll({ app: 'brand-digest', data: { 'creator:coach': { name: 'coach' }, 'kb:coach': { markdown: 'x', updatedAt: 1, postCount: 1 } } }).catch((e) => e)
  expect(err.message).toContain('備份檔')
  expect(mem.has('kb:coach')).toBe(false)
})

it('備份裡的貼文格式不對（缺狀態）：一樣拒絕，不寫入會讓貼文分頁壞掉的資料', async () => {
  const err = await importAll({ app: 'brand-digest', data: { 'post:A': { code: 'A', caption: 'x' } } }).catch((e) => e)
  expect(err.message).toContain('備份檔')
  expect(mem.has('post:A')).toBe(false)
})

it('頭像：只抓 IG 圖片網址、抓一次、不會蓋掉同時收到的貼文；匯入舊備份不會弄丟', async () => {
  const fetchMock = vi.fn(async () => new Response('img'))
  vi.stubGlobal('fetch', fetchMock)
  mem.set('creator:coach', { name: 'coach', fullName: '', codes: ['A'] })
  await saveAvatar('coach', 'https://evil.example/a.jpg')
  expect(fetchMock).not.toHaveBeenCalled()
  await Promise.all([
    saveAvatar('coach', 'https://scontent.cdninstagram.com/a.jpg'),
    mergeCollected('coach', '', [{ code: 'B', creator: 'coach', takenAt: 2, caption: '' }]),
  ])
  expect(mem.json('creator:coach').avatar).toBe('data:image/jpeg;base64,AA')
  expect(mem.json('creator:coach').codes.sort()).toEqual(['A', 'B'])
  await saveAvatar('coach', 'https://scontent.cdninstagram.com/a.jpg')
  expect(fetchMock).toHaveBeenCalledTimes(1)
  await importAll({ app: 'brand-digest', data: { 'creator:coach': { name: 'coach', fullName: '', codes: ['A'] } } })
  expect(mem.json('creator:coach').avatar).toBe('data:image/jpeg;base64,AA')
})

it('匯入舊備份：本機新做的腳本拆解和較新的理論對位留著，備份多出來的主題補進來', async () => {
  const digest = { topic: 't' }
  mem.set('post:A', { code: 'A', status: 'done', digest, script: { hook: '新' } })
  mem.set('theory:coach', { a: { topic: 'a', markdown: '新', updatedAt: 200 }, b: { topic: 'b', markdown: '舊', updatedAt: 1 } })
  await importAll({ app: 'brand-digest', data: {
    'post:A': { code: 'A', status: 'done', digest, thumb: 'data:x' },
    'theory:coach': { a: { topic: 'a', markdown: '舊', updatedAt: 100 }, b: { topic: 'b', markdown: '較新', updatedAt: 2 }, c: { topic: 'c', markdown: '補', updatedAt: 1 } },
  } })
  expect(mem.json('post:A')).toMatchObject({ script: { hook: '新' }, thumb: 'data:x' })
  const th = mem.json('theory:coach')
  expect([th.a.markdown, th.b.markdown, th.c.markdown]).toEqual(['新', '較新', '補'])
})
