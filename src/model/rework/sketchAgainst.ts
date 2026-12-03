/**
 * 外部草图对 head 的核验（SK-2、SK-3，契约 X4 §4.2，ADR-0094 I5）：`arch sketch-check --sketch` / `arch diff --sketch` 与任务视角（TV-5）共用这一份，
 * 保证偏离同一口径（D8，44 号裁决）。
 * - 核验对象是 I1 在 head 上的加载结果：描述是架构台这份，端口实现者取 head 的代码事实（X24）；持久草图参与矛盾检查，同设计草图；
 * - SK-3（E5，44 号裁决）：缺关系而 head 的代码事实里已有从一端子树到另一端子树的模块依赖——结构已经按约定连上、只是描述没跟上，
 *   不算偏离：提醒降为 info，附 `satisfiedBy: {code: 文件依赖条数}`。
 * 放在交付（model.rework）：它同时用草图核对（意图）与治理报告（架构治理），两边都能依赖的只有交付（strata.yaml 次序规则）。纯函数。
 */
import { sketchCheck, sketchLifetime } from '../intent/check'
import { mountScope } from '../intent/scope'
import { locateAll } from '../intent/edit/locate'
import type { AcceptedDeviation, SketchCheck, SketchDeviation } from '../intent/types'
import { moduleName } from '../names'
import { ROOT_MOUNT, type ModelIndex, type SketchEntity } from '../types'
import type { FileDep, GovernanceReport, PlannedNewModule } from '../governance'

/** base→head 之间新增（含变方向）的一条模块依赖（结构差异 GD-2 的 deps.added / deps.reversed） */
export interface AddedDep {
  key: string
  from: string
  to: string
  /** 文件依赖条数 */
  files?: number
}

export interface HeadSketchDeviation {
  /** 降级后的偏差（SK-3 命中时 severity 为 info） */
  deviation: SketchDeviation
  /** 缺关系时 head 的代码事实里从一端子树到另一端子树的文件依赖条数；其余为 0 */
  code: number
  /** SK-3：提醒因代码已有依赖降为 info */
  satisfiedBy?: { code: number }
  /** A-5（联调 54）：缺的关系被描述里一条更粗的关系覆盖（两端各是草图关系两端的祖先或自己，至少一端更粗） */
  coveredBy?: { relation: string; from: string; to: string }
  /** R3（L-89）：约定新建、代码已落在父模块下的模块——missing-module 降为 info */
  plannedNew?: { parent: string; files: string[] }
}

export interface HeadSketchCheck {
  check: SketchCheck
  deviations: HeadSketchDeviation[]
  counts: { error: number; warning: number; info: number }
  /** R3（L-89）：约定新建的模块（没给 planned 为空数组） */
  plannedNewModules: PlannedNewModule[]
}

/** R3：约定新建的模块与核对它的连线要用的代码事实 */
export interface PlannedNewInput {
  modules: readonly PlannedNewModule[]
  /** head 的文件依赖（K1） */
  deps: readonly Pick<FileDep, 'from' | 'to'>[]
  /** head 的文件归属 */
  owners: ReadonlyMap<string, readonly string[]>
}

/**
 * R3（第二轮，L-89，契约「第二轮补充」R3.1）：约定新建的模块——约定草图里写了、描述里还没有的模块，按草图父链接到描述里最近的祖先 P；
 * base→head 新加的源码文件里归属正好是 P 本身的，就是它的文件。同一个 P 下新建了几个模块时，路径里含模块 ID 最后一段的分给它，
 * 一个也分不到的文件列给这几个模块。没有文件的不算（代码还没落，照旧报 missing-module）。按 ID 排序。纯函数
 */
