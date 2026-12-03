/**
 * 往上追 / 往下追（ADR-0099；AP-71、CL-15、L1-3）。
 * 往上：主语（模块、不变式、规则、领域规则、结论、原则）→ 逐条路径「本条 → 基于 → 为了」，多路径各列。
 * 往下：目标 / 原则 / 结论 → 基于它的结论（现行与目标，已取代的不走）→ 落点 → 模块（透镜的范围）。纯函数。
 */
import { normalizeConclusionId, parseConclusionRef, type ConclusionId, type Landing, type PrinciplesIndex, type TraceDown, type TracePath, type TraceUp } from '../contracts/principles'
import type { ModelIndex } from '../types'
import { landingModule } from './check'
import { currentVersion, liveVersions, refId, targetVersion } from './index'

/** 路径条数上限：结论网再密也只列这么多（多出的折叠计数由界面做） */
export const TRACE_PATH_LIMIT = 200

export type TraceSubjectKind = 'module' | 'invariant' | 'rule' | 'domain-rule' | 'conclusion' | 'principle' | 'goal'

export interface TraceSubject {
  kind: TraceSubjectKind
  id: string
  name: string
}

/** 锚点（AP-71 的输入）拆成主语；认不出返回 null */
export function traceSubject(index: Pick<ModelIndex, 'modules' | 'principles'>, anchor: string): TraceSubject | null {
  const p = index.principles
  let m = /^m:([^#]+)#inv(\d+)$/.exec(anchor)
  if (m) {
    const mod = index.modules.get(m[1])
    return mod ? { kind: 'invariant', id: `${m[1]}#inv${m[2]}`, name: `${mod.name} 第 ${m[2]} 条不变式` } : null
  }
  m = /^m:(.+)$/.exec(anchor)
  if (m) {
    const mod = index.modules.get(m[1])
    return mod ? { kind: 'module', id: mod.id, name: mod.name } : null
  }
  if (/^u:.+/.test(anchor)) return { kind: 'rule', id: anchor.slice(2), name: anchor.slice(2) }
  m = /^sd:(.+)#rule:(.+)$/.exec(anchor)
  if (m) return { kind: 'domain-rule', id: m[2], name: m[2] }
  m = /^cl:([^#]+)(?:#v\d+)?$/.exec(anchor)
  if (m) {
    const c = p?.conclusions.get(normalizeConclusionId(m[1]))
    return c ? { kind: 'conclusion', id: c.id, name: c.name } : null
  }
  m = /^pr:(.+)$/.exec(anchor)
  if (m) {
    const pr = p?.principles.get(m[1])
    return pr ? { kind: 'principle', id: pr.id, name: pr.name } : null
  }
  m = /^go:(.+)$/.exec(anchor)
  if (m) {
    const g = p?.goals.get(m[1])
    return g ? { kind: 'goal', id: g.id, name: g.name } : null
  }
  return null
}

/** 主语直接引的结论（带钉的版本） */
function startsOf(p: PrinciplesIndex, anchor: string, s: TraceSubject): { id: ConclusionId; version?: number }[] {
  const fromLandings = (pred: (l: Landing) => boolean) => {
    const out = new Map<string, { id: string; version?: number }>()
    for (const l of p.landings) if (pred(l) && !out.has(l.conclusion)) out.set(l.conclusion, { id: l.conclusion, ...(l.version !== undefined ? { version: l.version } : {}) })
    return [...out.values()]
  }
  switch (s.kind) {
    case 'module':
      return fromLandings(l => (l.kind === 'module' || l.kind === 'invariant') && landingModule(l.ref) === s.id)
    case 'invariant':
    case 'rule':
      return fromLandings(l => l.ref === anchor)
    case 'domain-rule':
      return fromLandings(l => l.kind === 'domain-rule' && l.ref.endsWith(`#rule:${s.id}`))
    case 'conclusion': {
      const v = /#v(\d+)$/.exec(anchor)
      return [{ id: s.id, ...(v ? { version: Number(v[1]) } : {}) }]
    }
    default:
      return []
  }
}

/** AP-71 往上追 */
export function traceUp(index: Pick<ModelIndex, 'modules' | 'principles'>, anchor: string): TraceUp | null {
  const p = index.principles
  const s = traceSubject(index, anchor)
  if (!s) return null
  if (!p) return { anchor, paths: [], unrooted: true }
  const paths: TracePath[] = []
  const add = (x: TracePath) => {
    if (paths.length < TRACE_PATH_LIMIT) paths.push(x)
  }
  /** 从原则往上：每个目标一条 */
  const fromPrinciple = (base: Omit<TracePath, 'via'>, via: string[], pr: string) => {
    const goals = p.principles.get(pr)?.for ?? []
    if (!goals.length) add({ ...base, principle: pr, via })
    for (const g of goals) add({ ...base, principle: pr, goal: g, via: [...via, g] })
  }
  /** 从结论往上：经基于走到原则（多路径），结论自己的 for 直达目标 */
  const fromConclusion = (base: Omit<TracePath, 'via'>, via: string[], id: string, version: number | undefined, seen: Set<string>) => {
    const c = p.conclusions.get(id)
    if (!c || seen.has(id)) return
    const next = new Set(seen).add(id)
    const v = version !== undefined ? c.versions.find(x => x.v === version) : (currentVersion(c) ?? targetVersion(c))
    if (!v) return
    for (const g of v.for ?? []) add({ ...base, goal: g, via: [...via, g] })
    for (const b of v.basedOn) {
      const bid = refId(b)
      if (p.principles.has(bid)) fromPrinciple(base, [...via, bid], bid)
      else fromConclusion(base, [...via, bid], bid, parseConclusionRef(b).version, next)
    }
  }
  if (s.kind === 'principle') fromPrinciple({}, [s.id], s.id)
  else if (s.kind === 'goal') add({ goal: s.id, via: [s.id] })
  else
    for (const st of startsOf(p, anchor, s)) {
      const c = p.conclusions.get(st.id)
      const version = st.version ?? (c ? (currentVersion(c) ?? targetVersion(c))?.v : undefined)
      fromConclusion({ conclusion: st.id, ...(version !== undefined ? { version } : {}) }, [st.id], st.id, st.version, new Set())
    }
  return { anchor, paths, unrooted: !paths.some(x => x.principle || x.goal) }
}

/** AP-71 往下追：结论集合（现行与目标；已取代的不走）、落点、模块 */
export function traceDown(index: Pick<ModelIndex, 'modules' | 'principles'>, anchor: string): TraceDown | null {
  const p = index.principles
  const s = traceSubject(index, anchor)
  if (!s || !['conclusion', 'principle', 'goal'].includes(s.kind)) return null
  if (!p) return { anchor, conclusions: [], landings: [], modules: [] }
  const order: string[] = []
  const seen = new Set<string>()
  const visit = (id: string) => {
    for (const c of p.basedOnBy(id)) {
      if (seen.has(c)) continue
      seen.add(c)
      order.push(c)
      visit(c)
    }
  }
  if (s.kind === 'conclusion') {
    if (p.statusOf(s.id) !== 'superseded') {
      seen.add(s.id)
      order.push(s.id)
      visit(s.id)
    }
  } else if (s.kind === 'principle') visit(s.id)
  else {
    for (const pr of p.principles.values()) if (pr.for.includes(s.id)) visit(pr.id)
    for (const c of p.conclusions.values())
      if (p.statusOf(c.id) !== 'superseded' && !seen.has(c.id) && liveVersions(c).some(v => (v.for ?? []).includes(s.id))) {
        seen.add(c.id)
        order.push(c.id)
        visit(c.id)
      }
  }
  const landings = p.landings.filter(l => seen.has(l.conclusion))
  const mods = new Map<string, Set<string>>()
  for (const l of landings) {
    const m = landingModule(l.ref)
    if (!m || !index.modules.has(m)) continue
    const set = mods.get(m) ?? new Set<string>()
    set.add(l.conclusion)
    mods.set(m, set)
  }
  return {
    anchor,
    conclusions: order,
    landings,
    modules: [...mods].map(([id, via]) => ({ id, name: index.modules.get(id)!.name, via: [...via] })),
  }
}
