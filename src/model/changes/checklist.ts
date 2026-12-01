/**
 * 认可前检查单（LY-18，第二十四轮 R4，ADR-0070；第二十五轮 R4，ADR-0075、ADR-0076）：「这份设计做完没有」是事实，由页面算出、不靠 AI 估。
 * 纯函数（第二十八轮 AP-7 从视图状态层下沉到模型层：页面与 `arch design status` 同一个函数），放在「改动」标签顶部。八类条目——未保存的张、校验（错误与语义提示）、待重连、未归层、基线之后已变（DL-92）、记录与草图不一致（DL-93）、
 * 「需要你做的事」还没结项的（DL-91）、没有图解的新模块（提醒，不拦）；每项带跳转目标（那一张 / 那个模块 / 那条关系 / 对话）。
 * 除「没有图解」外都拦认可；「认可」按钮只看它（DL-94：acceptGate，与检查单同一个函数）。
 * 「没有图解的新模块」的图解有无由调用方以参数传入（03 §2.3）。
 */
import { HANDOFF_OUTCOME_LABEL, type DesignNotes, type HandoffOutcome, type RecordMismatch } from '../design/notes'
import { ROOT_MOUNT } from '../types'
import type { SketchSet } from '../intent/types'
import { locateAll } from '../intent/edit/locate'
import { sketchStrata, stratumBandOf, UNSTRATIFIED } from '../intent/edit/strata'
import type { DriftItem } from './drift'

export type CheckKind = 'unsaved' | 'invalid' | 'pending' | 'unassigned' | 'drift' | 'record' | 'handoff' | 'explainer'

/** 次序即显示次序 */
export const CHECK_KINDS: readonly CheckKind[] = ['unsaved', 'invalid', 'pending', 'unassigned', 'drift', 'record', 'handoff', 'explainer']

export const CHECK_KIND_LABELS: Record<CheckKind, string> = {
  unsaved: '未保存的张',
  invalid: '校验',
  pending: '待重连',
  unassigned: '未归层',
  drift: '基线之后已变',
  record: '记录与草图不一致',
  handoff: '需要你做的事',
  explainer: '没有图解的新模块',
}

/** 只提醒、不拦认可的种类 */
export const CHECK_REMINDERS: ReadonlySet<CheckKind> = new Set(['explainer'])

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
  const closed = notes.handoffs.find(x => x.key === h.key)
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
