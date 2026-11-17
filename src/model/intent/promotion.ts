/**
 * 晋升合并（X48，第二十五轮 R2.5，ADR-0073）：`supersedes` 的草图归档时不再整份替换持久草图，而是合并——
 * 草图写了的字段覆盖，没写的字段从被替换的持久草图按 ID 保留（改 ID 的按血缘对上：显式的单一来源 `from`，或前缀级联的改 ID）。
 * 合并的单位：模块（任意深度）、关系与接口（按 ID）、分层（按父模块 + 层 ID）、张级字段（abstraction、closed、layout 等）。
 * 草图里有、持久草图里没有的照草图；持久草图里有、草图的结构里没有的模块不保留（结构以草图为准，草图没写 children 时保留持久草图的子树）。
 * 血缘 `from` 只在设计里有意义，晋升后去掉。
 * 输出是「往草图文档里补什么、删什么」的一组补丁（路径相对草图文件的 YAML 根），由接入层按补丁写 YAML 文档（保留草图的格式与注释）。纯函数。
 */
import { prefixMap, sketchLineage, unmapId } from './lineage'
import { ROOT_MOUNT, STRATA_FILE, type ModelIndex, type ModuleDef, type SketchDef, type StratumDef } from '../types'
import type { SketchSet } from './types'

export const SKELETON_FILE = 'intent/skeleton.yaml'


export type YamlPath = (string | number)[]

export interface PromotionPatch {
  /** 补上的字段：路径与值（来自持久草图） */
  fill: { path: YamlPath; value: unknown }[]
  /** 去掉的字段（设计专用：血缘 from、supersedes）与要改的元数据 */
  drop: YamlPath[]
  set: { path: YamlPath; value: unknown }[]
  /** 按 ID 对上而保留了字段的模块（草图 ID → 持久草图 ID） */
  matched: Record<string, string>
  /** 补了字段的模块与各补了哪些字段（预览「保留了哪些」） */
  kept: { id: string; fields: string[] }[]
  /** 草图里与基线或当前版本相同、因而不写进持久草图的分层（父模块） */
  strataUnchanged: string[]
  /** 写进持久草图的分层（父模块） */
  strataWritten: string[]
}

type Rec = Record<string, unknown>
const isRec = (x: unknown): x is Rec => !!x && typeof x === 'object' && !Array.isArray(x)

/** 持久草图里全部模块：ID → 定义 */
function indexModules(list: readonly ModuleDef[] | undefined, out = new Map<string, ModuleDef>()): Map<string, ModuleDef> {
  for (const m of list ?? []) {
    out.set(m.id, m)
    indexModules(m.children, out)
  }
  return out
}

/** 一组按 ID 的条目（关系、接口）：草图没写的字段从持久草图同 ID 的补上 */
function fillById(design: readonly Rec[] | undefined, persistent: readonly Rec[] | undefined, at: YamlPath, fill: PromotionPatch['fill']) {
  const prev = new Map((persistent ?? []).filter(isRec).map(x => [x.id, x] as const))
  ;(design ?? []).forEach((x, i) => {
    if (!isRec(x)) return
    const p = prev.get(x.id)
    if (!p) return
    for (const [k, v] of Object.entries(p)) if (!(k in x)) fill.push({ path: [...at, i, k], value: v })
  })
}

/**
 * X48：草图（design）晋升替换持久草图（persistent）时的合并补丁。design、persistent 是两份文件里 `sketch:` 下的原始对象（YAML 解析结果），
 * target 为被替换的持久草图 ID
 */
export interface PromotionOptions {
  /** 对照的版本（设计的基线与当前版本）：草图里与其中之一相同的一节分层不是本设计的改动，不写进持久草图（X48，避免把过时的复制品晋升成意图） */
  versions?: readonly ModelIndex[]
}

const sameSet = (a: readonly string[] | undefined, b: readonly string[] | undefined) => {
  const x = [...(a ?? [])].sort()
  const y = [...(b ?? [])].sort()
  return x.length === y.length && x.every((v, i) => v === y[i])
}
const txt = (x: string | undefined) => (x ?? '').trim()

