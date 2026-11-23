/**
 * 影响面估算（CI-6；DL-7 第二十五轮修订，R5，ADR-0078）：分两层说——
 * - **直接改动**：草图里动到的模块，按落点分组（结构改动 / 文字改动 / 张级意图），张级字段（分层）也算：
 *   设计侧 ID 与按血缘映射回的基线 ID 都列（改 ID、移动、合并、拆分、删除连同子树）；
 * - **直接依赖者**：只往外看一跳——依赖结构改动的模块（当前描述与基线里 from → 被改模块的关系）；
 * - 传入闭包（IncomingOf 由调用方给：设计里没有代码事实，用当前版本描述的关系图 incomingByRelations，DL-27）只给一个数字。
 * 涉及的场景按映射回的基线模块取（R4 的 scenariosOf）。全是新框时 fresh（「估 / 实际」写「新」）。纯函数。
 */
import { prefixMap, sketchLineage, unmapId, mapId } from '../intent/lineage'
import { locateAll } from '../intent/edit/locate'
import type { SketchSet } from '../intent/types'
import { ROOT_MOUNT, type ModelIndex, type StratumDef } from '../types'
import { baselineOrigins, changeEnds, isFresh, type ChangeItem } from './items'
import { STRATA_FIELD, type TaskLanding } from './landing'

/** 一个基线模块的传入闭包（谁依赖它，含间接）；查不到为 null */
export type IncomingOf = (module: string) => readonly string[] | null

/**
 * DL-96：直接改动的分组，与任务单的落点（DL-85，taskLanding）同一口径：结构改动 = 改代码、文字改动 = 改说明、张级意图 = 人来做。
 * 第二十五轮合并：D 线先自分组留的映射点接到 A 线的落点类型；哪些字段算结构差别与 landing.ts 的 structural 一致（可依赖 mayDependOn 这里算结构、落点算改说明：议，见 23-merge-report）。
 */
export type ImpactGroup = 'structure' | 'text' | 'intent'
export const IMPACT_GROUPS: readonly ImpactGroup[] = ['structure', 'text', 'intent']
/** 本分组 → 任务单的落点 */
export const IMPACT_GROUP_LANDING: Record<ImpactGroup, TaskLanding> = { structure: 'code', text: 'describe', intent: 'owner' }

/** 字段 → 分组：人拥有的意图字段（角色、所在层、分层）为张级意图；动代码结构的字段（模块的父与类型、代码位置，关系的两端、类型、经由，接口的属主与实现者）为结构改动；其余文字为文字改动 */
const INTENT_FIELDS = new Set(['role', 'stratum', STRATA_FIELD])
const STRUCTURE_FIELDS = new Set(['parent', 'kind', 'mayDependOn', 'codeRefs', 'from', 'to', 'type', 'via', 'owner', 'implementedBy'])
export function fieldGroup(field: string): ImpactGroup {
  return INTENT_FIELDS.has(field) ? 'intent' : STRUCTURE_FIELDS.has(field) ? 'structure' : 'text'
}

/** 一处直接改动：一个模块在一个分组下，由哪几项（号或张级字段）带来 */
export interface DirectChange {
  module: string
  group: ImpactGroup
  /** 带来它的改动项的键（张级分层为 `strata:<挂载点>:<父模块>`） */
  via: string[]
  /** 基线里没有（新框，或改 ID / 移动后的新 ID） */
  fresh: boolean
  /** 改 ID / 移动 / 合并前的旧 ID：为「估 / 实际」对得上而列，呈现时不另算 */
  alias?: true
}

export interface ImpactEstimate {
  /** 映射回的基线模块（场景按它取） */
  origins: string[]
  /** 直接改动（按模块、分组各一条，模块 ID 排序） */
  direct: DirectChange[]
  /** 直接改动的模块（去重，含旧 ID） */
  directModules: string[]
  /** 呈现用的直接改动模块数（不含旧 ID） */
  directCount: number
  /** 直接依赖者（一跳；不含直接改动的模块） */
  dependents: string[]
  /** 传入闭包里除直接改动与直接依赖者之外的模块数（只给数字） */
  closure: number
  /** 估的模块 = 直接改动 ∪ 直接依赖者（DL-49 记进 estimate.json） */
  modules: string[]
  /** 涉及的场景（映射回的基线模块参与的） */
  scenarios: string[]
  /** 全是新框（映射不回基线）：「估 / 实际」写「新」 */
  fresh: boolean
}

