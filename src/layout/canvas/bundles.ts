/**
 * 选中按层收束（ADR-0091 L68–L71，第二十七轮 2-2；取代 ADR-0087 V21⑬⑯ 的逐条直角折线与 hops.ts 的芯片一跳）。
 * 分层总览里选中（或悬停）一个模块时，它与本层别的节点之间的关系按「对端在哪」收成线：
 *   对端在另一个层模块（带）里、相关模块 ≥ 2：每个方向一束，落到那条带的边上，标签「×N · k 个模块」；带里相关模块亮起、节点右上角 ×n；
 *   只有 1 个相关模块：一根直接画到那个模块（它在「+N」里就画到「+N」上），线上不写数（数在节点的 ×n 上，D6）；
 *   同一层（同一条带）：逐条到模块（走带内留白，routeOverlay 的同排绕行）；
 *   框外芯片：每个芯片每个方向一根；参与者：每个参与者每个方向一根（逐条）。
 * 回放不收束（调用方不调）；没选中时带到带每个方向一束（bands.ts V21⑫）不变。父模块没分层时不收束（视图边本来就是模块对模块，L69）。
 * 对照态：一束的样子取成员关系所在线里最重的结论（违规 > 无承载 > 缺段 > 未解释 > 对得上，L71）。
 * 单击一束（b:<from>=><to>，V18 pairKey）：这一束散成逐条线（focus ↔ 每个成员节点）。纯函数，不改投影与布局。
 */
import { mapEndpoint, type LevelView, type ModelIndex, type ViewEdge } from '@/model'
import type { Box, EdgeRoute, PositionedView } from '../layout'
import { BAND, bandLines, bandTextBoxes, isRootBands } from '../layered'
import { pairEdgeId } from './bands'
import type { ContrastLines, EdgeContrast } from './contrast'

export type BundlePeer = 'band' | 'module' | 'more' | 'chip' | 'actor'
export type BundleWorst = 'violation' | 'none' | 'partial' | 'undescribed' | 'ok' | 'unjudged'

export interface SelectionBundle {
  /** 画布边 ID：同 pairEdgeId(from, to)（`pair:<from>=><to>`）；选中键 b:<from>=><to>（V18 pairKey） */
  id: string
  from: string
  to: string
  /** 选中节点一侧为 focus，另一端为 peer */
  focus: string
  peer: string
  peerKind: BundlePeer
  dir: 'out' | 'in'
  /** 这一束的全部关系（主张、对照态） */
  relationIds: string[]
  /** 事实态的依赖键（本实现事实态走结构视角的跨层依赖，这里恒为空，见报告「议」） */
  depKeys: string[]
  /** 对端带里相关的视图节点 → 关系条数；peerKind 为 band 时成员 ≥ 1 个节点、≥ 2 个模块，否则只一个 */
  members: { node: string; count: number }[]
  /** ×N 与 k（k = 相关的模块数，「+N」里的按模块计） */
  count: number
  modules: number
  /** 收成一束（peerKind band）还是一根到单个对端；单根不写数 */
  collapsed: boolean
  /** 对照态：成员里最重的结论（同 contrastLines 的档） */
  worst?: BundleWorst
  mixedKinds: boolean
}

export interface BundleScene {
  bundles: SelectionBundle[]
  /** 节点右上角的 ×n：视图节点 → 和选中节点之间的关系条数（两个方向合计；芯片、参与者不标） */
  nodeCounts: Map<string, number>
  /** 当前被散开的那一束（选中 b: 且这一束是 collapsed 时）：散开后的逐条边 */
  expanded: { bundle: string; edges: ViewEdge[] } | null
}

const EMPTY: BundleScene = { bundles: [], nodeCounts: new Map(), expanded: null }

/** 分层总览里能收束的聚焦节点：带内露出的模块与架上共用件 */
export const bundleFocusable = (view: LevelView, id: string): boolean =>
  view.mode === 'layered' && view.nodes.some(n => n.id === id && (n.role === 'core' || n.role === 'shared'))

/**
 * 选中一束（b:<a>=><b>）时，它的聚焦端：prefer（选中这一束之前聚焦的模块）是一端就用它；否则两端里是带内模块 / 共用件的那一端
 * （两端都是时取 from——只在刷新还原、没有上一次聚焦时出现）；都不是为 null
 */
export function bundleFocusOfPair(view: LevelView, pair: string, prefer?: string | null): string | null {
  const [a, b] = pair.split('=>')
  // 审核 M3：两端都能聚焦时（进来的单根线、同层线），沿用选中这一束之前聚焦的那一端，不跳到对端
  if (prefer && (prefer === a || prefer === b) && bundleFocusable(view, prefer)) return prefer
  if (bundleFocusable(view, a)) return a
  if (bundleFocusable(view, b)) return b
  return null
}

