/**
 * 新模块的种类与同级兄弟不一致（SV-6，89 号方案 S5，任务 B 的失误）：草图里新建的模块（描述里没有），它的 `kind` 与同一父模块下其余子模块
 * （描述里的与草图里的，草图改写了的以草图为准）写了 kind 的全部一致、却和它不同（或它没写）时，提醒一句。兄弟本身就不一致、或都没写时不提醒。
 * 只提醒不报错（`arch sketch validate` 的 warning）。纯函数
 */
import { moduleName } from '../names'
import type { ModelIndex, SketchDef } from '../types'
import { locateAll } from './edit/locate'

export interface KindSiblingNote {
  id: string
  name: string
  /** 新模块写的 kind（没写为 null） */
  kind: string | null
  /** 兄弟们一致的 kind */
  siblings: string
  /** 写了 kind 的兄弟数 */
  count: number
  parent: string
  /** 草图里的位置（如 sketch.modules.0） */
  path: string
  message: string
}

export function kindSiblingNotes(index: ModelIndex, def: SketchDef): KindSiblingNote[] {
  const located = locateAll(def).map(m => ({ ...m, parent: m.parentId ?? index.rootId }))
  const inSketch = new Map(located.map(m => [m.id, m]))
  const kindOf = (id: string): string | undefined => inSketch.get(id)?.node.kind ?? index.modules.get(id)?.kind
  const out: KindSiblingNote[] = []
  for (const m of located) {
    if (index.modules.has(m.id)) continue
    const siblings = new Set([...(index.childrenOf.get(m.parent) ?? []), ...located.filter(x => x.parent === m.parent).map(x => x.id)])
    siblings.delete(m.id)
    const kinds = [...siblings].map(kindOf).filter((k): k is string => !!k)
    const distinct = new Set(kinds)
    if (distinct.size !== 1) continue
    const [k] = distinct
    const mine = m.node.kind?.trim() || null
    if (mine === k) continue
    const name = m.node.name ?? m.id
    out.push({
      id: m.id,
      name,
      kind: mine,
      siblings: k,
      count: kinds.length,
      parent: m.parent,
      path: `${m.path}.kind`,
      message: `新模块「${name}」${mine ? `的 kind 是「${mine}」` : '没写 kind'}，「${moduleName(index, m.parent)}」下同级的 ${kinds.length} 个模块都是「${k}」：确认是不是写错了`,
    })
  }
  return out
}
