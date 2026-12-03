/**
 * 认可前检查单（LY-18，第二十四轮 R4，ADR-0070；第二十五轮 R4，ADR-0075、ADR-0076）：「这份设计做完没有」是事实，由页面算出、不靠 AI 估。
 * 纯函数（第二十八轮 AP-7 从视图状态层下沉到模型层：页面与 `arch design status` 同一个函数），放在「改动」标签顶部。八类条目——未保存的张、校验（错误与语义提示）、待重连、未归层、基线之后已变（DL-92）、记录与草图不一致（DL-93）、
 * 「需要你做的事」还没结项的（DL-91）、没有图解的新模块（提醒，不拦）；每项带跳转目标（那一张 / 那个模块 / 那条关系 / 对话）。
 * 除「没有图解」外都拦认可；「认可」按钮只看它（DL-94：acceptGate，与检查单同一个函数）。
 * 「没有图解的新模块」的图解有无由调用方以参数传入（03 §2.3）。
 */
import {
  HANDOFF_OUTCOME_LABEL,
  blockingHandoffs,
  deletionRecord,
  keptIds,
  liveDecisions,
  recordMismatches,
  type DesignNotes,
  type HandoffOutcome,
  type NoteLineage,
  type RecordMismatch,
} from '../design/notes'
import { ROOT_MOUNT } from '../types'
import type { SketchSet } from '../intent/types'
import { locateAll } from '../intent/edit/locate'
import { sketchStrata, stratumBandOf, UNSTRATIFIED } from '../intent/edit/strata'
import { baselineDrift, type DriftItem } from './drift'
import type { Checklist as ContractChecklist, ChecklistItem as ContractItem, CheckKind as ContractKind } from '../contracts/agentInterface'
import { CHECK_KIND_ORDER } from '../contracts/agentInterface'
import type { ModelIndex, SketchEntity } from '../types'
import type { SketchValidationIssue } from '../intent/types'
import { validateSketch } from '../intent/validate'
import { changeItems, type ChangeItem } from './items'
import type { PrinciplesIndex } from '../contracts/principles'
import { basisRefProblems, checksUnrooted, designConclusions, uncoveredChanges, unrootedDecisions } from '../principles/basis'

export type CheckKind = 'unsaved' | 'invalid' | 'pending' | 'unassigned' | 'drift' | 'record' | 'decision' | 'handoff' | 'change' | 'open' | 'explainer'

/** 次序即显示次序 */
export const CHECK_KINDS: readonly CheckKind[] = ['unsaved', 'invalid', 'pending', 'unassigned', 'drift', 'record', 'decision', 'handoff', 'change', 'open', 'explainer']

export const CHECK_KIND_LABELS: Record<CheckKind, string> = {
  unsaved: '未保存的张',
  invalid: '校验',
  pending: '待重连',
  unassigned: '未归层',
  drift: '基线之后已变',
  record: '记录与草图不一致',
  decision: '决定的依据',
  handoff: '需要你做的事',
  change: '改动没有决定说明',
  open: '待定',
  explainer: '没有图解的新模块',
}

/** 只提醒、不拦认可的种类 */
/** DL-118（T6 N15，负责人裁「按推荐」）：待定（noteOpen）开着照样能认可，只提醒「还有 N 条待定」 */
/** SY-13：改动没有决定说明在检查单上不单独拦（认可端点另查：要么补决定、要么标待定） */
export const CHECK_REMINDERS: ReadonlySet<CheckKind> = new Set(['change', 'open', 'explainer'])

/** DL-118：开着的待定（没结项的 noteOpen） */
export const openQuestions = (n: DesignNotes) => n.open.filter(q => !q.closed)

export interface CheckItem {
  kind: CheckKind
  text: string
  /** 跳转：切到这一张 */
  mount?: string
  /** 跳转：选中这个模块 */
  module?: string
  /** 跳转：选中这条关系 */
  relation?: string
  /** 「需要你做的事」的键（结项用） */
  handoff?: string
  /** 「需要你做的事」：第几轮提出的 */
  round?: number
  /** DL-92：基线之后已变的那一处（三选一的动作用） */
  drift?: DriftItem
  /** DL-93：对不上的那条记录（补草图 / 作废用） */
  record?: RecordMismatch
}