/** 关系端点（模块或参与者 ID）→ 本层的视图节点，以及它在带内落到的「模块」（k 的计数单位） */
function resolver(index: ModelIndex, view: LevelView) {
  const present = new Map(view.nodes.map(n => [n.id, n]))
  // 「+N」占位不是视图节点：带有折叠（或临时展开出「收起」）时布局才放它（layered.ts hasChip、moreChipId）——按视图判断，不依赖坐标（审核 F2：面板与画布同一个函数）
  const chips = new Set((view.bands ?? []).filter(b => b.hiddenCount > 0 || !!b.expanded).map(b => `more:${b.layerId}`))
  const more = (band: string) => (chips.has(`more:${band}`) ? `more:${band}` : band)
  const parentPath = index.pathOf.get(view.parentId)
  const depth = (parentPath?.length ?? 1) - 1
  const bandIds = new Set((view.bands ?? []).map(b => b.layerId))
  const shown = (id: string | undefined) => {
    const n = id ? present.get(id) : undefined
    return !!n && (n.role === 'core' || n.role === 'shared')
  }
  return (m: string): { node: string; module: string } | null => {
    if (index.actors.has(m)) return present.has(m) ? { node: m, module: m } : null
    const e = mapEndpoint(index, view.parentId, m)
    if (e.kind === 'external') return present.has(`boundary:${e.node}`) ? { node: `boundary:${e.node}`, module: e.node } : null
    if (e.kind !== 'local') return null
    const path = index.pathOf.get(m) ?? []
    const c = path[depth + 1]
    // 多成员带（旧写法）：带内露出的就是这个子模块
    if (shown(c)) return { node: c, module: c }
    if (bandIds.has(c)) {
      const g = path[depth + 2]
      if (!g) return { node: c, module: c }
      if (shown(g)) return { node: g, module: g }
      return { node: more(c), module: g }
    }
    const band = view.alias?.[c]
    if (band) return { node: more(band), module: c }
    return present.has(c) ? { node: c, module: c } : null
  }
}

/** 视图节点所在的带（带节点 ID）；芯片、参与者为 null */
function bandOfNode(view: LevelView, id: string): string | null {
  if ((view.bands ?? []).some(b => b.layerId === id)) return id
  if (id.startsWith('more:')) return id.slice('more:'.length)
  return view.nodes.find(n => n.id === id)?.layerId ?? null
}

function kindOf(view: LevelView, id: string): BundlePeer {
  if (id.startsWith('boundary:')) return 'chip'
  if (id.startsWith('more:')) return 'more'
  const n = view.nodes.find(x => x.id === id)
  if (n?.role === 'actor') return 'actor'
  if (n?.role === 'layer') return 'band'
  return 'module'
}

const WORST: readonly BundleWorst[] = ['violation', 'none', 'partial', 'undescribed', 'ok', 'unjudged']
function worstOf(c: EdgeContrast): BundleWorst {
  if (c.violations - c.knownViolations > 0) return 'violation'
  if (c.none > 0) return 'none'
  if (c.partial > 0) return 'partial'
  if (c.undescribed > 0) return 'undescribed'
  if (c.unjudged >= c.total && c.total > 0) return 'unjudged'
  return 'ok'
}

/** L71：束的结论 → 画布线的对照样子（同 contrastLines 的 look；违规挂违规徽标） */
export function worstLook(w: BundleWorst): { look: 'quiet' | 'hollow' | 'gap' | 'diff' | 'unjudged'; violation?: 'new' } {
  switch (w) {
    case 'violation':
      return { look: 'diff', violation: 'new' }
    case 'none':
      return { look: 'hollow' }
    case 'partial':
      return { look: 'gap' }
    case 'undescribed':
      return { look: 'diff' }
    case 'unjudged':
      return { look: 'unjudged' }
    default:
      return { look: 'quiet' }
  }
}

/**
 * I5：选中（或悬停）节点 focus 的收束。focus 不是分层总览里的带内模块 / 共用件时为空。
 * lens 为 contrast 且给了 contrast 时算每束的最重结论；opts.selected 为选中的 b: 键（`<from>=><to>`），命中一束时散开它。
 */
