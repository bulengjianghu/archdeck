/**
 * 原则支撑链的类型契约（第二十九轮，ADR-0099、ADR-0101；交接 15 §3.1；02 CL、AN、M34–M37）。
 * 目标 → 原则 → 结论 → 落点。描述写法见 04 §3.12；机器接口见 agent-interface §13、§14、§16。
 * 模型层 `src/model/principles/` 实现；界面线（ui-principle、ui-say）只 import 本文件，不 import 实现。
 *
 * 编号：目标 GO<n>；原则 SP<n>（系统级，沿用 docs/system 的编号）；结论 <来源>-<序>——
 *   来自 ADR 的 '0019-1'（显示 0019·1，输入两种都认）；设计里新生的 '<设计 ID>-d<N>'。
 */

export type GoalId = string
export type PrincipleId = string
export type ConclusionId = string

/** AN-1：来源段落锚点 */
export interface SourceAnchor {
  /** 相对源码根：'docs/adr/0019-human-owned-writes.md' */
  doc: string
  /** 标题路径：['决策', '1. 页面只追加']（锚点里用 ' › ' 连接，EV-22） */
  heading?: string[]
  /** 领域规则表格行（首格编号），与 heading / para 二选一（AN-1） */
  rule?: string
  /** 标题下第几段（从 1 起），缺省 = 标题下第一段 */
  para?: number
  /** 段落指纹：规范化正文的 sha1 前 12 位（AN-2） */
  fp: string
  /** 上次复核时结论现行版文字的指纹（反向，AN-4）；只在锚定与 anchor refresh 时写，归档不动（AN-8） */
  conclusionFp?: string
}

/** AN-6：来源文档的去向——仍是来源 / 已由结构取代（ui-principle ⑰ 文件页的出处） */
export type SourceFate = 'source' | 'replaced'
export const SOURCE_FATES: readonly SourceFate[] = ['source', 'replaced']

/** AN-6：来源登记（principles/principles.yaml 的 sources.docs） */
export interface SourceDoc {
  /** 相对源码根 */
  doc: string
  fate: SourceFate
  /** 取代它的：结论 ID、'ds:<设计>' 或 'm:<模块>'（fate 为 replaced 时） */
  replacedBy?: string[]
  /** 一句人话（如「03 模块表退役，由描述生成」） */
  note?: string
}

export interface Goal {
  id: GoalId
  name: string
  text: string
  /** 反面（不做） */
  notGoal?: string
  source?: SourceAnchor[]
}

/** 主题 ID 的形状：也是结论文件名 principles/conclusions/<主题>.yaml，不许带路径（R-03） */
export const THEME_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/

export interface Theme {
  id: string
  name: string
}

export interface Principle {
  id: PrincipleId
  name: string
  text: string
  /** 为了（CL-3），至少一个目标 */
  for: GoalId[]
  source?: SourceAnchor[]
}

/** 存的版本状态；superseded 由取代算出（CL-5） */
export type VersionState = 'current' | 'target' | 'old'
export const VERSION_STATES: readonly VersionState[] = ['current', 'target', 'old']

export interface ConclusionVersion {
  /** 1 起，修订 +1（M4） */
  v: number
  /** 一句人话 */
  text: string
  /** 基于（CL-4）：原则或结论，至少一个——否则「无根」；结论可写 `<ID>@v<N>` 钉版本 */
  basedOn: (PrincipleId | ConclusionId)[]
  /** 可省：直接为了某个目标（缺省经原则推） */
  for?: GoalId[]
  /** 落实到项目领域规则编号（D2，如 'L30'） */
  rules?: string[]
  state: VersionState
  /** 生效 / 认可的日期（YYYY-MM-DD） */
  at: string
  /** 生效那次提交（40 位，实现后才有） */
  commit?: string
  /** 经哪个设计产生 / 修订 */
  design?: string
  /** 那个设计里的决定号 d<N> */
  decision?: string
}