export interface Checklist {
  items: CheckItem[]
  /** 各类条数 */
  counts: Record<CheckKind, number>
  /** 拦认可的条数（除提醒外） */
  blocking: number
  /** 全绿：没有拦认可的条目 */
  green: boolean
  /** DL-91：不列的旧交接条数（已写进记录 / 流程动作 / 已结项 / 认可之后的实现工作）与各几条 */
  handoffHidden: number
  handoffHiddenWhy: string
}

export interface HandoffEntry {
  key: string
  text: string
  module?: string
  sheet?: string
  file?: string
  command?: string
  /** DL-70：目标草稿 */
  goal?: string
  /** DL-91：第几轮提出的（转录里 AI 回答的序号，从 1 起） */
  round: number
  /** 那一轮落盘的时间（恢复的转录才有；本次说的为空 = 最新） */
  at?: string
}

export interface ChecklistInput {
  /** 有未保存改动的张（挂载点） */
  unsaved: readonly string[]
  /** 全设计的校验错误与语义提示（含待重连，这里按 code 分开） */
  issues: readonly { mount: string; code: string; message: string; target: { module?: string; relation?: string } }[]
  /** 未归层的模块（unassignedOf） */
  unassigned: readonly { mount: string; module: string }[]
  /** 对话里「需要你做的事」的全部条目 */
  handoffs: readonly HandoffEntry[]
  /** 设计记录（DL-90 交接结项、DL-91「已写进记录」的判断） */
  notes: DesignNotes
  /** DL-92：基线之后已变（baselineDrift，已去掉保留草图写法的） */
  drift: readonly DriftItem[]
  /** DL-93：记录与草图不一致（recordMismatches） */
  records: readonly RecordMismatch[]
  /** 新模块（相对基线新增的模块：ID、所在的那一张） */
  added: readonly { id: string; mount: string }[]
  /** 有图解的模块 ID（03 §2.3：参数传入） */
  explained: ReadonlySet<string>
  /** 名称 */
  nameOf: (id: string) => string
  /** 第二十九轮（SY-11、SY-13、CL-9）：决定的依据与改动的决定说明（rootingItems 的输入）；不给时不查 */
  rooting?: RootingInput
}

const sheetName = (m: string, nameOf: (id: string) => string) => (m === ROOT_MOUNT ? '根' : nameOf(m))

/** X31：声明了分层的非根张里没有归层的本层模块（挂载点的直接子模块） */
export function unassignedOf(sketches: SketchSet): { mount: string; module: string }[] {
  const out: { mount: string; module: string }[] = []
  for (const [mount, def] of Object.entries(sketches)) {
    if (mount === ROOT_MOUNT || !sketchStrata(def).length) continue
    for (const m of locateAll(def)) if (!m.nested && stratumBandOf(def, m.id) === UNSTRATIFIED) out.push({ mount, module: m.id })
  }
  return out
}

/** 「需要你做的事」条目的键：同一句话、同一个去处算一条（不同轮重复给出的不重复计） */
export const handoffKey = (it: { text: string; module?: string; sheet?: string; file?: string; command?: string }): string =>
  [it.text, it.module ?? it.sheet ?? it.file ?? it.command ?? ''].join('|')

/** DL-91：交接条目的去向——还要做 / 已结项（人点的）/ 已写进记录 / 流程动作 / 认可之后的实现工作 */
export type HandoffFate = 'open' | 'closed' | 'recorded' | 'process' | 'later'

export const HANDOFF_FATE_LABELS: Record<Exclude<HandoffFate, 'open'>, string> = {
  closed: '已结项',
  recorded: '已写进设计记录',
  process: '流程动作（页面按钮承担）',
  later: '认可之后的实现工作（进任务单）',
}

