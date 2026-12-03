/**
 * V24（ADR-0087，裁决 25、32、46③）：对照态的逐处导航——「‹ 第 k 处 · 成员 m / n ›」。
 * 不另存状态：「第 k 处」= 当前选中在 facts.contrast.places 里的位置——选中一处（b:<from>=><to>）就是那一处；选中一个成员（交互 r: / 依赖 d:）
 * 就是它所在的那一处、第 m 个成员；别的选中（或没有选中）不在任何一处。places 已按「新的在前、已登记的在后」排好，导航照数组次序走。纯函数。
 */
import type { LevelContrast } from '@/model'
import type { Selection } from '../../transition'

export interface PlaceCursor {
  /** 第几处（从 0 起）；不在任何一处为 null */
  place: number | null
  /** 当前成员（从 0 起）；停在一处、没有展开到成员时为 null */
  member: number | null
  /** 处数 */
  total: number
}

export function placeCursor(contrast: Pick<LevelContrast, 'places'> | null, sel: Selection | null): PlaceCursor {
  const places = contrast?.places ?? []
  const total = places.length
  if (!sel) return { place: null, member: null, total }
  if (sel.kind === 'pair') {
    const i = places.findIndex(p => p.key === sel.id)
    return { place: i >= 0 ? i : null, member: null, total }
  }
  if (sel.kind === 'relation' || sel.kind === 'dep') {
    const kind = sel.kind === 'relation' ? 'relation' : 'dep'
    for (let i = 0; i < places.length; i++) {
      const m = places[i].members.findIndex(x => x.kind === kind && x.id === sel.id)
      if (m >= 0) return { place: i, member: m, total }
    }
  }
  return { place: null, member: null, total }
}

/** 上一处 / 下一处：停在那一处（b:）；不在任何一处时下一处 = 第 1 处、上一处 = 最后一处；首尾循环 */
export function stepPlace(contrast: Pick<LevelContrast, 'places'> | null, sel: Selection | null, dir: 1 | -1): Selection | null {
  const places = contrast?.places ?? []
  if (!places.length) return null
  const { place } = placeCursor(contrast, sel)
  const next = place === null ? (dir === 1 ? 0 : places.length - 1) : (place + dir + places.length) % places.length
  return { kind: 'pair', id: places[next].key }
}

/** 这一处的上一个 / 下一个成员（交互 r:、依赖 d:）；停在一处还没展开时下一个 = 第 1 个成员；首尾循环 */
export function stepMember(contrast: Pick<LevelContrast, 'places'> | null, sel: Selection | null, dir: 1 | -1): Selection | null {
  const places = contrast?.places ?? []
  const { place, member } = placeCursor(contrast, sel)
  if (place === null) return null
  const ms = places[place].members
  if (!ms.length) return null
  const next = member === null ? (dir === 1 ? 0 : ms.length - 1) : (member + dir + ms.length) % ms.length
  const m = ms[next]
  return { kind: m.kind === 'relation' ? 'relation' : 'dep', id: m.id }
}

/**
 * CV-7、TD-13（ADR-0096 决策 7 / ADR-0097 决策 1，第二十八轮批 4）：处 ↔ 件的互查——每一处列出它对应的待办（稳定键），核对里的件能回到它那一处。
 * 处、条、件各有定义，不相加、不要求相等：一条交互成员对应 `unconfirmed:<关系>` 的件（若有）；依赖成员对应 `undescribed:<依赖>` 与落在同一对模块上的违规件
 * （U6 合并的多依赖方违规 from 为 '*'，被依赖方相同即算）。只认 待确认 / 待修 两组（提示不算件，ADR-0093）。
 */
export interface PlaceTodo {
  key: string
  reworkId?: string
  kind: string
  pair?: { from: string; to: string }
}
export function todosOfPlace<T extends PlaceTodo>(place: LevelContrast['places'][number], items: readonly T[]): T[] {
  const hit = (it: T) =>
    place.members.some(m => {
      if (m.kind === 'relation') return it.reworkId === `unconfirmed:${m.id}`
      if (it.reworkId === `undescribed:${m.id}`) return true
      if (it.kind !== 'violation' && it.kind !== 'order') return false
      const [from, to] = m.id.split('->')
      return !!it.pair && it.pair.to === to && (it.pair.from === from || it.pair.from === '*')
    })
  return items.filter(hit)
}
/** CV-7：一件待办在本层的第几处（从 0 起）；不在任何一处为 null */
export function placeOfTodo(contrast: Pick<LevelContrast, 'places'> | null, item: PlaceTodo): number | null {
  const i = contrast?.places.findIndex(p => todosOfPlace(p, [item]).length > 0) ?? -1
  return i >= 0 ? i : null
}