export interface Conclusion {
  id: ConclusionId
  name: string
  theme: string
  /** 按 v 升序；最新一版决定状态 */
  versions: ConclusionVersion[]
  /** 取代（M4）：本条接替的结论，旧的失效 */
  supersedes?: ConclusionId[]
  source?: SourceAnchor[]
}

export type ConclusionStatus = 'current' | 'target' | 'old-version' | 'superseded'
export const CONCLUSION_STATUSES: readonly ConclusionStatus[] = ['current', 'target', 'old-version', 'superseded']

export type LandingKind = 'module' | 'invariant' | 'rule' | 'domain-rule'

export interface Landing {
  kind: LandingKind
  /** 'm:<模块>' | 'm:<模块>#inv<k>'（k 从 1，按 invariants 顺序）| 'u:module:<模块>' | 'u:order:<父>/<规则>' | 'sd:<文档>#rule:<编号>' */
  ref: string
  conclusion: ConclusionId
  /** 钉了版本时有（钉的不是现行版 → 核对 principle.ref-old） */
  version?: number
}

export interface PrinciplesIndex {
  goals: Map<GoalId, Goal>
  themes: Theme[]
  principles: Map<PrincipleId, Principle>
  conclusions: Map<ConclusionId, Conclusion>
  /** 由模块 / 不变式 / rules.yaml / 结论 rules 反推（CL-3） */
  landings: Landing[]
  /** 来源（只读）的 glob（AN-6） */
  readonly: string[]
  /** AN-6：来源登记（去向与取代者） */
  sources: SourceDoc[]
  statusOf(id: ConclusionId): ConclusionStatus | undefined
  /** 基于它的结论：不计已取代（M4、CL-6） */
  basedOnBy(id: PrincipleId | ConclusionId): ConclusionId[]
}

export interface TracePath {
  conclusion?: ConclusionId
  version?: number
  principle?: PrincipleId
  goal?: GoalId
  /** 本条 → 基于 → 为了（L1-3） */
  via: string[]
}

/** 往上追（AP-71） */
export interface TraceUp {
  anchor: string
  paths: TracePath[]
  unrooted: boolean
}

/** 往下追（AP-71） */
export interface TraceDown {
  anchor: string
  conclusions: ConclusionId[]
  landings: Landing[]
  modules: { id: string; name: string; via: ConclusionId[] }[]
}

/** TD-29、CL-7 */
export type PrincipleCheckKind =
  | 'principle.ref-missing' // 失效引用（lint 错误，不进待办——描述错误）
  | 'principle.ref-old' // 引用旧版本 → 待修
  | 'principle.ref-superseded' // 引用已取代 → 待修
  | 'principle.orphan' // 无人引用的原则 → 待确认
  | 'principle.cycle' // 基于成环（lint 错误）
  | 'anchor.missing' // 锚点失效（lint 错误）
  | 'anchor.drift' // 来源段落改了待复核 → 待确认（AN-5）
  | 'anchor.doc-behind' // 结论修订了、活文档那段没改 → 待确认（AN-5；只读来源不报）
  | 'principle.no-landing' // 无落点的结论 → 提示（不计件，M3）
// 「声称落实却违反」「依据变了」不另出件：原有的违规件与 Z3 需复核件加 principles: PrincipleId[] 标签（CL-7、CL-8、TD-29）

export const PRINCIPLE_CHECK_KINDS: readonly PrincipleCheckKind[] = [
  'principle.ref-missing',
  'principle.ref-old',
  'principle.ref-superseded',
  'principle.orphan',
  'principle.cycle',
  'anchor.missing',
  'anchor.drift',
  'anchor.doc-behind',
  'principle.no-landing',
]

/** 履历（E2、E3、R7） */
export interface HistoryEvent {
  kind: 'design' | 'commit' | 'tag'
  at: string
  commit?: string
  tag?: string
  design?: string
  /** 一句人话 */
  title: string
  themes: string[]
  changes: { conclusion: ConclusionId; op: 'add' | 'revise' | 'supersede' | 'retire'; from?: number; to?: number }[]
  /** 同一事件的地图改动（模块 ID） */
  map?: { added: string[]; changed: string[]; removed: string[] }
}