export function selectionBundles(
  index: ModelIndex,
  pv: Pick<PositionedView, 'view'>,
  focus: string,
  lens: 'claim' | 'contrast' | 'fact',
  opts: { selected?: string | null; contrast?: ContrastLines | null } = {},
): BundleScene {
  const view = pv.view
  if (!bundleFocusable(view, focus)) return EMPTY
  const focusNode = view.nodes.find(n => n.id === focus)!
  const fm = focusNode.moduleId
  const inside = (m: string) => m === fm || !!index.pathOf.get(m)?.includes(fm)
  const resolve = resolver(index, view)
  const focusBand = bandOfNode(view, focus)
  // 关系范围：本层投影画得到的关系（视图边、核心跨层边、共用件的边），另加同一条带里的（投影不画带内关系，O4）
  const drawn = new Set([...view.edges, ...(view.coreEdges ?? []), ...(view.shelfEdges ?? [])].flatMap(e => e.relationIds))
  type Acc = { dir: 'out' | 'in'; peer: string; band: string | null; rels: string[]; mods: Set<string>; byNode: Map<string, string[]> }
  const groups = new Map<string, Acc>()
  for (const r of index.model.relations) {
    const a = inside(r.from)
    const b = inside(r.to)
    if (a === b) continue
    const other = a ? r.to : r.from
    const hit = resolve(other)
    if (!hit || hit.node === focus) continue
    const pb = bandOfNode(view, hit.node)
    if (!drawn.has(r.id) && !(pb && pb === focusBand)) continue
    const dir = a ? 'out' : 'in'
    const kind = kindOf(view, hit.node)
    const cross = kind !== 'chip' && kind !== 'actor' && !!pb && pb !== focusBand
    const key = cross ? `${dir}|band:${pb}` : `${dir}|${hit.node}`
    const g = groups.get(key) ?? groups.set(key, { dir, peer: cross ? pb! : hit.node, band: pb, rels: [], mods: new Set(), byNode: new Map() }).get(key)!
    g.rels.push(r.id)
    g.mods.add(hit.module)
    g.byNode.set(hit.node, [...(g.byNode.get(hit.node) ?? []), r.id])
  }

  // 对照态：关系 → 它所在的线的对照（视图边优先，同 levelContrast 的口径）
  const contrastOfRel = new Map<string, EdgeContrast>()
  if (lens === 'contrast' && opts.contrast)
    // 审核 M2：先取模块对模块的线（核心跨层边、共用件的边），带对带的视图边最后——带对带边合了整条带的关系，别的模块的违规不能挂到本束上
    for (const e of [...(view.coreEdges ?? []), ...(view.shelfEdges ?? []), ...view.edges]) {
      const c = opts.contrast.edges.get(e.id)
      if (c) for (const id of e.relationIds) if (!contrastOfRel.has(id)) contrastOfRel.set(id, c)
    }

  const bundles: SelectionBundle[] = []
  const nodeCounts = new Map<string, number>()
  const edgeOf = (ids: readonly string[]): { type: ViewEdge['type']; mode: ViewEdge['mode']; mixed: boolean } => {
    const types = new Set(ids.map(id => index.relations.get(id)?.type).filter(Boolean))
    const modes = new Set(ids.map(id => (index.relations.get(id)?.mode === 'async' ? 'async' : 'sync')))
    return {
      type: ([...types][0] ?? 'calls') as ViewEdge['type'],
      mode: modes.size > 1 ? 'mixed' : ([...modes][0] as ViewEdge['mode']),
      mixed: types.size > 1,
    }
  }
  for (const g of [...groups.values()].sort((p, q) => (p.dir + p.peer < q.dir + q.peer ? -1 : 1))) {
    const crossBand = g.band !== null && g.band !== focusBand && g.peer === g.band && kindOf(view, g.peer) === 'band'
    const collapsed = crossBand && g.mods.size >= 2
    // 只有一个相关模块：画到那个模块（在「+N」里画到「+N」上）
    const peer = collapsed || !crossBand ? g.peer : [...g.byNode.keys()][0]
    const [from, to] = g.dir === 'out' ? [focus, peer] : [peer, focus]
    const relationIds = [...new Set(g.rels)].sort()
    const worst =
      lens === 'contrast' && opts.contrast
        ? relationIds
            .map(id => contrastOfRel.get(id))
            .filter((c): c is EdgeContrast => !!c)
            .map(worstOf)
            .sort((p, q) => WORST.indexOf(p) - WORST.indexOf(q))[0]
        : undefined
    const info = edgeOf(relationIds)
    bundles.push({
      id: pairEdgeId(from, to),
      from,
      to,
      focus,
      peer,
      peerKind: collapsed ? 'band' : kindOf(view, peer),
      dir: g.dir,
      relationIds,
      depKeys: [],
      members: [...g.byNode].map(([node, ids]) => ({ node, count: ids.length })),
      count: relationIds.length,
      modules: g.mods.size,
      collapsed,
      ...(worst ? { worst } : {}),
      mixedKinds: info.mixed,
    })
    const kind = kindOf(view, peer)
    if (kind !== 'chip' && kind !== 'actor') for (const [node, ids] of g.byNode) nodeCounts.set(node, (nodeCounts.get(node) ?? 0) + ids.length)
  }

  let expanded: BundleScene['expanded'] = null
  const sel = opts.selected ? bundles.find(b => b.id === pairEdgeId(...(opts.selected!.split('=>') as [string, string]))) : undefined
  if (sel?.collapsed) {
    const byNode = groups.get(`${sel.dir}|band:${sel.peer}`)?.byNode ?? new Map<string, string[]>()
    expanded = {
      bundle: sel.id,
      edges: [...byNode].map(([node, ids]) => {
        const [from, to] = sel.dir === 'out' ? [focus, node] : [node, focus]
        const info = edgeOf(ids)
        return { id: pairEdgeId(from, to), kind: 'aggregate' as const, from, to, type: info.type, relationIds: [...ids].sort(), mode: info.mode }
      }),
    }
  }
  return { bundles, nodeCounts, expanded }
}