/** 流程动作（DL-65：保存、校验 / sketch_check、出轮次交评审由页面按钮承担） */
const PROCESS = /保存(整个)?设计|先保存|sketch[_ -]?check|出\s*r\d+|交(给)?评审|重新加载/i
/** 写进记录的那几类（DL-71：决定、血缘、待定；旧轮次写进 design.yaml 的 questions） */
const RECORDISH = /血缘|决定|裁决|questions|待定|搬移|合并|拆分|就是原来的/
const DESIGN_FILE = /(^|\/)designs\/[^/]+\/design\.ya?ml$/

/**
 * DL-91：一条交接的去向。结项（notes.yaml 的 handoffs）优先；目标草稿（goal）照常列（采纳后结项）；
 * 流程动作——带命令或说的是保存 / 校验 / 出轮次——不列；改仓库里的文档或代码（file 不在设计目录）是认可之后的实现工作，不列；
 * 记录类（交到设计的 design.yaml、说的是决定 / 血缘 / 待定）在它之后的轮次已有记录写进 notes.yaml 时算已处理。
 */
export function handoffFate(h: HandoffEntry, notes: DesignNotes): { fate: HandoffFate; outcome?: HandoffOutcome } {
  const closed = notes.handoffs.find(x => x.key === h.key && x.outcome)
  if (closed) return { fate: 'closed', outcome: closed.outcome }
  if (h.goal) return { fate: 'open' }
  if (h.command || PROCESS.test(h.text)) return { fate: 'process' }
  if (h.file && !h.file.includes('designs/')) return { fate: 'later' }
  const recordish = (h.file !== undefined && DESIGN_FILE.test(h.file)) || RECORDISH.test(h.text)
  if (recordish && h.at) {
    const later = [...notes.decisions, ...notes.lineage, ...notes.open].some(x => !('void' in x && x.void) && x.at > h.at!)
    if (later) return { fate: 'recorded' }
  }
  return { fate: 'open' }
}

/** DL-91：同一条（同句同去处）只留最近一轮的那一次，带上去向 */
export function triageHandoffs(list: readonly HandoffEntry[], notes: DesignNotes): (HandoffEntry & { fate: HandoffFate; outcome?: HandoffOutcome })[] {
  const latest = new Map<string, HandoffEntry>()
  for (const h of list) latest.set(h.key, h)
  return [...latest.values()].map(h => ({ ...h, ...handoffFate(h, notes) }))
}

/** 交接结项的一句话（检查单与对话卡同口径） */
export const handoffOutcomeText = (o: HandoffOutcome) => HANDOFF_OUTCOME_LABEL[o]

