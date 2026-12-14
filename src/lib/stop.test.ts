import { expect, it } from 'vitest'
import { stopTracker } from './stop'

const codes = ['A', 'B', 'C']
const p = (done: number, step?: 'download' | 'extract' | 'kb', event?: { level: 'info' | 'warn' | 'error'; text: string; code?: string }) =>
  ({ done, total: 3, status: '', codes, current: codes[done], step, event })

it('萃取中額度用完、接著先整合知識庫才停：停止位置是失敗的那一則，不是知識庫', () => {
  const s = stopTracker()
  s.see(p(0, 'download'))
  s.see(p(1, undefined, { level: 'info', text: '拆完：第一則', code: 'A' }))
  s.see(p(1, 'extract', { level: 'warn', text: '等 20 秒', code: 'B' }))
  s.see(p(2, undefined, { level: 'warn', text: '額度用完', code: 'B' }))
  s.see(p(0, 'kb'))
  expect(s.where('額度用完')).toEqual({ step: 'extract', index: 2, code: 'B' })
  expect(s.reported('額度用完')).toBe(true)
})

it('知識庫整合本身出錯：停在知識庫；等待警告不會被當成停止位置', () => {
  const s = stopTracker()
  s.see(p(1, 'extract', { level: 'warn', text: '金鑰無效', code: 'B' }))
  s.see(p(0, 'kb'))
  expect(s.where('金鑰無效')).toEqual({ step: 'kb', index: 1, code: 'A' })
  expect(s.reported('金鑰無效')).toBe(false)
})

it('還沒有任何進度就停：沒有位置', () => {
  expect(stopTracker().where('x')).toBeUndefined()
})
