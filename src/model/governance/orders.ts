/**
 * 「守住什么」的检查状态（ADR-0090 §5，裁决 35）：只有机器能查的规则给 ✓ / ⚠——次序规则（U20）、层方向（U2）、
 * 显式写了 rule 的不变式；其余一律「—」（unchecked）。数据来自治理报告的违规（report.violations），不另开通道。
 */
import { invariantsOf } from '../contract'
import { mayDependOnOf, orderByKey, stratumByKey } from '../names'
import type { InvariantDef, ModelIndex, OrderRuleEntity } from '../types'
import type { GovernanceReport } from './types'

export type GuardState = 'ok' | 'violated' | 'unchecked'

const count = (report: Pick<GovernanceReport, 'violations'>, kind: 'order' | 'layer', at: string) =>
  report.violations.filter(v => v.kind === kind && v.at === at && v.status !== 'allowed').length

/** 报告：违规，以及层规则 / 次序规则这次判了没有（Codex F1；旧报告没有 layersJudged，按判了处理） */
export type GuardReport = Pick<GovernanceReport, 'violations'> & Partial<Pick<GovernanceReport, 'layersJudged'>>

const UNCHECKED = { state: 'unchecked' as const, violations: 0 }

/** 只有这条规则这次真被判了才给 ✓ / ⚠：没有代码事实（report 为 null）或开关关掉（rules.layers: false）都是「—」 */
const stateOf = (report: GuardReport | null, kind: 'order' | 'layer', at: string): { state: GuardState; violations: number } => {
  if (!report || report.layersJudged === false) return UNCHECKED
  const n = count(report, kind, at)
  return { state: n ? 'violated' : 'ok', violations: n }
}

/** ✓ / ⚠ / —：这条规则这次判了且没有未豁免违规 = ok；有 = violated；没有代码事实或规则检查关掉 = unchecked */
export function orderStatus(report: GuardReport | null, rule: Pick<OrderRuleEntity, 'parent' | 'id'>): { state: GuardState; violations: number } {
  return stateOf(report, 'order', `${rule.parent}/${rule.id}`)
}

/** ST-14：不变式的 rule 引用解析成「种类 + 规则所在」；写法不对为 null */
export function parseInvariantRule(rule: string): { kind: 'order' | 'layer'; at: string } | null {
  const m = /^(order|layer):(.+)$/.exec(rule.trim())
  return m ? { kind: m[1] as 'order' | 'layer', at: m[2] } : null
}

/** 不变式的状态：写了 rule 的，按它引用的次序规则（order:）或层规则（layer:）判；没写的一律 unchecked（裁决 35） */
export function invariantStatus(index: ModelIndex, report: GuardReport | null, inv: InvariantDef): { state: GuardState; violations: number } {
  const ref = inv.rule ? parseInvariantRule(inv.rule) : null
  if (!ref) return UNCHECKED
  // Codex F1：引用的规则这次要真能判——次序规则在索引里（坏规则已被丢弃）；层规则在索引里且约束（迁移来的旧层没写 mayDependOn 不约束，M26）
  if (ref.kind === 'order' && !orderByKey(index, ref.at)) return UNCHECKED
  if (ref.kind === 'layer') {
    const s = stratumByKey(index, ref.at)
    if (!s || !mayDependOnOf(s)) return UNCHECKED
  }
  return stateOf(report, ref.kind, ref.at)
}

/**
 * GT-11（融合 W4 A8）：「守住什么」的一条进没进架构检查（`arch gate`，契约 X3）——只看规则本身，不看这次的代码事实：
 * 门只对次序规则（order）与层规则（layer）的新增违规开火，所以次序规则、写了能解析的 `rule:` 的不变式算进了；
 * 项目关掉了层与次序检查（`rules.layers: false`）时都不算；没写 rule 的不变式一律不算。违规时门上引用的原则就是这一条（X3 §3.4）
 */
export function inArchGate(index: ModelIndex, row: { kind: 'order' } | { kind: 'invariant'; inv: InvariantDef }): boolean {
  if (index.model.rules?.layers === false) return false
  if (row.kind === 'order') return true
  const ref = row.inv.rule ? parseInvariantRule(row.inv.rule) : null
  if (!ref) return false
  if (ref.kind === 'order') return !!orderByKey(index, ref.at)
  const s = stratumByKey(index, ref.at)
  return !!s && !!mayDependOnOf(s)
}

/**
 * 一个模块子树（含自身；根 = 全部模块）里没有检查的不变式条数（核对「N 条不变式没有检查」，裁决 34）。
 * 审核 S10：与描述页同一口径——按 invariantStatus 判为「—」（unchecked）的都算：没写 rule、rule 写法不对，或没有代码事实（report 为 null）
 */
export function uncheckedInvariants(index: ModelIndex, root: string, report: GuardReport | null = null): number {
  let n = 0
  for (const m of index.modules.values()) {
    if (root !== index.rootId && !(index.pathOf.get(m.id) ?? []).includes(root)) continue
    n += invariantsOf(m).filter(x => invariantStatus(index, report, x).state === 'unchecked').length
  }
  return n
}