export function checklist(i: ChecklistInput): Checklist {
  const name = i.nameOf
  const triaged = triageHandoffs(i.handoffs, i.notes)
  const items: CheckItem[] = [
    ...i.unsaved.map(m => ({ kind: 'unsaved' as const, text: `「${sheetName(m, name)}」那张有未保存的改动`, mount: m })),
    ...i.issues
      .filter(x => x.code !== 'sketch.pending')
      .map(x => ({
        kind: 'invalid' as const,
        text: x.message,
        mount: x.mount,
        ...(x.target.module ? { module: x.target.module } : {}),
        ...(x.target.relation ? { relation: x.target.relation } : {}),
      })),
    ...i.issues
      .filter(x => x.code === 'sketch.pending')
      .map(x => ({
        kind: 'pending' as const,
        text: `关系「${x.target.relation ?? '?'}」待重连（「${sheetName(x.mount, name)}」那张）`,
        mount: x.mount,
        ...(x.target.relation ? { relation: x.target.relation } : {}),
      })),
    ...i.unassigned.map(x => ({
      kind: 'unassigned' as const,
      text: `${name(x.module)} 没有归层（「${sheetName(x.mount, name)}」那张）`,
      mount: x.mount,
      module: x.module,
    })),
    ...i.drift.map(d => ({
      kind: 'drift' as const,
      text: d.message,
      mount: d.mount,
      ...(d.entity === 'module' ? { module: d.id } : d.entity === 'relation' ? { relation: d.id } : {}),
      drift: d,
    })),
    ...i.records.map(r => ({ kind: 'record' as const, text: r.message, record: r })),
    ...triaged
      .filter(h => h.fate === 'open')
      .map(h => ({
        kind: 'handoff' as const,
        text: h.text,
        handoff: h.key,
        round: h.round,
        ...(h.sheet ? { mount: h.sheet } : {}),
        ...(h.module ? { module: h.module } : {}),
      })),
    ...(i.rooting ? rootingItems(i.rooting) : []).map(x => ({ kind: x.kind as 'decision' | 'change', text: x.text })),
    ...openQuestions(i.notes).map(q => ({ kind: 'open' as const, text: q.question })),
    ...i.added.filter(a => !i.explained.has(a.id)).map(a => ({ kind: 'explainer' as const, text: `${name(a.id)} 还没有图解`, mount: a.mount, module: a.id })),
  ]
  const counts = Object.fromEntries(CHECK_KINDS.map(k => [k, items.filter(x => x.kind === k).length])) as Record<CheckKind, number>
  const blocking = items.filter(x => !CHECK_REMINDERS.has(x.kind)).length
  const hidden = triaged.filter(h => h.fate !== 'open')
  const why = (Object.keys(HANDOFF_FATE_LABELS) as Exclude<HandoffFate, 'open'>[])
    .map(f => [f, hidden.filter(h => h.fate === f).length] as const)
    .filter(([, n]) => n)
    .map(([f, n]) => `${HANDOFF_FATE_LABELS[f]} ${n}`)
    .join('；')
  return { items, counts, blocking, green: blocking === 0, handoffHidden: hidden.length, handoffHiddenWhy: why }
}

/**
 * DL-94：「认可」此刻能不能做——只看检查单（与检查单同一个函数，ADR-0075）：全绿为 null；否则一句「认可前还差 N 项：第一项」。
 * 设计状态（已认可等）的拒绝仍由迁移表给（designTransition），在调用方先判。
 */
export function acceptGate(c: Checklist | null): string | null {
  if (!c) return '只有设计的草图能认可'
  if (c.green) return null
  const first = c.items.find(x => !CHECK_REMINDERS.has(x.kind))!
  return `认可前还差 ${c.blocking} 项：${CHECK_KIND_LABELS[first.kind]} · ${first.text}`
}

/** 对话转录里全部「需要你做的事」的条目（AI 的回答里的 handoff 块），带轮次（DL-91） */
export function handoffEntries(
  transcript: readonly {
    role: string
    at?: string
    blocks?: readonly { kind: string; items?: readonly { text: string; module?: string; sheet?: string; file?: string; command?: string; goal?: string }[] }[]
  }[],
): HandoffEntry[] {
  let round = 0
  return transcript.flatMap(e => {
    if (e.role !== 'agent') return []
    round++
    return (e.blocks ?? []).flatMap(b =>
      b.kind === 'handoff'
        ? (b.items ?? []).map(it => ({
            key: handoffKey(it),
            text: it.text,
            round,
            ...(e.at ? { at: e.at } : {}),
            ...(it.module ? { module: it.module } : {}),
            ...(it.sheet ? { sheet: it.sheet } : {}),
            ...(it.file ? { file: it.file } : {}),
            ...(it.command ? { command: it.command } : {}),
            ...(it.goal ? { goal: it.goal } : {}),
          }))
        : [],
    )
  })
}

// ── 第二十八轮 AP-7、DL-109：契约形状的检查单（页面「改动」页与 `arch design status` / `design link` 同一个函数） ──


export const CONTRACT_KIND_LABELS: Record<ContractKind, string> = {
  invalid: '校验',
  pending: '待重连',
  unassigned: '未归层',
  drift: '基线之后已变',
  record: '记录与草图不一致',
  handoff: '需要你做的事',
  decision: '决定的依据',
  structure: '结构漏边',
  change: '改动没有决定说明',
  open: '待定',
  explainer: '没有图解的新模块',
}

