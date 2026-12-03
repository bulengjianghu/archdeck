/**
 * 设计决定的依据（第二十九轮 M37、CL-9、CL-11、SY-11、SY-13、AP-77）：纯函数，检查单、写入层、say-context 同用。
 * - 无根：未作废的决定没有基于 / 修订 / 取代，也没有立一条连上目标的结论（SY-11）；只对 createdAt ≥ 2026-12-02 的设计（CL-11）。
 * - 依据引用：引不存在的（AP-77 写入时就不收）、旧版本、已取代的（CL-9 拦认可）。
 * - 改动的决定说明：改动项键没被任何未作废决定的 changes 覆盖（Q2、SY-13）。
 */
import { conclusionLabel, parseConclusionRef, THEME_ID, type PrinciplesIndex } from '../contracts/principles'
import { decisionConclusionId, isRooted, liveDecisions, type DesignNotes, type NoteDecision } from '../design/notes'
import { currentVersion, targetVersion } from './index'

/** CL-11：「无根」检查生效的日期（第二十九轮开工日） */
export const UNROOTED_SINCE = '2026-12-02'

/** CL-11：这份设计要不要查无根（没有 createdAt 的是旧设计） */
export const checksUnrooted = (createdAt: string | undefined): boolean => !!createdAt && createdAt.slice(0, 10) >= UNROOTED_SINCE

/** shape：目标态 / 归档算不出的写法（R-02），写入就拒、检查单也拦 */
export type BasisRefKind = 'missing' | 'old' | 'superseded' | 'shape'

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
export function basisRefProblems(
  p: PrinciplesIndex | undefined,
  d: Pick<NoteDecision, 'id' | 'basis'>,
  own: ReadonlySet<string> = new Set(),
  design?: string,
  notes?: DesignNotes,
): BasisRefProblem[] {
  const b = d.basis
  if (!b || !p) return []
  const out: BasisRefProblem[] = []
  // R-02 ②：修订只认目录里已有的结论（本设计自立的 ID 不算——那是新立，不是修订）
  const conclusionRef = (raw: string, role: string, allowOwn = true) => {
    const { id, version } = parseConclusionRef(raw)
    const c = p.conclusions.get(id)
    if (!c) {
      if (!allowOwn || !own.has(id)) out.push({ decision: d.id, kind: 'missing', ref: `cl:${id}`, text: `决定 ${d.id} ${role}的结论 ${conclusionLabel(id)} 不存在` })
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
  if (b.revises) conclusionRef(b.revises, '修订', false)
  for (const x of b.supersedesConclusions ?? []) conclusionRef(x, '取代')
  for (const g of b.conclusion?.for ?? []) if (!p.goals.has(g)) out.push({ decision: d.id, kind: 'missing', ref: `go:${g}`, text: `决定 ${d.id} 立的结论为了的目标 ${g} 不存在` })
  out.push(...basisShapeProblems(p, d, design, notes))
  if (b.conclusion && THEME_ID.test(b.conclusion.theme) && !p.themes.some(t => t.id === b.conclusion!.theme))
    out.push({ decision: d.id, kind: 'missing', ref: `theme:${b.conclusion.theme}`, text: `决定 ${d.id} 立的结论的主题 ${b.conclusion.theme} 没有登记` })
  return out
}

/**
 * R-02：目标态（withTargets）与归档晋升只认这几种写法，别的在写入层（AP-77）就拒、检查单拦认可、归档报错：
 * - 修订：revises + conclusion（新文字）；conclusion.id 不写或等于 revises；可同时取代别的结论（修订后的它接替）；
 * - 新立：conclusion（没有 revises），id 不得撞上已有结论；可带 supersedesConclusions（新结论接替）；
 * - 只取代不立接替者、只写 revises 不写新文字：不支持（CL-5 已取代要有接替者的现行版）。
 * 引用一律按 parseConclusionRef 规整（`0019·1`、`0019-1@v1` 同一条）。
 */
export function basisShapeProblems(
  p: PrinciplesIndex | undefined,
  d: Pick<NoteDecision, 'id' | 'basis'>,
  design?: string,
  notes?: DesignNotes,
): BasisRefProblem[] {
  const b = d.basis
  if (!b) return []
  const out: BasisRefProblem[] = []
  const no = (ref: string, text: string) => out.push({ decision: d.id, kind: 'shape', ref, text: `决定 ${d.id} ${text}` })
  const revises = b.revises ? parseConclusionRef(b.revises).id : undefined
  if (revises && !b.conclusion) no(`cl:${revises}`, `修订 ${conclusionLabel(revises)} 要写修订后的文字（basis.conclusion）`)
  if (!revises && !b.conclusion && b.supersedesConclusions?.length) no(`cl:${parseConclusionRef(b.supersedesConclusions[0]).id}`, '只写了取代、没立接替的结论：写 basis.conclusion 立一条接替它，或改为修订（revises）')
  if (b.conclusion && !THEME_ID.test(b.conclusion.theme)) no(`theme:${b.conclusion.theme}`, `立的结论的主题「${b.conclusion.theme}」不是合法的主题 ID（字母数字开头，只含字母数字 . _ -）`)
  if (b.conclusion?.id && revises) {
    const cid = parseConclusionRef(b.conclusion.id).id
    if (cid !== revises) no(`cl:${cid}`, `修订 ${conclusionLabel(revises)} 时 conclusion.id 只能不写或写 ${conclusionLabel(revises)}`)
  }
  // R-02 ①：新立的 ID（写了的，或推导的 <设计>-<决定>）不得撞上已有结论；
  // N-02、N-04：索引叠了本设计的目标态时（say-context），只有这一条决定自己立出的那条不算撞
  const cid = !revises && b.conclusion ? (b.conclusion.id ? parseConclusionRef(b.conclusion.id).id : design ? `${design}-${d.id}` : undefined) : undefined
  const hit = cid ? p?.conclusions.get(cid) : undefined
  if (cid && hit && !(design && hit.versions.some(v => v.state === 'target' && v.design === design && v.decision === d.id)))
    no(`cl:${cid}`, `立的结论 ID ${conclusionLabel(cid)} 已存在：要改它就写 revises，或写一个新的 conclusion.id`)
  // N-04：同一设计里两条有效决定立 / 修订同一个结论 ID——后一条报 shape（归档时会静默丢掉其一）
  if (design && notes && b.conclusion) {
    const mine = decisionConclusionId(design, d)
    const live = liveDecisions(notes)
    const at = live.findIndex(x => x.id === d.id)
    const earlier = live.slice(0, at < 0 ? live.length : at).find(x => x.basis?.conclusion && decisionConclusionId(design, x) === mine)
    if (mine && earlier) no(`cl:${mine}`, `立 / 修订的结论 ${conclusionLabel(mine)} 与决定 ${earlier.id} 重复：同一设计里一条结论只由一条决定立或修订`)
  }
  for (const s of b.supersedesConclusions ?? []) if (revises && parseConclusionRef(s).id === revises) no(`cl:${revises}`, `不能同时修订又取代 ${conclusionLabel(revises)}`)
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
