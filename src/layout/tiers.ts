/**
 * 按依赖方向摆位置（L28、L66，ADR-0038；ADR-0091 修订）：位置函数给出行号（layoutTiersOf → levelPositions），行引擎按行号分行
 * （rows.ts、rowLayout.ts），这里在布局结果上算环组框。第二十七轮 L66：依赖深度不画带、不写「深度 N」（L29 的层带作废，审核 S5 删去）。
 */
import type { Box } from './geometry'

/** 布局消费的行（由位置函数化成可缓存的纯数据） */
export interface LayoutTiers {
  /** 节点 → 行号（0 为顶） */
  tier: Readonly<Record<string, number>>
  count: number
  /** 环组：Y4 编号与成员（同一行） */
  groups: readonly { id: number; nodes: readonly string[] }[]
  /** 孤立的节点（不占行，单列在侧边；全部孤立时排成网格） */
  isolated: readonly string[]
  /** L39②：折叠时「+N」成员的行号跨度（行号 0 起；只定「+N」的行，不再写在占位块上） */
  fold?: { node: string; from: number; to: number; members: number }
}

/** 布局结果上的环组框（画布画虚线组框与环编号） */
export interface TierGeometry {
  /** 环组框（成员之间没有夹着别的节点时才给，否则只靠环编号，Y4） */
  groups: { id: number; box: Box }[]
}

/** 组框四周的留白（px） */
export const GROUP_PAD = 10

const hull = (boxes: readonly Box[], pad: number): Box => {
  const x1 = Math.min(...boxes.map(b => b.x)) - pad
  const y1 = Math.min(...boxes.map(b => b.y)) - pad
  const x2 = Math.max(...boxes.map(b => b.x + b.w)) + pad
  const y2 = Math.max(...boxes.map(b => b.y + b.h)) + pad
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 }
}

const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

/** Y4：环组框包住组内节点，夹着别的节点时不画（交给环编号） */
export function tierGeometry(nodes: ReadonlyMap<string, Box>, tiers: LayoutTiers): TierGeometry {
  const groups: { id: number; box: Box }[] = []
  for (const g of tiers.groups) {
    const boxes = g.nodes.filter(n => nodes.has(n)).map(n => nodes.get(n)!)
    if (boxes.length < 2) continue
    const box = hull(boxes, GROUP_PAD)
    const inner = new Set(g.nodes)
    const clash = [...nodes].some(([id, b]) => !inner.has(id) && overlaps(box, b))
    if (!clash) groups.push({ id: g.id, box })
  }
  return { groups }
}

/** L30：环编号文字的估宽（字号 11：中文 11 px、其余 6.5 px） */
const textWidth = (text: string) => [...text].reduce((n, c) => n + (/[\u3000-\u9fff\uff00-\uffef]/.test(c) ? 11 : 6.5), 0)

/** L36（第十四轮 F4、F8）：层的状态——算出（L28，无人声明）/ 待确认（声明的层，未确认或需复核，Z3）/ 已确认（指纹一致） */
export type LayerStatus = 'computed' | 'pending' | 'confirmed'

/** L36：状态记号的文字与悬停说明 */
export const LAYER_STATUS: Record<LayerStatus, { text: string; title: string }> = {
  computed: { text: '算出', title: '依赖深度：由本层值依赖算出（L28），不是分层，是声明分层的证据（ADR-0052）' },
  pending: { text: '待确认', title: '声明的层，尚未确认或指纹已变、需复核（Z3）：抽象原则还只是主张' },
  confirmed: { text: '已确认', title: '声明的层，已确认且指纹一致（Z3）：抽象原则是原则，接受符合性校验' },
}

/** L36：确认状态（Z3）→ 声明的层的状态记号 */
export const layerStatusOf = (review: 'reviewed' | 'stale' | 'unreviewed' | undefined): LayerStatus => (review === 'reviewed' ? 'confirmed' : 'pending')

/** L30、L33：环组框上边右端的环编号文字区（线与标签都不压）；与 TierNode 的排版一致 */
export function tierTextBoxes(t: TierGeometry | undefined): Box[] {
  if (!t) return []
  return t.groups.map(g => {
    const w = textWidth(`环 ${g.id}`) + 8
    return { x: g.box.x + g.box.w - 12 - w, y: g.box.y - 9, w, h: 16 }
  })
}