/**
 * 审核 F2（Codex 85）：一对视图节点（选中键 b:<a>=><b>）在画布上那一束（或散开后的一根）的全部关系——与画布同一个函数、同一份 relationIds，
 * 束面板读它，面板列出的成员与画布那一束是同一个集合。不是收束里的一束（没分层的层次、带到带的线等）为 null，调用方按投影边取。
 * prefer 为选中这一束之前聚焦的模块（同画布 M3）；没有时按 bundleFocusOfPair 取
 */
export function bundleRelations(index: ModelIndex, view: LevelView, pair: string, prefer?: string | null): string[] | null {
  const focus = bundleFocusOfPair(view, pair, prefer ?? null)
  if (!focus) return null
  const id = `pair:${pair}`
  const scene = selectionBundles(index, { view }, focus, 'claim', { selected: pair })
  const hit = scene.bundles.find(b => b.id === id)
  if (hit) return hit.relationIds
  // 散开后的一根（成员 ↔ 聚焦）：在散开它的那一束里找
  for (const b of scene.bundles.filter(x => x.collapsed)) {
    const sub = selectionBundles(index, { view }, focus, 'claim', { selected: `${b.from}=>${b.to}` }).expanded
    const e = sub?.edges.find(x => x.id === id)
    if (e) return e.relationIds
  }
  return null
}

/** 一束 → 画布上的视图边（合成边，kind aggregate；ID 同束） */
export function bundleViewEdge(index: ModelIndex, b: SelectionBundle): ViewEdge {
  const types = new Set(b.relationIds.map(id => index.relations.get(id)?.type).filter(Boolean))
  const modes = new Set(b.relationIds.map(id => (index.relations.get(id)?.mode === 'async' ? 'async' : 'sync')))
  return {
    id: b.id,
    kind: 'aggregate',
    from: b.from,
    to: b.to,
    type: ([...types][0] ?? 'calls') as ViewEdge['type'],
    relationIds: b.relationIds,
    mode: modes.size > 1 ? 'mixed' : ([...modes][0] as ViewEdge['mode']),
  }
}

/** 束的标签头：收成一束写「×N · k 个模块」，单根不写数（D6） */
export const bundleHead = (b: Pick<SelectionBundle, 'collapsed' | 'count' | 'modules'>): string => (b.collapsed ? `×${b.count} · ${b.modules} 个模块` : '')

/**
 * L72（ADR-0091，高保真 D3、D4）：跨层的线（收成一束的，或只到另一层里一个模块的）专用走线——
 *   从选中节点朝对端的一侧（对端在上走顶边、在下走底边）出，端口沿这一侧错开；
 *   对端那一行紧挨着：竖直直达（对端是带时落在带边上与端口同一个 x；是模块时在两行之间的空隙里拐到它的 x）；
 *   中间隔着别的行：先到本行外侧的空隙，沿父模块框内侧左沿绕过中间的行（不从别的节点下面穿过），再到对端那一行近侧的空隙、拐到对端。
 *   线不压带的文字区（根层带头一行、非根层的标签列与「可依赖」列）：落点 x 让开文字区；从本带带头一行底下出时，先在带头与块之间横移到文字区外再竖直出去。
 *   同一对端两个方向各一根时，落点左右错开 6。标签放在两行之间的那一段上（隔行的放在近对端的那一段）。
 * 同层、框外芯片、参与者的线不归这里（routeOverlay）。纯函数；走不出来（缺坐标）的不在结果里。
 */
