/**
 * 返工清单的数据类型（Q7–Q10，docs/architecture/governance.md §4.2）：属于模型层的契约，呈现层、命令行与 MCP 直接引用。
 * 一条返工项对应一个根因：同一对 codeRefs 重叠导致的冲突文件、同一目录下的未归属文件、同一对端点之间未建模的步骤各合并为一条。
 */
import type { IssueSeverity } from '../types'
import type { ViolationStatus } from '../governance/types'

/** 返工项的类别，按呈现顺序 */
export type ReworkCategory =
  | 'description'
  | 'violation'
  | 'shared'
  | 'cycle'
  | 'ownership'
  | 'unconfirmed'
  | 'port'
  | 'surface'
  | 'query-side-effect'
  | 'undescribed'
  | 'unclassified'
  | 'unmodeled'
  | 'review'
  | 'coupling'
  | 'sketch'
  | 'owned'
  | 'unevidenced'
  | 'split'
  | 'conformance'
  | 'strata'
  /** 第二十九轮 TD-29（ADR-0099）：原则类核对——引用旧版本 / 已取代、无人引用的原则、锚点漂移、无落点的结论 */
  | 'principle'
export const REWORK_CATEGORIES: readonly ReworkCategory[] = [
  'description',
  'violation',
  'shared',
  'cycle',
  'ownership',
  'unconfirmed',
  'port',
  'surface',
  'query-side-effect',
  'undescribed',
  'unclassified',
  'unmodeled',
  'review',
  'coupling',
  'sketch',
  'owned',
  'unevidenced',
  'split',
  'conformance',
  'strata',
  'principle',
]

/** 严重度：error 卡门禁或剔除了实体；warning 描述与代码不一致；info 只提示（未解释的交互、已豁免） */
export type ReworkSeverity = IssueSeverity | 'info'
export const REWORK_SEVERITIES: readonly ReworkSeverity[] = ['error', 'warning', 'info']

/** 建议动作（Q8） */
export type ReworkActionKind =
  | 'fix-description' // 改正描述
  | 'add-code-refs' // 补 / 收窄 codeRefs
  | 'add-ignore' // 加忽略（source-ignore.yaml）
  | 'add-relation' // 补关系
  | 'fix-relation' // 改正或删除关系
  | 'to-calls' // 旧：implements 证据像使用时改为 calls（ADR-0026）；ADR-0029 起改用 drop-implementer
  | 'add-implements' // 结构性实现：在类上写明 implements <接口>（K5c）
  | 'drop-implementer' // 证据像使用的实现者：从接口的 implementedBy 去掉并按交互改写（K5c，ADR-0029）
  | 'classify' // 未分类：按三问定为 queries / commands，核心之间的写进草图即确认（M17、X23）
  | 'fix-port' // 端口孤立：补实现者、删去 via: port:，或确认端口多余（U14）
  | 'to-command' // 查询副作用：改为委托，或把副作用移出查询（U13）
  | 'add-exception' // 加例外（rules.yaml allow）
  | 'fix-code' // 改代码
  | 'add-step-relation' // 补步骤的 relation
  | 'rebaseline' // 评审后重新生成基线
  | 'review' // Z3：在面板上复核并确认（人的动作，不交给 agent）
  | 'follow-sketch' // 按草图改描述（X4）
  | 'accept-deviation' // 架构师认可偏差或改草图（X4）
  | 'register-owned' // 人确认后登记指纹（X6）
  | 'drop-role' // U12：取消共用件角色（改 intent/roles.yaml 或草图，架构师决定）
  | 'fix-surface' // U18、U19：改经入口导入或把符号提升到入口；热表面声明接口
  | 'split-file' // K21：先拆文件，再按文件划子模块
  | 'check-layers' // K24：声明的层与实算不符——核对 order、模块归属，或改代码让依赖朝下
  | 'fix-principle' // TD-29：改引用到现行版 / 接替者，或经设计修订（ADR-0099，CL-9）
  | 'refresh-anchor' // AN-8：核对来源段落与结论现行版一致后 anchor refresh（人的原话）

