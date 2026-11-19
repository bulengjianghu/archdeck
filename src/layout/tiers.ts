/**
 * 按依赖分层的布局（L28、L29，ADR-0038；ADR-0081 修订）：模型层给出层号（levelTiers），行引擎按层号分行（rows.ts、rowLayout.ts），
 * 这里在布局结果上算层带与环组框。层号不由交互边决定：交互边只决定空隙与走线。
 */
import { tierBandLabel } from '@/model'
import type { Box } from './geometry'

/** 布局消费的分层（由模型层的 LevelTiers 化成可缓存的纯数据） */
export interface LayoutTiers {
  /** 节点 → 层号（0 为顶层） */
  tier: Readonly<Record<string, number>>
  count: number
  /** 环组：Y4 编号与成员 */
  groups: readonly { id: number; nodes: readonly string[] }[]
  /** 孤立的节点（不占层，单列在侧边；全部孤立时排成网格） */
  isolated: readonly string[]
  /** L29：画层带与层号 */
  banded: boolean
  /** L39②：折叠时「+N」成员的层号跨度（层号 0 起） */
  fold?: { node: string; from: number; to: number; members: number }
}

/** 布局结果上的分层几何（画布画层带、环组框） */
export interface TierGeometry {
  /** L29：层带（只在 banded 时给），自上而下；labelX 为层号文字离带左沿的距离（L30：避开节点与内部边，placeTierLabels） */
  bands: { tier: number; box: Box; labelX?: number }[]
  /** L29：环组框（成员之间没有夹着别的节点时才给，否则只靠环编号） */
  groups: { id: number; box: Box }[]
  /** L39②：折叠时「+N」成员的层号跨度（照抄 LayoutTiers.fold，画布写在占位块上） */
  fold?: { node: string; from: number; to: number; members: number }
}

/** 层带上下、组框四周的留白（px）：小于 elk 层间距的一半，相邻两带不重叠 */
export const TIER_PAD = 14
export const GROUP_PAD = 10

const hull = (boxes: readonly Box[], pad: number): Box => {
  const x1 = Math.min(...boxes.map(b => b.x)) - pad
  const y1 = Math.min(...boxes.map(b => b.y)) - pad
  const x2 = Math.max(...boxes.map(b => b.x + b.w)) + pad
  const y2 = Math.max(...boxes.map(b => b.y + b.h)) + pad
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 }
}

const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

/**
 * L29：层带横跨父模块框的内部（左右与框留同样的内边距），上下包住该层节点；相邻两层的带在中间分界，不重叠。
 * 环组框包住组内节点，夹着别的节点时不画（交给环编号，Y4）。
 */
export function tierGeometry(nodes: ReadonlyMap<string, Box>, tiers: LayoutTiers, frame: Box | undefined, inset: number): TierGeometry {
  const bands: { tier: number; box: Box }[] = []
  if (tiers.banded) {
    const spans: { tier: number; y1: number; y2: number }[] = []
    for (let t = 0; t < tiers.count; t++) {
      const boxes = Object.keys(tiers.tier)
        .filter(n => tiers.tier[n] === t && nodes.has(n))
        .map(n => nodes.get(n)!)
      if (!boxes.length) continue
      const h = hull(boxes, TIER_PAD)
      spans.push({ tier: t, y1: h.y, y2: h.y + h.h })
    }
    // 相邻两带重叠（子层错开时）在中间分界
    for (let i = 1; i < spans.length; i++) if (spans[i].y1 < spans[i - 1].y2) spans[i].y1 = spans[i - 1].y2 = (spans[i].y1 + spans[i - 1].y2) / 2
    const all = [...nodes.values()]
    const x1 = frame ? frame.x + inset / 2 : Math.min(...all.map(b => b.x)) - TIER_PAD
    const x2 = frame ? frame.x + frame.w - inset / 2 : Math.max(...all.map(b => b.x + b.w)) + TIER_PAD
    for (const s of spans) bands.push({ tier: s.tier, box: { x: x1, y: s.y1, w: x2 - x1, h: s.y2 - s.y1 } })
  }
  const groups: { id: number; box: Box }[] = []
  for (const g of tiers.groups) {
    const boxes = g.nodes.filter(n => nodes.has(n)).map(n => nodes.get(n)!)
    if (boxes.length < 2) continue
    const box = hull(boxes, GROUP_PAD)
    const inner = new Set(g.nodes)
    const clash = [...nodes].some(([id, b]) => !inner.has(id) && overlaps(box, b))
    if (!clash) groups.push({ id: g.id, box })
  }
  return { bands, groups, ...(tiers.fold ? { fold: tiers.fold } : {}) }
}

