/**
 * 依赖线另行走线（C2，L57，ADR-0081）：事实态的依赖束、对照态里要画出的依赖线，在已排好的节点上走正交线——不改节点位置
 * （依赖线退出布局输入，L15 并集布局作废），参与 L32 分轨与 L33 标签避让。同样的输入同样的输出（按节点布局与线集合记忆）。
 *   端口：对端在下方从底边出、在上方从顶边出；同一行（纵向重叠）的从朝对端的侧边出入。同一节点同一侧的多条线沿边错开。
 *   通道：detour 在节点之间挑不穿节点的竖直通道（L32 避开已占的竖段）；再整体分轨（allocateTracks），框线与已有的线只占不动。
 *   分层总览里带是容器：两端所在的带不挡线，别的带与各带的文字区是障碍；连到带的线落在带边上。
 */
import type { EdgeRoute, Point, PositionedView } from './geometry'
import { LABEL_SLOT, PARALLEL_GAP, compassOf, sideToward, type Compass } from './routes'
import { ARRIVE, BusyLines, allocateTracks, clampStub, detour, frameLines, placeLabelBoxes, tidyRoute, type PortAt } from './routing'
import { bandTextBoxes, isRootBands } from './layered'
import { tierTextBoxes } from './tiers'
import { frameTitleBox } from './frame'

/** 框外元素朝框的一侧（上层芯片底边、下层芯片顶边、同层芯片左边、参与者右边；压框线的边界角色朝框内） */
const FACE: Partial<Record<Compass, 'top' | 'bottom' | 'left' | 'right'>> = {
  top: 'bottom',
  bottom: 'top',
  right: 'left',
  left: 'right',
  'rim-top': 'bottom',
  'rim-left': 'right',
}

export interface OverlayLink {
  id: string
  from: string
  to: string
  /** 条数（标签与线宽用；不影响走线） */
  weight?: number
  /** L33：标签的实际尺寸（画布按标签文字估宽）；不给时按 ×N 的槽（LABEL_SLOT）。只加不改的可选字段 */
  label?: { w: number; h: number }
}

type Side = 'top' | 'bottom' | 'left' | 'right'
type Rect = { x: number; y: number; w: number; h: number }

const memo = new WeakMap<Map<string, Rect>, Map<string, Map<string, EdgeRoute>>>()

/** 两个盒子的相对方位：b 在 a 的下方 / 上方 / 右 / 左（纵向有重叠时按左右；同一排中间隔着别的块、或挨得太近时两端都走底边，绕到下方空隙） */
function sidesOf(a: Rect, b: Rect, boxes: readonly Rect[]): [Side, Side] {
  if (b.y >= a.y + a.h - 0.5) return ['bottom', 'top']
  if (b.y + b.h <= a.y + 0.5) return ['top', 'bottom']
  const [l, r] = a.x <= b.x ? [a, b] : [b, a]
  const between = boxes.some(
    o => o !== a && o !== b && o.x >= l.x + l.w - 0.5 && o.x + o.w <= r.x + 0.5 && o.y < Math.max(a.y + a.h, b.y + b.h) && Math.min(a.y, b.y) < o.y + o.h,
  )
  // 挨得太近（放不下标签与箭头的直段）也绕到下方
  if (between || r.x - (l.x + l.w) < 72) return ['bottom', 'bottom']
  return b.x + b.w / 2 >= a.x + a.w / 2 ? ['right', 'left'] : ['left', 'right']
}

/** 端口：沿这一侧按序号错开 16（G-02：依赖线的箭头 9 px 宽 + 留白；放不下时等分压缩） */
function portAt(box: Rect, side: Side, slot: { i: number; n: number }, stub: number): PortAt {
  const len = side === 'top' || side === 'bottom' ? box.w : box.h
  const step = Math.min(16, (len - 16) / Math.max(1, slot.n - 1))
  const off = (slot.i - (slot.n - 1) / 2) * step
  const cx = box.x + box.w / 2
  const cy = box.y + box.h / 2
  if (side === 'top') return { x: cx + off, y: box.y, dir: -1, stub }
  if (side === 'bottom') return { x: cx + off, y: box.y + box.h, dir: 1, stub }
  if (side === 'left') return { x: box.x, y: cy + off, dir: -1, axis: 'h', stub }
  return { x: box.x + box.w, y: cy + off, dir: 1, axis: 'h', stub }
}

