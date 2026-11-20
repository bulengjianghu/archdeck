/**
 * 交给布局的输入（L28、L55，ADR-0081）：按值依赖的分层（levelTiers → 行，C1）。依赖线不进布局（L15 并集布局作废），
 * 由画布场景按三态的线集合在排好的节点上另行走线（C2 routeOverlay，ADR-0087）。
 * 纯函数：DeskState（facts.ts 的 layoutTiers）与线的几何检查器（tests/layout/clarity，L30）共用，检查器量到的就是产品的布局。
 */
import { levelPositions, levelTiers, type GovernanceReport, type LevelTiers, type LevelView, type ModelIndex } from '@/model'
import type { LayoutTiers } from '@/layout/layout'

/** L28：交给布局的分层（纯数据，进缓存键）；没有层号但有孤立节点时只给孤立列 */
export function toLayoutTiers(t: LevelTiers | null): LayoutTiers | null {
  if (!t || !t.count) return t && t.isolated.length ? { tier: {}, count: 0, groups: [], isolated: t.isolated, banded: false } : null
  return {
    tier: Object.fromEntries(t.tier),
    count: t.count,
    groups: t.groups.map((g, i) => ({ id: t.groupIds[i], nodes: g })),
    isolated: t.isolated,
    // L66（ADR-0091）：依赖深度不画带——行只定位置
    banded: false,
    ...(t.foldSpan ? { fold: t.foldSpan } : {}),
  }
}

/**
 * L66（ADR-0091）：位置函数（ADR-0090 I4 `levelPositions`）的结果交给布局——行号即层号，环组照给（画布标环），孤立节点单列；不画带。
 * 只取结构上需要的字段，A 的 `LevelPositions` 可直接传入。
 */
export function positionsToLayoutTiers(
  p: { row: ReadonlyMap<string, number>; rows: number; cycles: readonly (readonly string[])[]; isolated: readonly string[] } | null,
  cycleIds?: readonly number[],
): LayoutTiers | null {
  if (!p) return null
  if (!p.rows) return p.isolated.length ? { tier: {}, count: 0, groups: [], isolated: [...p.isolated], banded: false } : null
  return {
    tier: Object.fromEntries(p.row),
    count: p.rows,
    groups: p.cycles.map((g, i) => ({ id: cycleIds?.[i] ?? i + 1, nodes: [...g] })),
    isolated: [...p.isolated],
    banded: false,
  }
}

/**
 * C1、L66（ADR-0091）：交给布局的行——未分层的层次按位置函数（ADR-0090 I4 levelPositions：有代码事实按代码依赖，没有按声明的交互推出），
 * 环的编号取 Y4（levelTiers 的 groupIds，有代码事实时）；分层总览为 null（行由带决定）。浏览（facts.layoutTiers）、草图与 L30 量具同一个函数。
 */
export function layoutTiersOf(index: ModelIndex, view: LevelView, report: Pick<GovernanceReport, 'moduleDeps'> | null): LayoutTiers | null {
  const p = levelPositions(index, view, report)
  if (!p) return null
  const t = report ? levelTiers(index, view, report) : null
  const ids = p.cycles.map((g, i) => {
    const k = t?.groups.findIndex(x => g.some(m => x.includes(m))) ?? -1
    return k >= 0 ? t!.groupIds[k] : i + 1
  })
  return positionsToLayoutTiers(p, ids)
}
