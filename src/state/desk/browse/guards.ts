/**
 * PC-15、PC-16（ADR-0093，裁决 35）：描述「怎么分」「守住什么」的数据——只读派生，不新算；放在视图状态层（呈现层不直接调治理判定，U3 白名单）。
 * ✓ / ⚠ 只来自机器能查的规则：次序规则（U20）、层方向（U2），以及在不变式上显式写了 `rule` 的；其余一律「—」。
 * 次序规则、层与判定的状态来自线 A（I1–I3：index.orders、orderStatus、invariantStatus）；「进了架构检查」来自 inArchGate（GT-11，融合 W4 A8）。
 */
import {
  inArchGate,
  invariantStatus,
  invariantsOf,
  moduleName,
  orderStatus,
  stratumKey,
  type GovernanceReport,
  type GuardState,
  type InvariantDef,
  type ModelIndex,
  type OrderRuleEntity,
} from '@/model'

export type { GuardState }

/** 次序规则（I2 OrderRuleEntity 的读取面） */
export type OrderRuleView = Pick<OrderRuleEntity, 'parent' | 'id' | 'text' | 'adr' | 'base'>

export interface GuardRow {
  key: string
  kind: 'order' | 'invariant'
  text: string
  adr?: number
  state: GuardState
  violations: number
  /** GT-11（融合 W4 A8）：进了架构检查（arch gate）——违规时放行门上引用的原则就是这一条 */
  gated: boolean
  /** 「—」的条目交给对话的预填句（「加检查」） */
  ask?: string
}

/** I1：父模块的次序规则（声明次序） */
export const ordersOf = (index: ModelIndex, parent: string): OrderRuleView[] => (index.orders.get(parent) ?? []).slice()

/** I3（线 A）：次序规则的状态——有代码事实且没有未豁免违规 = ok；有 = violated；没有代码事实 = unchecked */
export const orderState = orderStatus

/** I3（线 A）：不变式的状态——写了 rule 的按引用的次序规则 / 层规则判，没写的 unchecked */
export const invariantState = (index: ModelIndex, report: Pick<GovernanceReport, 'violations'> | null, inv: InvariantDef) => invariantStatus(index, report, inv)

/** PC-16：守住什么——先列这个模块作为父模块的次序规则，再列不变式；没有检查的给「加检查」的预填句 */
export function guardRowsOf(index: ModelIndex, report: GovernanceReport | null, id: string): GuardRow[] {
  const name = id === index.rootId ? index.model.system.name : moduleName(index, id)
  const orders: GuardRow[] = ordersOf(index, id).map(r => {
    const s = orderState(report, r)
    return {
      key: `order:${r.id}`,
      kind: 'order',
      text: r.text,
      gated: inArchGate(index, { kind: 'order' }),
      ...(r.adr !== undefined ? { adr: r.adr } : {}),
      ...s,
      ...(s.state === 'unchecked' ? { ask: `「${name}」的次序规则「${r.text}」现在没有代码事实可查。要怎样让它能被检查？` } : {}),
    }
  })
  const m = index.modules.get(id)
  const invs: GuardRow[] = (m ? invariantsOf(m) : []).map((x, i) => {
    const s = invariantState(index, report, x)
    return {
      key: `inv:${i}`,
      kind: 'invariant',
      text: x.text,
      gated: inArchGate(index, { kind: 'invariant', inv: x }),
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
  /** 层模块（ADR-0090：一层 = 一个模块）；草图里旧的多成员层为 null */
  module: string | null
  name: string
  members: number
  admits?: string
  order: number
}

export function splitLayersOf(index: ModelIndex, id: string): SplitLayer[] {
  return (index.strata.get(id) ?? []).map(s => {
    const mod = s.module ?? null
    return {
      key: stratumKey(index, s),
      module: mod,
      name: s.name || (mod ? moduleName(index, mod) : s.id),
      members: mod ? (index.childrenOf.get(mod) ?? []).length : s.members.length,
      ...(s.admits ? { admits: s.admits } : {}),
      order: s.order,
    }
  })
}
