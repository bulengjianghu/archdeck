/**
 * 位置按依赖方向（ADR-0090 §4，L28 改写；裁决 20、21）：未分层的层次里，节点的上下位置只按依赖方向排——
 * 有代码事实时取本层值依赖（levelValueDeps，同 Y4、L28），没有时由声明的交互按机制推出依赖（claimDeps）。
 * 结果只用来定位置，不进任何判定（违规、环、核对都不读它）。分层总览的位置由带决定，这里不给。
 */
import { parseVia, type LevelView, type ModelIndex } from '../types'
import { depKey } from './facts'
import { levelValueDeps, nodeOf } from './level'
import { tierable, tierNodes, tierView } from './tiers'
import type { GovernanceReport } from './types'

/**
 * 裁决 20、21：没有代码事实时由声明的交互按机制推出依赖——调用（queries / commands / 未分类）A→B 即 A 依赖 B；
 * 通知、流 A→B 即 B 依赖 A；写了 via: channel:* 的跨进程交互不推（G2）。端点按 nodeOf 投影到本层视图节点；同节点不计。键 depKey(from, to)
 */
export function claimDeps(index: ModelIndex, view: LevelView): Map<string, { from: string; to: string }> {
  const present = new Set(view.nodes.map(n => n.id))
  const out = new Map<string, { from: string; to: string }>()
  for (const r of index.relations.values()) {
    if (parseVia(r.via)?.kind === 'channel') continue
    const a = nodeOf(index, view, present, r.from)
    const b = nodeOf(index, view, present, r.to)
    if (!a || !b || a === b) continue
    const [from, to] = r.type === 'notifies' || r.type === 'streams' ? [b, a] : [a, b]
    out.set(depKey(from, to), { from, to })
  }
  return out
}

export interface LevelPositions {
  /** 位置依据：有代码事实取代码依赖（levelValueDeps，同 Y4、L28），否则取 claimDeps */
  source: 'code' | 'claims'
  /** 视图节点 → 行号（0 在最上：依赖别人最多的一侧在上，被依赖的在下，同 L28 方向）；环成员同一行；孤立节点不在表里 */
  row: ReadonlyMap<string, number>
  rows: number
  /** 环组（同一行），供画布标环 */
  cycles: readonly (readonly string[])[]
  /** 既不依赖别人也没人依赖的节点（布局放最下一行之后，同现在的 ISOLATED_ROW） */
  isolated: readonly string[]
}

/**
 * 只对未分层的层次（view.mode !== 'layered'）给出；分层总览返回 null（位置由带决定）。只用来定位置，不改任何判定。
 * report 有值即按代码依赖（Q3：草图借当前版本的报告，借得到就借）；为 null 时按 claimDeps。
 * 折叠（「+N」，L39）：行号对全集计算，「+N」取成员中最上的一行；成员全孤立时「+N」进孤立列。
 */
export function levelPositions(index: ModelIndex, view: LevelView, report: Pick<GovernanceReport, 'moduleDeps'> | null): LevelPositions | null {
  if (view.mode === 'layered') return null
  const folded = view.fold && !view.fold.expanded && view.fold.members.length ? view.fold : null
  const full = folded ? tierView(index, view.parentId) : view
  const deps = report ? levelValueDeps(index, full, report) : claimDeps(index, full)
  const t = tierNodes(
    tierable(full),
    [...deps.values()].map(e => [e.from, e.to] as const),
  )
  const visible = tierable(view)
  const row = new Map<string, number>()
  for (const n of visible) if (t.tier.has(n)) row.set(n, t.tier.get(n)!)
  let foldRow: number | undefined
  if (folded) {
    const ts = folded.members.map(m => t.tier.get(m)).filter((x): x is number => x !== undefined)
    if (ts.length) {
      foldRow = Math.min(...ts)
      row.set(folded.id, foldRow)
    }
  }
  const shown = new Set([...visible, ...(folded ? [folded.id] : [])])
  return {
    source: report ? 'code' : 'claims',
    row,
    rows: t.count,
    cycles: t.groups.map(g => g.filter(m => shown.has(m))).filter(g => g.length),
    isolated: [...t.isolated.filter(n => shown.has(n)), ...(folded && foldRow === undefined ? [folded.id] : [])],
  }
}
