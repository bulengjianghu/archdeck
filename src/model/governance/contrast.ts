/**
 * K26–K29（ADR-0082）：一层的对照结果——线、页头、矩阵、核对四处同源（裁决 29–32、39、46）。
 * 只读治理报告、承载判定与基线；关于被描述系统的知识，页面与命令行共用。
 */
import { parseVia, type LevelView, type ModelIndex, type RelationEntity, type ViewEdge } from '../types'
import { carrierTemplate } from './carrier'
import { coveringRelations, depKey, judgeable, portOwner, within } from './facts'
import { nodeOf } from './level'
import type { Baseline, Carrier, GovernanceReport, Violation } from './types'

// 第二十六轮 · 线 D（W-01）：对照结果的类型是契约，声明在「类型与 Schema」（governance/types.ts），呈现层只依赖契约（U10）；这里再导出，原有引用不变
export type { ClaimVerdict, UnjudgedReason, DiffKind, ContrastMember, ContrastPlaceCounts, ContrastPlace, LevelContrast } from './types'
import type { UnjudgedReason, ContrastMember, ContrastPlaceCounts, LevelContrast } from './types'

/**
 * K26：不判定的原因（判定不适用，K5d 的 carrierOf 返回 null 的各情形）；carriers 里有它（得出了一档判定）时为 null。
 * 不在 carriers 里、又不是前五种的，是 K27 的归属冲突（carriersOf 按 report.conflicted 判）。
 */
export function unjudgedReason(index: ModelIndex, report: Pick<GovernanceReport, 'relations'>, carriers: ReadonlyMap<string, Carrier>, r: RelationEntity): UnjudgedReason | null {
  if (carriers.has(r.id)) return null
  if (!judgeable(index, r)) return 'actor-or-target'
  if (report.relations.get(r.id)?.host) return 'same-host'
  if (r.via !== undefined) {
    const v = parseVia(r.via)
    if (!v) return 'via-unparsed'
    if (!v.target) return 'via-incomplete'
  }
  if (carrierTemplate(r) === 'port' && !portOwner(index, parseVia(r.via)!.target!)) return 'port-owner-missing'
  return 'ownership-conflict'
}

/** K29：一处的各类差异条数（成员相加：交互按条，依赖的违规按条、未解释按依赖） */
export function placeCounts(members: readonly ContrastMember[]): ContrastPlaceCounts {
  const c: ContrastPlaceCounts = { none: 0, partial: 0, undescribed: 0, violations: 0, knownViolations: 0 }
  for (const m of members) {
    if (m.kind === 'relation') {
      if (m.diff === 'none') c.none++
      else if (m.diff === 'partial') c.partial++
      continue
    }
    c.violations += m.violations
    c.knownViolations += m.knownViolations
    if (m.undescribed) c.undescribed++
  }
  return c
}

/**
 * CV-6（ADR-0096 决策 6，第二十八轮批 4）：差异的四类首层人话——一个成员只归一类（成员相加 = 这一处的条数）：
 * 交互（无承载、缺段）= 缺代码依据；依赖有违规（新的或已登记）= 违反规则（兼有未解释的仍归违规，副标签照写）；其余依赖 = 没写进描述。
 * 第四类「暂时核不了」不是成员（不判定的交互，ContrastPlace.unjudged），只计数、不算待修。措辞与依据结论（EV-14）、核对分组（E2）同一套词。
 */
export type DiffClass = 'unproven' | 'undescribed' | 'violation'
export const DIFF_CLASS_LABELS: Readonly<Record<DiffClass | 'unjudged', string>> = {
  unproven: '缺代码依据',
  undescribed: '没写进描述',
  violation: '违反规则',
  unjudged: '暂时核不了',
}
/** CV-6：成员的首层分类 */
export const diffClassOf = (m: Pick<ContrastMember, 'kind' | 'diff'>): DiffClass => (m.kind === 'relation' ? 'unproven' : m.diff === 'violation' ? 'violation' : 'undescribed')
/** CV-6：一组成员按四类计条（次序同 DIFF_CLASS_LABELS；为 0 的不列）；unjudged 另给（这一处不判定的交互） */
export function diffClasses(members: readonly Pick<ContrastMember, 'kind' | 'diff'>[], unjudged = 0): { cls: DiffClass | 'unjudged'; label: string; count: number }[] {
  const n: Record<DiffClass, number> = { unproven: 0, undescribed: 0, violation: 0 }
  for (const m of members) n[diffClassOf(m)]++
  const out = (['unproven', 'undescribed', 'violation'] as const).filter(c => n[c]).map(c => ({ cls: c, label: DIFF_CLASS_LABELS[c], count: n[c] }))
  return unjudged ? [...out, { cls: 'unjudged' as const, label: DIFF_CLASS_LABELS.unjudged, count: unjudged }] : out
}