/** 一节分层（父模块下的全部层）的成员：层上写的 members 与草图里写了 stratum 的直接子模块 */
function layerMembers(design: SketchDef, parent: string, l: StratumDef): string[] {
  const kids: ModuleDef[] = []
  const find = (list: readonly ModuleDef[] | undefined, under: string) => {
    for (const m of list ?? []) {
      if (under === parent) kids.push(m)
      find(m.children, m.id)
    }
  }
  find(design.modules, design.mount === ROOT_MOUNT ? ROOT_MOUNT : design.mount)
  return [...(l.members ?? []), ...kids.filter(m => m.stratum === l.id).map(m => m.id)]
}

/** X48：草图里父模块 parent 的一节分层与某个版本里的相同（层、层序、可依赖、成员与文字字段都相同） */
export function strataSame(design: SketchDef, parent: string, index: ModelIndex): boolean {
  const layers = design.strata?.[parent] ?? []
  const pid = parent === ROOT_MOUNT ? index.rootId : parent
  const actual = index.strata.get(pid) ?? []
  if (layers.length !== actual.length) return false
  return layers.every(l => {
    const a = actual.find(x => x.id === l.id)
    return (
      !!a &&
      txt(l.name) === txt(a.name) &&
      (l.order ?? null) === (a.order ?? null) &&
      sameSet(l.mayDependOn, a.mayDependOn) &&
      sameSet(layerMembers(design, parent, l), a.members) &&
      // 文字字段写了才比（同 X4 的「写了才比」）
      (l.asks === undefined || txt(l.asks) === txt(a.asks)) &&
      (l.admits === undefined || txt(l.admits) === txt(a.admits)) &&
      (l.abstraction === undefined || txt(l.abstraction) === txt(a.abstraction))
    )
  })
}

export function promotionPatch(design: SketchDef, persistent: SketchDef | null, target: string, opts: PromotionOptions = {}): PromotionPatch {
  const fill: PromotionPatch['fill'] = []
  const drop: YamlPath[] = [['sketch', 'supersedes']]
  const set: PromotionPatch['set'] = [
    { path: ['sketch', 'id'], value: target },
    { path: ['sketch', 'lifetime'], value: 'persistent' },
  ]
  const matched: Record<string, string> = {}
  const kept: PromotionPatch['kept'] = []
  const prevMods = indexModules(persistent?.modules)
  const lineage = sketchLineage([design])
  const map = prefixMap(lineage)
  const counterpart = (m: ModuleDef): ModuleDef | undefined => {
    const from = lineage.get(m.id)
    if (from?.length === 1 && prevMods.has(from[0])) return prevMods.get(from[0])
    if (from && from.length > 1) return undefined
    return prevMods.get(m.id) ?? prevMods.get(unmapId(map, m.id))
  }
  const walk = (list: readonly ModuleDef[] | undefined, at: YamlPath) => {
    ;(list ?? []).forEach((m, i) => {
      const here = [...at, i]
      if ((m as unknown as Rec).from !== undefined) drop.push([...here, 'from'])
      const p = counterpart(m)
      if (p) {
        matched[m.id] = p.id
        const fields: string[] = []
        for (const [k, v] of Object.entries(p)) {
          if (k === 'id' || k in m) continue
          // 草图没写 children：保留持久草图的子树（ID 按前缀级联跟着改）
          if (k === 'children' && p.id !== m.id) continue
          fill.push({ path: [...here, k], value: v })
          fields.push(k)
        }
        if (fields.length) kept.push({ id: m.id, fields })
      }
      walk(m.children, [...here, 'children'])
    })
  }
  walk(design.modules, ['sketch', 'modules'])
  if (persistent) {
    fillById(design.relations as Rec[] | undefined, persistent.relations as Rec[] | undefined, ['sketch', 'relations'], fill)
    fillById(design.interfaces as Rec[] | undefined, persistent.interfaces as Rec[] | undefined, ['sketch', 'interfaces'], fill)
    fillById(design.dataStructures as Rec[] | undefined, persistent.dataStructures as Rec[] | undefined, ['sketch', 'dataStructures'], fill)
    // 张级字段：草图没写的保留
    for (const [k, v] of Object.entries(persistent)) {
      if (k in design || k === 'id' || k === 'lifetime' || k === 'supersedes' || k === 'mount' || k === 'strata') continue
      fill.push({ path: ['sketch', k], value: v })
    }
  }
  // 分层（按父模块一节）：草图改了的一节照草图（层按 ID 从持久草图补文字字段）；草图里与基线或当前版本相同的一节不是本设计的改动——
  // 持久草图原有就保留原有的，没有就不写（它在别处，如 intent/strata.yaml，同一处分层只留一处）
  const strata: Record<string, StratumDef[]> = {}
  const unchanged: string[] = []
  for (const [parent, layers] of Object.entries(design.strata ?? {})) {
    const prev = persistent?.strata?.[parent] ?? persistent?.strata?.[unmapId(map, parent)]
    if ((opts.versions ?? []).some(v => strataSame(design, parent, v))) {
      unchanged.push(parent)
      if (prev) strata[parent] = prev
      continue
    }
    const prevById = new Map((prev ?? []).map(l => [l.id, l] as const))
    strata[parent] = layers.map(l => ({ ...prevById.get(l.id), ...l }))
  }
  for (const [parent, layers] of Object.entries(persistent?.strata ?? {})) if (!(parent in strata) && !(design.strata && parent in design.strata)) strata[parent] = layers
  if (Object.keys(strata).length) set.push({ path: ['sketch', 'strata'], value: strata })
  else if (design.strata) drop.push(['sketch', 'strata'])
  return { fill, drop, set, matched, kept, strataUnchanged: unchanged, strataWritten: Object.keys(strata).filter(p => !unchanged.includes(p) && !!design.strata?.[p]) }
}