/** 在已排好的节点上给依赖线（或对照态的差异线）走正交线；不改节点位置；同样的输入同样的输出（缓存） */
export function routeOverlay(positioned: PositionedView, links: readonly OverlayLink[]): Map<string, EdgeRoute> {
  const pv = positioned
  const list = links.filter(l => l.from !== l.to && pv.nodes.has(l.from) && pv.nodes.has(l.to)).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  if (!list.length) return new Map()
  let byNodes = memo.get(pv.nodes)
  if (!byNodes) memo.set(pv.nodes, (byNodes = new Map()))
  const key = list.map(l => `${l.id}|${l.from}|${l.to}|${l.weight ?? 1}|${l.label ? `${l.label.w}x${l.label.h}` : ''}`).join('\n')
  const hit = byNodes.get(key)
  if (hit) return hit

  const bands = new Map((pv.view.bands ?? []).map(b => [b.layerId, b]))
  const texts = [
    ...[...bands.values()].flatMap(b => {
      const box = pv.nodes.get(b.layerId)
      return box ? bandTextBoxes(box, !!(b.shelf?.length || b.hiddenCount), isRootBands(pv.view)) : []
    }),
    ...tierTextBoxes(pv.tiers),
    // 审核 G11：线不压框标题
    ...(frameTitleBox(pv) ? [frameTitleBox(pv)!] : []),
  ]
  // 带是容器，不是障碍（连到带的线落在带边上；穿过别的带由层间空隙走）
  const boxes = [...pv.nodes].filter(([id]) => !bands.has(id)).map(([, b]) => b)
  const obstacles = [...boxes, ...texts]
  const layerOf = new Map(pv.view.nodes.flatMap(n => (n.layerId ? [[n.id, n.layerId] as const] : [])))

  // 每个节点每一侧的端点，按对端的位置排（横向的边按对端 x，纵向的按对端 y），先定序号
  const ends = new Map<string, { id: string; other: Point }[]>()
  const sideOf = new Map<string, [Side, Side]>()
  const center = (id: string): Point => {
    const b = pv.nodes.get(id)!
    return { x: b.x + b.w / 2, y: b.y + b.h / 2 }
  }
  const viewNode = new Map(pv.view.nodes.map(n => [n.id, n]))
  const compassAt = (id: string): Compass => (viewNode.get(id) ? compassOf(viewNode.get(id)!) : 'inner')
  // 框内那端朝芯片；朝左右而同一排里挡着别的块时改走上下边（芯片中心在上方走顶边，否则走底边），由行间空隙绕出去
  const innerSide = (id: string, chip: string, c: Compass): Side => {
    const want = sideToward(c) as Side
    if (want !== 'left' && want !== 'right') return want
    const a = pv.nodes.get(id)!
    const b = pv.nodes.get(chip)!
    const blocked = boxes.some(
      o =>
        o !== a &&
        o !== b &&
        o.y < a.y + a.h &&
        a.y < o.y + o.h &&
        (want === 'right' ? o.x >= a.x + a.w - 0.5 && o.x < b.x : o.x + o.w <= a.x + 0.5 && o.x + o.w > b.x + b.w),
    )
    if (!blocked) return want
    return b.y + b.h / 2 < a.y + a.h / 2 - 0.5 ? 'top' : 'bottom'
  }
  for (const l of list) {
    // L58（审核 G12）：恰好一端是框外芯片或参与者时按方位——芯片那端用朝框的一侧，框内那端朝芯片；两端都在框内、或两端都在框外（芯片到芯片）时按相对位置
    const ca = compassAt(l.from)
    const cb = compassAt(l.to)
    const s: [Side, Side] =
      (ca !== 'inner') !== (cb !== 'inner')
        ? [ca !== 'inner' ? (FACE[ca] ?? 'bottom') : innerSide(l.from, l.to, cb), cb !== 'inner' ? (FACE[cb] ?? 'top') : innerSide(l.to, l.from, ca)]
        : sidesOf(pv.nodes.get(l.from)!, pv.nodes.get(l.to)!, boxes)
    sideOf.set(l.id, s)
    for (const [node, side, other, end] of [
      [l.from, s[0], l.to, 'out'],
      [l.to, s[1], l.from, 'in'],
    ] as const) {
      const k = `${node}\n${side}`
      ends.set(k, [...(ends.get(k) ?? []), { id: `${l.id}:${end}`, other: center(other) }])
    }
  }
  const slot = new Map<string, { i: number; n: number }>()
  for (const [k, group] of ends) {
    const side = k.split('\n')[1] as Side
    const along = side === 'top' || side === 'bottom' ? 'x' : 'y'
    const sorted = [...group].sort((p, q) => p.other[along] - q.other[along] || (p.id < q.id ? -1 : p.id > q.id ? 1 : 0))
    sorted.forEach((x, i) => slot.set(x.id, { i, n: sorted.length }))
  }

  // 带内的块连左右两侧的芯片、从上下边出时，短桩伸出所在的带到带间空隙（带两端的文字区占满带高，横段只能在带外走）
  const outStub = (id: string, side: Side, other: Compass, stub: number): number => {
    const band = pv.nodes.get(layerOf.get(id) ?? '')
    const box = pv.nodes.get(id)!
    if (!band || !bands.has(layerOf.get(id)!) || (side !== 'top' && side !== 'bottom') || !['left', 'right', 'rim-left'].includes(other)) return stub
    return Math.max(stub, side === 'top' ? box.y - band.y + 12 : band.y + band.h + 12 - box.y - box.h)
  }
  const fixed = [...pv.edges].map(([id, r]) => ({ id, points: r.points }))
  const busy = new BusyLines()
  for (const l of fixed) busy.add(l.points)
  const base = list.map(l => {
    const [sa, sb] = sideOf.get(l.id)!
    const from = clampStub(portAt(pv.nodes.get(l.from)!, sa, slot.get(`${l.id}:out`)!, outStub(l.from, sa, compassAt(l.to), 14)), boxes)
    const to = clampStub(portAt(pv.nodes.get(l.to)!, sb, slot.get(`${l.id}:in`)!, outStub(l.to, sb, compassAt(l.from), ARRIVE)), boxes)
    const others = obstacles.filter(o => o !== pv.nodes.get(l.from) && o !== pv.nodes.get(l.to))
    // 分层总览：两端所在的带以外，别的带也是障碍（不穿过中间的带）
    const home = new Set([l.from, l.to].flatMap(id => [id, layerOf.get(id) ?? id]))
    const walls = [...bands.keys()].filter(id => !home.has(id)).flatMap(id => (pv.nodes.get(id) ? [pv.nodes.get(id)!] : []))
    return { id: l.id, points: detour(from, to, [...others, ...walls, pv.nodes.get(l.from)!, pv.nodes.get(l.to)!], busy) }
  })
  // F3（第二十九轮）：带框与环组框同样是框线——中间段不贴着它们走（与 L30 量具的「贴框」同一组框）
  const bandFrames = [...bands.keys()].flatMap(id => (pv.nodes.get(id) ? [pv.nodes.get(id)!] : []))
  const tracks0 = allocateTracks(base, PARALLEL_GAP, {
    fixed: [...fixed, ...frameLines([pv.parentFrame, pv.frame, ...bandFrames, ...(pv.tiers?.groups ?? []).map(g => g.box)])],
    obstacles,
  })
  const tracks = new Map([...tracks0].map(([id, pts]) => [id, tidyRoute(pts)] as const))
  const sizeOf = new Map(list.flatMap(l => (l.label ? [[l.id, l.label] as const] : [])))
  // L33：标签（×N）沿线挑不压节点、文字区与已有标签的位置
  const placedLabels = [...pv.edges.values()].flatMap(r =>
    r.label ? [{ x: r.label.x - LABEL_SLOT.w / 2, y: r.label.y - LABEL_SLOT.h / 2, ...LABEL_SLOT }] : [],
  )
  const labels = placeLabelBoxes(
    [...tracks].map(([id, points]) => ({ id, points, size: sizeOf.get(id) ?? LABEL_SLOT })),
    { obstacles: [...obstacles, ...placedLabels] },
  )
  const out = new Map([...tracks].map(([id, points]) => [id, { points, ...(labels.get(id) ? { label: labels.get(id)! } : {}) }]))
  byNodes.set(key, out)
  return out
}