export interface ReworkAction {
  kind: ReworkActionKind
  /** 一句话说明 */
  text: string
  /** 要写进的文件（相对模型目录，如 `rules.yaml`）；改代码时不给 */
  file?: string
  /** 可直接粘贴的 YAML 片段 */
  snippet?: string
}

/** 出处：description 为相对模型目录的描述文件，source 为相对源码根目录的源码文件 */
export interface ReworkLoc {
  in: 'description' | 'source'
  file: string
  line?: number
  /** 补充说明，如场景与步骤路径、经由文件 */
  note?: string
}

/** 返工项指向的对象，供页面定位（模块、关系、代码依赖、文件） */
export interface ReworkTarget {
  modules?: string[]
  relation?: string
  /** 代码依赖 `<A>-><B>`（K10） */
  dep?: string
  file?: string
  scenario?: string
}

export interface ReworkItem {
  /** 稳定键：`<类别>:<根因键>`，同一根因重新计算后不变 */
  id: string
  category: ReworkCategory
  severity: ReworkSeverity
  /** 规则编号（02 §2） */
  rules: string[]
  /** 问题代码（与 lint:model 的 [code] 一致） */
  code: string
  title: string
  detail?: string
  /** 违规的基线状态（U8） */
  status?: ViolationStatus
  /** 根因所在：该改的描述位置 */
  at?: ReworkLoc
  /** 受影响的文件或步骤（全部，呈现时可截断） */
  affected: ReworkLoc[]
  actions: ReworkAction[]
  target: ReworkTarget
  /**
   * TD-29、TD-31（ADR-0099）：涉及的原则——原则类件本身，以及「声称落实却违反」的违规件、「依据变了」的需复核件（一件事一个数：只加标签不另出件，CL-7、CL-8）。
   * 原则树上的 ⚠ / ✕ 按它筛。没有原则链或不涉及原则时没有。
   */
  principles?: string[]
  /**
   * TD-30（R-18）：原则类件的引用方——`pr:<原则>`、`cl:<结论>`、落点 ref（`m:` / `u:` / `sd:`）。
   * 没有所属模块（target.modules 为空）的原则类件按它跳到原则页上那一条（选中 pr: / cl:）。
   */
  owner?: string
}

export interface ReworkList {
  items: ReworkItem[]
  counts: Record<ReworkSeverity, number>
  byCategory: Record<ReworkCategory, number>
  /** 有没有代码事实（没有时不含归属以外的事实类返工项，K8） */
  facts: boolean
}

/** 范围汇总（reworkScope，第二十二轮 LY-13 核对标签）的五类：违规、环、未证实、未归属、需复核 */
export const SCOPE_CATEGORIES = ['violation', 'cycle', 'unconfirmed', 'ownership', 'review'] as const satisfies readonly ReworkCategory[]
export type ScopeCategory = (typeof SCOPE_CATEGORIES)[number]

/** 类别与严重度的名称：命令行、MCP 与页面共用 */
export const REWORK_CATEGORY_LABELS: Record<ReworkCategory, string> = {
  description: '描述错误与提醒',
  violation: '违规',
  shared: '共用件反向依赖',
  cycle: '环度与基线',
  ownership: '源码归属',
  unconfirmed: '未证实的关系',
  port: '端口孤立',
  surface: '表面',
  split: '模块拆分与分层',
  conformance: '层的符合性',
  strata: '分层',
  principle: '原则',
  'query-side-effect': '查询副作用',
  undescribed: '未解释的交互',
  unclassified: '未分类',
  unmodeled: '交互中未建模的步骤',
  review: '需复核',
  coupling: '时间耦合',
  sketch: '草图偏差',
  owned: '指纹不符',
  unevidenced: '步骤无证据',
}

export const REWORK_SEVERITY_LABELS: Record<ReworkSeverity, string> = { error: '错误', warning: '提醒', info: '提示' }