/** 设计记录决定的 basis（M37、CL-9、SY-11；04 §5） */
export interface DecisionBasis {
  /** 基于：原则或结论（至少一个，或给 revises / supersedesConclusions） */
  basedOn?: (PrincipleId | ConclusionId)[]
  /** 修订这条结论 → 认可后它出新版本（目标态） */
  revises?: ConclusionId
  /** 取代这些结论（另一条接替） */
  supersedesConclusions?: ConclusionId[]
  /** 本决定立的结论（新立或修订后的新文字） */
  conclusion?: {
    /** 新立时 <设计 ID>-d<N>；修订时 = revises */
    id?: ConclusionId
    name: string
    text: string
    theme: string
    for?: GoalId[]
  }
}

// ── 编号与引用的小工具（纯函数，界面与模型同用） ──

/** 结论 ID 规整：'0019·1' → '0019-1'（输入两种都认，输出一律连字符，AP-70） */
export const normalizeConclusionId = (id: string): string => id.replace(/·/g, '-')

/** 显示：'0019-1' → '0019·1'；设计里新生的 '<设计>-d<N>' 原样 */
export const conclusionLabel = (id: string): string => (/^\d{4}-\d+$/.test(id) ? id.replace('-', '·') : id)

/** 引用 '<ID>@v<N>'（M35 钉版本）拆开；不写版本 = 最新 */
export function parseConclusionRef(ref: string): { id: string; version?: number } {
  const m = /^(.+?)@v(\d+)$/.exec(ref.trim())
  return m ? { id: normalizeConclusionId(m[1]), version: Number(m[2]) } : { id: normalizeConclusionId(ref.trim()) }
}

/** 目标 / 原则 / 结论的 ID 种类（按前缀；GO、SP 之外都按结论） */
export function principleRefKind(id: string): 'goal' | 'principle' | 'conclusion' {
  if (/^GO\d+$/.test(id)) return 'goal'
  if (/^SP\d+$/.test(id)) return 'principle'
  return 'conclusion'
}

// ── 说一说（第二十九轮 ADR-0100；DR-25、SY-2、SY-7、SY-13）──

/** 认可带的说一说记录（refs.say）：最终一轮复述公开、轮数、理解缺口、标待定的改动项键 */
export interface SayRecord {
  final: string
  rounds: number
  gaps: { kind: 'understanding'; note: string }[]
  pending: string[]
}

/** 读认可正文里的 say（宽进：坏字段丢掉；final 为空 = 没说，返回 null） */
export function parseSay(x: unknown): SayRecord | null {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return null
  const o = x as Record<string, unknown>
  const final = typeof o.final === 'string' ? o.final.trim() : ''
  if (!final) return null
  const rounds = typeof o.rounds === 'number' && Number.isInteger(o.rounds) && o.rounds > 0 ? o.rounds : 1
  const gaps = (Array.isArray(o.gaps) ? o.gaps : [])
    .filter((g): g is { note: string } => !!g && typeof g === 'object' && typeof (g as { note?: unknown }).note === 'string' && !!(g as { note: string }).note.trim())
    .map(g => ({ kind: 'understanding' as const, note: g.note.trim() }))
  const pending = [...new Set((Array.isArray(o.pending) ? o.pending : []).filter((k): k is string => typeof k === 'string' && !!k.trim()))]
  return { final, rounds, gaps, pending }
}

/** CL-8：确认之后，模块引用的结论出了新的现行版或被取代（目标态不算） */
export interface BasisChange {
  conclusion: ConclusionId
  from?: number
  to?: number
  supersededBy?: ConclusionId
  /** 「依据变了：0019·1 第 1 版 → 第 2 版」 */
  text: string
}