/** DL-109：写理由放行（design.yaml 的 waivers） */
export interface DesignWaiver {
  kind: 'inbound'
  module: string
  reason?: string
}

export interface ChecklistOfInput {
  design: string
  sketches: SketchSet
  /** 设计的基线（base.commit 那一版；没有时为当前版本） */
  baseline: ModelIndex
  /** 当前版本（校验与基线之后已变） */
  current: ModelIndex
  /** 持久草图（校验的上下文） */
  persistent: readonly SketchEntity[]
  notes: DesignNotes
  /** 有图解的模块 ID（设计里的图解目标） */
  explained: ReadonlySet<string>
  waivers?: readonly DesignWaiver[]
  /** 编号表的键（O5 删除记录） */
  tableKeys?: readonly string[]
  /** 设计没有基线提交时不算「基线之后已变」 */
  hasBase?: boolean
  /** CL-11：design.yaml 的 createdAt（新设计才查无根与改动的决定说明） */
  createdAt?: string
}

const allModules = (sketches: SketchSet) => new Map(Object.values(sketches).flatMap(d => locateAll(d).map(m => [m.id, m.node] as const)))
const allRelations = (sketches: SketchSet) => Object.values(sketches).flatMap(d => d.relations ?? [])
const within = (x: string, m: string) => x === m || x.startsWith(`${m}.`)

/**
 * DL-109：结构漏边——① 设计新增的模块在全设计里没有任何入边（核心模块可写理由放行，放行了的不列）；
 * ② 被删或被合并的基线模块的入边，既没有改挂到它的去向（血缘、合并），也没有随来源一起删掉，也没有被显式删除。每项带锚点（EV-7）
 * DL-113（第二十九轮 E2）：只有显式删除才算删除——关系 ID 在没作废的决定的 `keeps` 里（`kept`，人表过态「保留草图写法」，
 * 即「这条关系就是不要了」）；模块被删时连带消失的入边（级联删除）一律要求改挂
 */
export function structureLeaks(
  design: string,
  sketches: SketchSet,
  baseline: ModelIndex,
  lineage: readonly NoteLineage[],
  items: readonly ChangeItem[] = changeItems(sketches, baseline, design),
  waivers: readonly DesignWaiver[] = [],
  kept: ReadonlySet<string> = new Set(),
): ContractItem[] {
  const mods = allModules(sketches)
  const rels = allRelations(sketches)
  const nameOf = (id: string) => mods.get(id)?.name ?? baseline.modules.get(id)?.name ?? id
  const out: ContractItem[] = []
  const waived = new Set(waivers.filter(w => w.kind === 'inbound').map(w => w.module))
  // ①
  const added = items.filter(x => x.kind === 'added' && x.entity === 'module').flatMap(x => x.modules)
  for (const id of [...new Set(added)]) {
    if (!mods.has(id) || rels.some(r => within(r.to, id) && !within(r.from, id))) continue
    const core = mods.get(id)?.role === 'core'
    if (core && waived.has(id)) continue
    out.push({ kind: 'structure', key: `inbound:${id}`, text: `${nameOf(id)}没有调用方`, blocks: true, waivable: core, anchor: `m:${id}@design:${design}` })
  }
  // ②
  const removed = new Set(items.filter(x => x.entity === 'module').flatMap(x => x.removed).filter(id => !mods.has(id)))
  if (!removed.size) return out
  const next = new Map<string, string[]>()
  for (const l of lineage) if (!l.void) for (const f of l.from) next.set(f, [...(next.get(f) ?? []), ...l.to])
  for (const x of items) if (x.entity === 'module' && x.removed.length && mods.has(x.id)) for (const f of x.removed) next.set(f, [...(next.get(f) ?? []), x.id])
  const gone = (id: string) => [...removed].some(m => within(id, m))
  const designIds = new Set(rels.map(r => r.id))
  for (const r of baseline.relations.values()) {
    const target = [...removed].find(m => within(r.to, m))
    if (!target || gone(r.from) || designIds.has(r.id) || kept.has(r.id)) continue
    const dest = next.get(target) ?? []
    const rehung = dest.some(d => rels.some(x => (within(x.from, r.from) || within(r.from, x.from)) && within(x.to, d)))
    if (rehung) continue
    out.push({
      kind: 'structure',
      key: `rehang:${r.id}`,
      text: `${nameOf(r.from)} → ${nameOf(r.to)}（${r.id}）没有改挂到新去处；不要这条关系就记一条带 keeps 的决定`,
      blocks: true,
      waivable: false,
      anchor: `r:${r.id}@design:${design}`,
    })
  }
  return out
}

