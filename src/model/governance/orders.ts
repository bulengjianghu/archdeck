/**
 * 「守住什么」的检查状态（ADR-0090 §5，裁决 35）：只有机器能查的规则给 ✓ / ⚠——次序规则（U20）、层方向（U2）、
 * 显式写了 rule 的不变式；其余一律「—」（unchecked）。数据来自治理报告的违规（report.violations），不另开通道。
 */
import { invariantsOf } from '../contract'
import type { InvariantDef, ModelIndex, OrderRuleEntity } from '../types'
import type { GovernanceReport } from './types'

export type GuardState = 'ok' | 'violated' | 'unchecked'

const count = (report: Pick<GovernanceReport, 'violations'>, kind: 'order' | 'layer', at: string) =>
  report.violations.filter(v => v.kind === kind && v.at === at && v.status !== 'allowed').length

const stateOf = (report: Pick<GovernanceReport, 'violations'> | null, kind: 'order' | 'layer', at: string): { state: GuardState; violations: number } => {
  if (!report) return { state: 'unchecked', violations: 0 }
  const n = count(report, kind, at)
  return { state: n ? 'violated' : 'ok', violations: n }
}

/** ✓ / ⚠ / —：有代码事实且该规则没有未豁免违规 = ok；有 = violated；没有代码事实 = unchecked */
export function orderStatus(report: Pick<GovernanceReport, 'violations'> | null, rule: Pick<OrderRuleEntity, 'parent' | 'id'>): { state: GuardState; violations: number } {
  return stateOf(report, 'order', `${rule.parent}/${rule.id}`)
}

/** ST-14：不变式的 rule 引用解析成「种类 + 规则所在」；写法不对为 null */
export function parseInvariantRule(rule: string): { kind: 'order' | 'layer'; at: string } | null {
  const m = /^(order|layer):(.+)$/.exec(rule.trim())
  return m ? { kind: m[1] as 'order' | 'layer', at: m[2] } : null
}

/** 不变式的状态：写了 rule 的，按它引用的次序规则（order:）或层规则（layer:）判；没写的一律 unchecked（裁决 35） */
export function invariantStatus(index: ModelIndex, report: Pick<GovernanceReport, 'violations'> | null, inv: InvariantDef): { state: GuardState; violations: number } {
  void index
  const ref = inv.rule ? parseInvariantRule(inv.rule) : null
  return ref ? stateOf(report, ref.kind, ref.at) : { state: 'unchecked', violations: 0 }
}

/**
 * 一个模块子树（含自身；根 = 全部模块）里没有检查的不变式条数（核对「N 条不变式没有检查」，裁决 34）。
 * 审核 S10：与描述页同一口径——按 invariantStatus 判为「—」（unchecked）的都算：没写 rule、rule 写法不对，或没有代码事实（report 为 null）
 */
export function uncheckedInvariants(index: ModelIndex, root: string, report: Pick<GovernanceReport, 'violations'> | null = null): number {
  let n = 0
  for (const m of index.modules.values()) {
    if (root !== index.rootId && !(index.pathOf.get(m.id) ?? []).includes(root)) continue
    n += invariantsOf(m).filter(x => invariantStatus(index, report, x).state === 'unchecked').length
  }
  return n
}
