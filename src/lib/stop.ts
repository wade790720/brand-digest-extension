import type { Progress, Step } from '@/lib/pipeline'

export interface StopWhere {
  step?: Step
  index?: number
  code?: string
}

/** 記住停在哪裡。萃取失敗後管線還會先整合知識庫才停，所以要記失敗回報當下的位置，不是最後一次進度 */
export function stopTracker() {
  let last: Progress | undefined
  let step: Step | undefined
  let failed: { text: string; where: StopWhere } | undefined
  return {
    see(p: Progress) {
      last = p
      if (p.step) step = p.step
      // 失敗回報不帶 step；等待警告帶 step，不算
      if (p.event && p.event.level !== 'info' && !p.step && step)
        failed = { text: p.event.text, where: { step, index: p.done, ...(p.event.code && { code: p.event.code }) } }
    },
    /** 這個錯誤管線已經記進紀錄了 */
    reported: (msg: string) => failed?.text === msg,
    where(msg: string): StopWhere | undefined {
      if (failed?.text === msg) return failed.where
      return last?.step && { step: last.step, ...(last.current && { index: last.done + 1, code: last.current }) }
    },
  }
}
