/**
 * PC-16、PC-17（ADR-0093，裁决 35）：描述「怎么分」「守住什么」的数据——只读派生，不新算。
 * ✓ / ⚠ 只来自机器能查的规则：次序规则（U20）、层方向（U2），以及在不变式上显式写了 `rule` 的；其余一律「—」。
 * 次序规则、层与判定的状态来自线 A（I1–I3：index.orders、orderStatus、invariantStatus）；A 合入前按同一签名在这里回落。
 */
import { invariantsOf, moduleName, type GovernanceReport, type InvariantDef, type ModelIndex, type ModuleEntity } from '@/model'

export type GuardState = 'ok' | 'violated' | 'unchecked'

/** 次序规则（I2 OrderRuleEntity 的读取面） */
export interface OrderRuleView {
  parent: string
  id: string
  text: string
  adr?: number
  base?: string
}

export interface GuardRow {
  key: string
  kind: 'order' | 'invariant'
  text: string
  adr?: number
  state: GuardState
  violations: number
  /** 「—」的条目交给对话的预填句（「加检查」） */
  ask?: string
}

/** I1：父模块的次序规则（声明次序）；A 合入前 index 没有 orders，为空 */
export const ordersOf = (index: ModelIndex, parent: string): OrderRuleView[] =>
  ((index as unknown as { orders?: Map<string, OrderRuleView[]> }).orders?.get(parent) ?? []).slice()

/** I3 orderStatus：有代码事实且该规则没有未豁免违规 = ok；有 = violated；没有代码事实 = unchecked */
export function orderState(
  report: Pick<GovernanceReport, 'violations'> | null,
  rule: Pick<OrderRuleView, 'parent' | 'id'>,
): { state: GuardState; violations: number } {
  if (!report) return { state: 'unchecked', violations: 0 }
  const at = `${rule.parent}/${rule.id}`
  const n = report.violations.filter(v => (v.kind as string) === 'order' && v.at === at && v.status !== 'allowed').length
  return { state: n ? 'violated' : 'ok', violations: n }
}

/** I3 invariantStatus：写了 rule 的按它引用的次序规则（order:）或层规则（layer:）判；没写的 unchecked（裁决 35） */
export function invariantState(report: Pick<GovernanceReport, 'violations'> | null, inv: InvariantDef): { state: GuardState; violations: number } {
  const rule = (inv as InvariantDef & { rule?: string }).rule
  if (!rule) return { state: 'unchecked', violations: 0 }
  const m = /^(order|layer):(.+)$/.exec(rule)
  if (!m || !report) return { state: 'unchecked', violations: 0 }
  if (m[1] === 'order') {
    const i = m[2].lastIndexOf('/')
    return orderState(report, { parent: m[2].slice(0, i), id: m[2].slice(i + 1) })
  }
  const n = report.violations.filter(v => v.kind === 'layer' && v.at === m[2] && v.status !== 'allowed').length
  return { state: n ? 'violated' : 'ok', violations: n }
}

/** 不变式的原样（A 合入后 invariantsOf 会带上 rule；之前从描述原文补） */
const invariantsWithRule = (m: ModuleEntity): InvariantDef[] => {
  const raw = m.invariants ?? []
  return invariantsOf(m).map((x, i) => {
    const r = raw[i]
    const rule = typeof r === 'object' ? (r as { rule?: string }).rule : undefined
    return rule ? ({ ...x, rule } as InvariantDef) : x
  })
}

/** PC-17：守住什么——先列这个模块作为父模块的次序规则，再列不变式；没有检查的给「加检查」的预填句 */
export function guardRowsOf(index: ModelIndex, report: GovernanceReport | null, id: string): GuardRow[] {
  const name = moduleName(index, id)
  const orders: GuardRow[] = ordersOf(index, id).map(r => {
    const s = orderState(report, r)
    return { key: `order:${r.id}`, kind: 'order', text: r.text, ...(r.adr !== undefined ? { adr: r.adr } : {}), ...s }
  })
  const m = index.modules.get(id)
  const invs: GuardRow[] = (m ? invariantsWithRule(m) : []).map((x, i) => {
    const s = invariantState(report, x)
    return {
      key: `inv:${i}`,
      kind: 'invariant',
      text: x.text,
      ...(x.adr !== undefined ? { adr: x.adr } : {}),
      ...s,
      ...(s.state === 'unchecked'
        ? { ask: `「${name}」的不变式「${x.text}」还没有对应的检查。能不能把它写成一条次序规则或层规则，并在这条不变式上写 rule 引用它？` }
        : {}),
    }
  })
  return [...orders, ...invs]
}

/** 卡头「k 守住 · m 没有检查」（有违反时插入「v 被违反」） */
export function guardHead(rows: readonly GuardRow[]): string {
  const ok = rows.filter(r => r.state === 'ok').length
  const bad = rows.filter(r => r.state === 'violated').length
  const none = rows.filter(r => r.state === 'unchecked').length
  return [`${ok} 守住`, ...(bad ? [`${bad} 被违反`] : []), `${none} 没有检查`].join(' · ')
}

/** PC-15：怎么分——父模块声明的每一层一行（层名 = 层模块名、成员数 = 层模块的子模块数、归属判据） */
export interface SplitLayer {
  /** 层的全局键（Band.stratum） */
  key: string
  /** 层模块（ADR-0090：一层 = 一个模块）；旧的多成员层为 null */
  module: string | null
  name: string
  members: number
  admits?: string
  order: number
}

export function splitLayersOf(index: ModelIndex, id: string): SplitLayer[] {
  return (index.strata.get(id) ?? []).map((s, i) => {
    const mod = (s as { module?: string }).module ?? (s.members.length === 1 ? s.members[0] : null)
    return {
      key: s.parent === index.rootId ? s.id : `${s.parent}/${s.id}`,
      module: mod,
      name: s.name || (mod ? moduleName(index, mod) : s.id),
      members: mod ? (index.childrenOf.get(mod) ?? []).length : s.members.length,
      ...(s.admits ? { admits: s.admits } : {}),
      order: (s as { order?: number }).order ?? i,
    }
  })
}
