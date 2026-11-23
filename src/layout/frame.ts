/**
 * 普通层次的父模块框（A7、L4）：框的内边距与 O9 共用件架。
 */
import { SHELF, nameWidth, type Box, type PositionedView } from './geometry'

/** 父模块虚线框的内边距：到内部节点 / 到走线（px），与 elk.spacing.nodeNode 同量级 */
export const FRAME_PAD = 20
export const FRAME_EDGE_PAD = 8
/** 框标题（12 px 粗体）写在框内左上，上沿多留的高度（原型 1 号框上沿到第一条带 34 = 16 + 18） */
export const FRAME_TITLE = 18

/**
 * 审核 G11：画出来的那个框（父模块框，根层为系统框）左上的标题占的区域——走线与标签的障碍，线不压框标题。
 * 标题 12 px 粗体，框内左 14、上 8（FrameNode）；四周各留 4。
 */
export function frameTitleBox(pv: PositionedView): Box | undefined {
  return titleBoxOf(pv.parentFrame ?? pv.frame, pv.view.parentName)
}

/** 同上，布局中途（框刚定、还没有 PositionedView）按框与名字算 */
export function titleBoxOf(f: Box | undefined, name: string | undefined): Box | undefined {
  return f && name ? { x: f.x + 10, y: f.y + 4, w: nameWidth(name, 12.5) + 8, h: 24 } : undefined
}

/** O9：一行至少放这么多共用件（框太窄时加宽框，不让架竖成一列） */
const SHELF_MIN_PER_ROW = 4

/**
 * O9：普通层次的共用件架——父模块框底部紧凑排开（左侧留出「共用件」字样），放不下时换行；框向下（必要时向右）撑开包住架。
 * 返回撑开后的框与架的外框。
 */
export function placeShelf(ids: readonly string[], nodes: Map<string, Box>, parentFrame: Box): { frame: Box; shelf?: Box } {
  if (!ids.length) return { frame: parentFrame }
  const step = SHELF.w + SHELF.gap
  const fit = Math.floor((parentFrame.w - 2 * FRAME_PAD - SHELF.label + SHELF.gap) / step)
  const perRow = Math.max(1, Math.min(ids.length, Math.max(fit, SHELF_MIN_PER_ROW)))
  const rows = Math.ceil(ids.length / perRow)
  const x0 = parentFrame.x + FRAME_PAD + SHELF.label
  const y0 = parentFrame.y + parentFrame.h - FRAME_PAD + SHELF.top
  ids.forEach((id, i) => nodes.set(id, { x: x0 + (i % perRow) * step, y: y0 + Math.floor(i / perRow) * (SHELF.h + SHELF.gap), w: SHELF.w, h: SHELF.h }))
  const shelf = { x: parentFrame.x + FRAME_PAD, y: y0, w: SHELF.label + perRow * step - SHELF.gap, h: rows * (SHELF.h + SHELF.gap) - SHELF.gap }
  const right = Math.max(parentFrame.x + parentFrame.w, shelf.x + shelf.w + FRAME_PAD)
  const bottom = shelf.y + shelf.h + FRAME_PAD / 2
  return { frame: { x: parentFrame.x, y: parentFrame.y, w: right - parentFrame.x, h: bottom - parentFrame.y }, shelf }
}