export function plannedNewModules(
  index: ModelIndex,
  def: SketchEntity['def'],
  input: { owners: ReadonlyMap<string, readonly string[]>; added: Iterable<string> },
): PlannedNewModule[] {
  const located = locateAll(def)
  const parent = new Map(located.map(m => [m.id, m.parentId]))
  const anchor = (id: string): string | undefined => {
    const seen = new Set([id])
    let p = parent.get(id)
    while (p && !index.modules.has(p) && !seen.has(p)) {
      seen.add(p)
      p = parent.get(p)
    }
    return p && index.modules.has(p) ? p : undefined
  }
  const groups = new Map<string, { id: string; name: string }[]>()
  for (const m of located) {
    if (index.modules.has(m.id)) continue
    const p = anchor(m.id)
    if (p) groups.set(p, [...(groups.get(p) ?? []), { id: m.id, name: m.node.name ?? m.id }])
  }
  if (!groups.size) return []
  const added = [...new Set(input.added)].sort()
  const out: PlannedNewModule[] = []
  for (const [p, mods] of groups) {
    const files = added.filter(f => input.owners.get(f)?.includes(p))
    if (!files.length) continue
    const seg = (id: string) => id.slice(id.lastIndexOf('.') + 1).toLowerCase()
    const hit = (f: string, id: string) => f.toLowerCase().includes(seg(id))
    const leftover = files.filter(f => !mods.some(m => hit(f, m.id)))
    for (const m of mods) {
      const mine = mods.length === 1 ? files : [...files.filter(f => hit(f, m.id)), ...leftover].sort()
      if (mine.length) out.push({ id: m.id, name: m.name, parent: p, files: mine })
    }
  }
  return out.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
}

/** R3：一端是约定新建模块的草图关系，head 的文件依赖里有几条从一端到另一端（新模块按它的文件，描述里的按归属子树） */
function plannedRelationDeps(index: ModelIndex, rel: { from: string; to: string }, planned: PlannedNewInput): number {
  const byId = new Map(planned.modules.map(m => [m.id, new Set(m.files)]))
  if (!byId.has(rel.from) && !byId.has(rel.to)) return 0
  const member = (file: string, end: string) => {
    const own = byId.get(end)
    if (own) return own.has(file)
    return (planned.owners.get(file) ?? []).some(o => o === end || (index.pathOf.get(o) ?? []).includes(end))
  }
  let n = 0
  for (const d of planned.deps) if (member(d.from, rel.from) && member(d.to, rel.to)) n++
  return n
}

/** head 的代码事实里从 a 的子树到 b 的子树的文件依赖条数 */
export function codeDepsBetween(index: ModelIndex, head: Pick<GovernanceReport, 'moduleDeps'>, a: string, b: string): number {
  const under = (id: string, root: string) => (index.pathOf.get(id) ?? []).includes(root)
  let n = 0
  for (const d of head.moduleDeps.values()) if (under(d.from, a) && under(d.to, b)) n += d.files.length
  return n
}

/**
 * A-5（联调 54）：描述里覆盖这条草图关系的更粗的关系——两端各是 from / to 的祖先或自己、至少一端是真祖先、不是同一条；
 * 有几条时取最细的（两端深度之和最大），同深度按 ID。纯函数，`sketch validate` 的「新增关系」与外部核验的 info 共用
 */
export function coarserRelation(
  index: ModelIndex,
  rel: { id: string; from: string; to: string },
  /** 草图里新加的模块（描述里还没有）的父模块：按它往上接到描述里的祖先 */
  parentOf: (id: string) => string | undefined = () => undefined,
): { relation: string; from: string; to: string } | null {
  const path = (id: string): string[] => {
    const known = index.pathOf.get(id)
    if (known) return known
    const seen = new Set<string>([id])
    let p = parentOf(id)
    while (p && !seen.has(p) && !index.pathOf.has(p)) {
      seen.add(p)
      p = parentOf(p)
    }
    return p && index.pathOf.has(p) ? [...index.pathOf.get(p)!, ...[...seen].reverse()] : [id]
  }
  const depth = (id: string) => path(id).length
  const upOrSelf = (id: string, anc: string) => id === anc || path(id).includes(anc)
  let best: { relation: string; from: string; to: string } | null = null
  let bestDepth = -1
  for (const r of index.relations.values()) {
    if (r.id === rel.id || !r.from || !r.to) continue
    if (!upOrSelf(rel.from, r.from) || !upOrSelf(rel.to, r.to)) continue
    if (r.from === rel.from && r.to === rel.to) continue
    const d = depth(r.from) + depth(r.to)
    if (d > bestDepth || (d === bestDepth && best && r.id < best.relation)) {
      best = { relation: r.id, from: r.from, to: r.to }
      bestDepth = d
    }
  }
  return best
}

/** 草图里每个模块的父模块（嵌套位置或挂载点），给 coarserRelation 接新模块 */
export function sketchParents(def: SketchEntity['def']): (id: string) => string | undefined {
  const m = new Map(locateAll(def).map(x => [x.id, x.parentId]))
  return id => m.get(id)
}