/** X48：把补丁用在一个普通对象上（单测与预览的内存版；接入层按同一份补丁改 YAML 文档） */
export function applyPromotion(raw: { sketch: SketchDef }, patch: PromotionPatch): { sketch: SketchDef } {
  const out = structuredClone(raw) as unknown as Rec
  const setAt = (path: YamlPath, value: unknown) => {
    let cur = out as Rec | unknown[]
    for (const k of path.slice(0, -1)) cur = (cur as Rec)[k as string] as Rec
    ;(cur as Rec)[path[path.length - 1] as string] = structuredClone(value)
  }
  const dropAt = (path: YamlPath) => {
    let cur = out as Rec | undefined
    for (const k of path.slice(0, -1)) cur = cur?.[k as string] as Rec | undefined
    if (cur) delete cur[path[path.length - 1] as string]
  }
  for (const f of patch.fill) setAt(f.path, f.value)
  for (const s of patch.set) setAt(s.path, s.value)
  for (const d of patch.drop) dropAt(d)
  return out as unknown as { sketch: SketchDef }
}

/** 模块的定义在人拥有的骨架里（第二级名称属人的意图） */
export const inSkeleton = (index: ModelIndex | undefined, id: string): boolean => index?.modules.get(id)?.src.file === SKELETON_FILE

/** 一节分层现在住在哪个人拥有的文件：当前版本里它的出处；没有时根与有骨架晋升的写骨架，其余写 intent/strata.yaml */
export function strataHome(ctx: { current?: ModelIndex; sketches: SketchSet }, parent: string): string {
  const pid = parent === ROOT_MOUNT ? ctx.current?.rootId ?? parent : parent
  const file = ctx.current?.strata.get(pid)?.[0]?.src.file
  if (file === SKELETON_FILE || file === STRATA_FILE) return file
  const host = Object.values(ctx.sketches).find(d => d.strata && parent in d.strata)
  return parent === ROOT_MOUNT || host?.supersedes === 'skeleton' ? SKELETON_FILE : STRATA_FILE
}