/** 关系在本层的线：先看常显的视图边，再看共用件边、核心跨层边（同一条关系只算一次，落在第一条上） */
function claimEdges(view: LevelView): Map<string, ViewEdge> {
  const out = new Map<string, ViewEdge>()
  for (const e of [...view.edges, ...(view.shelfEdges ?? []), ...(view.coreEdges ?? [])]) for (const id of e.relationIds) if (!out.has(id)) out.set(id, e)
  return out
}

/** 违规的登记状态：基线外（new，没有基线时为 open）算新的；已豁免的不计 */
const violationState = (v: Violation, baseline: Baseline | null): 'new' | 'known' | null => {
  if (v.status === 'allowed') return null
  if (v.status === 'known') return 'known'
  if (v.status === 'new' || !baseline) return 'new'
  // 报告与给出的基线不同步时按给出的基线判（K28：已登记取基线的 known，同 withBaseline）
  return baseline.violations.includes(v.key) ? 'known' : 'new'
}

/**
 * K26–K29：一层的对照结果。
 * - claims：本层线上的交互（视图边、共用件边、核心跨层边）→ 承载判定（K5d）；不在 carriers 里的为不判定并给原因（K26、K27）。
 * - deps：投影到本层两个不同节点的模块依赖 → 未解释（report.undescribed，口径不变，裁决 30）、违规（新 / 已登记，K28）、承载链命中（各段边落在这条依赖上的交互，K20，全系统）、覆盖关系（K17）。
 * - counts：条数——未证实 = 无承载 + 缺段（本层交互）；未解释 = 本层未解释的模块依赖条数；违规 = 投影到本层的违规条数（U6 合并后的一条），其中已登记若干；不判定只计数、不进差异。
 * - places：「处」= 视图节点对（`<from>=><to>`），同一束有多种差异只算一处（裁决 25、32）；成员：交互（无承载 / 缺段）在前、依赖（违规优先于未解释，一条依赖一个成员）在后，各按 ID；
 *   新的在前、全部成员为已登记违规的在后（K29，裁决 46③），各组内按视图节点次序。
 * - inner：本层有子模块的模块节点 → 子树内部（两端都在子树内）的无承载、缺段、未解释、新违规条数（裁决 31）。
 */