/** L30：层号文字的估宽（字号 11：中文 11 px、其余 6.5 px） */
const textWidth = (text: string) => [...text].reduce((n, c) => n + (/[\u3000-\u9fff\uff00-\uffef]/.test(c) ? 11 : 6.5), 0)

/** L30：层号文字离带左沿的缺省距离、文字区的上沿与高度（与 TierNode 一致） */
export const TIER_LABEL = { x: 10, y: 4, h: 14 }

/**
 * L30：层号文字沿带的上沿从左往右挑第一处不压节点、不被线穿过的位置（步长 8）；都不行时取压到的最少的一处。
 * 长边常沿父模块框的左侧走，左上角的层号会被线压住。
 */
export function placeTierLabels(t: TierGeometry, nodes: ReadonlyMap<string, Box>, lines: readonly (readonly { x: number; y: number }[])[]): TierGeometry {
  const last = t.bands.length - 1
  const hit = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
  const segs = lines.flatMap(pts =>
    pts.slice(1).map((q, i) => {
      const p = pts[i]
      return { x: Math.min(p.x, q.x), y: Math.min(p.y, q.y), w: Math.abs(p.x - q.x) + 1, h: Math.abs(p.y - q.y) + 1 }
    }),
  )
  const boxes = [...nodes.values()]
  return {
    ...t,
    bands: t.bands.map((b, i) => {
      const w = textWidth(tierBandLabel(b.tier, i, last)) + 4
      let best = { dx: TIER_LABEL.x, cost: Infinity }
      for (let dx = TIER_LABEL.x; dx + w <= b.box.w - TIER_LABEL.x; dx += 8) {
        const box = { x: b.box.x + dx, y: b.box.y + TIER_LABEL.y, w, h: TIER_LABEL.h }
        const cost = boxes.filter(n => hit(n, box)).length * 100 + segs.filter(s => hit(s, box)).length
        if (!cost) return { ...b, labelX: dx }
        if (cost < best.cost) best = { dx, cost }
      }
      return best.dx === TIER_LABEL.x ? b : { ...b, labelX: best.dx }
    }),
  }
}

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

/** L29：层带的文字在模型层（tierBandLabel，理解卡同读），这里转出给画布 */
export { tierBandLabel }

/**
 * L30、L33：层带与环组框上的文字区（线与标签都不压）——层带左上的层号、环组框上边右端的环编号；与 TierNode 的排版一致
 * （字号 11：中文按 11 px、其余按 6.5 px 估宽）。
 */
export function tierTextBoxes(t: TierGeometry | undefined): Box[] {
  if (!t) return []
  const last = t.bands.length - 1
  return [
    ...t.bands.map((b, i) => ({
      x: b.box.x + (b.labelX ?? TIER_LABEL.x),
      y: b.box.y + TIER_LABEL.y,
      w: textWidth(tierBandLabel(b.tier, i, last)),
      h: TIER_LABEL.h,
    })),
    ...t.groups.map(g => {
      const w = textWidth(`环 ${g.id}`) + 8
      return { x: g.box.x + g.box.w - 12 - w, y: g.box.y - 9, w, h: 16 }
    }),
  ]
}
