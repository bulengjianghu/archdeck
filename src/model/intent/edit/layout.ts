/**
 * 引用节点与保存前清理（X19，ADR-0025；第二十六轮 ADR-0088、ADR-0089：草图不存坐标）：把外部模块放上画布作为待连端点、挂载点的原则（X10）。
 * 引用节点不单独存：它是一端在范围外的关系的外部端点，按「与挂载点同深度的祖先」折叠显示（05 裁决 4），数据仍记精确端点。
 * 还没有关系的引用在会话里以 layout.modules 的键占位（值不用），保存前由 layoutForSave 去掉整个 layout 节并给出没有关系而丢掉的清单。纯函数。
 */
import { ROOT_MOUNT, type RelationDef, type SketchDef, type SketchLayout } from '../../types'
import type { EditContext } from '../types'
import { locateAll } from './locate'
import { done, isKnown, reject, type OpOutcome } from './shared'

/** X19、05 裁决 4：外部端点显示为「与挂载点同深度的祖先」；挂载点子树内（本层模块的后代）折叠到本层模块；根草图不折叠 */
export function foldReference(mount: string, id: string): string {
  if (mount === ROOT_MOUNT) return id
  const depth = mount.split('.').length
  const parts = id.split('.')
  const keep = id.startsWith(`${mount}.`) ? depth + 1 : depth
  return parts.length > keep ? parts.slice(0, keep).join('.') : id
}

/** 本草图一端在范围外的关系的外部端点（精确 ID） */
function externalEnds(def: SketchDef, own: ReadonlySet<string>): { rel: RelationDef; end: string; dir: 'in' | 'out' }[] {
  const out: { rel: RelationDef; end: string; dir: 'in' | 'out' }[] = []
  for (const r of def.relations ?? []) {
    if (own.has(r.from) && !own.has(r.to)) out.push({ rel: r, end: r.to, dir: 'out' })
    else if (own.has(r.to) && !own.has(r.from)) out.push({ rel: r, end: r.from, dir: 'in' })
  }
  return out
}

/**
 * X19：本张草图的引用节点（显示用 ID）——一端在范围外的关系的外部端点按挂载点深度折叠，
 * 加上布局里放上画布、还不是本草图模块、也不是某条关系精确端点的（「引用外部模块」放上来的，或折叠节点的位置）
 */
export function referenceNodes(def: SketchDef): string[] {
  const own = new Set(locateAll(def).map(m => m.id))
  const out: string[] = []
  const add = (id: string) => {
    if (!own.has(id) && !out.includes(id)) out.push(id)
  }
  const ends = externalEnds(def, own)
  for (const e of ends) add(foldReference(def.mount, e.end))
  const precise = new Set(ends.map(e => e.end))
  for (const id of Object.keys(def.layout?.modules ?? {})) if (!precise.has(id) || foldReference(def.mount, id) === id) add(id)
  return out
}

/** X19：折叠进一个引用节点的关系（精确端点仍在数据里；面板展开列出） */
export function referenceRelations(def: SketchDef, ref: string): RelationDef[] {
  const own = new Set(locateAll(def).map(m => m.id))
  return externalEnds(def, own)
    .filter(e => e.end === ref || foldReference(def.mount, e.end) === ref)
    .map(e => e.rel)
}

/** 会话里的占位（引用节点的键，X19）；位置本身不再使用（ADR-0088、ADR-0089） */
const layoutOf = (def: SketchDef): SketchLayout => (def.layout ??= {})

/** X19、X22：把外部模块放上画布作为待连端点——会话里以 layout.modules 的键占位（值不用；位置按所属层排布），连上关系前保存即丢掉 */
export function addReference(def: SketchDef, ctx: EditContext, id: string): OpOutcome {
  if (locateAll(def).some(m => m.id === id)) return reject('invalid', `「${id}」是本草图的模块，不是引用`)
  if (def.mount === ROOT_MOUNT) return reject('root-only', '根草图没有外部引用：两端都是层或第二级模块（X19）')
  if (id === def.mount) return reject('invalid', '挂载点不能作为引用节点')
  if (!isKnown(def, ctx, id)) return reject('not-found', `找不到模块「${id}」`)
  const modules = (layoutOf(def).modules ??= {})
  modules[id] ??= { x: 0, y: 0 }
  return done({ created: [id] })
}

/** X19：删引用节点——折叠进它的关系与它（及其精确端点）在布局里的位置一并删 */
export function removeReference(def: SketchDef, id: string): OpOutcome {
  if (locateAll(def).some(m => m.id === id)) return reject('invalid', `「${id}」是本草图的模块，不是引用`)
  if (!referenceNodes(def).includes(id)) return reject('not-found', `画布上没有引用节点「${id}」`)
  const rels = referenceRelations(def, id)
  const gone = rels.map(r => r.id)
  const ends = new Set(rels.flatMap(r => [r.from, r.to]))
  if (def.relations) {
    def.relations = def.relations.filter(r => !gone.includes(r.id))
    if (!def.relations.length) delete def.relations
  }
  if (def.layout?.modules) {
    delete def.layout.modules[id]
    for (const e of ends) if (foldReference(def.mount, e) === id) delete def.layout.modules[e]
  }
  for (const r of gone) if (def.layout?.relations) delete def.layout.relations[r]
  if (def.layout?.modules && !Object.keys(def.layout.modules).length) delete def.layout.modules
  if (def.layout?.relations && !Object.keys(def.layout.relations).length) delete def.layout.relations
  if (def.layout && !Object.keys(def.layout).length) delete def.layout
  return done({ removed: [id, ...gone] })
}

export function setAbstraction(def: SketchDef, text: string): OpOutcome {
  if (def.mount === ROOT_MOUNT) return reject('invalid', '根挂载没有父模块原则：各层的原则写在层的 abstraction 等字段（X10）')
  if (text.trim()) def.abstraction = text.trim()
  else delete def.abstraction
  return done()
}

/**
 * 保存前的草图（第二十六轮修订，ADR-0088）：整节 layout 去掉（位置不归人，草图不存坐标；已有的 layout 节下一次保存时自然消失）；
 * 返回去掉后的草图与其中没有关系而丢掉的引用占位（X19，供提示；有关系的引用照存关系）。
 */
export function layoutForSave(def: SketchDef): { sketch: SketchDef; dropped: string[] } {
  if (!def.layout) return { sketch: def, dropped: [] }
  // 第二十六轮（ADR-0088，1-2「位置不归人」）：layout 写不出——读到的旧坐标与会话里的位置都不落盘；没有关系的引用占位照旧报出（供提示）
  const own = new Set(locateAll(def).map(m => m.id))
  const ends = new Set((def.relations ?? []).flatMap(r => [r.from, r.to]).flatMap(e => [e, foldReference(def.mount, e)]))
  const dropped = Object.keys(def.layout.modules ?? {}).filter(id => !own.has(id) && !ends.has(id))
  const { layout: _layout, ...sketch } = def
  return { sketch, dropped }
}
