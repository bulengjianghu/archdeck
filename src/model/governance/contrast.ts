/**
 * K26–K29（ADR-0082）：一层的对照结果——线、页头、矩阵、核对四处同源（裁决 29–32、39、46）。
 * 只读治理报告、承载判定与基线；关于被描述系统的知识，页面与命令行共用。
 */
import type { LevelView, ModelIndex } from '../types'
import type { Baseline, Carrier, GovernanceReport } from './types'

/** 交互的承载判定（K5d 的五档）加「不判定」（判定不适用，不是一档结果，裁决 39①） */
export type ClaimVerdict = 'complete' | 'module-level' | 'external' | 'partial' | 'none' | 'unjudged'
/** 不判定的原因（K26） */
export type UnjudgedReason = 'actor-or-target' | 'same-host' | 'via-incomplete' | 'via-unparsed' | 'port-owner-missing' | 'ownership-conflict'
/** 差异种类：无承载 / 缺段 / 未解释 / 违规 */
export type DiffKind = 'none' | 'partial' | 'undescribed' | 'violation'

export interface ContrastMember {
  kind: 'relation' | 'dep'
  /** 关系 ID，或模块依赖的键（`<依赖方模块>-><被依赖方模块>`，depKey） */
  id: string
  diff: DiffKind
  /** 违规已登记（基线 known） */
  known: boolean
}

export interface ContrastPlace {
  /** = pair 选中键的 id：`<from>=><to>`（视图节点） */
  key: string
  /** 束内的差异成员，次序：交互在前、依赖在后，各按 ID */
  members: ContrastMember[]
  /** 全部成员都是已登记的违规 */
  known: boolean
}

export interface LevelContrast {
  /** 本层视图边上的交互 → 判定；weak = module-level | external（弱承载，算对得上） */
  claims: Map<string, { verdict: ClaimVerdict; reason?: UnjudgedReason; weak: boolean }>
  /** 投影到本层两个不同节点的模块依赖（键同 report.moduleDeps）→ 未解释、违规、承载链命中（K20）、覆盖关系（K17） */
  deps: Map<string, { undescribed: boolean; violation: 'new' | 'known' | null; carries: string[]; covers: string[] }>
  /** 条数；places 为处数 */
  counts: { unproven: number; none: number; partial: number; undescribed: number; violations: number; knownViolations: number; unjudged: number; places: number }
  /** 已排序：新的在前（含任一未登记成员）、已登记的在后；各组内按视图节点次序（from 在 view.nodes 的序，再 to） */
  places: ContrastPlace[]
  /** 「内 N」：子模块节点 ID → 它子树内部的差异条数（只数 none、partial、未解释、新违规）；没有差异的不在其中 */
  inner: Map<string, number>
}

/** K26–K29：一层的对照结果 */
export function levelContrast(index: ModelIndex, view: LevelView, report: GovernanceReport, carriers: Map<string, Carrier>, baseline: Baseline | null): LevelContrast {
  void index
  void view
  void report
  void carriers
  void baseline
  throw new Error('levelContrast: 待实现（线 B）')
}
