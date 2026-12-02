/**
 * 智能体接口的类型契约（第二十八轮 C8，docs/architecture/agent-interface.md；样例 tests/fixtures/agent-interface/samples.json）。
 * 写入结果（§3）、决定记录（§4）、依据（§6）、认可前检查单（§8.1）的形状。模型层「类型与 Schema」：呈现层、接入层、命令行都可依赖（U10）。
 * 只有类型与少量常量、类型守卫，没有行为。改形状要同时改规格与样例，并按 AP-3 只增不破坏。
 */
import type { SayRecord } from './principles'

export const SCHEMA_VERSION = 1
export const TOOL_NAME = 'arch 0098/1'

/** AP-3：每份 JSON 的文档头 */
export interface DocHead {
  schemaVersion: number
  kind: string
  tool: string
  project: string
  generatedAt: string
}

/** AP-4：没跑成（退出 2）时的输出 */
export type ErrorCode =
  | 'usage'
  | 'schema'
  | 'project'
  | 'design'
  | 'sketch'
  | 'said-required'
  | 'state'
  | 'source'
  | 'base'
  | 'head'
  | 'checkout'
  | 'load'
  | 'io'
  | 'anchor'
  | 'internal'
export interface ErrorDoc {
  schemaVersion: number
  kind: string
  error: { code: ErrorCode; message: string; hint?: string }
}

// ── §3 写入结果（WR-1、WR-2）──

export type WriteOutcome = 'applied' | 'partial' | 'rejected'
export type RejectCode = 'field' | 'id-conflict' | 'fingerprint' | 'state' | 'dependent' | 'refused'
export const REJECT_CODES: readonly RejectCode[] = ['field', 'id-conflict', 'fingerprint', 'state', 'dependent', 'refused']
export const REJECT_CODE_LABEL: Record<RejectCode, string> = {
  field: '字段格式错',
  'id-conflict': 'ID 冲突',
  fingerprint: '文件已被改过',
  state: '状态不允许',
  dependent: '依赖的前一项没落',
  refused: '做不成',
}

export interface WriteOpRef {
  op: number
  kind: string
  sketch?: string
  target?: string
}

export interface WriteRejected extends WriteOpRef {
  code: RejectCode
  message: string
  field?: string
  value?: unknown
  conflictWith?: { sketch?: string; op?: number }
  expected?: string
  actual?: string
  dependsOn?: number
}

/** AP-36（T6 N2，议）：开着的改动项（编号表 changes.json 里没撤回的）——sketch write 的 withdraw 用它的号 */
export interface OpenChange {
  n: number
  key: string
  summary: string
}

export interface ModuleRef {
  id: string
  name: string
}

/** W8（O12）：代码里有、草图里没有的模块对 */
export interface UndescribedHint {
  from: ModuleRef
  to: ModuleRef
  /** 依据锚点 d:<from>-><to>@design:<设计> */
  evidence: string
}

export interface SavedFile {
  path: string
  sha1: string
}

export interface WriteResult {
  design?: string
  outcome: WriteOutcome
  summary: string
  /** seq：设计版本号，全拒为 null；不属于设计的写没有 seq */
  write: { seq?: number | null; ops: { total: number; applied: number; rejected: number } }
  applied: WriteOpRef[]
  rejected: WriteRejected[]
  saved: { ok: true; through?: number; files: SavedFile[] }
  hints: { undescribed?: UndescribedHint[] | null; note?: string; changes?: OpenChange[] }
  decision?: { id: string }
}

/** AP-8：深链 */
export interface Link {
  url: string | null
  path: string
}

// ── §4 决定记录（DR-1–DR-4）──

export type DecisionAction =
  | 'design.accept'
  | 'deviation.accept'
  | 'inbound.waive'
  | 'reviewed'
  | 'allow'
  | 'ignore'
  | 'own'
  | 'baseline'
  | 'explainer.renarrate'
  | 'explainer.write'
  | 'design.new'
  | 'sketch.write'
  | 'design.note'
  | 'design.goal'
  | 'design.withdraw'
  | 'design.abandon'
  | 'design.handoff.add'
  | 'design.handoff.close'
  | 'design.early'
  | 'design.early.revert'
  | 'design.archive'
  | 'role.set'
  | 'describe.write'
  /** 第二十九轮 DR-27：首次回填原则目录 */
  | 'principles.bootstrap'
  /** 第二十九轮 AN-8：复核后刷新锚点指纹 */
  | 'anchor.refresh'