export function bundleRoutes(
  pv: PositionedView,
  edges: readonly { id: string; from: string; to: string; focus: string; peer: string; spread?: boolean }[],
): Map<string, EdgeRoute> {
  const out = new Map<string, EdgeRoute>()
  const view = pv.view
  const lines = bandLines(view.bands ?? [])
  const root = isRootBands(view)
  const bandBox = new Map((view.bands ?? []).map(b => [b.layerId, b] as const))
  const texts = (band: string): Box[] => {
    const b = bandBox.get(band)
    const box = pv.nodes.get(band)
    return b && box ? bandTextBoxes(box, !!(b.shelf?.length || b.hiddenCount), root) : []
  }
  /**
   * x 落在带的文字区里（这一侧的竖段会穿过它）时挪到最近的空处。
   * 根层并列的窄带：带头一行（带名、状态、待确认、模块数、层内 N）几乎被字占满、估宽不准，不在这一行里找空隙——挪到与邻带之间的间距里，
   * 竖段沿带的侧边走，不进带头一行（验收 80 号 06b，D3）；单独一行的宽带照文字区估宽找空处
   */
  const freeX = (band: string | null, x: number, side: 'top' | 'bottom', k = 0, lane?: { i: number; n: number }): number => {
    if (!band) return x
    const box = pv.nodes.get(band)!
    // 同一条带侧边外的几根线各占一条轨（0、-5、+5、-10、+10），竖段不叠
    if (root && side === 'top' && parallel(band)) {
      // 一组线按次序排轨（审核 X1：散开的逐条线各走一条，单调排开不交叉；轨距 4，最多占间距的 2/3）
      if (lane && lane.n > 1) {
        const g = sideX(band, x)
        const step = Math.min(4, (BAND.colGap * 0.66) / (lane.n - 1))
        const dir = g >= x ? 1 : -1
        return g + dir * (lane.i - (lane.n - 1) / 2) * step
      }
      return sideX(band, x) + (k % 2 === 1 ? -1 : 1) * Math.min(2, Math.ceil(k / 2)) * 5
    }
    return columnFree(band, box, x, side)
  }
  /** 落在带边上的点让开已有的线头（带到带的线等，箭头不叠，L30②）：每次挪 10，不出带 */
  const avoidEnds = (band: string, x: number, side: 'top' | 'bottom'): number => {
    const box = pv.nodes.get(band)!
    const y = side === 'top' ? box.y : box.y + box.h
    const ends = [...pv.edges.values()].flatMap(r => [r.points[0], r.points[r.points.length - 1]]).filter(p => p && Math.abs(p.y - y) < 1)
    let out = x
    for (let n = 0; n < 8 && ends.some(p => Math.abs(p.x - out) < 8); n++) out = Math.min(box.x + box.w - 12, out + 10)
    return out
  }
  /** 并列的带（一行不止一条）：带头一行几乎被字占满 */
  const parallel = (band: string) => (lines.find(l => l.includes(band))?.length ?? 1) > 1
  /** 并列带的侧边外：与左右邻带之间的间距正中（框留白里有参与者的线，不用），取近的一边 */
  const sideX = (band: string, x: number): number => {
    const box = pv.nodes.get(band)!
    const line = lines.find(l => l.includes(band)) ?? [band]
    const k = line.indexOf(band)
    const gaps = [
      ...(k > 0 ? [(pv.nodes.get(line[k - 1])!.x + pv.nodes.get(line[k - 1])!.w + box.x) / 2] : []),
      ...(k < line.length - 1 ? [(box.x + box.w + pv.nodes.get(line[k + 1])!.x) / 2] : []),
    ]
    return gaps.sort((a, b) => Math.abs(a - x) - Math.abs(b - x))[0]
  }
  const columnFree = (band: string, box: Box, x: number, side: 'top' | 'bottom'): number => {
    const hit = texts(band).filter(t => x >= t.x - 4 && x <= t.x + t.w + 4 && (side === 'top' ? t.y <= box.y + 4 : t.y + t.h >= box.y + box.h - 4))
    if (!hit.length) return x
    const t = hit[0]
    const right = t.x + t.w + 10
    const left = t.x - 10
    return right <= box.x + box.w - 10 && (Math.abs(right - x) <= Math.abs(left - x) || left < box.x + 10) ? columnFree(band, box, right, side) : left
  }
  const lineOf = (node: string) => {
    const band = bandOfNode(view, node)
    return band ? lines.findIndex(l => l.includes(band)) : -1
  }
  const span = (k: number) => {
    const boxes = lines[k].map(id => pv.nodes.get(id)).filter((b): b is NonNullable<typeof b> => !!b)
    return { top: Math.min(...boxes.map(b => b.y)), bottom: Math.max(...boxes.map(b => b.y + b.h)) }
  }
  const frame = pv.parentFrame
  type Item = { id: string; f: string; p: string; reverse: boolean; side: 'top' | 'bottom'; lf: number; lp: number; xT: number; spread: boolean }
  const items: Item[] = []
  for (const e of edges) {
    const fb = pv.nodes.get(e.focus)
    const pb = pv.nodes.get(e.peer)
    const lf = lineOf(e.focus)
    const lp = lineOf(e.peer)
    if (!fb || !pb || lf < 0 || lp < 0) continue
    // 同一行：只有并列的另一条带归这里（同一条带里的逐条线归 routeOverlay），从下方的空隙过去
    if (lf === lp && bandOfNode(view, e.focus) === bandOfNode(view, e.peer)) continue
    items.push({
      id: e.id,
      f: e.focus,
      p: e.peer,
      reverse: e.from !== e.focus,
      side: lp < lf ? 'top' : 'bottom',
      lf,
      lp,
      xT: pb.x + pb.w / 2,
      spread: !!e.spread,
    })
  }
  const twoWay = new Set(items.filter(a => items.some(b => b !== a && b.f === a.f && b.p === a.p)).map(a => a.id))
  // 端口：同一节点同一侧按对端的横向位置排（隔行的走左沿，排最左），间距 12
  const groups = new Map<string, Item[]>()
  for (const it of items) groups.set(`${it.f}\n${it.side}`, [...(groups.get(`${it.f}\n${it.side}`) ?? []), it])
  let corridor = 0
  for (const group of groups.values()) {
    const fb = pv.nodes.get(group[0].f)!
    const ownBand = bandOfNode(view, group[0].f)
    const key = (it: Item) => (Math.abs(it.lp - it.lf) > 1 ? -1e6 : it.xT)
    const sorted = [...group].sort((a, b) => key(a) - key(b) || (a.id < b.id ? -1 : 1))
    const step = Math.min(12, (fb.w - 16) / Math.max(1, sorted.length))
    sorted.forEach((it, i) => {
      const pb = pv.nodes.get(it.p)!
      // 底边的端口排在左边约三成处：同一条带里的逐条线（routeOverlay）从底边中间出，两者不叠
      const at = it.side === 'bottom' ? fb.x + fb.w * 0.3 : fb.x + fb.w / 2
      const spreadPort = Math.max(fb.x + 6, at + (i - (sorted.length - 1) / 2) * step)
      // 散开的逐条线、端口落在本带文字区底下时（要在带头与块之间横移）：共用一根主干出带，到空隙里再分开（7、8 根不在带头底下挤）
      // 审核 X1：散开的逐条线不再共用主干——各自的端口、各自的横移高度、各自的轨，按次序嵌套（端口靠外的走得高、轨靠外），读起来是几根线
      const jogs = !!ownBand && ownBand !== it.f && freeX(ownBand, at, it.side) !== at
      const port = spreadPort
      const up = it.side === 'top'
      const y0 = up ? fb.y : fb.y + fb.h
      const own = span(it.lf)
      const yExit = up ? own.top - 12 - i * 8 : own.bottom + 12 + i * 8
      // 带内换了行、这一侧挡着别的块：从侧边出到块间的竖巷（间距一半处）再竖直出去
      const bandEdgeY = ownBand && pv.nodes.get(ownBand) ? (up ? pv.nodes.get(ownBand)!.y : pv.nodes.get(ownBand)!.y + pv.nodes.get(ownBand)!.h) : y0
      const blocked = [...pv.nodes].some(
        ([id, b]) =>
          id !== it.f &&
          !bandBox.has(id) &&
          port > b.x &&
          port < b.x + b.w &&
          (up ? b.y + b.h <= fb.y && b.y + b.h > bandEdgeY : b.y >= fb.y + fb.h && b.y < bandEdgeY),
      )
      // 从本带的文字区下面出：在块与文字区之间横移到文字区外
      const free = ownBand && ownBand !== it.f ? freeX(ownBand, port, it.side, i, jogs && sorted.length > 1 ? { i, n: sorted.length } : undefined) : port
      const ym = fb.y + fb.h / 2 + (i - (sorted.length - 1) / 2) * 4
      const x0 = blocked ? fb.x + fb.w + 3 : free
      const lead = blocked
        ? [
            { x: fb.x + fb.w, y: ym },
            { x: x0, y: ym },
          ]
        : x0 === port
          ? [{ x: port, y: y0 }]
          : (() => {
              // 轨在端口右边时，端口靠左的线横移得高（不压过右边端口的竖段）；轨在左边时反过来。高度在带头与块之间（约 16 px）里分
              const n = sorted.length
              const right = x0 >= port
              const rank = right ? n - 1 - i : i
              const gap = Math.min(3, 14 / Math.max(1, n - 1))
              const yJog = up ? fb.y - 5 - rank * gap : fb.y + fb.h + 5 + rank * gap
              return [
                { x: port, y: y0 },
                { x: port, y: yJog },
                { x: x0, y: yJog },
              ]
            })()
      const band = bandBox.has(it.p)
      const sameLine = it.lf === it.lp
      const peerSide = up || sameLine ? 'bottom' : 'top'
      const inside = x0 >= pb.x + 12 && x0 <= pb.x + pb.w - 12
      const nudge = twoWay.has(it.id) ? (it.reverse ? -6 : 6) : 0
      const xT0 = band && inside ? x0 : band ? Math.min(Math.max(x0, pb.x + 24), pb.x + pb.w - 24) : pb.x + pb.w / 2 + nudge
      // 落在带边上（根层带头一行之上的边）不进带头，不用挪；非根层的标签列、「可依赖」列让开
      const xT = band && !root ? freeX(it.p, xT0, peerSide) : band ? avoidEnds(it.p, xT0, peerSide) : xT0
      const yT = up || sameLine ? pb.y + pb.h : pb.y
      // 对端是带里的模块、落点在那条带的文字区底下：在空隙里先到文字区外，进带后在带头与块之间横移到它（与出发一侧对称，D3）
      const peerBand = band ? null : bandOfNode(view, it.p)
      const freeT = peerBand && peerBand !== it.p ? freeX(peerBand, xT, peerSide, i + 1) : xT
      const tail =
        freeT === xT
          ? [{ x: xT, y: yT }]
          : (() => {
              const yJog = peerSide === 'top' ? pb.y - 7 : pb.y + pb.h + 7
              return [
                { x: freeT, y: yJog },
                { x: xT, y: yJog },
                { x: xT, y: yT },
              ]
            })()
      const xIn = freeT
      let pts: { x: number; y: number }[]
      let label: { x: number; y: number }
      if (sameLine) {
        pts = [...lead, { x: x0, y: yExit }, { x: xIn, y: yExit }, ...tail]
        label = { x: (x0 + xIn) / 2, y: yExit }
      } else if (Math.abs(it.lp - it.lf) === 1) {
        const near = span(it.lp)
        const gapMid = up ? (near.bottom + own.top) / 2 : (own.bottom + near.top) / 2
        if (Math.abs(xIn - x0) < 0.5) {
          pts = [...lead, ...tail]
          label = { x: x0, y: gapMid }
        } else {
          pts = [...lead, { x: x0, y: yExit }, { x: xIn, y: yExit }, ...tail]
          label = { x: (x0 + xIn) / 2, y: yExit }
        }
      } else {
        const near = span(it.lp)
        const yEnter = up ? near.bottom + 12 + i * 8 : near.top - 12 - i * 8
        // 框内侧左沿：父模块框左线与最左的带之间的留白正中，几根时各让 6
        const minX = Math.min(...(view.bands ?? []).flatMap(b => (pv.nodes.get(b.layerId) ? [pv.nodes.get(b.layerId)!.x] : [])))
        const left = frame ? frame.x : minX - 20
        const cx = (left + minX) / 2 - corridor * 6
        corridor++
        pts = [...lead, { x: x0, y: yExit }, { x: cx, y: yExit }, { x: cx, y: yEnter }, { x: xIn, y: yEnter }, ...tail]
        label = { x: (cx + xIn) / 2, y: yEnter }
      }
      out.set(it.id, { points: it.reverse ? [...pts].reverse() : pts, label })
    })
  }
  return out
}

