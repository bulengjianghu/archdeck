/**
 * 定位图的排布（SL-6）：把定位图的内容换成一个普通层次的视图交给 Layout——
 * 行：指向涉及模块的邻居在上、涉及（与约定要加）的模块居中、其余邻居在下（同画布的行引擎，ADR-0081）；
 * 交互线（关系，r:）进布局；依赖线（d:）在排好的节点上另行走线（routeOverlay，同画布事实态，C2）。
 */
import { layoutView, routeOverlay, type Box, type EdgeRoute, type LayoutTiers } from '../../src/layout/layout'
import type { LevelView, SliceSpec, ViewEdge, ViewNode } from '../../src/model'
import type { SliceGeometry } from './svg'

/** 每行最多几个节点（再多就换行） */
const COLUMNS = 6

export function sliceView(spec: SliceSpec): { view: LevelView; tiers: LayoutTiers } {
  const center = new Set(spec.nodes.filter(n => n.role !== 'neighbor').map(n => n.id))
  // 只有邻居的特殊情形（不会出现）也要有中心行
  const upstream = new Set(spec.lines.filter(l => !center.has(l.from) && center.has(l.to)).map(l => l.from))
  const row = (id: string) => (center.has(id) ? 1 : upstream.has(id) ? 0 : 2)
  const used = [...new Set(spec.nodes.map(n => row(n.id)))].sort()
  const tier: Record<string, number> = {}
  for (const n of spec.nodes) tier[n.id] = used.indexOf(row(n.id))
  const nodes: ViewNode[] = spec.nodes.map(n => ({
    id: n.id,
    moduleId: n.id,
    name: n.name,
    role: 'module',
    hasChildren: false,
    ...(n.role !== 'neighbor' ? { core: true as const } : {}),
  }))
  const edges: ViewEdge[] = spec.lines
    .filter(l => l.kind === 'relation')
    .map(l => ({ id: l.anchor, kind: 'direct', from: l.from, to: l.to, type: 'commands', relationIds: [l.anchor], mode: 'sync' }))
  return {
    view: { mode: 'graph', parentId: 'slice', parentName: spec.title, nodes, edges },
    tiers: { tier, count: used.length, groups: [], isolated: [] },
  }
}

export async function layoutSlice(spec: SliceSpec): Promise<SliceGeometry> {
  const { view, tiers } = sliceView(spec)
  const pv = await layoutView(view, { bandColumns: COLUMNS }, tiers)
  const lines = new Map<string, EdgeRoute>()
  for (const l of spec.lines) {
    const r = l.kind === 'relation' ? pv.edges.get(l.anchor) : undefined
    if (r) lines.set(l.anchor, r)
  }
  const deps = routeOverlay(
    pv,
    spec.lines
      .filter(l => l.kind === 'dep')
      .map(l => ({ id: l.anchor, from: l.from, to: l.to, ...(l.label ? { label: { w: l.label.length * 11 + 8, h: 16 } } : {}) })),
  )
  for (const [id, r] of deps) lines.set(id, r)
  const nodes = new Map<string, Box>([...pv.nodes].filter(([id]) => spec.nodes.some(n => n.id === id)))
  return { nodes, lines }
}
