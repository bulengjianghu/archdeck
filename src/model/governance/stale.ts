/**
 * 合入后过期检查（C6，契约 X10，ADR-0094 G11）：一次合入（base..head 改到的源码）让哪些模块的描述或图解过期。
 * 纯函数：git 的事实（改到的路径、其中描述生成之后也改过的路径）与图解（有哪些、现在是否已过期，EX-7）由接入层给，这里只按归属推（架构治理不直接依赖图解，依赖白名单）。
 * - 描述过期（MS-1）：改到的、在描述的 source.commit 之后也改过的路径，其归属模块的描述过期。
 * - 图解过期（MS-2）：有图解的模块 E，① 图解现在就已过期（EX-7 同一判法）且改到的路径在 E 的子树里；
 *   或 ② 描述过期的模块是 E 本身或 E 的直接子模块（依据含本模块与直接子模块的描述，EX-6）。更深的不连带祖先。
 */
import { moduleName } from '../names'
import type { ModelIndex } from '../types'
import type { SourceOwnership } from '../source/types'

export type StaleReason = 'description' | 'explainer'

export interface StaleModule {
  id: string
  name: string
  reasons: StaleReason[]
  /** 这个模块的图解路径（描述目录相对）；不含 explainer 原因时为空 */
  explainers: string[]
  /** 改到的、落在它（子树）里的源码路径 */
  paths: string[]
}

export interface StaleInput {
  index: ModelIndex
  /** 改到的路径的归属（assignFiles 对改到的路径算） */
  own: Pick<SourceOwnership, 'owners'>
  /** base..head 改到的路径 */
  changed: readonly string[]
  /** 其中在描述的 source.commit..head 之间也改过的（描述已包含 head 时为空） */
  describedStale: ReadonlySet<string>
  /** 有图解的模块 → 图解路径与它现在是否已过期（explainerModules + explainerStatus，EX-7），按模块树顺序 */
  explainers: ReadonlyMap<string, { path: string; stale: boolean }>
}

export interface StaleResult {
  modules: StaleModule[]
  counts: { description: number; explainer: number }
}

export function staleModules(input: StaleInput): StaleResult {
  const { index, own, changed, describedStale, explainers } = input
  const inSubtree = (id: string, owner: string) => (index.pathOf.get(owner) ?? []).includes(id)
  /** 改到的路径 → 归属模块（冲突时多个） */
  const owned = changed.map(p => ({ path: p, owners: own.owners.get(p) ?? [] })).filter(x => x.owners.length)

  const entries = new Map<string, { reasons: Set<StaleReason>; explainers: Set<string>; paths: Set<string> }>()
  const entry = (id: string) => {
    let e = entries.get(id)
    if (!e) entries.set(id, (e = { reasons: new Set(), explainers: new Set(), paths: new Set() }))
    return e
  }

  // MS-1：描述过期
  const descStale = new Set<string>()
  for (const x of owned)
    if (describedStale.has(x.path))
      for (const o of x.owners) {
        descStale.add(o)
        const e = entry(o)
        e.reasons.add('description')
        e.paths.add(x.path)
      }

  // MS-2：图解过期
  for (const [id, ex] of explainers) {
    const file = ex.path
    const under = owned.filter(x => x.owners.some(o => inSubtree(id, o))).map(x => x.path)
    if (!under.length) continue
    const already = ex.stale
    const near = [...descStale].some(d => d === id || parentOf(index, d) === id)
    if (!already && !near) continue
    const e = entry(id)
    e.reasons.add('explainer')
    e.explainers.add(file)
    for (const p of under) e.paths.add(p)
  }

  const order = treeOrder(index)
  const modules = [...entries.entries()]
    .sort(([a], [b]) => (order.get(a) ?? Infinity) - (order.get(b) ?? Infinity) || (a < b ? -1 : 1))
    .map(([id, e]) => ({
      id,
      name: moduleName(index, id),
      reasons: (['description', 'explainer'] as const).filter(r => e.reasons.has(r)),
      explainers: [...e.explainers].sort(),
      paths: [...e.paths].sort(),
    }))
  return {
    modules,
    counts: { description: modules.filter(m => m.reasons.includes('description')).length, explainer: modules.filter(m => m.reasons.includes('explainer')).length },
  }
}

/** 模块的父模块（路径上倒数第二个）；顶层模块的父是系统根 */
function parentOf(index: ModelIndex, id: string): string | null {
  const p = index.pathOf.get(id)
  return p && p.length >= 2 ? p[p.length - 2] : null
}

/** 模块树的先序次序（系统根在前） */
function treeOrder(index: ModelIndex): Map<string, number> {
  const out = new Map<string, number>()
  const walk = (id: string) => {
    out.set(id, out.size)
    for (const c of index.childrenOf.get(id) ?? []) walk(c)
  }
  walk(index.rootId)
  return out
}

/** X10 的一句话结论 */
export function staleSummary(r: StaleResult): string {
  if (!r.modules.length) return '这次合入没有让任何模块的描述或图解过期'
  return `这次合入让 ${r.modules.length} 个模块的描述或图解过期：描述 ${r.counts.description}、图解 ${r.counts.explainer}`
}