/**
 * L72（ADR-0091，高保真 D5）：同一条带里的逐条线走带内留白——紧挨着的邻居（同一排、中间没有别的块）横着直连；
 * 隔着别的块的从底边右半出、在这一排块的下沿与带底之间的留白里走、从对端底边进（一个对端一条轨，间距 6）。
 * 不在同一排的（带内换了行）不归这里（routeOverlay）。
 */
export function sameBandRoutes(
  pv: PositionedView,
  edges: readonly { id: string; from: string; to: string; focus: string; peer: string }[],
): Map<string, EdgeRoute> {
  const out = new Map<string, EdgeRoute>()
  const view = pv.view
  const items = edges.filter(e => {
    const a = pv.nodes.get(e.focus)
    const b = pv.nodes.get(e.peer)
    const band = bandOfNode(view, e.focus)
    return a && b && band && band !== e.focus && band === bandOfNode(view, e.peer)
  })
  // 带内换了排（缺省列数下「+N」排到第二排）：在两排之间的缝里走——横向重叠就竖直直连，否则在缝里拐到对端的 x
  const rim = (id: string) => !!view.nodes.find(n => n.id === id)?.rim
  const nextRow = (x: { focus: string; peer: string }) => {
    const a = pv.nodes.get(x.focus)!
    const b = pv.nodes.get(x.peer)!
    const gap = b.y > a.y ? b.y - (a.y + a.h) : a.y - (b.y + b.h)
    return Math.abs(a.y - b.y) >= 0.5 && gap >= 0 && gap <= 10 && !rim(x.focus) && !rim(x.peer)
  }
  for (const e of items.filter(nextRow)) {
    const a = pv.nodes.get(e.focus)!
    const b = pv.nodes.get(e.peer)!
    const reverse = e.from !== e.focus
    const down = b.y > a.y
    const [y0, y1] = down ? [a.y + a.h, b.y] : [a.y, b.y + b.h]
    const lo = Math.max(a.x, b.x) + 6
    const hi = Math.min(a.x + a.w, b.x + b.w) - 6
    const shift = reverse ? -4 : 4
    let pts: { x: number; y: number }[]
    if (hi >= lo) {
      const x = (lo + hi) / 2 + shift
      pts = [
        { x, y: y0 },
        { x, y: y1 },
      ]
    } else {
      const gy = (y0 + y1) / 2
      const x0 = a.x + a.w / 2 + shift
      const x1 = b.x + b.w / 2 + shift
      pts = [
        { x: x0, y: y0 },
        { x: x0, y: gy },
        { x: x1, y: gy },
        { x: x1, y: y1 },
      ]
    }
    out.set(e.id, { points: reverse ? [...pts].reverse() : pts, label: { x: (pts[0].x + pts[pts.length - 1].x) / 2, y: (y0 + y1) / 2 } })
  }
  items.splice(0, items.length, ...items.filter(x => Math.abs(pv.nodes.get(x.focus)!.y - pv.nodes.get(x.peer)!.y) < 0.5 && !rim(x.focus) && !rim(x.peer)))
  const twoWay = new Set(items.filter(a => items.some(b => b !== a && b.focus === a.focus && b.peer === a.peer)).map(a => a.id))
  const byFocus = new Map<string, typeof items>()
  for (const e of items) byFocus.set(e.focus, [...(byFocus.get(e.focus) ?? []), e])
  for (const group of byFocus.values()) {
    const fb = pv.nodes.get(group[0].focus)!
    const row = [...pv.nodes].filter(([id, b]) => id !== group[0].focus && Math.abs(b.y - fb.y) < 0.5 && !(view.bands ?? []).some(x => x.layerId === id))
    const between = (b: Box) => row.some(([, o]) => o !== b && o.x > Math.min(fb.x, b.x) && o.x < Math.max(fb.x, b.x))
    const under = group
      .filter(e => between(pv.nodes.get(e.peer)!))
      .sort((p, q) => Math.abs(pv.nodes.get(p.peer)!.x - fb.x) - Math.abs(pv.nodes.get(q.peer)!.x - fb.x))
    const bottom = Math.max(fb.y + fb.h, ...row.map(([, b]) => b.y + b.h))
    for (const e of group) {
      const pb = pv.nodes.get(e.peer)!
      const reverse = e.from !== e.focus
      const nudge = twoWay.has(e.id) ? (reverse ? 5 : -5) : 0
      let pts: { x: number; y: number }[]
      const k = under.indexOf(e)
      if (k < 0) {
        const right = pb.x > fb.x
        const y = fb.y + fb.h / 2 + nudge
        pts = [
          { x: right ? fb.x + fb.w : fb.x, y },
          { x: right ? pb.x : pb.x + pb.w, y },
        ]
      } else {
        const x0 = fb.x + fb.w * 0.65 + k * 8
        const y = bottom + 6 + k * 6
        const xT = pb.x + pb.w / 2 + nudge
        pts = [
          { x: x0, y: fb.y + fb.h },
          { x: x0, y },
          { x: xT, y },
          { x: xT, y: pb.y + pb.h },
        ]
      }
      const label = pts.length === 2 ? { x: (pts[0].x + pts[1].x) / 2, y: pts[0].y } : { x: (pts[1].x + pts[2].x) / 2, y: pts[1].y }
      out.set(e.id, { points: reverse ? [...pts].reverse() : pts, label })
    }
  }
  return out
}