export function levelContrast(index: ModelIndex, view: LevelView, report: GovernanceReport, carriers: Map<string, Carrier>, baseline: Baseline | null): LevelContrast {
  const present = new Set(view.nodes.map(n => n.id))
  const order = new Map(view.nodes.map((n, i) => [n.id, i]))
  const project = (d: { from: string; to: string }) => {
    const a = nodeOf(index, view, present, d.from)
    const b = nodeOf(index, view, present, d.to)
    return a && b && a !== b ? ([a, b] as const) : null
  }
  const placeMembers = new Map<string, { from: string; to: string; members: ContrastMember[] }>()
  const addMember = (from: string, to: string, m: ContrastMember) => {
    const key = `${from}=>${to}`
    const p = placeMembers.get(key) ?? placeMembers.set(key, { from, to, members: [] }).get(key)!
    p.members.push(m)
  }

  // 交互
  const claims: LevelContrast['claims'] = new Map()
  let none = 0
  let partial = 0
  let unjudged = 0
  /** CV-6④（第二十八轮批 4）：每一对视图节点上不判定的交互条数——不进成员、不算处，差异详情写「本处另有 k 条暂时核不了」 */
  const unjudgedAt = new Map<string, number>()
  const edgeOf = claimEdges(view)
  for (const r of [...index.relations.values()].sort((a, b) => a.seq - b.seq)) {
    const e = edgeOf.get(r.id)
    if (!e) continue
    const c = carriers.get(r.id)
    if (!c) {
      unjudged++
      unjudgedAt.set(`${e.from}=>${e.to}`, (unjudgedAt.get(`${e.from}=>${e.to}`) ?? 0) + 1)
      claims.set(r.id, { verdict: 'unjudged', reason: unjudgedReason(index, report, carriers, r)!, weak: false })
      continue
    }
    claims.set(r.id, { verdict: c.verdict, weak: c.verdict === 'module-level' || c.verdict === 'external' })
    if (c.verdict === 'none' || c.verdict === 'partial') {
      if (c.verdict === 'none') none++
      else partial++
      addMember(e.from, e.to, { kind: 'relation', id: r.id, diff: c.verdict, known: false, violations: 0, knownViolations: 0, undescribed: false })
    }
  }

  // 依赖
  const undescribed = new Set(report.undescribed.map(d => d.key))
  const violationsOf = new Map<string, ('new' | 'known')[]>()
  let violations = 0
  let knownViolations = 0
  for (const v of report.violations) {
    const st = violationState(v, baseline)
    if (!st) continue
    const k = depKey(v.from, v.to)
    ;(violationsOf.get(k) ?? violationsOf.set(k, []).get(k)!).push(st)
    if (project(v)) {
      violations++
      if (st === 'known') knownViolations++
    }
  }
  const carriesOf = new Map<string, string[]>()
  for (const c of carriers.values())
    for (const k of new Set(c.segments.flatMap(s => (s.edge ? [depKey(s.edge.fromModule, s.edge.toModule)] : []))))
      (carriesOf.get(k) ?? carriesOf.set(k, []).get(k)!).push(c.relation)
  const deps: LevelContrast['deps'] = new Map()
  let undescribedCount = 0
  for (const d of report.moduleDeps.values()) {
    const p = project(d)
    if (!p) continue
    const sts = violationsOf.get(d.key) ?? []
    const violation = sts.includes('new') ? 'new' : sts.length ? 'known' : null
    const unexplained = undescribed.has(d.key)
    const known = sts.filter(x => x === 'known').length
    deps.set(d.key, {
      undescribed: unexplained,
      violation,
      violations: sts.length,
      knownViolations: known,
      carries: carriesOf.get(d.key) ?? [],
      covers: coveringRelations(index, d.from, d.to),
    })
    if (unexplained) undescribedCount++
    if (violation || unexplained)
      addMember(p[0], p[1], {
        kind: 'dep',
        id: d.key,
        diff: violation ? 'violation' : 'undescribed',
        known: violation === 'known',
        violations: sts.length,
        knownViolations: known,
        undescribed: unexplained,
      })
  }

  // 处
  const byId = (a: ContrastMember, b: ContrastMember) => (a.kind === b.kind ? (a.id < b.id ? -1 : a.id > b.id ? 1 : 0) : a.kind === 'relation' ? -1 : 1)
  const places = [...placeMembers.entries()]
    .map(([key, p]) => ({
      key,
      from: p.from,
      to: p.to,
      members: p.members.sort(byId),
      known: p.members.every(m => m.diff === 'violation' && m.known && !m.undescribed),
      counts: placeCounts(p.members),
    }))
    .sort((a, b) => Number(a.known) - Number(b.known) || (order.get(a.from) ?? 0) - (order.get(b.from) ?? 0) || (order.get(a.to) ?? 0) - (order.get(b.to) ?? 0))
    .map(({ key, members, known, counts }) => ({ key, members, known, counts, ...(unjudgedAt.get(key) ? { unjudged: unjudgedAt.get(key)! } : {}) }))

  // 内 N
  const inner = new Map<string, number>()
  for (const n of view.nodes) {
    if (!n.hasChildren || n.id !== n.moduleId || !index.modules.has(n.moduleId)) continue
    const m = n.moduleId
    const inside = (x: { from: string; to: string }) => within(index, x.from, m) && within(index, x.to, m)
    let count = 0
    for (const r of index.relations.values()) {
      const v = carriers.get(r.id)?.verdict
      if ((v === 'none' || v === 'partial') && inside(r)) count++
    }
    for (const d of report.undescribed) if (inside(d)) count++
    for (const v of report.violations) if (violationState(v, baseline) === 'new' && inside(v)) count++
    if (count) inner.set(n.id, count)
  }

  return {
    claims,
    deps,
    counts: { unproven: none + partial, none, partial, undescribed: undescribedCount, violations, knownViolations, unjudged, places: places.length, members: places.reduce((n, p) => n + p.members.length, 0) },
    places,
    inner,
  }
}