export const DECISION_ACTIONS: readonly DecisionAction[] = [
  'design.accept',
  'deviation.accept',
  'inbound.waive',
  'reviewed',
  'allow',
  'ignore',
  'own',
  'baseline',
  'explainer.renarrate',
  'explainer.write',
  'design.new',
  'sketch.write',
  'design.note',
  'design.goal',
  'design.withdraw',
  'design.abandon',
  'design.handoff.add',
  'design.handoff.close',
  'design.early',
  'design.early.revert',
  'design.archive',
  'role.set',
  'describe.write',
  'principles.bootstrap',
  'anchor.refresh',
]

export interface Actor {
  kind: 'human' | 'agent'
  via: 'ui' | 'cli' | 'mcp'
  name?: string
}

/** 讲解记录基于哪一版描述 */
export type Basis = { kind: 'current'; commit?: string } | { kind: 'design'; design: string; version: number }

export interface DecisionRecord {
  id: string
  at: string
  actor: Actor
  /** 读法宽进（DR-3）：不认识的动作照样保留原文 */
  action: DecisionAction | (string & {})
  design?: string
  targets?: string[]
  said?: string
  saidTruncated?: boolean
  reason?: string
  /** version：设计版本号（WR-2）；不属于设计或全拒时没有 */
  result: { outcome: WriteOutcome; summary: string; version?: number }
  /** say：第二十九轮 DR-25，设计认可带的说一说记录（最终一轮复述、轮数、缺口、标待定的改动项） */
  refs?: { files?: SavedFile[]; explainer?: string; basis?: Basis; say?: SayRecord }
}

// ── §6 依据（EV-1–EV-5）──

export type AnchorKind = 'm' | 'r' | 'd' | 'b' | 't' | 'x' | 'f' | 'u'
export type EvidenceContext = { kind: 'current'; commit?: string | null } | { kind: 'commit'; commit: string } | { kind: 'design'; design: string }

export type EvidenceSubject =
  | { kind: 'module'; module: ModuleRef }
  | { kind: 'relation'; id: string; from: ModuleRef; to: ModuleRef }
  | { kind: 'dependency' | 'pair'; from: ModuleRef; to: ModuleRef }
  | { kind: 'todo'; key: string }
  | { kind: 'deviation'; deviation: string; entity: string; design: string }
  | { kind: 'file'; file: string; line?: number }
  | { kind: 'rule'; id: string }

export type EvidenceItem =
  | { kind: 'model'; path: string; line: number | null; endLine: number | null; text: string }
  | {
      kind: 'fact'
      file: string | null
      line: number | null
      form: string | null
      carriedBy: string | null
      missing: boolean
      expected?: string
    }
  | { kind: 'rule'; id: string; title: string; raw: string }
  | { kind: 'check'; tool: string; code: string; raw: string }

export const EVIDENCE_ITEM_ORDER: readonly EvidenceItem['kind'][] = ['model', 'fact', 'rule', 'check']

export interface EvidenceDoc {
  anchor: string
  context: EvidenceContext
  subject: EvidenceSubject
  conclusion: string
  items: EvidenceItem[]
  todo: string[]
  command: string
  copyRef: string
}

// ── §8.1 认可前检查单（AP-7、DL-109）──

/** 'unsaved' 随编辑会话撤掉 */
/** 第二十九轮：decision（决定的依据：无根、引旧版本 / 已取代，SY-11、CL-9，拦）、change（改动没有决定说明，Q2、SY-13，不单独拦） */
export type CheckKind = 'invalid' | 'pending' | 'unassigned' | 'drift' | 'record' | 'decision' | 'handoff' | 'structure' | 'change' | 'open' | 'explainer'
export const CHECK_KIND_ORDER: readonly CheckKind[] = ['invalid', 'pending', 'unassigned', 'drift', 'record', 'decision', 'handoff', 'structure', 'change', 'open', 'explainer']