/** 没有代码事实时：按当前版本描述的关系（L5 的依赖方向，from 依赖 to）取传入闭包，子树内的关系算在它身上 */
export function incomingByRelations(index: ModelIndex): IncomingOf {
  const back = new Map<string, Set<string>>()
  for (const r of index.relations.values()) {
    if (!index.modules.has(r.from) || !index.modules.has(r.to)) continue
    for (const t of index.pathOf.get(r.to) ?? [r.to]) (back.get(t) ?? back.set(t, new Set()).get(t)!).add(r.from)
  }
  const within = (x: string, id: string) => (index.pathOf.get(x) ?? []).includes(id)
  return id => {
    if (!index.modules.has(id)) return null
    const seen = new Set<string>()
    const queue = [id]
    while (queue.length) {
      const cur = queue.shift()!
      for (const f of back.get(cur) ?? []) {
        if (seen.has(f) || within(f, id)) continue
        seen.add(f)
        queue.push(f)
      }
    }
    return [...seen].sort()
  }
}

const sameList = (a: readonly string[] | undefined, b: readonly string[] | undefined) => {
  const x = [...(a ?? [])].sort()
  const y = [...(b ?? [])].sort()
  return x.length === y.length && x.every((v, i) => v === y[i])
}

/**
 * DL-96：张级意图——草图写了的分层（strata）与基线里同一父模块的分层不同（层的集合、名称、层序、可依赖的层、原则、成员；成员按血缘映射回基线 ID 比），
 * 该父模块算一处直接改动（张级意图）。写了才比，同 X 核验的口径。
 */
export function strataChanges(sketches: SketchSet, baseline: ModelIndex): { mount: string; module: string }[] {
  const map = prefixMap(sketchLineage(Object.values(sketches)))
  const out: { mount: string; module: string }[] = []
  for (const def of Object.values(sketches)) {
    const own = locateAll(def)
    for (const [parent, list] of Object.entries(def.strata ?? {}) as [string, StratumDef[]][]) {
      const pid = parent === ROOT_MOUNT ? baseline.rootId : parent
      const actual = baseline.strata.get(unmapId(map, pid)) ?? []
      const differs =
        list.length !== actual.length ||
        list.some(l => {
          const a = actual.find(x => x.id === l.id)
          if (!a) return true
          const members = [...(l.members ?? []), ...own.filter(m => m.node.stratum === l.id && (m.parentId ?? (def.mount === ROOT_MOUNT ? ROOT_MOUNT : def.mount)) === parent).map(m => m.id)]
          return (
            (l.name !== undefined && l.name !== a.name) ||
            (l.order !== undefined && l.order !== a.order) ||
            (l.mayDependOn !== undefined && !sameList(l.mayDependOn, a.mayDependOn)) ||
            (l.abstraction !== undefined && l.abstraction.trim() !== (a.abstraction ?? '').trim()) ||
            !sameList([...new Set(members.map(m => unmapId(map, m)))], a.members)
          )
        })
      if (differs) out.push({ mount: def.mount, module: pid })
    }
  }
  return out
}

/** 关系变更里代码要跟着改的一端：依赖方（from，设计侧与基线侧）；被依赖的一端不因这条关系改代码。接口变更为 owner */
function codeEnds(sketches: SketchSet, baseline: ModelIndex): (c: ChangeItem['parts'][number]) => string[] {
  const relDefs = new Map(Object.values(sketches).flatMap(d => (d.relations ?? []).map(x => [x.id, x] as const)))
  const all = changeEnds(sketches, baseline)
  return c => {
    if (c.entity !== 'relation') return [...all(c)]
    const d = relDefs.get(c.id)
    const prev = baseline.relations.get(c.id)
    return [...(d ? [d.from] : []), ...(prev ? [prev.from] : [])]
  }
}

const textOnly = (c: { kind: string; fields?: string[] }) => c.kind === 'changed' && (c.fields ?? []).length > 0 && c.fields!.every(f => fieldGroup(f) === 'text')

/** 一项改动的直接改动（模块 → 分组）：结构项连同两侧子树与并进来的关系的依赖方；修改项按字段分组；关系项为依赖方、接口项为 owner */
function itemDirect(item: ChangeItem, sketches: SketchSet, baseline: ModelIndex, map: ReadonlyMap<string, string>): { module: string; group: ImpactGroup; alias?: true }[] {
  const out: { module: string; group: ImpactGroup; alias?: true }[] = []
  const add = (module: string, group: ImpactGroup, alias?: true) => out.push({ module: module === ROOT_MOUNT ? baseline.rootId : module, group, ...(alias ? { alias } : {}) })
  const ends = codeEnds(sketches, baseline)
  const origins = baselineOrigins(item, sketches, baseline)
  const designSide = new Set(item.modules)
  // 改 ID、移动、合并后的旧 ID：只为「估 / 实际」对得上而列，呈现时不另算（alias）
  const old = (o: string) => (designSide.has(o) ? undefined : (true as const))
  // X51（ADR-0088）：换带沿用张级意图——父模块的分层（人拥有）变了，算父模块一处张级意图；不动代码结构、不牵动依赖者
  if (item.kind === 'restratified') {
    if (item.facet) add(item.facet.parent, 'intent')
    return out
  }
  if (item.entity === 'module' && item.kind === 'changed') {
    const groups = new Set((item.fields ?? []).map(fieldGroup))
    for (const g of groups.size ? groups : new Set<ImpactGroup>(['text'])) {
      for (const m of item.modules) add(m, g)
      for (const o of origins) add(o, g, old(o))
    }
    return out
  }
  if (item.entity === 'module') {
    for (const m of item.modules) add(m, 'structure')
    for (const o of origins) add(o, 'structure', item.kind === 'removed' || item.kind === 'split' ? undefined : old(o))
    // 移走、改 ID、合并、拆分、删除：基线子树的 ID 跟着变——旧 ID 与映射后的新 ID 都算
    if (item.kind !== 'added')
      for (const o of origins)
        for (const d of baseline.modules.keys()) {
          if (d === o || !(baseline.pathOf.get(d) ?? []).includes(o)) continue
          const to = mapId(map, d)
          add(to, 'structure')
          if (to !== d) add(d, 'structure', true)
        }
    // 并进来的关系：依赖方的代码跟着改（引用路径、调用）
    for (const c of item.parts.slice(1)) for (const e of ends(c)) add(e, textOnly(c) ? 'text' : 'structure')
    return out
  }
  for (const c of item.parts) for (const e of ends(c)) add(e, textOnly(c) ? 'text' : 'structure')
  return out
}

