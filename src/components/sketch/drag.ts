/**
 * 草图画布的拖动（第二十四轮 R6，X32、X33，ADR-0070）：拖动中只有占位色块跟手，原节点与所有线都不动——
 * 拖动只回答「会落到哪」，线怎么走是落下之后的事。纯函数：占位色块（画布上另加的节点）与松手后的落点。
 * - 拖模块：色块 = 被拖的模块（多选一起）平移 delta；落点（降级 / 升级 / 移入 / 换层）由画布按指针算，落点高亮；
 * - 拖层带头（非根草图的层带，X31）：色块 = 整条带；松手时带的中线越过相邻带的中线 = 调层序（reorderStratum），
 *   没越过 = 只改上下间距（记进 layout.strata，setStratumGap）：拖的不是第一条时改它上方的间距，是第一条时改它与下一条之间的间距。
 */
import type { SketchPoint } from '@/model'

/** 拖动起算的距离（屏幕 px）：小于它是单击 */
export const DRAG_THRESHOLD = 4
/** 松手后节点落位的过渡（ms） */
export const SETTLE_MS = 150

export interface DragNode {
  id: string
  position: SketchPoint
  w: number
  h: number
  name: string
}

export interface DragGhost {
  /** 占位色块的节点 ID（drag:<被拖的 ID>） */
  id: string
  of: string
  position: SketchPoint
  w: number
  h: number
  name: string
}

/** 占位色块：被拖的每一个各一块，平移 delta；被拖的节点本身不在这里改（原样留在原处） */
export function dragGhosts(dragged: readonly DragNode[], delta: SketchPoint): DragGhost[] {
  return dragged.map(n => ({
    id: `drag:${n.id}`,
    of: n.id,
    position: { x: n.position.x + delta.x, y: n.position.y + delta.y },
    w: n.w,
    h: n.h,
    name: n.name,
  }))
}

/** 松手后被拖的节点的新位置（画布坐标）：原位置 + delta */
export const droppedAt = (dragged: readonly DragNode[], delta: SketchPoint): Record<string, SketchPoint> =>
  Object.fromEntries(dragged.map(n => [n.id, { x: Math.round(n.position.x + delta.x), y: Math.round(n.position.y + delta.y) }]))

export interface BandBox {
  id: string
  y: number
  h: number
}

export type BandDrop = { kind: 'reorder'; id: string; to: number } | { kind: 'gap'; id: string; gap: number } | null

/**
 * X33：拖层带头松手。bands 为画布上的层带（自上而下；未归层的不在里面），gaps 为 layout.strata 记的额外间距。
 * 中线越过相邻带的中线 → 调层序（to 为去掉它之后的 0 起位置）；没越过 → 改间距（不小于 0）；没动 → null。
 */
export function bandDrop(bands: readonly BandBox[], id: string, dy: number, gaps: Readonly<Record<string, { gap: number }>> = {}): BandDrop {
  const at = bands.findIndex(b => b.id === id)
  if (at < 0 || !dy) return null
  const me = bands[at]
  const mid = me.y + me.h / 2 + dy
  const others = bands.filter(b => b.id !== id)
  const to = others.filter(b => b.y + b.h / 2 < mid).length
  if (to !== at) return { kind: 'reorder', id, to }
  const gapOf = (x: string) => gaps[x]?.gap ?? 0
  if (at > 0) return { kind: 'gap', id, gap: Math.max(0, Math.round(gapOf(id) + dy)) }
  const next = bands[1]
  return next ? { kind: 'gap', id: next.id, gap: Math.max(0, Math.round(gapOf(next.id) - dy)) } : null
}
