/**
 * X29（第二十三轮补丁 C23）：一串设计级操作按张隔离应用——哪张有一条做不成，只这一张整张不落，其他张按原顺序照常落。
 * - 张 = 操作换算后的挂载点（X28，sheetOf）；依赖只在同一张内判：同一张里一条做不成，这张的其余操作一并不落（与 DA-12「收下的互相依赖整块不落」同口径，缩到一张）。
 * - 跨张有依赖的不另判：被依赖的那张没落，依赖方那张应用时自然做不成、也不落（连带），原因照实写它自己的。
 * - 不属于某一张的操作（撤回用的 restore / restoreEntities）做不成时整串不落（撤回是这一轮的前提）。
 * 纯函数：只试算，返回收下的操作（原顺序）与没落的张；真正应用由调用方一次性做成一步。
 */
import type { DesignEditContext, DesignEditOp, SketchSet } from '../types'
import { applyDesignEdit, sheetOf } from './design'

/** 没落的一张：挂载点、做不成的原因、这张一共几条没落 */
export interface SheetFailure {
  sheet: string
  reason: string
  ops: number
}

export type SheetIsolation = { ok: true; ops: DesignEditOp[]; failed: SheetFailure[] } | { ok: false; reason: string }

export function isolateBySheet(design: SketchSet, ops: readonly DesignEditOp[], ctx: DesignEditContext): SheetIsolation {
  const failed: SheetFailure[] = []
  const out = new Set<string>()
  // 每轮至少去掉一张，最多张数 + 1 轮
  for (;;) {
    const keep = ops.filter(op => {
      const s = sheetOf(op, design)
      return s === null || !out.has(s)
    })
    let cur = design
    let bad: { op: DesignEditOp; reason: string } | null = null
    for (const op of keep) {
      const r = applyDesignEdit(cur, op, ctx)
      if (!r.ok) {
        bad = { op, reason: r.reason }
        break
      }
      cur = r.design
    }
    if (!bad) return { ok: true, ops: keep, failed }
    const sheet = sheetOf(bad.op, design)
    if (sheet === null) return { ok: false, reason: bad.reason }
    out.add(sheet)
    failed.push({ sheet, reason: bad.reason, ops: ops.filter(op => sheetOf(op, design) === sheet).length })
  }
}
