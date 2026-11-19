/**
 * 拖动换带的几何与判定（1-3，X57，ADR-0089；裁决 16、36）：编辑层（EditLayer.vue）的纯计算部分。
 *   能拖的：声明了分层的非根层里的模块（rowsFor 的 draggable 行的成员；单成员层的带节点就是那个模块）。
 *   落点：同一父模块下的另一条带（draggable 行）；同带 = 不换；依赖深度的行、「未归层」行、根层的带不是落点（拖起时由 restratifyRefusal 说明原因）。
 *   坐标：画布内容坐标（positioned 的盒子）↔ 编辑层的屏幕坐标（相对画布容器左上角），按视口 { x, y, zoom } 换算（同 Vue Flow）。
 */
import type { Box, LayoutRow, PositionedView } from '@/layout/layout'
import { UNSTRATIFIED_STRATUM } from '@/model'

export interface Viewport {
  x: number
  y: number
  zoom: number
}
export interface Point {
  x: number
  y: number
}

/** 一条可作落点的带：行 ID（带节点 ID）、层的局部 ID、在画布内容坐标里的盒子 */
export interface DropBand {
  row: string
  stratum: string
  box: Box
}

/** 层的全局键 `<父>/<层>` → 层的局部 ID（父模块 ID 不含「/」，names.ts stratumKey） */
export const localStratum = (key: string): string => key.slice(key.lastIndexOf('/') + 1)

/** 内容坐标 → 屏幕坐标（相对画布容器） */
export const toScreen = (p: Point, v: Viewport): Point => ({ x: p.x * v.zoom + v.x, y: p.y * v.zoom + v.y })
/** 屏幕坐标 → 内容坐标 */
export const toFlow = (p: Point, v: Viewport): Point => ({ x: (p.x - v.x) / v.zoom, y: (p.y - v.y) / v.zoom })
/** 盒子换到屏幕坐标 */
export const boxToScreen = (b: Box, v: Viewport): Box => ({ ...toScreen(b, v), w: b.w * v.zoom, h: b.h * v.zoom })

const inside = (p: Point, b: Box) => p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h

/** 能作落点的带（draggable 的声明行，按视图里带的次序） */
export function dropBands(positioned: PositionedView, rows: readonly LayoutRow[]): DropBand[] {
  const stratumOf = new Map((positioned.view.bands ?? []).map(b => [b.layerId, b.stratum]))
  return rows.flatMap(r => {
    const key = stratumOf.get(r.id)
    const box = positioned.nodes.get(r.id)
    // 「未归层」带（X60，画布索引里补的）不是落点
    return r.kind === 'declared' && r.draggable && key && box && localStratum(key) !== UNSTRATIFIED_STRATUM
      ? [{ row: r.id, stratum: localStratum(key), box }]
      : []
  })
}

/**
 * 模块所在的行：行成员里有它，或单成员层的带节点就是它（带节点 ID = 模块 ID，O2）。「+N」占位（more:）不是模块。
 */
export function rowOfModule(rows: readonly LayoutRow[], id: string): LayoutRow | undefined {
  if (id.startsWith('more:')) return undefined
  return rows.find(r => r.members.includes(id)) ?? rows.find(r => r.kind === 'declared' && r.id === id)
}

/**
 * 指针下的模块节点（内容坐标）：先找带里的成员与普通节点（小盒子），再找单成员层的带节点（带节点本身就是模块）；
 * 多成员带的带节点（`s:` 开头）、框外芯片、参与者、「+N」占位不是可拖的模块。
 */
export function moduleAt(positioned: PositionedView, p: Point): string | null {
  const nodes = positioned.view.nodes
  const pick = (ok: (n: (typeof nodes)[number]) => boolean) =>
    nodes.find(
      n =>
        ok(n) &&
        (() => {
          const b = positioned.nodes.get(n.id)
          return !!b && inside(p, b)
        })(),
    )?.id ?? null
  return pick(n => n.role === 'module' || n.role === 'core') ?? pick(n => n.role === 'layer' && n.id === n.moduleId && !n.id.startsWith('s:'))
}

/** 指针下的落点带（内容坐标）；不在任何可落的带上为 null */
export function bandAt(bands: readonly DropBand[], p: Point): DropBand | null {
  return bands.find(b => inside(p, b.box)) ?? null
}

/** 拖起的阈值（屏幕像素）：小于它算点击（选中），不进拖动 */
export const DRAG_THRESHOLD = 4

/** 色块相对指针的偏移与尺寸（原型 10 号：72×26，指针在色块右下内侧 58,12） */
export const GHOST = { w: 72, h: 26, dx: 58, dy: 12 }

/** 原型 10、16 号的实际样式值（Q4：牵引线中性色细实线加箭头、原位浅色描边——与原型故意不同，列入 04 已知差异） */
export const DRAG_STYLE = {
  ghost: { fill: '#e5defa', stroke: '#6a4fc4', text: '#3d2a73', font: 11 },
  tether: { stroke: '#7d8794', width: 1.2 },
  origin: { stroke: '#b8bfca', width: 1.5, pad: 6, rx: 9 },
  target: { fill: '#e6eefc', stroke: '#2f6fe4', width: 2, dash: '6 4', rx: 8 },
  pill: { fill: '#1c2330', text: '#fff', h: 22, rx: 11, font: 11, sub: 10, subText: '#1c2330' },
  forbid: { stroke: '#b42318', r: 9 },
} as const

/** 目标带上的提示（原型 10 号③）：「松手：换到「X」带」 */
export const dropHint = (bandName: string): string => `松手：换到「${bandName}」带`