/**
 * C-1(a)（联调 54，59 §1）：约定草图的关系覆盖了哪些模块依赖——两端各落在某条草图关系两端的子树里，或反过来草图关系更深（同 SK-6 的覆盖口径）。
 * 草图里新加的模块按草图的父链接到描述里的祖先。给 `arch gate --sketch` 把约定内、描述还没跟上的新依赖另列（不判红）
 */
export function plannedCover(index: ModelIndex, def: SketchEntity['def']): (from: string, to: string) => boolean {
  const parent = sketchParents(def)
  const path = (id: string): string[] => {
    const known = index.pathOf.get(id)
    if (known) return known
    const chain = [id]
    let p = parent(id)
    while (p && !chain.includes(p) && !index.pathOf.has(p)) {
      chain.unshift(p)
      p = parent(p)
    }
    return p && index.pathOf.has(p) ? [...index.pathOf.get(p)!, ...chain] : chain
  }
  const under = (id: string, anc: string) => id === anc || path(id).includes(anc)
  const rels = def.relations ?? []
  return (from, to) => rels.some(r => (under(from, r.from) && under(to, r.to)) || (under(r.from, from) && under(r.to, to)))
}

export function checkSketchAgainstHead(
  index: ModelIndex,
  sketch: SketchEntity,
  opts: {
    accepted?: readonly AcceptedDeviation[]
    head?: Pick<GovernanceReport, 'moduleDeps' | 'implementers'> | null
    /** SK-6：base→head 新增的模块依赖；给了才出「约定外」（没有 base 就不出这一类） */
    added?: readonly AddedDep[] | null
    /** R3（L-89）：约定新建的模块与核对要用的代码事实；给了才降级 */
    planned?: PlannedNewInput | null
  } = {},
): HeadSketchCheck {
  const persistent = index.model.sketches.filter(s => sketchLifetime(s) === 'persistent')
  const head = opts.head ?? null
  // SK-5：外部草图不套用「待重连」
  const base = sketchCheck(sketch, index, {
    persistent,
    accepted: opts.accepted,
    design: [sketch],
    external: true,
    ...(head ? { implementers: head.implementers } : {}),
  })
  const unplanned = opts.added ? unplannedDeviations(index, sketch, opts.added, opts.accepted ?? []) : []
  const check: SketchCheck = unplanned.length ? { ...base, deviations: [...base.deviations, ...unplanned] } : base
  const counts = { error: 0, warning: 0, info: 0 }
  const planned = opts.planned ?? null
  const fresh = new Map((planned?.modules ?? []).map(m => [m.id, m]))
  const deviations = check.deviations.map((d): HeadSketchDeviation => {
    const rel = d.target.relation ? (sketch.def.relations ?? []).find(r => r.id === d.target.relation) : undefined
    const missingRel = d.code === 'sketch.missing-relation' && rel
    // R3：端点是约定新建的模块时按它的文件数文件依赖（模块依赖里没有它）
    const code = missingRel ? (planned && (fresh.has(rel.from) || fresh.has(rel.to)) ? plannedRelationDeps(index, rel, planned) : head ? codeDepsBetween(index, head, rel.from, rel.to) : 0) : 0
    const demote = code > 0 && d.severity === 'warning'
    const cover = missingRel ? coarserRelation(index, rel, sketchParents(sketch.def)) : null
    // R3（L-89）：约定新建、代码已落在父模块下的模块不算没做——降为 info，合入后说明书补
    const pm = d.code === 'sketch.missing-module' ? fresh.get(d.key.slice(d.key.indexOf(':') + 1)) : undefined
    const out: HeadSketchDeviation = pm
      ? { deviation: { ...d, severity: 'info' as const }, code: 0, plannedNew: { parent: pm.parent, files: pm.files } }
      : {
          ...(demote ? { deviation: { ...d, severity: 'info' as const }, code, satisfiedBy: { code } } : { deviation: d, code }),
          ...(cover ? { coveredBy: cover } : {}),
        }
    counts[out.deviation.severity]++
    return out
  })
  // 合进 unplanned 之后重算 check 的计数与一致（只增不减：SK-3 的降级只在本函数的 counts 里体现，同原口径）
  if (unplanned.length) {
    const c = { error: 0, warning: 0, info: 0 }
    for (const d of check.deviations) c[d.severity]++
    check.counts = c
    check.consistent = c.error === 0 && c.warning === 0
  }
  return { check, deviations, counts, plannedNewModules: [...(planned?.modules ?? [])] }
}

