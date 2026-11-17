/**
 * L53（ADR-0077）：线的清晰度计数（L30）进治理基线——与违规、环度同一个棘轮，由人 `arch baseline` 推进。
 * 计数由几何检查器量出（scripts/clarity，Node 侧）；这里只有基线里的形状与「比基线变了」的判定，命令行、lint 与测试共用。
 * 描述或被描述系统的代码变了引起的计数变化不是门禁：变差报提醒（warning），变好报信息（info），人决定是否重定基线；
 * 布局代码引起的变差由单测在冻结的夹具上拦（L54），不在这里。
 */
import type { Issue } from '../types'

/** 几何检查器的六类（L30 ①–⑤，箭头叠是 ②） */
export const CLARITY_KINDS = ['overlap', 'arrows', 'crossNode', 'labels', 'hug', 'onFrame'] as const
export type ClarityKind = (typeof CLARITY_KINDS)[number]
export type ClarityTally = Record<ClarityKind, number>

export const CLARITY_KIND_LABELS: Record<ClarityKind, string> = {
  overlap: '重合',
  arrows: '箭头叠',
  crossNode: '压节点',
  labels: '标签互压',
  hug: '贴框',
  onFrame: '终点落框',
}

/** 一个项目的三组：有代码事实的交互视角、没有代码事实的布局、结构视角；源码读不到时 facts 与 structure 为 null */
export interface ClarityCounts {
  facts: ClarityTally | null
  bare: ClarityTally
  structure: ClarityTally | null
}

export const CLARITY_GROUPS = ['facts', 'bare', 'structure'] as const
export type ClarityGroup = (typeof CLARITY_GROUPS)[number]
export const CLARITY_GROUP_LABELS: Record<ClarityGroup, string> = { facts: '有代码事实', bare: '无代码事实', structure: '结构视角' }

export interface ClarityDelta {
  group: ClarityGroup
  kind: ClarityKind
  from: number
  to: number
}

/** 与基线逐组逐类比较；基线或当前缺一组（源码读不到）的那组不比 */
export function clarityDeltas(current: ClarityCounts, baseline: ClarityCounts): ClarityDelta[] {
  const out: ClarityDelta[] = []
  for (const group of CLARITY_GROUPS) {
    const a = baseline[group]
    const b = current[group]
    if (!a || !b) continue
    for (const kind of CLARITY_KINDS) if ((a[kind] ?? 0) !== b[kind]) out.push({ group, kind, from: a[kind] ?? 0, to: b[kind] })
  }
  return out
}

const deltaText = (ds: readonly ClarityDelta[]) =>
  ds.map(d => `${CLARITY_GROUP_LABELS[d.group]}的${CLARITY_KIND_LABELS[d.kind]} ${d.from} → ${d.to}`).join('，')

/**
 * L53：变差为 clarity.grew（warning），变好为 clarity.fell（info）；都提示由人确认后 `arch baseline` 推进。
 * 基线没有记清晰度时不比（还没由人记过）。
 */
export function clarityIssues(current: ClarityCounts, baseline: ClarityCounts | undefined | null): Issue[] {
  if (!baseline) return []
  const ds = clarityDeltas(current, baseline)
  const up = ds.filter(d => d.to > d.from)
  const down = ds.filter(d => d.to < d.from)
  const issues: Issue[] = []
  if (up.length)
    issues.push({
      severity: 'warning',
      code: 'clarity.grew',
      message: `线的清晰度比基线变差（L30）：${deltaText(up)}。布局代码未动时这是描述或代码变化带来的；看过图后由人执行 arch baseline 推进基线（L53）`,
    })
  if (down.length)
    issues.push({
      severity: 'info',
      code: 'clarity.fell',
      message: `线的清晰度比基线变好（L30）：${deltaText(down)}。可由人执行 arch baseline 把基线降下来（L53）`,
    })
  return issues
}
