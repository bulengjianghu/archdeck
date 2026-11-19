/**
 * 交给布局的输入（L28、L55、L57，ADR-0081）：按值依赖的分层（levelTiers → 行，C1）与另行走线的依赖线（本层结构视图的束、
 * 分层总览的核心跨层束 chipDeps，C2）。依赖线不进布局（L15 并集布局作废），只在排好的节点上走线。
 * 纯函数：DeskState（facts.ts 的 layoutTiers / baseLinks）与线的几何检查器（tests/layout/clarity，L30）共用，检查器量到的就是产品的布局。
 */
import { chipDeps, type GovernanceReport, type LevelTiers, type LevelView, type ModelIndex, type StructureView } from '@/model'
import { chipBundleId, type LayoutTiers, type OverlayLinks } from '@/layout/layout'

/** L28：交给布局的分层（纯数据，进缓存键）；没有层号但有孤立节点时只给孤立列 */
export function toLayoutTiers(t: LevelTiers | null): LayoutTiers | null {
  if (!t || !t.count) return t && t.isolated.length ? { tier: {}, count: 0, groups: [], isolated: t.isolated, banded: false } : null
  return {
    tier: Object.fromEntries(t.tier),
    count: t.count,
    groups: t.groups.map((g, i) => ({ id: t.groupIds[i], nodes: g })),
    isolated: t.isolated,
    banded: t.banded,
    ...(t.foldSpan ? { fold: t.foldSpan } : {}),
  }
}

/**
 * L57、C2：本层另行走线的依赖线——本层全部束（一对节点同方向一条，含只引类型、聚焦才画的），分层总览另加全部块的跨层依赖（按对合成一条）；
 * 没有代码事实时为允许边（U16）。束 ID 不变（选中键 d: 不变）。
 */
export function baseOverlayLinks(index: ModelIndex, view: LevelView, sv: StructureView, report: GovernanceReport | null): OverlayLinks {
  const link = (e: { id: string; from: string; to: string }) => ({ id: e.id, from: e.from, to: e.to })
  if (!sv.facts) return { edges: sv.edges.map(link) }
  const chips = new Set(view.nodes.filter(n => n.role === 'core' || n.role === 'shared').map(n => n.id))
  const pairs = new Map<string, { id: string; from: string; to: string }>()
  if (view.mode === 'layered' && report)
    for (const c of chipDeps(index, view, report, chips)) pairs.set(chipBundleId(c.from, c.to), { id: chipBundleId(c.from, c.to), from: c.from, to: c.to })
  const core = [...pairs.values()]
  return { edges: sv.bundles.map(b => ({ ...link(b), weight: b.files })), ...(core.length ? { core } : {}) }
}

/**
 * 过渡（ADR-0081）：表面展开随 L20a②、ADR-0036 裁决 4、5 撤掉，布局不再排端口点；facts.ts 里展开相关的计算（线 F 删呈现）
 * 暂读这个空形状，F 合入时连同 expansion 一并删除。
 */
export interface SurfaceExpansionStub {
  expand: readonly { node: string; elements: readonly string[]; from: readonly string[] | null }[]
}
