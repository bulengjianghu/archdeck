/**
 * 带到带的一束（ADR-0087 V21⑫，原型 1 号；协调者 2026-11-19）：声明了分层的层（分层总览），带到带每个方向画一束——
 * 按种类各一条的视图边（L5）在画布上合成一条：条数相加（×N），关系、机制、同步 / 异步照合；种类不止一种时线色为混合灰。
 * 合成的这一束 ID 是 `pair:<from>=><to>`，选中键是 b:（两端是带节点）；面板（束面板）按种类、按条展开。
 * 依赖深度的行不聚合（Q2，那是模块对模块的线）；回放中不合（舞台的落点按原视图边）。纯函数，只在画布场景里用，不改投影与布局。
 * 按级常显（W1，ADR-0095 IA-3、IA-4）：没分层的普通层次同样按兄弟模块对每个方向一束——两端都是本层的子模块节点（模块、核心、「+N」占位），
 * 第二十九轮 F6（IA-70，议 W3C-1 裁「合」）：框外芯片、参与者的线同样按模块对每个方向一束（一端是芯片或参与者、另一端是本层的子模块）；
 * 共用件架上的线不合（O10 曲线，悬停才画）。走线取布局给这一组的第一条；框外的线在画布上按合成后的一条另行分轨（outsideRoutes）。
 */
import type { PositionedView } from '../layout'
import type { ViewEdge } from '@/model'

export const PAIR_EDGE = 'pair:'
export const pairEdgeId = (from: string, to: string) => `${PAIR_EDGE}${from}=>${to}`

export interface BandMerge {
  pv: PositionedView
  /** 合成的束 ID → 它合了哪些视图边 */
  merged: Map<string, string[]>
  /** 原视图边 ID → 合进的束 ID */
  into: Map<string, string>
  /** 种类不止一种的束 */
  mixedKinds: Set<string>
}

/** W1：普通层次里算「兄弟模块」的视图节点（共用件架不算）；F6（IA-70）起框外芯片与参与者也按模块对合 */
const SIBLING_ROLES: ReadonlySet<string> = new Set(['module', 'core', 'more', 'boundary', 'actor'])

const memo = new WeakMap<PositionedView, BandMerge>()

export function mergeBandEdges(pv: PositionedView): BandMerge {
  const hit = memo.get(pv)
  if (hit) return hit
  const view = pv.view
  const empty: BandMerge = { pv, merged: new Map(), into: new Map(), mixedKinds: new Set() }
  const ends = new Set(view.nodes.filter(n => (view.mode === 'layered' ? n.role === 'layer' : SIBLING_ROLES.has(n.role))).map(n => n.id))
  const groups = new Map<string, ViewEdge[]>()
  for (const e of view.edges) {
    if (!ends.has(e.from) || !ends.has(e.to)) continue
    const k = `${e.from}=>${e.to}`
    groups.set(k, [...(groups.get(k) ?? []), e])
  }
  const merged = new Map<string, string[]>()
  const into = new Map<string, string>()
  const mixedKinds = new Set<string>()
  const replace = new Map<string, ViewEdge>()
  const routes = new Map(pv.edges)
  // F6：框外的线由画布另行走线（outsideRoutes），框内那一端用布局排好的端口——合成的一束沿用这一组第一条的端口
  const ports = pv.ports ? new Map(pv.ports) : undefined
  for (const [, list] of groups) {
    if (list.length < 2) continue
    const first = list[0]
    const id = pairEdgeId(first.from, first.to)
    const modes = new Set(list.map(e => e.mode))
    const mechs: NonNullable<ViewEdge['mechs']> = {}
    for (const e of list) for (const [m, n] of Object.entries(e.mechs ?? {})) mechs[m as keyof typeof mechs] = (mechs[m as keyof typeof mechs] ?? 0) + (n ?? 0)
    const edge: ViewEdge = {
      id,
      kind: 'aggregate',
      from: first.from,
      to: first.to,
      type: first.type,
      relationIds: list.flatMap(e => e.relationIds),
      mode: modes.size === 1 ? first.mode : 'mixed',
      ...(Object.keys(mechs).length ? { mechs } : {}),
    }
    if (new Set(list.map(e => e.type)).size > 1) mixedKinds.add(id)
    merged.set(
      id,
      list.map(e => e.id),
    )
    for (const e of list) into.set(e.id, id)
    replace.set(first.id, edge)
    // 走线取这一组里布局给的第一条（布局按种类各排了一条，合成后只画一条）
    const r = list.map(e => pv.edges.get(e.id)).find(Boolean)
    if (r) routes.set(id, r)
    if (ports)
      for (const end of ['out', 'in'] as const) {
        const p = list.map(e => pv.ports!.get(`${e.id}#${end}`)).find(Boolean)
        if (p) ports.set(`${id}#${end}`, p)
      }
  }
  if (!merged.size) {
    memo.set(pv, empty)
    return empty
  }
  const edges = view.edges.flatMap(e => (replace.has(e.id) ? [replace.get(e.id)!] : into.has(e.id) ? [] : [e]))
  const out: BandMerge = { pv: { ...pv, view: { ...view, edges }, edges: routes, ...(ports ? { ports } : {}) }, merged, into, mixedKinds }
  memo.set(pv, out)
  return out
}