/**
 * L72（ADR-0091，L65 的并列带）：左侧参与者到并列的右边那条带里的模块——不横穿左边的带：从参与者右边出，沿父模块框内侧左沿走到
 * 那一行上方的空隙，横着到模块的 x，再从上方进（落点在带头文字区底下时同 bundleRoutes 横移）。最左的带里的模块仍由 routeOverlay 走。
 */
export function actorRoutes(
  pv: PositionedView,
  edges: readonly { id: string; from: string; to: string; focus: string; peer: string }[],
): Map<string, EdgeRoute> {
  const out = new Map<string, EdgeRoute>()
  const view = pv.view
  const lines = bandLines(view.bands ?? [])
  const isActor = (id: string) => view.nodes.some(n => n.id === id && n.role === 'actor')
  const frame = pv.parentFrame
  const minX = Math.min(...(view.bands ?? []).flatMap(b => (pv.nodes.get(b.layerId) ? [pv.nodes.get(b.layerId)!.x] : [])))
  const root = isRootBands(view)
  let k = 0
  for (const e of edges) {
    if (!isActor(e.peer)) continue
    const band = bandOfNode(view, e.focus)
    const line = band ? lines.find(l => l.includes(band)) : undefined
    if (!band || !line || line[0] === band) continue
    const a = pv.nodes.get(e.peer)
    const f = pv.nodes.get(e.focus)
    const bb = pv.nodes.get(band)
    if (!a || !f || !bb) continue
    const top = Math.min(...line.map(id => pv.nodes.get(id)!.y))
    const yGap = top - 12 - k * 8
    const cx = ((frame ? frame.x : minX - 20) + minX) / 2 - k * 6
    const b = (view.bands ?? []).find(x => x.layerId === band)!
    const texts = bandTextBoxes(bb, !!(b.shelf?.length || b.hiddenCount), root).filter(t => t.y <= bb.y + 4)
    const xT = f.x + f.w / 2
    // 根层：带头一行整行是字，从左边并列带之间的间距进带（不在带头里找空隙，同 bundleRoutes 的 sideX）；非根层让开标签列
    const prev = line[line.indexOf(band) - 1]
    const blocked = root ? { x: 0, w: 0 } : texts.find(t => xT >= t.x - 4 && xT <= t.x + t.w + 4)
    const xIn = root ? (pv.nodes.get(prev)!.x + pv.nodes.get(prev)!.w + bb.x) / 2 : blocked ? blocked.x + blocked.w + 10 : xT
    const ya = a.y + a.h / 2
    const pts = [
      { x: a.x + a.w, y: ya },
      { x: cx, y: ya },
      { x: cx, y: yGap },
      { x: xIn, y: yGap },
      ...(blocked
        ? [
            { x: xIn, y: f.y - 7 },
            { x: xT, y: f.y - 7 },
          ]
        : []),
      { x: xT, y: f.y },
    ]
    k++
    out.set(e.id, { points: e.from === e.peer ? pts : [...pts].reverse(), label: { x: (cx + xIn) / 2, y: yGap } })
  }
  return out
}
