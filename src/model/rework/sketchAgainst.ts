/**
 * 外部草图对 head 的核验（SK-2、SK-3，契约 X4 §4.2，ADR-0094 I5）：`arch sketch-check --sketch` / `arch diff --sketch` 与任务视角（TV-5）共用这一份，
 * 保证偏离同一口径（D8，44 号裁决）。
 * - 核验对象是 I1 在 head 上的加载结果：描述是架构台这份，端口实现者取 head 的代码事实（X24）；持久草图参与矛盾检查，同设计草图；
 * - SK-3（E5，44 号裁决）：缺关系而 head 的代码事实里已有从一端子树到另一端子树的模块依赖——结构已经按约定连上、只是描述没跟上，
 *   不算偏离：提醒降为 info，附 `satisfiedBy: {code: 文件依赖条数}`。
 * 放在交付（model.rework）：它同时用草图核对（意图）与治理报告（架构治理），两边都能依赖的只有交付（strata.yaml 次序规则）。纯函数。
 */
import { sketchCheck, sketchLifetime } from '../intent/check'
import type { AcceptedDeviation, SketchCheck, SketchDeviation } from '../intent/types'
import type { ModelIndex, SketchEntity } from '../types'
import type { GovernanceReport } from '../governance'

export interface HeadSketchDeviation {
  /** 降级后的偏差（SK-3 命中时 severity 为 info） */
  deviation: SketchDeviation
  /** 缺关系时 head 的代码事实里从一端子树到另一端子树的文件依赖条数；其余为 0 */
  code: number
  /** SK-3：提醒因代码已有依赖降为 info */
  satisfiedBy?: { code: number }
}

export interface HeadSketchCheck {
  check: SketchCheck
  deviations: HeadSketchDeviation[]
  counts: { error: number; warning: number; info: number }
}

/** head 的代码事实里从 a 的子树到 b 的子树的文件依赖条数 */
export function codeDepsBetween(index: ModelIndex, head: Pick<GovernanceReport, 'moduleDeps'>, a: string, b: string): number {
  const under = (id: string, root: string) => (index.pathOf.get(id) ?? []).includes(root)
  let n = 0
  for (const d of head.moduleDeps.values()) if (under(d.from, a) && under(d.to, b)) n += d.files.length
  return n
}

export function checkSketchAgainstHead(
  index: ModelIndex,
  sketch: SketchEntity,
  opts: { accepted?: readonly AcceptedDeviation[]; head?: Pick<GovernanceReport, 'moduleDeps' | 'implementers'> | null } = {},
): HeadSketchCheck {
  const persistent = index.model.sketches.filter(s => sketchLifetime(s) === 'persistent')
  const head = opts.head ?? null
  const check = sketchCheck(sketch, index, {
    persistent,
    accepted: opts.accepted,
    design: [sketch],
    ...(head ? { implementers: head.implementers } : {}),
  })
  const counts = { error: 0, warning: 0, info: 0 }
  const deviations = check.deviations.map((d): HeadSketchDeviation => {
    const rel = d.target.relation ? (sketch.def.relations ?? []).find(r => r.id === d.target.relation) : undefined
    const code = head && d.code === 'sketch.missing-relation' && rel ? codeDepsBetween(index, head, rel.from, rel.to) : 0
    const demote = code > 0 && d.severity === 'warning'
    const out: HeadSketchDeviation = demote
      ? { deviation: { ...d, severity: 'info' }, code, satisfiedBy: { code } }
      : { deviation: d, code }
    counts[out.deviation.severity]++
    return out
  })
  return { check, deviations, counts }
}