/**
 * SK-6（联调 48 C-3，负责人 2026-11-24 定「要提示」）：约定外——base→head 之间代码里新增（含变方向）的模块依赖，
 * 至少一端在草图的范围里（挂载点的子树；根挂载为全部），两端提升到草图那一层（挂载点的直接子模块，根挂载为层与层的直接子模块）后不是同一个，
 * 又没有任何草图关系覆盖（两端各落在草图关系两端的子树里，或反过来草图关系更深）。warning，稳定键 `unplanned:<从>><到>`（依赖的模块对；契约 X4 §4.2 的写法，与依赖键 `<从>-><到>` 区分），
 * 目标为依赖两端；认可的降为 info。只提示，不判红绿
 */
export function unplannedDeviations(index: ModelIndex, sketch: SketchEntity, added: readonly AddedDep[], accepted: readonly AcceptedDeviation[] = []): SketchDeviation[] {
  const def = sketch.def
  const mount = def.mount
  const scope = mountScope(index, mount)
  const level = new Set(scope.modules)
  const declared = new Set(locateAll(def).map(m => m.id))
  const path = (id: string) => index.pathOf.get(id) ?? [id]
  const inArea = (id: string) => mount === ROOT_MOUNT || scope.within(id)
  /** 提升到草图那一层（沿祖先往上第一个在本层或草图里写了的）；挂载点外的保持原样 */
  const lift = (id: string) => [...path(id)].reverse().find(x => level.has(x) || declared.has(x)) ?? id
  const under = (id: string, anc: string) => id === anc || path(id).includes(anc)
  const rels = def.relations ?? []
  const covered = (d: AddedDep) => rels.some(r => (under(d.from, r.from) && under(d.to, r.to)) || (under(r.from, d.from) && under(r.to, d.to)))
  const ok = new Map(accepted.map(a => [a.deviation, a]))
  const out: SketchDeviation[] = []
  const seen = new Set<string>()
  for (const d of added) {
    if (seen.has(d.key)) continue
    seen.add(d.key)
    if (!index.modules.has(d.from) || !index.modules.has(d.to)) continue
    if (!inArea(d.from) && !inArea(d.to)) continue
    if (lift(d.from) === lift(d.to)) continue
    if (covered(d)) continue
    const key = `unplanned:${d.from}>${d.to}`
    const a = ok.get(key)
    const n = d.files ? `（${d.files} 处）` : ''
    out.push({
      key,
      code: 'sketch.unplanned',
      severity: a ? 'info' : 'warning',
      rules: ['X4'],
      message: `代码里新增了「${moduleName(index, d.from)}」（${d.from}）→「${moduleName(index, d.to)}」（${d.to}）的依赖${n}，约定草图里没有对应的关系`,
      detail: '约定外的结构改动（SK-6）：要么撤掉这条依赖，要么请人说一句、回到起草（design withdraw）把它写进草图；只提示，不拦合入',
      target: { modules: [d.from, d.to] },
      ...(a ? { accepted: { reason: a.reason, ...(a.at ? { at: a.at } : {}) } } : {}),
    })
  }
  return out.sort((x, y) => (x.key < y.key ? -1 : x.key > y.key ? 1 : 0))
}

/**
 * TC-6（联调 64 C-2，65 号裁决）：约定外（SK-6）只在挂载点以下判；挂载点之外新加的模块依赖（两端都不在草图范围里）不进偏离，
 * 回合后判定只补一句「不在约定范围：N 条」提醒约定可能挂窄了。根挂载时没有「之外」。按依赖键去重、按键排序
 */
export function outOfScopeDeps(index: ModelIndex, sketch: SketchEntity, added: readonly AddedDep[]): AddedDep[] {
  const mount = sketch.def.mount
  if (mount === ROOT_MOUNT) return []
  const scope = mountScope(index, mount)
  const seen = new Set<string>()
  return added
    .filter(d => {
      if (seen.has(d.key)) return false
      seen.add(d.key)
      return index.modules.has(d.from) && index.modules.has(d.to) && !scope.within(d.from) && !scope.within(d.to)
    })
    .sort((x, y) => (x.key < y.key ? -1 : x.key > y.key ? 1 : 0))
}