/** DL-7（第二十五轮修订）：一组改动项的影响面——直接改动、直接依赖者（一跳）、传入闭包只给数 */
export function estimateImpact(
  items: readonly ChangeItem[],
  sketches: SketchSet,
  baseline: ModelIndex,
  current: ModelIndex,
  incoming: IncomingOf,
  opts: { sheets?: boolean } = {},
): ImpactEstimate {
  const map = prefixMap(sketchLineage(Object.values(sketches)))
  const origins = [...new Set(items.flatMap(i => baselineOrigins(i, sketches, baseline)))].sort()
  const byKey = new Map<string, DirectChange>()
  const put = (module: string, group: ImpactGroup, via: string, alias?: true) => {
    const k = `${group}\u0000${module}`
    const hit = byKey.get(k)
    if (hit) {
      if (!hit.via.includes(via)) hit.via.push(via)
      if (!alias) delete hit.alias
      return
    }
    byKey.set(k, { module, group, via: [via], fresh: !baseline.modules.has(module) && module !== baseline.rootId, ...(alias ? { alias } : {}) })
  }
  for (const it of items) for (const d of itemDirect(it, sketches, baseline, map)) put(d.module, d.group, it.key, d.alias)
  // 张级意图：分层不按号归，只在估整份设计时算（认可总览；提议卡只看一轮动过的号，传 sheets: false）
  if (opts.sheets !== false) for (const s of strataChanges(sketches, baseline)) put(s.module, 'intent', `strata:${s.mount}:${s.module}`)
  const direct = [...byKey.values()].sort((a, b) => a.module.localeCompare(b.module) || IMPACT_GROUPS.indexOf(a.group) - IMPACT_GROUPS.indexOf(b.group))
  const directModules = [...new Set(direct.map(d => d.module))].sort()
  const isDirect = new Set(directModules)
  // 一跳：依赖结构改动的模块（当前描述与基线里的关系，to 恰是被改的模块），子树内的不算
  const structural = new Set(direct.filter(d => d.group === 'structure').map(d => d.module))
  const within = (x: string, id: string, idx: ModelIndex) => (idx.pathOf.get(x) ?? []).includes(id)
  const dependents = new Set<string>()
  for (const idx of [current, baseline])
    for (const r of idx.relations.values())
      if (structural.has(r.to) && !isDirect.has(r.from) && idx.modules.has(r.from) && !within(r.from, r.to, idx)) dependents.add(r.from)
  const near = new Set([...isDirect, ...dependents])
  const far = new Set<string>()
  for (const m of structural) for (const x of incoming(m) ?? []) if (!near.has(x)) far.add(x)
  const scenarios = new Set<string>()
  for (const o of origins) for (const s of current.scenariosOf.get(o) ?? []) scenarios.add(s)
  return {
    origins,
    direct,
    directModules,
    directCount: new Set(direct.filter(d => !d.alias).map(d => d.module)).size,
    dependents: [...dependents].sort(),
    closure: far.size,
    modules: [...near].sort(),
    scenarios: [...scenarios].sort(),
    fresh: !origins.length && items.length > 0 && items.every(isFresh) && !direct.some(d => d.group === 'intent'),
  }
}

/** 直接改动按分组归拢（呈现层用）：分组 → 模块 */
export function directByGroup(est: Pick<ImpactEstimate, 'direct'>): { group: ImpactGroup; modules: string[] }[] {
  return IMPACT_GROUPS.map(group => ({ group, modules: est.direct.filter(d => d.group === group && !d.alias).map(d => d.module) })).filter(g => g.modules.length)
}