/** AP-7：契约形状的认可前检查单（agent-interface §8.1）；「未保存的张」随编辑会话撤掉 */
export function checklistOf(i: ChecklistOfInput): ContractChecklist {
  const D = i.design
  const at = (x: { module?: string; relation?: string }) => (x.relation ? `r:${x.relation}@design:${D}` : x.module ? `m:${x.module}@design:${D}` : undefined)
  const items: ContractItem[] = []
  const nameOf = (id: string) => allModules(i.sketches).get(id)?.name ?? i.current.modules.get(id)?.name ?? i.baseline.modules.get(id)?.name ?? id
  const issues: (SketchValidationIssue & { mount: string })[] = []
  for (const [mount, def] of Object.entries(i.sketches)) {
    const v = validateSketch(def, { persistent: i.persistent, index: i.current, file: `designs/${D}/sketches/${mount}.yaml`, design: i.sketches })
    issues.push(...[...v.errors, ...v.warnings].map(x => ({ ...x, mount })))
  }
  for (const x of issues) {
    const pending = x.code === 'sketch.pending'
    const anchor = at(x.target)
    items.push({
      kind: pending ? 'pending' : 'invalid',
      key: pending ? `pending:${x.target.relation ?? x.mount}` : `invalid:${x.mount}:${x.code}:${x.target.relation ?? x.target.module ?? x.target.interface ?? ''}`,
      text: pending ? `关系「${x.target.relation ?? '?'}」待重连` : x.message,
      blocks: true,
      waivable: false,
      ...(anchor ? { anchor } : {}),
    })
  }
  for (const u of unassignedOf(i.sketches))
    items.push({ kind: 'unassigned', key: `unassigned:${u.module}`, text: `${nameOf(u.module)} 没有归层`, blocks: true, waivable: false, anchor: `m:${u.module}@design:${D}` })
  if (i.hasBase !== false)
    for (const d of baselineDrift({ sketches: i.sketches, baseline: i.baseline, current: i.current, kept: keptIds(i.notes) })) {
      const anchor = at(d.entity === 'module' ? { module: d.id } : d.entity === 'relation' ? { relation: d.id } : {})
      items.push({ kind: 'drift', key: `drift:${d.key}`, text: d.message, blocks: true, waivable: false, ...(anchor ? { anchor } : {}) })
    }
  const ids = [...allModules(i.sketches).keys(), ...allRelations(i.sketches).map(r => r.id), ...i.current.modules.keys()]
  const removed = deletionRecord({ baseline: [...i.baseline.modules.keys(), ...i.baseline.relations.keys()], tableKeys: i.tableKeys ?? [], lineage: i.notes.lineage })
  for (const r of recordMismatches(i.notes, ids, removed)) items.push({ kind: 'record', key: `record:${r.id}`, text: r.message, blocks: true, waivable: false })
  for (const h of blockingHandoffs(i.notes))
    items.push({ kind: 'handoff', key: h.id, text: h.text, blocks: true, waivable: false, ...(h.module ? { anchor: `m:${h.module}@design:${D}` } : {}) })
  const changeList = changeItems(i.sketches, i.baseline, D)
  items.push(...structureLeaks(D, i.sketches, i.baseline, i.notes.lineage, changeList, i.waivers ?? [], keptIds(i.notes)))
  // 第二十九轮 SY-11、CL-9、SY-13：决定的依据、改动的决定说明（只在启用了原则目录的项目里查）
  items.push(...rootingItems({ design: D, notes: i.notes, principles: i.current.principles, createdAt: i.createdAt, changeKeys: changeList.map(x => x.key) }))
  // DL-118：待定开着不拦认可，逐条提醒（还有 N 条待定）
  for (const q of openQuestions(i.notes)) items.push({ kind: 'open', key: `open:${q.id}`, text: q.question, blocks: false, waivable: false })
  const fresh = changeList.filter(x => x.kind === 'added' && x.entity === 'module').flatMap(x => x.modules)
  for (const id of [...new Set(fresh)].filter(id => !i.explained.has(id)))
    items.push({ kind: 'explainer', key: `explainer:${id}`, text: `新模块「${nameOf(id)}」还没有图解`, blocks: false, waivable: false, anchor: `m:${id}@design:${D}` })
  items.sort((a, b) => CHECK_KIND_ORDER.indexOf(a.kind) - CHECK_KIND_ORDER.indexOf(b.kind))
  return { canAccept: !items.some(x => x.blocks), blockedBy: contractGate(items), items }
}

