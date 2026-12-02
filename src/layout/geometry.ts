/**
 * Layout 的几何类型与共用量：坐标、盒子、走线、带坐标的视图，节点尺寸，内容外框。
 */
import type { LevelView, ViewNode } from '@/model'
import type { TierGeometry } from './tiers'

export interface Point {
  x: number
  y: number
}

export interface Box extends Point {
  w: number
  h: number
}

export interface EdgeRoute {
  points: Point[]
  /** 曲线（分层总览的核心跨层边与参与者的边、回放临时线、代码依赖叠加线）还是折线；'h' 为从侧边出发的横向曲线 */
  curve?: boolean | 'h'
  label?: Point
}

export interface PositionedView {
  view: LevelView
  nodes: Map<string, Box>
  edges: Map<string, EdgeRoute>
  /** layered：核心跨层边的走线 */
  coreEdges: Map<string, EdgeRoute>
  /** 普通层次：恒为自上而下（行引擎，ADR-0081） */
  direction?: 'DOWN' | 'RIGHT'
  /** 普通层次：行引擎排出的端口位置（`<边 ID>#in` / `#out`，含框外边在内部节点上的占位端口，L11） */
  ports?: Map<string, Point>
  /** 父模块框：包住当前层的内部结构（分层总览为全部带与右侧通道）；根层就是系统框 */
  parentFrame?: Box
  /** O9：普通层次的共用件架（父模块框底部的一行）；没有共用件时不给 */
  shelf?: Box
  /** 系统框：有边界节点或参与者时给出，包住父模块框与边界节点行；参与者在它之外（A7、L4） */
  frame?: Box
  /** L28、L29：普通层次按依赖分层时的层带与环组框；没有分层时不给 */
  tiers?: TierGeometry
}

/**
 * 节点尺寸（第二十六轮「密度」，ADR-0081；第二十九轮 F3 按高保真定尺寸）：模块块 104×32（名称 11.5 px、一行、放不下省略号、悬停给全名），
 * 核心模块同尺寸（用描边区分，ADR-0027 的「大块常显」改为「常显」）；框外芯片 132×40（名称 + 「上层 · 入 81」两行），参与者 96×40。
 */
export const NODE_SIZE = {
  module: { w: 104, h: 32 },
  /** ADR-0027：普通层次的核心模块常显（与普通模块同尺寸，描边区分） */
  core: { w: 104, h: 32 },
  /** O8：普通层次的「+N 个其他模块」占位 */
  more: { w: 62, h: 32 },
  /** L58：框外芯片（原型：上层 180、下层 124、同层 110，取中） */
  boundary: { w: 132, h: 40 },
  actor: { w: 96, h: 40 },
}

/** O9：共用件架——架上的紧凑块、块间距、架左侧「共用件」字样的宽度、与上方内容的间距 */
export const SHELF = { w: 76, h: 24, gap: 6, label: 44, top: 12 }

/** O13③：核心模块的跨层依赖按对合成一条（束）的 ID */
export const chipBundleId = (from: string, to: string) => `chip:bundle:${from}->${to}`

/** D7：交互视图边按表面散开到一个元素的那一段的 ID */
export const spreadEdgeId = (edge: string, element: string) => `${edge}#to:${element}`

/** C6：散开的束里没接到元素端口的元素级边（端口封顶外的元素、越过入口、整模块）合成的一条，接到节点本体 */
export const restEdgeId = (bundle: string) => `${bundle}#rest`

/** C6：布局里的表面展开——节点 → 端口点的元素（按序）；接到端口点的边 → [节点, 元素] */
export interface LayoutExpansion {
  nodes: Map<string, readonly string[]>
  targets: Map<string, { node: string; element: string }>
  /** 端口封顶后没画成端口的元素数 */
  more?: Map<string, number>
  /** L20b：各展开节点的元素所属的子模块组（与 nodes 的元素对齐，本体为 null）；不分组时不给 */
  groups?: Map<string, readonly (number | null)[]>
  /** L20a②：各展开节点的元素按优先次序（入边一侧放不下时从末尾截掉）；不给时按 nodes 的次序 */
  ranked?: Map<string, readonly string[]>
}