export interface ChecklistItem {
  kind: CheckKind
  key: string
  text: string
  blocks: boolean
  waivable: boolean
  /** 带 @design:<设计>（EV-7） */
  anchor?: string
}

export interface Checklist {
  canAccept: boolean
  blockedBy: string | null
  items: ChecklistItem[]
}

// ── 类型守卫（契约测试与消费方用；只查形状，不查取值）──

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)
const isStr = (x: unknown): x is string => typeof x === 'string'
const OUTCOMES: readonly unknown[] = ['applied', 'partial', 'rejected']

export function isDocHead(x: unknown): x is DocHead {
  return isObj(x) && x.schemaVersion === SCHEMA_VERSION && isStr(x.kind) && x.kind.startsWith('arch.') && isStr(x.project) && isStr(x.generatedAt)
}

function isOpRef(x: unknown): x is WriteOpRef {
  return isObj(x) && typeof x.op === 'number' && isStr(x.kind)
}

export function isWriteResult(x: unknown): x is WriteResult {
  if (!isObj(x) || !OUTCOMES.includes(x.outcome) || !isStr(x.summary)) return false
  const w = x.write
  if (!isObj(w) || !isObj(w.ops) || !['total', 'applied', 'rejected'].every(k => typeof (w.ops as Record<string, unknown>)[k] === 'number')) return false
  if ('seq' in w && w.seq !== null && typeof w.seq !== 'number') return false
  if (!Array.isArray(x.applied) || !x.applied.every(isOpRef)) return false
  if (!Array.isArray(x.rejected) || !x.rejected.every(r => isOpRef(r) && REJECT_CODES.includes((r as WriteRejected).code) && isStr((r as WriteRejected).message)))
    return false
  const s = x.saved
  if (!isObj(s) || s.ok !== true || !Array.isArray(s.files) || !s.files.every(f => isObj(f) && isStr(f.path) && isStr(f.sha1))) return false
  if (!isObj(x.hints)) return false
  const u = x.hints.undescribed
  if (u !== undefined && u !== null && !(Array.isArray(u) && u.every(h => isObj(h) && isObj(h.from) && isObj(h.to) && isStr(h.evidence)))) return false
  if (x.decision !== undefined && !(isObj(x.decision) && isStr(x.decision.id))) return false
  return true
}

export function isDecisionRecord(x: unknown): x is DecisionRecord {
  if (!isObj(x) || !isStr(x.id) || !isStr(x.at) || !isStr(x.action)) return false
  const a = x.actor
  if (!isObj(a) || (a.kind !== 'human' && a.kind !== 'agent') || !['ui', 'cli', 'mcp'].includes(a.via as string)) return false
  const r = x.result
  if (!isObj(r) || !OUTCOMES.includes(r.outcome) || !isStr(r.summary)) return false
  if (x.targets !== undefined && !(Array.isArray(x.targets) && x.targets.every(isStr))) return false
  return true
}

export function isChecklist(x: unknown): x is Checklist {
  if (!isObj(x) || typeof x.canAccept !== 'boolean' || !(x.blockedBy === null || isStr(x.blockedBy)) || !Array.isArray(x.items)) return false
  return x.items.every(
    i =>
      isObj(i) &&
      CHECK_KIND_ORDER.includes(i.kind as CheckKind) &&
      isStr(i.key) &&
      isStr(i.text) &&
      typeof i.blocks === 'boolean' &&
      typeof i.waivable === 'boolean' &&
      (i.anchor === undefined || isStr(i.anchor)),
  )
}

export function isEvidenceDoc(x: unknown): x is EvidenceDoc {
  if (!isObj(x) || !isStr(x.anchor) || !isObj(x.context) || !isObj(x.subject) || !isStr(x.conclusion)) return false
  if (!Array.isArray(x.items) || !x.items.every(i => isObj(i) && EVIDENCE_ITEM_ORDER.includes(i.kind as EvidenceItem['kind']))) return false
  const order = (x.items as EvidenceItem[]).map(i => EVIDENCE_ITEM_ORDER.indexOf(i.kind))
  if (order.some((o, k) => k > 0 && o < order[k - 1])) return false
  return Array.isArray(x.todo) && x.todo.every(isStr) && isStr(x.command) && isStr(x.copyRef)
}
