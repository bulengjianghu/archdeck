/**
 * 草图画布的线标签避让（X35，第二十四轮 R6，ADR-0070）：同一通道上的标签不叠在一起。纯函数。
 * 每个要写字的标签（有说明、聚合边「N 条」、选中的线）缺省在走线的中点；与已放下的标签相碰时沿自己中点所在的那一段错开
 * （竖段上下错、横段左右错，按标签高 / 宽 + 间隙一格一格试，不出这一段）。一组互相碰着的标签有放不下的，整组折成一个「N 条」，悬停展开。
 * 人拖过的标签（layout.relations 记了位置）不动，但算作已放下的；选中的线优先放、不参与折叠。
 */
import type { Point } from './geometry'

export interface LabelInput {
  id: string
  route: readonly Point[]
  /** 标签上写的字（估宽度用） */
  text: string
  /** 人拖过的位置（不动） */
  fixed?: Point | null
  /** 选中的线：先放、不折叠 */
  priority?: boolean
}

export interface LabelPlacement {
  at: Point
  /** 折叠：这一组的代表——写「N 条」，悬停展开各条的字 */
  fold?: { n: number; ids: string[]; texts: string[] }
  /** 折进别的标签里了（不单独画） */
  hidden?: boolean
}

/** 标签高与间隙 */
export const LABEL_H = 20
const GAP = 4

/** 估标签宽：中日韩文字 12px，其余 6.5px，两侧留白 */
export function labelWidth(text: string): number {
  let w = 0
  for (const ch of text) w += /[⺀-鿿＀-￯]/.test(ch) ? 12 : 6.5
  return Math.ceil(Math.min(240, w + 14))
}

interface Rect {
  x: number
  y: number
  w: number
  h: number
}
const rectAt = (p: Point, w: number): Rect => ({ x: p.x - w / 2, y: p.y - LABEL_H / 2, w, h: LABEL_H })
const hit = (a: Rect, b: Rect) => a.x < b.x + b.w + GAP && b.x < a.x + a.w + GAP && a.y < b.y + b.h + GAP && b.y < a.y + a.h + GAP

/** 走线中点所在的那一段：端点与中点 */
function midSegment(route: readonly Point[]): { a: Point; b: Point; mid: Point } {
  const lens = route.slice(1).map((p, i) => Math.hypot(p.x - route[i].x, p.y - route[i].y))
  let rest = lens.reduce((n, l) => n + l, 0) / 2
  for (let i = 0; i < lens.length; i++) {
    if (rest <= lens[i] && lens[i] > 0) {
      const k = rest / lens[i]
      const a = route[i]
      const b = route[i + 1]
      return { a, b, mid: { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k } }
    }
    rest -= lens[i]
  }
  const p = route[route.length - 1] ?? { x: 0, y: 0 }
  return { a: p, b: p, mid: p }
}

/** 沿这一段从中点往两边一格一格试的位置（不出这一段） */
function candidates(seg: { a: Point; b: Point; mid: Point }, w: number): Point[] {
  const vertical = Math.abs(seg.b.x - seg.a.x) < Math.abs(seg.b.y - seg.a.y)
  const step = (vertical ? LABEL_H : w) + GAP
  const len = Math.hypot(seg.b.x - seg.a.x, seg.b.y - seg.a.y)
  const ux = len ? (seg.b.x - seg.a.x) / len : 0
  const uy = len ? (seg.b.y - seg.a.y) / len : 0
  const from = Math.hypot(seg.mid.x - seg.a.x, seg.mid.y - seg.a.y)
  const half = (vertical ? LABEL_H : w) / 2
  const out: Point[] = [seg.mid]
  for (let k = 1; k <= 12; k++)
    for (const s of [k, -k]) {
      const t = from + s * step
      if (t < half || t > len - half) continue
      out.push({ x: seg.a.x + ux * t, y: seg.a.y + uy * t })
    }
  return out
}

export function avoidLabels(list: readonly LabelInput[]): Map<string, LabelPlacement> {
  const out = new Map<string, LabelPlacement>()
  const placed: { id: string; r: Rect }[] = []
  for (const l of list)
    if (l.fixed) {
      out.set(l.id, { at: l.fixed })
      placed.push({ id: l.id, r: rectAt(l.fixed, labelWidth(l.text)) })
    }
  const rest = list.filter(l => !l.fixed && l.route.length >= 2)
  const order = [...rest].sort((a, b) => Number(!!b.priority) - Number(!!a.priority) || (a.id < b.id ? -1 : 1))
  /** 放不下的：碰着的那一个（已放下的）→ 放不下的这些 */
  const stuck = new Map<string, string[]>()
  for (const l of order) {
    const w = labelWidth(l.text)
    const seg = midSegment(l.route)
    const spot = candidates(seg, w).find(p => !placed.some(q => hit(rectAt(p, w), q.r)))
    if (spot) {
      out.set(l.id, { at: spot })
      placed.push({ id: l.id, r: rectAt(spot, w) })
      continue
    }
    const blocker = placed.find(q => hit(rectAt(seg.mid, w), q.r))?.id ?? placed[0]?.id
    if (!blocker || l.priority) {
      out.set(l.id, { at: seg.mid })
      continue
    }
    stuck.set(blocker, [...(stuck.get(blocker) ?? []), l.id])
  }
  // 折叠：碰着的那一个（人拖过的或选中的除外——那就折到这一组里第一个能折的）当代表，写「N 条」
  const text = new Map(list.map(l => [l.id, l.text]))
  const pinned = new Set(list.filter(l => l.fixed || l.priority).map(l => l.id))
  for (const [blocker, ids] of stuck) {
    const host = pinned.has(blocker) ? ids[0] : blocker
    const group = pinned.has(blocker) ? ids : [blocker, ...ids]
    const at = out.get(host)?.at ?? midSegment(list.find(l => l.id === host)!.route).mid
    out.set(host, { at, fold: { n: group.length, ids: group, texts: group.map(id => text.get(id) ?? '') } })
    for (const id of group) if (id !== host) out.set(id, { at, hidden: true })
  }
  return out
}
