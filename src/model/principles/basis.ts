/**
 * 设计决定的依据（第二十九轮 M37、CL-9、CL-11、SY-11、SY-13、AP-77）：纯函数，检查单、写入层、say-context 同用。
 * - 无根：未作废的决定没有基于 / 修订 / 取代，也没有立一条连上目标的结论（SY-11）；只对 createdAt ≥ 2026-12-02 的设计（CL-11）。
 * - 依据引用：引不存在的（AP-77 写入时就不收）、旧版本、已取代的（CL-9 拦认可）。
 * - 改动的决定说明：改动项键没被任何未作废决定的 changes 覆盖（Q2、SY-13）。
 */
import { conclusionLabel, parseConclusionRef, type PrinciplesIndex } from '../contracts/principles'
import { decisionConclusionId, isRooted, liveDecisions, type DesignNotes, type NoteDecision } from '../design/notes'
import { currentVersion, targetVersion } from './index'

/** CL-11：「无根」检查生效的日期（第二十九轮开工日） */
export const UNROOTED_SINCE = '2026-12-02'

/** CL-11：这份设计要不要查无根（没有 createdAt 的是旧设计） */
export const checksUnrooted = (createdAt: string | undefined): boolean => !!createdAt && createdAt.slice(0, 10) >= UNROOTED_SINCE

export type BasisRefKind = 'missing' | 'old' | 'superseded'

export interface BasisRefProblem {
  decision: string
  kind: BasisRefKind
  /** 锚点写法：`pr:SP1`、`cl:0019-1` */
  ref: string
  text: string
}

/** 本设计的决定立的结论（新立的，引用它们不算失效） */
export const designConclusions = (design: string, notes: DesignNotes): Set<string> =>
  new Set(
    liveDecisions(notes)
      .map(d => decisionConclusionId(design, d))
      .filter((x): x is string => !!x),
  )

/** 一条决定 basis 里的引用问题（AP-77 写入时只拦 missing / superseded；检查单拦 old / superseded，CL-9） */
export function basisRefProblems(p: PrinciplesIndex | undefined, d: Pick<NoteDecision, 'id' | 'basis'>, own: ReadonlySet<string> = new Set()): BasisRefProblem[] {
  const b = d.basis
  if (!b || !p) return []
  const out: BasisRefProblem[] = []
  const conclusionRef = (raw: string, role: string) => {
    const { id, version } = parseConclusionRef(raw)
    const c = p.conclusions.get(id)
    if (!c) {
      if (!own.has(id)) out.push({ decision: d.id, kind: 'missing', ref: `cl:${id}`, text: `决定 ${d.id} ${role}的结论 ${conclusionLabel(id)} 不存在` })
      return
    }
    if (p.statusOf(id) === 'superseded') {
      out.push({ decision: d.id, kind: 'superseded', ref: `cl:${id}`, text: `决定 ${d.id} ${role}的结论 ${conclusionLabel(id)} 已被取代` })
      return
    }
    const cur = currentVersion(c)
    if (version !== undefined && cur && version !== cur.v && version !== targetVersion(c)?.v)
      out.push({ decision: d.id, kind: 'old', ref: `cl:${id}`, text: `决定 ${d.id} ${role}的是 ${conclusionLabel(id)} 第 ${version} 版，现行是第 ${cur.v} 版` })
  }
  for (const x of b.basedOn ?? []) {
    if (/^SP\d+$/.test(x)) {
      if (!p.principles.has(x)) out.push({ decision: d.id, kind: 'missing', ref: `pr:${x}`, text: `决定 ${d.id} 基于的原则 ${x} 不存在` })
    } else if (/^GO\d+$/.test(x)) out.push({ decision: d.id, kind: 'missing', ref: `go:${x}`, text: `决定 ${d.id} 的基于写了目标 ${x}：目标写在 conclusion.for（CL-3）` })
    else conclusionRef(x, '基于')
  }
  if (b.revises) conclusionRef(b.revises, '修订')
  for (const x of b.supersedesConclusions ?? []) conclusionRef(x, '取代')
  for (const g of b.conclusion?.for ?? []) if (!p.goals.has(g)) out.push({ decision: d.id, kind: 'missing', ref: `go:${g}`, text: `决定 ${d.id} 立的结论为了的目标 ${g} 不存在` })
  if (b.conclusion && !p.themes.some(t => t.id === b.conclusion!.theme))
    out.push({ decision: d.id, kind: 'missing', ref: `theme:${b.conclusion.theme}`, text: `决定 ${d.id} 立的结论的主题 ${b.conclusion.theme} 没有登记` })
  return out
}

/** SY-11：无根的未作废决定 */
export const unrootedDecisions = (notes: DesignNotes): NoteDecision[] => liveDecisions(notes).filter(d => !isRooted(d))

/** Q2、SY-13：没被任何未作废决定覆盖的改动项键（按 keys 的次序） */
export function uncoveredChanges(notes: DesignNotes, keys: readonly string[]): string[] {
  const covered = new Set(liveDecisions(notes).flatMap(d => d.changes ?? []))
  return keys.filter(k => !covered.has(k))
}

/** 一个改动项键被哪些未作废决定覆盖（say-context 的 changes[].decisions） */
export function decisionsOfChange(notes: DesignNotes, key: string): string[] {
  return liveDecisions(notes)
    .filter(d => (d.changes ?? []).includes(key))
    .map(d => d.id)
}
