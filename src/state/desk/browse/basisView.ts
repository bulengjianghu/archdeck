/**
 * 设计记录里决定的依据怎么显示（第二十九轮 ⑨、⑯；SY-44、SY-45）：纯函数，设计记录与「方案」标签同用。
 * - 记号：新结论 / 修订 <结论> / ⚠ 无根（无根只在要查的设计里标，CL-11）。
 * - 依据分两组：已生效的约束（现行版，管着这里）与已认可、还没生效的目标（目标态版本）；原则单列。
 * - 落点：依据的结论与本决定立的结论落在哪些模块（landings 的 m:<模块>），选中段落时点亮。
 */
import {
  conclusionLabel,
  currentVersion,
  decisionConclusionId,
  isRooted,
  liveDecisions,
  parseConclusionRef,
  type DesignNotes,
  type NoteDecision,
  type PrinciplesIndex,
} from '@/model'

/** 呈现层（方案 PlanDoc）经这里取未作废的决定，不直接依赖模型层 */
export const planDecisions = (n: DesignNotes): NoteDecision[] => liveDecisions(n)

export interface BasisRef {
  /** 锚点写法：pr:SP1、cl:0019-1 */
  ref: string
  label: string
  text: string
}

export interface DecisionBasisView {
  id: string
  /** 设计记录行尾的记号 */
  chips: { kind: 'new' | 'revises' | 'unrooted'; text: string }[]
  unrooted: boolean
  principles: BasisRef[]
  /** 已生效的约束（现行版，管着这里） */
  constraints: BasisRef[]
  /** 已认可、还没生效的目标（目标态） */
  targets: BasisRef[]
  /** 本决定立的结论（新立或修订后的文字） */
  conclusion?: { id: string; name: string; text: string }
  /** 依据与立的结论落在的模块 ID */
  modules: string[]
}

export const UNROOTED_TEXT =
  '这条决定没有依据：没写基于哪条原则或结论，也没立一条连上目标的结论。请智能体补「基于」，或升为一条新结论并连上原则 / 目标（SY-11）。'

const shortText = (t: string, n = 40) => (t.length > n ? `${t.slice(0, n)}…` : t)

export function decisionBasisView(design: string, d: NoteDecision, p: PrinciplesIndex | undefined, checks: boolean): DecisionBasisView {
  const b = d.basis
  const unrooted = checks && !isRooted(d)
  const chips: DecisionBasisView['chips'] = []
  if (b?.revises) chips.push({ kind: 'revises', text: `修订 ${conclusionLabel(parseConclusionRef(b.revises).id)}` })
  else if (b?.conclusion) chips.push({ kind: 'new', text: '新结论' })
  if (unrooted) chips.push({ kind: 'unrooted', text: '⚠ 无根' })
  const principles: BasisRef[] = []
  const constraints: BasisRef[] = []
  const targets: BasisRef[] = []
  const cited: string[] = []
  for (const raw of b?.basedOn ?? []) {
    if (/^SP\d+$/.test(raw)) {
      principles.push({ ref: `pr:${raw}`, label: raw, text: p?.principles.get(raw)?.name ?? '' })
      continue
    }
    const { id } = parseConclusionRef(raw)
    cited.push(id)
    const c = p?.conclusions.get(id)
    const st = p?.statusOf(id)
    const v = c ? (currentVersion(c) ?? c.versions[c.versions.length - 1]) : undefined
    const x = { ref: `cl:${id}`, label: conclusionLabel(id), text: shortText(v?.text ?? '') }
    if (st === 'target') targets.push(x)
    else constraints.push(x)
  }
  // 修订的那条只标「修订 X」，不再列成依据；落点照算
  if (b?.revises) cited.push(parseConclusionRef(b.revises).id)
  const own = decisionConclusionId(design, d)
  if (own) cited.push(own)
  const modules = [...new Set((p?.landings ?? []).filter(l => cited.includes(l.conclusion) && l.ref.startsWith('m:')).map(l => l.ref.slice(2).split('#')[0]))]
  return {
    id: d.id,
    chips,
    unrooted,
    principles,
    constraints,
    targets,
    ...(b?.conclusion && own ? { conclusion: { id: own, name: b.conclusion.name, text: b.conclusion.text } } : {}),
    modules,
  }
}

/** 一份设计全部决定的依据视图（按决定 ID） */
export const basisViews = (design: string, notes: DesignNotes, p: PrinciplesIndex | undefined, checks: boolean): Map<string, DecisionBasisView> =>
  new Map(notes.decisions.map(d => [d.id, decisionBasisView(design, d, p, checks)]))