export interface RootingInput {
  design: string
  notes: DesignNotes
  /** 当前版本的原则索引；没有（项目没启用原则目录）时一项都不出 */
  principles?: PrinciplesIndex
  /** CL-11：design.yaml 的 createdAt */
  createdAt?: string
  /** 改动清单的项键（changeItems 的 key） */
  changeKeys: readonly string[]
}

/**
 * 第二十九轮（agent-interface 15 §3.3）：决定的依据与改动的决定说明。
 * - `decision.unrooted:<d>`（拦，SY-11）：新设计（CL-11）里未作废的决定无根；
 * - `conclusion.ref-old:<d>` / `conclusion.ref-superseded:<d>`（拦，CL-9）：决定的 basis 引了旧版本或已取代的结论；
 * - `change.no-decision:<项键>`（不单独拦，SY-13）：新设计里没被任何决定的 changes 覆盖的改动项。
 */
export function rootingItems(i: RootingInput): ContractItem[] {
  if (!i.principles) return []
  const out: ContractItem[] = []
  const anchor = `ds:${i.design}`
  const fresh = checksUnrooted(i.createdAt)
  const live = liveDecisions(i.notes)
  if (fresh)
    for (const d of unrootedDecisions(i.notes))
      out.push({ kind: 'decision', key: `decision.unrooted:${d.id}`, text: `决定 ${d.id}（${d.choice}）没有依据：补基于，或升为一条新结论并连上原则 / 目标`, blocks: true, waivable: false, anchor })
  const own = designConclusions(i.design, i.notes)
  for (const d of live) {
    const seen = new Set<string>()
    for (const pr of basisRefProblems(i.principles, d, own, i.design, i.notes)) {
      // 失效引用写入时已拦（AP-77），手改留下的也拦认可（R-03：主题没登记的不放行）；算不出的写法另一键（R-02）
      const key = pr.kind === 'shape' ? `decision.shape:${d.id}` : `conclusion.ref-${pr.kind}:${d.id}`
      if (seen.has(key)) continue
      seen.add(key)
      out.push({ kind: 'decision', key, text: pr.text, blocks: true, waivable: false, anchor })
    }
  }
  if (fresh)
    for (const k of uncoveredChanges(i.notes, i.changeKeys))
      out.push({ kind: 'change', key: `change.no-decision:${k}`, text: `改动 ${k} 没有对应的决定说明（补决定，或认可时标待定）`, blocks: false, waivable: false, anchor })
  return out
}

/** 「认可」能不能做：第一类拦的条目「结构漏边 2 项」；全绿为 null */
export function contractGate(items: readonly ContractItem[]): string | null {
  const first = items.find(x => x.blocks)
  if (!first) return null
  return `${CONTRACT_KIND_LABELS[first.kind]} ${items.filter(x => x.blocks && x.kind === first.kind).length} 项`
}

/** 决定是否仍有效（任务单与上下文包同口径），给 design status 的计数 */
export const liveDecisionCount = (n: DesignNotes) => liveDecisions(n).length