export interface LayoutOptions {
  /** O7：分层总览的带内列数（bandColumnsFor 由画布宽度得出） */
  bandColumns?: number
  /**
   * 审核 S2（协调者裁定）：画布安全区的大致宽高（按 20 px 取整）。普通层次的内容明显小于它时，只放大行间、列间空隙到约八成（节点与字不变）；
   * 不给时按自然间距。只影响空隙，不影响次序（L56）。
   */
  area?: { w: number; h: number }
}

/** 名字的估宽：中文按字号、其余按 0.58 倍字号（与画布 11.5 px 的节点名同一口径） */
export const nameWidth = (text: string, size = 11.5) => [...text].reduce((n, c) => n + (/[\u3000-\u9fff\uff00-\uffef]/.test(c) ? size : size * 0.58), 0)

/** 审核 I1（ADR-0081 密度修订）：分层总览的带内块宽随名字，下限 76（原型），上限 132，超过上限才省略 */
export const NAME_WIDTH = { min: 76, max: 132, pad: 20 }
export const blockWidth = (name: string | undefined, min: number = NAME_WIDTH.min) =>
  Math.round(Math.min(NAME_WIDTH.max, Math.max(min, name ? nameWidth(name) + NAME_WIDTH.pad : 0)))

export function sizeOf(n: ViewNode): { w: number; h: number } {
  // 框外芯片：名字一行 + 「上层 · 入 55 · 出 35」一行，宽在 120–180 之间随名字
  if (n.role === 'boundary')
    return { w: Math.round(Math.min(180, Math.max(NODE_SIZE.boundary.w, n.name ? nameWidth(n.name) + 22 : 0))), h: NODE_SIZE.boundary.h }
  // 参与者：图标 + 名字 / 「参与者 · 入 11」
  if (n.role === 'actor') return { w: Math.round(Math.min(160, Math.max(NODE_SIZE.actor.w, n.name ? nameWidth(n.name) + 40 : 0))), h: NODE_SIZE.actor.h }
  if (n.role === 'shared') return { w: SHELF.w, h: SHELF.h }
  if (n.role === 'more') return NODE_SIZE.more
  // 第二十九轮 F3（高保真 SPEC §2「定尺寸模块」）：普通层次的模块定尺寸 104×32——名字过长截断、悬停给全名，记号叠加在右上角、不占位；
  // 只在一侧端口多时由行引擎按端口数加宽（G-02）。分层总览的带内块仍随名字（blockWidth）：定宽 104 让根层的带换行，线更乱（30 号定位报告）
  return { w: NODE_SIZE.module.w, h: NODE_SIZE.module.h }
}

export function contentBounds(pv: PositionedView, only?: ReadonlySet<string>): Box | null {
  let x1 = Infinity
  let y1 = Infinity
  let x2 = -Infinity
  let y2 = -Infinity
  const add = (x: number, y: number) => {
    x1 = Math.min(x1, x)
    y1 = Math.min(y1, y)
    x2 = Math.max(x2, x)
    y2 = Math.max(y2, y)
  }
  for (const [id, b] of pv.nodes) {
    if (only && !only.has(id)) continue
    add(b.x, b.y)
    add(b.x + b.w, b.y + b.h)
  }
  if (!only) for (const r of pv.edges.values()) for (const p of r.points) add(p.x, p.y)
  // 框也要完整露出（标题在框线上方）
  if (!only)
    for (const f of [pv.frame, pv.parentFrame])
      if (f) {
        add(f.x, f.y - 12)
        add(f.x + f.w, f.y + f.h)
      }
  if (x1 === Infinity) return null
  return { x: x1, y: y1, w: Math.max(1, x2 - x1), h: Math.max(1, y2 - y1) }
}
