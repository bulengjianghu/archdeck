/**
 * 分层总览里选中（或悬停）一个模块时的一跳（需求 1-4「选中一跳时线沿自然方向走」，原型 3 号③④；ADR-0087 V21⑬）：
 *   投影只给出带到框外芯片的边（L4，聚焦带时才画）与核心模块之间的跨层边（O4）；聚焦一个核心模块时，它到框外芯片的线由这里从
 *   带到芯片的边里挑出落在它子树上的关系合成——每个芯片、每个方向一条（×N，种类不止一种时混合灰），ID `pair:<模块节点>=><芯片>`，
 *   单击选中这一对（b:）。走线：这些线与聚焦时出现的核心跨层边一起在排好的节点上另行走正交线（C2 routeOverlay），
 *   取代布局给核心跨层边的曲线（原型画的是直角折线）；走不出来的仍用布局给的。纯函数，不改投影与布局。
 */
import type { LevelView, ModelIndex, ViewEdge } from '@/model'
import { routeOverlay, type EdgeRoute, type PositionedView } from '../layout'
import { pairEdgeId } from './bands'

const isChip = (view: LevelView, id: string) => id.startsWith('boundary:') || view.nodes.some(n => n.id === id && n.role === 'actor')

/** 聚焦的核心模块（或架上共用件）到框外芯片的一跳：按芯片、方向合成 */
export function coreChipHops(index: ModelIndex, view: LevelView, focus: readonly string[]): { edges: ViewEdge[]; mixedKinds: Set<string> } {
  const out: ViewEdge[] = []
  const mixedKinds = new Set<string>()
  if (view.mode !== 'layered') return { edges: out, mixedKinds }
  const cores = view.nodes.filter(n => focus.includes(n.id) && (n.role === 'core' || n.role === 'shared'))
  for (const core of cores) {
    const inside = (m: string) => m === core.moduleId || !!index.pathOf.get(m)?.includes(core.moduleId)
    const groups = new Map<string, { from: string; to: string; rels: Set<string>; types: Set<ViewEdge['type']>; modes: Set<ViewEdge['mode']> }>()
    for (const e of view.edges) {
      const chip = isChip(view, e.from) ? e.from : isChip(view, e.to) ? e.to : null
      if (!chip) continue
      for (const id of e.relationIds) {
        const r = index.relations.get(id)
        if (!r) continue
        const out = inside(r.from) && !inside(r.to)
        const inn = inside(r.to) && !inside(r.from)
        if (!out && !inn) continue
        if ((out && e.to !== chip) || (inn && e.from !== chip)) continue
        const [from, to] = out ? [core.id, chip] : [chip, core.id]
        const k = `${from}=>${to}`
        const g = groups.get(k) ?? groups.set(k, { from, to, rels: new Set(), types: new Set(), modes: new Set() }).get(k)!
        g.rels.add(id)
        g.types.add(e.type)
        g.modes.add(r.mode === 'async' ? 'async' : 'sync')
      }
    }
    for (const g of groups.values()) {
      const id = pairEdgeId(g.from, g.to)
      const type = [...g.types][0]
      if (g.types.size > 1) mixedKinds.add(id)
      out.push({ id, kind: 'aggregate', from: g.from, to: g.to, type, relationIds: [...g.rels].sort(), mode: g.modes.size > 1 ? 'mixed' : [...g.modes][0] })
    }
  }
  return { edges: out, mixedKinds }
}

/** 一跳的线（核心跨层边与到芯片的线）一起另行走正交线；走不出来的不在结果里 */
export function hopRoutes(pv: PositionedView, edges: readonly ViewEdge[]): Map<string, EdgeRoute> {
  if (!edges.length) return new Map()
  return separateParallel(
    routeOverlay(
      pv,
      edges.map(e => ({ id: e.id, from: e.from, to: e.to, weight: e.relationIds.length })),
    ),
  )
}

/**
 * 同一走廊里的几条一跳线分开轨道：两条线的中段（不含接到节点的首尾两段）共线且重叠时，后一条的这一段平移一个轨距（10 px），
 * 相邻的两段跟着伸缩（正交折线平移一段仍是正交折线）。按 ID 次序处理，同样的输入同样的输出。
 */
export function separateParallel(routes: Map<string, EdgeRoute>, gap = 10): Map<string, EdgeRoute> {
  const ids = [...routes.keys()].sort()
  const placed: { a: number; b: number; at: number; vertical: boolean }[] = []
  const out = new Map(routes)
  for (const id of ids) {
    const r = out.get(id)!
    if (r.curve || r.points.length < 4) {
      for (let i = 1; i < r.points.length; i++) placed.push(seg(r.points[i - 1], r.points[i]))
      continue
    }
    const pts = r.points.map(p => ({ ...p }))
    for (let i = 2; i < pts.length - 1; i++) {
      // 中段：pts[i-1] → pts[i]（首段 0→1、末段 n-2→n-1 不动）
      let s = seg(pts[i - 1], pts[i])
      for (let k = 0; k < 4 && placed.some(o => o.vertical === s.vertical && Math.abs(o.at - s.at) < gap - 0.5 && o.a < s.b - 1 && s.a < o.b - 1); k++) {
        const d = gap * (k % 2 === 0 ? 1 : -1) * (Math.floor(k / 2) + 1)
        if (s.vertical) {
          pts[i - 1].x += d
          pts[i].x += d
        } else {
          pts[i - 1].y += d
          pts[i].y += d
        }
        s = seg(pts[i - 1], pts[i])
      }
    }
    for (let i = 1; i < pts.length; i++) placed.push(seg(pts[i - 1], pts[i]))
    out.set(id, { ...r, points: pts, ...(r.label ? { label: undefined } : {}) })
  }
  return out
}

function seg(p: { x: number; y: number }, q: { x: number; y: number }) {
  const vertical = Math.abs(p.x - q.x) < 0.5
  return vertical ? { vertical, at: p.x, a: Math.min(p.y, q.y), b: Math.max(p.y, q.y) } : { vertical, at: p.y, a: Math.min(p.x, q.x), b: Math.max(p.x, q.x) }
}
