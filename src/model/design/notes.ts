/**
 * 设计记录（DL-66–DL-70，ADR-0068）：`designs/<设计>/notes.yaml`，AI 拥有、不登记指纹；人在设计面板上能看、能改、能删。
 * 三类条目：决定（问题、选项、选择、理由）、血缘（新 ID ← 旧 ID，搬移 / 合并 / 拆分）、待定（问题、选项、推荐，结项后带 closed）。
 * 格式见 04 §5「设计记录」。本文件只有类型、读写与纯的增删改；写盘在接入层（vite/designNotes.ts），读给 AI 在上下文包。
 * 换一个前端（命令行、导出脚本）这份记录照样要读，所以在模型层。
 */
import { parse, stringify } from 'yaml'
import { normalizeConclusionId, parseConclusionRef, type DecisionBasis } from '../contracts/principles'

export const DESIGN_NOTES_FILE = 'notes.yaml'

/** 最后写这一条的是谁 */
export type NoteAuthor = 'ai' | 'human'

/** DL-90：作废——条目留着（留痕），不再参与检查单与上下文包的判断 */
export interface NoteVoid {
  at: string
  reason?: string
}

export interface NoteDecision {
  id: string
  question: string
  options?: string[]
  choice: string
  why?: string
  /** DL-90、DL-92：保留草图写法的实体 ID（基线之后已变的那几处，任务单照草图做） */
  keeps?: string[]
  /**
   * DL-108（O1，第二十八轮 1a）：这条决定取代的旧决定（d<N>），机器可读——
   * 被取代的决定在任务单与上下文包里只留一行「已被 dM 取代」。可选；旧设计不迁移也能打开（没有时只按 void 过滤）
   */
  supersedes?: string[]
  /** M37、CL-9、SY-11（第二十九轮）：基于 / 修订 / 取代 / 立的结论；没有 = 无根（只在新设计里拦，CL-11） */
  basis?: DecisionBasis
  /** Q2、SY-13：本决定覆盖的改动项键（changes.json 的键） */
  changes?: string[]
  at: string
  by: NoteAuthor
  void?: NoteVoid
}

export const LINEAGE_KINDS = ['move', 'merge', 'split'] as const
export type LineageKind = (typeof LINEAGE_KINDS)[number]
export const LINEAGE_KIND_LABEL: Record<LineageKind, string> = { move: '搬移', merge: '合并', split: '拆分' }

export interface NoteLineage {
  id: string
  /** 旧 ID（合并时多个） */
  from: string[]
  /** 新 ID（拆分时多个） */
  to: string[]
  kind: LineageKind
  note?: string
  at: string
  by: NoteAuthor
  void?: NoteVoid
}

export interface NoteOpen {
  id: string
  question: string
  options?: string[]
  recommend?: string
  at: string
  by: NoteAuthor
  /** 结项后才有；decision 指向定下它的决定（可省） */
  closed?: { at: string; decision?: string }
}

/** DL-90：交接条目的结项（「已做」「不用做了」）——人在检查单上点的，跨会话记得（ADR-0066 Q7 改判，ADR-0075） */
export const HANDOFF_OUTCOMES = ['done', 'dropped'] as const
export type HandoffOutcome = (typeof HANDOFF_OUTCOMES)[number]
export const HANDOFF_OUTCOME_LABEL: Record<HandoffOutcome, string> = { done: '已做', dropped: '不用做了' }

export interface NoteHandoff {
  id: string
  /** 交接条目的键（同句同去处，handoffKey） */
  key: string
  /** 条目原话（留痕；键对不上时人能看懂是哪一条） */
  text: string
  /** 第几轮提出的 */
  round?: number
  /** DL-110：没有 = 开着（拦认可，after: merge 的除外）；done 已办完 / dropped 放弃这件事 */
  outcome?: HandoffOutcome
  /** DL-110：去处（智能体 design handoff --add 写） */
  module?: string
  file?: string
  command?: string
  /** DL-110、TS-4：草图管不到、合入后才改的（延后项）：不拦认可，进任务单 deferred[] */
  after?: 'merge'
  at: string
  by: NoteAuthor
}

/** TS-3：任务阶段的调整（design note 的 setStage）：项键 → 阶段号 */
export interface NoteStage {
  /** 任务项的键（TaskRow.key） */
  task: string
  stage: number
  why?: string
  at: string
  by: NoteAuthor
}

/** 下一个号（DL-67：删除后不复用）；缺省按现有最大号 + 1 */
export interface NoteSeq {
  d: number
  l: number
  q: number
  h: number
}

export interface DesignNotes {
  decisions: NoteDecision[]
  lineage: NoteLineage[]
  open: NoteOpen[]
  /** DL-90、DL-110：交接条目（开着的与结项的） */
  handoffs: NoteHandoff[]
  /** TS-3：任务阶段的调整（旧调用方构造的记录可以没有） */
  stages?: NoteStage[]
  seq: NoteSeq
}

export type NoteSection = 'decisions' | 'lineage' | 'open' | 'handoffs'
const PREFIX: Record<NoteSection, keyof NoteSeq> = { decisions: 'd', lineage: 'l', open: 'q', handoffs: 'h' }
const SECTION_OF: Record<keyof NoteSeq, NoteSection> = { d: 'decisions', l: 'lineage', q: 'open', h: 'handoffs' }
const SEQ_KEYS = ['d', 'l', 'q', 'h'] as const

export const emptyNotes = (): DesignNotes => ({ decisions: [], lineage: [], open: [], handoffs: [], stages: [], seq: { d: 1, l: 1, q: 1, h: 1 } })

export const isEmptyNotes = (n: DesignNotes): boolean => !n.decisions.length && !n.lineage.length && !n.open.length && !n.handoffs.length && !n.stages?.length

/** 条目 ID 属于哪一类：d<N> 决定、l<N> 血缘、q<N> 待定、h<N> 交接结项 */
export function sectionOf(id: string): NoteSection | null {
  const m = /^([dlqh])(\d+)$/.exec(id)
  return m ? SECTION_OF[m[1] as keyof NoteSeq] : null
}

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)
const str = (x: unknown): string | undefined => (typeof x === 'string' && x.trim() ? x.trim() : typeof x === 'number' ? String(x) : undefined)
const strList = (x: unknown): string[] | undefined => {
  const list = (Array.isArray(x) ? x : x === undefined ? [] : [x]).map(str).filter((s): s is string => !!s)
  return list.length ? list : undefined
}
const author = (x: unknown): NoteAuthor => (x === 'human' ? 'human' : 'ai')
const voidOf = (x: unknown): NoteVoid | undefined => {
  if (!isObj(x)) return undefined
  const reason = str(x.reason)
  return { at: str(x.at) ?? '', ...(reason ? { reason } : {}) }
}
const numOf = (id: string) => Number(id.slice(1))

/**
 * M37（04 §5）：读 / 收一条决定的 basis。结论 ID 规整成连字符写法；全空的 basis 读成没有（= 无根）。
 * 只查形状；引用存不存在、是否已取代由写入层对着原则目录查（AP-77，basisRefProblems）。
 */
export function basisOf(x: unknown): { ok: true; basis: DecisionBasis | null } | { ok: false; reason: string } {
  if (!isObj(x)) return { ok: false, reason: '要是对象（basedOn / revises / supersedesConclusions / conclusion）' }
  const ids = (k: string) => {
    if (x[k] === undefined) return undefined
    const l = strList(x[k])
    return l ? l.map(normalizeConclusionId) : null
  }
  const basedOn = ids('basedOn')
  if (basedOn === null) return { ok: false, reason: 'basedOn 要是原则 / 结论 ID 的数组' }
  const sup = ids('supersedesConclusions')
  if (sup === null) return { ok: false, reason: 'supersedesConclusions 要是结论 ID 的数组' }
  if (x.revises !== undefined && !str(x.revises)) return { ok: false, reason: 'revises 要是一条结论 ID' }
  const revises = str(x.revises) ? normalizeConclusionId(str(x.revises)!) : undefined
  let conclusion: DecisionBasis['conclusion']
  if (x.conclusion !== undefined) {
    const c = x.conclusion
    if (!isObj(c) || !str(c.name) || !str(c.text) || !str(c.theme)) return { ok: false, reason: 'conclusion 要有 name、text、theme' }
    const forGoals = c.for === undefined ? undefined : strList(c.for)
    if (forGoals === undefined && c.for !== undefined) return { ok: false, reason: 'conclusion.for 要是目标 ID 的数组' }
    const cid = str(c.id)
    conclusion = { ...(cid ? { id: normalizeConclusionId(cid) } : {}), name: str(c.name)!, text: str(c.text)!, theme: str(c.theme)!, ...(forGoals?.length ? { for: forGoals } : {}) }
  }
  const basis: DecisionBasis = {
    ...(basedOn?.length ? { basedOn } : {}),
    ...(revises ? { revises } : {}),
    ...(sup?.length ? { supersedesConclusions: sup } : {}),
    ...(conclusion ? { conclusion } : {}),
  }
  return { ok: true, basis: Object.keys(basis).length ? basis : null }
}

/** SY-11：有根 = 基于、修订、取代任一，或立的新结论连上了目标（`conclusion.for`） */
export const isRooted = (d: Pick<NoteDecision, 'basis'>): boolean => {
  const b = d.basis
  return !!b && (!!b.basedOn?.length || !!b.revises || !!b.supersedesConclusions?.length || !!b.conclusion?.for?.length)
}

/** 本决定立的结论 ID：写了用写的；修订时 = revises；新立时 `<设计>-<d 号>`（04 §5） */
export const decisionConclusionId = (design: string, d: Pick<NoteDecision, 'id' | 'basis'>): string | null => {
  const b = d.basis
  if (!b?.conclusion) return null
  const raw = b.conclusion.id ?? b.revises
  return raw ? parseConclusionRef(raw).id : `${design}-${d.id}`
}

export interface ParsedNotes {
  notes: DesignNotes
  /** 丢掉的条目与原因（坏条目只丢自己，DL-66） */
  issues: string[]
}

/** DL-66：读设计记录——宽进：坏条目只丢自己并记原因，重复 ID 留第一条；文件不是 YAML 时整份为空并报一条 */
export function parseNotes(text: string): ParsedNotes {
  const issues: string[] = []
  const notes = emptyNotes()
  if (!text.trim()) return { notes, issues }
  let raw: unknown
  try {
    raw = parse(text)
  } catch (e) {
    return { notes, issues: [`notes.yaml 不是合法的 YAML：${(e as Error).message.split('\n')[0]}`] }
  }
  const root = isObj(raw) && isObj(raw.notes) ? raw.notes : null
  if (!root) {
    if (raw != null) issues.push('notes.yaml 缺顶层键 notes')
    return { notes, issues }
  }
  const seen = new Set<string>()
  const take = (section: NoteSection, i: number, it: unknown): Record<string, unknown> | null => {
    const where = `${section}[${i}]`
    if (!isObj(it)) return issues.push(`${where} 不是对象`), null
    const id = str(it.id)
    if (!id || sectionOf(id) !== section) return issues.push(`${where} 的 id 要是 ${PREFIX[section]}<N>`), null
    if (seen.has(id)) return issues.push(`${where} 的 id ${id} 重复`), null
    seen.add(id)
    return it
  }
  const list = (k: NoteSection) => (Array.isArray(root[k]) ? (root[k] as unknown[]) : [])
  list('decisions').forEach((it, i) => {
    const o = take('decisions', i, it)
    if (!o) return
    const question = str(o.question)
    const choice = str(o.choice)
    if (!question || !choice) return void issues.push(`决定 ${String(o.id)} 要有 question 与 choice`)
    const options = strList(o.options)
    const why = str(o.why)
    const keeps = strList(o.keeps)
    const supersedes = strList(o.supersedes)?.filter(x => sectionOf(x) === 'decisions')
    const v = voidOf(o.void)
    // M37：宽进——basis 坏了只丢 basis（决定本身照读，检查单按无根判）
    const b = o.basis === undefined ? null : basisOf(o.basis)
    if (b && !b.ok) issues.push(`决定 ${String(o.id)} 的 basis：${b.reason}（已忽略）`)
    const changes = strList(o.changes)
    notes.decisions.push({
      id: str(o.id)!,
      question,
      ...(options ? { options } : {}),
      choice,
      ...(why ? { why } : {}),
      ...(keeps ? { keeps } : {}),
      ...(supersedes?.length ? { supersedes } : {}),
      ...(b?.ok && b.basis ? { basis: b.basis } : {}),
      ...(changes?.length ? { changes } : {}),
      at: str(o.at) ?? '',
      by: author(o.by),
      ...(v ? { void: v } : {}),
    })
  })
  list('lineage').forEach((it, i) => {
    const o = take('lineage', i, it)
    if (!o) return
    const from = strList(o.from)
    const to = strList(o.to)
    const kind = (LINEAGE_KINDS as readonly unknown[]).includes(o.kind) ? (o.kind as LineageKind) : null
    if (!from || !to || !kind) return void issues.push(`血缘 ${String(o.id)} 要有 from、to 与 kind（move / merge / split）`)
    const note = str(o.note)
    const v = voidOf(o.void)
    notes.lineage.push({ id: str(o.id)!, from, to, kind, ...(note ? { note } : {}), at: str(o.at) ?? '', by: author(o.by), ...(v ? { void: v } : {}) })
  })
  list('open').forEach((it, i) => {
    const o = take('open', i, it)
    if (!o) return
    const question = str(o.question)
    if (!question) return void issues.push(`待定 ${String(o.id)} 要有 question`)
    const options = strList(o.options)
    const recommend = str(o.recommend)
    const c = isObj(o.closed) ? o.closed : null
    const decision = c ? str(c.decision) : undefined
    notes.open.push({
      id: str(o.id)!,
      question,
      ...(options ? { options } : {}),
      ...(recommend ? { recommend } : {}),
      at: str(o.at) ?? '',
      by: author(o.by),
      ...(c ? { closed: { at: str(c.at) ?? '', ...(decision ? { decision } : {}) } } : {}),
    })
  })
  list('handoffs').forEach((it, i) => {
    const o = take('handoffs', i, it)
    if (!o) return
    const key = str(o.key)
    const text = str(o.text)
    const outcome = (HANDOFF_OUTCOMES as readonly unknown[]).includes(o.outcome) ? (o.outcome as HandoffOutcome) : undefined
    if (!key || !text) return void issues.push(`交接条目 ${String(o.id)} 要有 key 与 text`)
    if (o.outcome !== undefined && !outcome) return void issues.push(`交接条目 ${String(o.id)} 的 outcome 只能是 done / dropped`)
    const round = Number.isInteger(o.round) && (o.round as number) > 0 ? (o.round as number) : undefined
    const where = { module: str(o.module), file: str(o.file), command: str(o.command) }
    notes.handoffs.push({
      id: str(o.id)!,
      key,
      text,
      ...(round ? { round } : {}),
      ...(outcome ? { outcome } : {}),
      ...(where.module ? { module: where.module } : {}),
      ...(where.file ? { file: where.file } : {}),
      ...(where.command ? { command: where.command } : {}),
      ...(o.after === 'merge' ? { after: 'merge' as const } : {}),
      at: str(o.at) ?? '',
      by: author(o.by),
    })
  })
  // TS-3：阶段调整——坏条目只丢自己；同一项多条取最后一条
  ;(Array.isArray(root.stages) ? (root.stages as unknown[]) : []).forEach((it, i) => {
    const o = isObj(it) ? it : null
    const task = o ? str(o.task) : undefined
    const stage = o && Number.isInteger(o.stage) && (o.stage as number) > 0 ? (o.stage as number) : null
    if (!o || !task || !stage) return void issues.push(`stages[${i}] 要有 task 与正整数 stage`)
    const why = str(o.why)
    notes.stages = [...(notes.stages ?? []).filter(x => x.task !== task), { task, stage, ...(why ? { why } : {}), at: str(o.at) ?? '', by: author(o.by) }]
  })
  // DL-67：下一个号——文件里记的与现有最大号 + 1 取大者
  const seqRaw = isObj(root.seq) ? root.seq : {}
  for (const k of SEQ_KEYS) {
    const maxUsed = Math.max(0, ...notes[SECTION_OF[k]].map(e => numOf(e.id)))
    const declared = Number.isInteger(seqRaw[k]) ? (seqRaw[k] as number) : 0
    notes.seq[k] = Math.max(maxUsed + 1, declared, 1)
  }
  return { notes, issues }
}

/** 写回 YAML：顶层键 notes，空的类省掉；seq 只在比现有最大号 + 1 更大（删过末号）时写 */
export function serializeNotes(n: DesignNotes): string {
  const body: Record<string, unknown> = {}
  if (n.decisions.length) body.decisions = n.decisions
  if (n.lineage.length) body.lineage = n.lineage
  if (n.open.length) body.open = n.open
  if (n.handoffs.length) body.handoffs = n.handoffs
  if (n.stages?.length) body.stages = n.stages
  const seq: Partial<NoteSeq> = {}
  for (const k of SEQ_KEYS) {
    const natural = Math.max(0, ...n[SECTION_OF[k]].map(e => numOf(e.id))) + 1
    if (n.seq[k] > natural) seq[k] = n.seq[k]
  }
  if (Object.keys(seq).length) body.seq = seq
  return `# 设计记录（AI 拥有，不登记指纹；人可在设计面板查看、编辑、删除）\n${stringify({ notes: body }, { lineWidth: 0 })}`
}

export type NotesResult = { ok: true; notes: DesignNotes; id: string } | { ok: false; reason: string }

const nextId = (n: DesignNotes, section: NoteSection): [string, NoteSeq] => {
  const k = PREFIX[section]
  return [`${k}${n.seq[k]}`, { ...n.seq, [k]: n.seq[k] + 1 }]
}

export interface DecisionInput {
  question: unknown
  choice: unknown
  options?: unknown
  why?: unknown
  keeps?: unknown
  /** O1：取代的旧决定（d<N>）；要指向已有的决定 */
  supersedes?: unknown
  /** AP-77、M37：基于 / 修订 / 取代 / 立的结论（04 §5） */
  basis?: unknown
  /** AP-77、Q2：覆盖的改动项键 */
  changes?: unknown
}
export interface LineageInput {
  from: unknown
  to: unknown
  kind: unknown
  note?: unknown
}
export interface OpenInput {
  question: unknown
  options?: unknown
  recommend?: unknown
}

/** DL-67：记决定 */
export function addDecision(n: DesignNotes, input: DecisionInput, by: NoteAuthor, at: string): NotesResult {
  const question = str(input.question)
  const choice = str(input.choice)
  if (!question || !choice) return { ok: false, reason: '记决定要有 question 与 choice' }
  const options = strList(input.options)
  const why = str(input.why)
  const keeps = strList(input.keeps)
  const supersedes = strList(input.supersedes)
  const unknown = supersedes?.filter(x => !n.decisions.some(d => d.id === x))
  if (unknown?.length) return { ok: false, reason: `supersedes 引用的决定 ${unknown.join('、')} 不存在` }
  const b = input.basis === undefined ? null : basisOf(input.basis)
  if (b && !b.ok) return { ok: false, reason: `basis ${b.reason}` }
  if (input.changes !== undefined && !strList(input.changes)) return { ok: false, reason: 'changes 要是改动项键的数组' }
  const changes = strList(input.changes)
  const [id, seq] = nextId(n, 'decisions')
  return {
    ok: true,
    id,
    notes: {
      ...n,
      seq,
      decisions: [
        ...n.decisions,
        {
          id,
          question,
          ...(options ? { options } : {}),
          choice,
          ...(why ? { why } : {}),
          ...(keeps ? { keeps } : {}),
          ...(supersedes ? { supersedes } : {}),
          ...(b?.ok && b.basis ? { basis: b.basis } : {}),
          ...(changes?.length ? { changes } : {}),
          at,
          by,
        },
      ],
    },
  }
}

/** DL-67：记血缘（新 ID ← 旧 ID）；同一组 from→to 已有一条时改写它，不重复记 */
export function addLineage(n: DesignNotes, input: LineageInput, by: NoteAuthor, at: string): NotesResult {
  const from = strList(input.from)
  const to = strList(input.to)
  const kind = (LINEAGE_KINDS as readonly unknown[]).includes(input.kind) ? (input.kind as LineageKind) : null
  if (!from || !to) return { ok: false, reason: '记血缘要有 from（旧 ID）与 to（新 ID）' }
  if (!kind) return { ok: false, reason: '血缘的 kind 只能是 move / merge / split' }
  const note = str(input.note)
  const key = (l: { from: string[]; to: string[] }) => `${[...l.from].sort().join(',')}→${[...l.to].sort().join(',')}`
  const same = n.lineage.find(l => key(l) === key({ from, to }))
  const entry = (id: string): NoteLineage => ({ id, from, to, kind, ...(note ? { note } : {}), at, by })
  if (same) return { ok: true, id: same.id, notes: { ...n, lineage: n.lineage.map(l => (l === same ? entry(same.id) : l)) } }
  const [id, seq] = nextId(n, 'lineage')
  return { ok: true, id, notes: { ...n, seq, lineage: [...n.lineage, entry(id)] } }
}

/** DL-67：记待定 */
export function addOpen(n: DesignNotes, input: OpenInput, by: NoteAuthor, at: string): NotesResult {
  const question = str(input.question)
  if (!question) return { ok: false, reason: '记待定要有 question' }
  const options = strList(input.options)
  const recommend = str(input.recommend)
  const [id, seq] = nextId(n, 'open')
  return { ok: true, id, notes: { ...n, seq, open: [...n.open, { id, question, ...(options ? { options } : {}), ...(recommend ? { recommend } : {}), at, by }] } }
}

/** DL-67：结项——待定条目带上 closed；decision 要指向已有的决定 */
export function closeOpen(n: DesignNotes, id: unknown, decision: unknown, at: string): NotesResult {
  const qid = str(id)
  const target = n.open.find(q => q.id === qid)
  if (!qid || !target) return { ok: false, reason: `没有待定条目 ${String(id)}` }
  const d = str(decision)
  if (d && !n.decisions.some(x => x.id === d)) return { ok: false, reason: `结项引用的决定 ${d} 不存在` }
  return { ok: true, id: qid, notes: { ...n, open: n.open.map(q => (q === target ? { ...q, closed: { at, ...(d ? { decision: d } : {}) } } : q)) } }
}

/** DL-68：人在面板上改一条（只改给出的字段，by 记成 human）；改后不合格就拒 */
export function updateNote(n: DesignNotes, id: string, patch: Record<string, unknown>, at: string): NotesResult {
  const section = sectionOf(id)
  const list = section ? (n[section] as unknown as Record<string, unknown>[]) : []
  const old = list.find(e => e.id === id)
  if (!section || !old) return { ok: false, reason: `没有条目 ${id}` }
  const merged: Record<string, unknown> = { ...old, ...patch, id, at, by: 'human' }
  // 用读法复核一遍：借 parseNotes 的宽进规则把这条正规化
  const probe = parseNotes(stringify({ notes: { [section]: [merged] } }))
  const fixed = probe.notes[section][0]
  if (!fixed) return { ok: false, reason: probe.issues[0] ?? '改后的条目不合格' }
  return { ok: true, id, notes: { ...n, [section]: n[section].map(e => (e.id === id ? fixed : e)) } }
}

/** DL-68：删一条；号不复用（seq 不回退）；删决定时，指向它的结项去掉 decision 引用 */
export function removeNote(n: DesignNotes, id: string): NotesResult {
  const section = sectionOf(id)
  if (!section || !(n[section] as { id: string }[]).some(e => e.id === id)) return { ok: false, reason: `没有条目 ${id}` }
  const next = { ...n, [section]: (n[section] as { id: string }[]).filter(e => e.id !== id) } as DesignNotes
  if (section === 'decisions')
    next.open = next.open.map(q => (q.closed?.decision === id ? { ...q, closed: { at: q.closed.at } } : q))
  return { ok: true, id, notes: next }
}

/**
 * DL-67：改动块里的记录操作（noteDecision / noteLineage / noteOpen / closeOpen）。
 * noteDecision 可带 closes（待定的 id），记下决定的同时把那条待定结项。
 */
export const NOTE_OPS = ['noteDecision', 'noteLineage', 'noteOpen', 'closeOpen'] as const
export type NoteOpName = (typeof NOTE_OPS)[number]
export const isNoteOp = (op: { op: string }): boolean => (NOTE_OPS as readonly string[]).includes(op.op)

export function applyNoteOp(n: DesignNotes, op: { op: string; [k: string]: unknown }, at: string): NotesResult {
  switch (op.op) {
    case 'noteDecision': {
      const r = addDecision(n, op as unknown as DecisionInput, 'ai', at)
      if (!r.ok || op.closes === undefined) return r
      const c = closeOpen(r.notes, op.closes, r.id, at)
      return c.ok ? { ...c, id: r.id } : c
    }
    case 'noteLineage':
      return addLineage(n, op as unknown as LineageInput, 'ai', at)
    case 'noteOpen':
      return addOpen(n, op as unknown as OpenInput, 'ai', at)
    case 'closeOpen':
      return closeOpen(n, op.id, op.decision, at)
    default:
      return { ok: false, reason: `不是记录操作：${op.op}` }
  }
}

/**
 * DL-90：交接条目结项（「已做」「不用做了」）——同一个键已有一条时改写它（改主意）；outcome 为 null 时去掉（取消勾选）。
 * 人在检查单上点的，by 记 human。
 */
export function closeHandoff(
  n: DesignNotes,
  input: { key: unknown; text: unknown; round?: unknown; outcome: unknown },
  by: NoteAuthor,
  at: string,
): NotesResult {
  const key = str(input.key)
  const text = str(input.text)
  if (!key || !text) return { ok: false, reason: '交接结项要有 key 与 text' }
  const same = n.handoffs.find(h => h.key === key)
  if (input.outcome === null) {
    if (!same) return { ok: false, reason: '这条交接还没有结项' }
    return { ok: true, id: same.id, notes: { ...n, handoffs: n.handoffs.filter(h => h !== same) } }
  }
  const outcome = (HANDOFF_OUTCOMES as readonly unknown[]).includes(input.outcome) ? (input.outcome as HandoffOutcome) : null
  if (!outcome) return { ok: false, reason: '交接结项的 outcome 只能是 done / dropped' }
  const round = Number.isInteger(input.round) && (input.round as number) > 0 ? (input.round as number) : undefined
  const entry = (id: string): NoteHandoff => ({ id, key, text, ...(round ? { round } : {}), outcome, at, by })
  if (same) return { ok: true, id: same.id, notes: { ...n, handoffs: n.handoffs.map(h => (h === same ? entry(same.id) : h)) } }
  const [id, seq] = nextId(n, 'handoffs')
  return { ok: true, id, notes: { ...n, seq, handoffs: [...n.handoffs, entry(id)] } }
}

/** DL-90、DL-93：决定或血缘「这条作废」——条目留着、带 void；再作废一次改写理由 */
export function voidNote(n: DesignNotes, id: unknown, reason: unknown, at: string): NotesResult {
  const nid = str(id)
  const section = nid ? sectionOf(nid) : null
  if (!nid || (section !== 'decisions' && section !== 'lineage') || !(n[section] as { id: string }[]).some(e => e.id === nid))
    return { ok: false, reason: `没有可作废的决定或血缘 ${String(id)}` }
  const why = str(reason)
  const v: NoteVoid = { at, ...(why ? { reason: why } : {}) }
  return section === 'decisions'
    ? { ok: true, id: nid, notes: { ...n, decisions: n.decisions.map(d => (d.id === nid ? { ...d, void: v } : d)) } }
    : { ok: true, id: nid, notes: { ...n, lineage: n.lineage.map(l => (l.id === nid ? { ...l, void: v } : l)) } }
}

/**
 * DL-90：页面上的记录操作（经写端点 record {op}，by 记 human）——
 * closeHandoff {key, text, round?, outcome: done / dropped / null}、voidNote {id, reason?}、
 * keepSketch {ids, question?, why?}（DL-92「保留草图写法」：记一条带 keeps 的决定）。AI 的改动块里不收这几种（NOTE_OPS 不含）。
 */
export const PAGE_NOTE_OPS = ['closeHandoff', 'voidNote', 'keepSketch'] as const
export type PageNoteOp =
  | { op: 'closeHandoff'; key: string; text: string; round?: number; outcome: HandoffOutcome | null }
  | { op: 'voidNote'; id: string; reason?: string }
  | { op: 'keepSketch'; ids: string[]; question?: string; why?: string }

export function applyPageNoteOp(n: DesignNotes, op: unknown, at: string): NotesResult {
  if (!isObj(op)) return { ok: false, reason: '记录操作要是对象' }
  switch (op.op) {
    case 'closeHandoff':
      return closeHandoff(n, op as { key: unknown; text: unknown; round?: unknown; outcome: unknown }, 'human', at)
    case 'voidNote':
      return voidNote(n, op.id, op.reason, at)
    case 'keepSketch': {
      const ids = strList(op.ids)
      if (!ids) return { ok: false, reason: '保留草图写法要给实体 ID' }
      return addDecision(
        n,
        {
          question: str(op.question) ?? `基线之后已变：${ids.join('、')} 按当前版本更新草图，还是保留草图写法`,
          choice: '保留草图写法：任务单照草图做',
          why: op.why,
          keeps: ids,
        },
        'human',
        at,
      )
    }
    default:
      return { ok: false, reason: `不是页面的记录操作：${String(op.op)}` }
  }
}

/**
 * O1：被取代的决定 → 取代它的决定（取最后一条；作废的取代者不算）。只认 supersedes 字段，不从正文猜
 */
export function supersededBy(n: DesignNotes): Map<string, string> {
  const out = new Map<string, string>()
  for (const d of n.decisions) if (!d.void) for (const x of d.supersedes ?? []) if (x !== d.id) out.set(x, d.id)
  return out
}

/** O1：仍然有效的决定——没作废、没被取代（任务单「照做」、检查都只看这些） */
export const liveDecisions = (n: DesignNotes): NoteDecision[] => {
  const by = supersededBy(n)
  return n.decisions.filter(d => !d.void && !by.has(d.id))
}

/**
 * DL-93（O5，第二十八轮 1a）：设计的删除记录——记录里提到这些 ID 是在说「删掉 X / 用 Y 代替 X」，不算与草图不一致。来源：
 * 基线里的实体（设计里没有了就是删了）、改动编号表里出现过的实体（含撤回的）、血缘的旧 ID、设计里做过的删除类操作（转录里的改动块）。
 * 调用方各给能拿到的那几样
 */
export function deletionRecord(i: {
  baseline?: Iterable<string>
  /** 编号表的键（`<种类>:<实体>:<ID>`） */
  tableKeys?: Iterable<string>
  lineage?: readonly NoteLineage[]
  /** 改动块里的操作（原样） */
  ops?: readonly unknown[]
}): Set<string> {
  const out = new Set<string>(i.baseline ?? [])
  for (const k of i.tableKeys ?? []) {
    const id = k.split(':').slice(2).join(':')
    if (id) out.add(id)
  }
  for (const l of i.lineage ?? []) for (const x of l.from) out.add(x)
  const REMOVE = new Set(['removeModule', 'removeRelation', 'removeInterface', 'remove'])
  for (const raw of i.ops ?? []) {
    if (!isObj(raw)) continue
    const op = isObj(raw.edit) ? raw.edit : raw
    if (REMOVE.has(String(op.op)) && typeof op.id === 'string') out.add(op.id)
    if (raw.op === 'merge' && Array.isArray(raw.ids)) for (const x of raw.ids) if (typeof x === 'string') out.add(x)
    if ((raw.op === 'rename' || raw.op === 'move') && typeof raw.id === 'string') out.add(raw.id)
  }
  return out
}

/** DL-92：已「保留草图写法」的实体 ID（没作废的决定的 keeps） */
export const keptIds = (n: DesignNotes): Set<string> => new Set(n.decisions.filter(d => !d.void).flatMap(d => d.keeps ?? []))

/** DL-93：记录与草图对不上的一条 */
export interface RecordMismatch {
  /** 记录条目 ID（l<N> / d<N>） */
  id: string
  kind: 'lineage' | 'decision'
  /** 草图里找不到的 ID */
  missing: string[]
  /** 一句话 */
  message: string
}

const FILE_LIKE = /\.(ts|tsx|js|vue|ya?ml|json|md|html|css)$/
const ID_LIKE = /[a-z][a-z0-9-]*(?:\.[a-z0-9][a-z0-9-]*)+/g

/** 决定的选择里像实体 ID 的词：首段要是已知实体的首段（rel.、state. 之类），去掉文件名 */
export function referencedIds(text: string, heads: ReadonlySet<string>): string[] {
  const out: string[] = []
  for (const m of text.matchAll(ID_LIKE)) {
    const t = m[0]
    if (FILE_LIKE.test(t) || !heads.has(t.slice(0, t.indexOf('.'))) || out.includes(t)) continue
    out.push(t)
  }
  return out
}

/**
 * DL-93：记录与草图不一致——血缘的新 ID（to）在设计里找不到；决定的选择里提到的实体 ID 在设计里找不到（全 ID 或某个 ID 的尾段都算找到）。
 * 作废的、被取代的（O1）条目不查。`has` 由调用方给：设计的草图连同没动过的基线（设计索引）；`removed` 是设计的删除记录（O5，deletionRecord）。
 */
export function recordMismatches(n: DesignNotes, ids: readonly string[], removed: ReadonlySet<string> = new Set()): RecordMismatch[] {
  const all = new Set(ids)
  const heads = new Set([...ids, ...removed].map(x => x.slice(0, x.indexOf('.') < 0 ? x.length : x.indexOf('.'))))
  // O5：删除记录里的 ID 在决定里出现是正常的（「把 X 删掉」），不算找不到
  const gone = [...removed]
  const found = (x: string) => all.has(x) || ids.some(y => y.endsWith(`.${x}`)) || removed.has(x) || gone.some(y => y.endsWith(`.${x}`))
  const out: RecordMismatch[] = []
  for (const l of n.lineage) {
    if (l.void) continue
    const missing = l.to.filter(x => !all.has(x))
    if (missing.length)
      out.push({
        id: l.id,
        kind: 'lineage',
        missing,
        message: `血缘 ${l.id}（${LINEAGE_KIND_LABEL[l.kind]} ${l.from.join('、')} → ${l.to.join('、')}）：草图里没有 ${missing.join('、')}`,
      })
  }
  const by = supersededBy(n)
  for (const d of n.decisions) {
    if (d.void || by.has(d.id)) continue
    const missing = referencedIds(d.choice, heads).filter(x => !found(x))
    if (missing.length) out.push({ id: d.id, kind: 'decision', missing, message: `决定 ${d.id}（${d.choice}）：草图里没有 ${missing.join('、')}` })
  }
  return out
}

/** 给 AI 的一行一条（上下文包、设计图解引用）：结项的待定标「已结」 */
export function notesDigest(n: DesignNotes): string[] {
  const lines: string[] = []
  const voided = (v?: NoteVoid) => (v ? `（已作废${v.reason ? `：${v.reason}` : ''}）` : '')
  const by = supersededBy(n)
  for (const d of n.decisions) {
    // O1：作废的、被取代的只留一行（问题与去向），不再给原文——原文里的旧 ID 会被当成要画回草图的东西（K14）
    if (d.void) lines.push(`${d.id} 决定${voided(d.void)}：${d.question}`)
    else if (by.has(d.id)) lines.push(`${d.id} 决定（已被 ${by.get(d.id)} 取代）：${d.question}`)
    else
      lines.push(
        `${d.id} 决定：${d.question} → ${d.choice}${d.why ? `（${d.why}）` : ''}${d.keeps ? `；保留草图写法：${d.keeps.join('、')}` : ''}${d.supersedes ? `；取代 ${d.supersedes.join('、')}` : ''}`,
      )
  }
  for (const l of n.lineage)
    lines.push(`${l.id} 血缘（${LINEAGE_KIND_LABEL[l.kind]}）${voided(l.void)}：${l.to.join('、')} ← ${l.from.join('、')}${l.note ? `：${l.note}` : ''}`)
  for (const q of n.open)
    lines.push(`${q.id} ${q.closed ? `已结${q.closed.decision ? `（${q.closed.decision}）` : ''}` : '待定'}：${q.question}${q.recommend ? `；推荐 ${q.recommend}` : ''}`)
  return lines
}

/** DL-67：一轮记录操作的结果——写了哪几条（一句话）、没收下的（「第 n 条：原因」）；随「说完」报出、提议卡列出、随转录落盘 */
export interface RecordOutcome {
  written: string[]
  skipped: string[]
}

export const isRecordOutcome = (x: unknown): x is RecordOutcome =>
  isObj(x) && Array.isArray(x.written) && x.written.every(s => typeof s === 'string') && Array.isArray(x.skipped) && x.skipped.every(s => typeof s === 'string')

/** 写了一条的一句话（提议卡「记录：…」） */
function writtenLine(n: DesignNotes, op: string, id: string): string {
  const d = n.decisions.find(x => x.id === id)
  const l = n.lineage.find(x => x.id === id)
  const q = n.open.find(x => x.id === id)
  if (op === 'noteDecision' && d) return `记决定 ${id}：${d.choice}`
  if (op === 'noteLineage' && l) return `记血缘 ${id}：${l.to.join('、')} ← ${l.from.join('、')}（${LINEAGE_KIND_LABEL[l.kind]}）`
  if (op === 'noteOpen' && q) return `记待定 ${id}：${q.question}`
  return `结项 ${id}${q?.closed?.decision ? `（${q.closed.decision}）` : ''}`
}

/**
 * DL-67：按序应用一个改动块里的记录操作（别的操作跳过）——不合格的单条记「第 n 条：原因」（n 是它在 ops 里的序号，与 DA-12 同一口径），其余照常
 */
export function applyNoteOps(n: DesignNotes, ops: readonly unknown[], at: string): { notes: DesignNotes; outcome: RecordOutcome } {
  let notes = n
  const outcome: RecordOutcome = { written: [], skipped: [] }
  ops.forEach((op, k) => {
    if (!isObj(op) || typeof op.op !== 'string' || !isNoteOp(op as { op: string })) return
    const r = applyNoteOp(notes, op as { op: string }, at)
    if (!r.ok) return void outcome.skipped.push(`第 ${k + 1} 条：${r.reason}`)
    notes = r.notes
    outcome.written.push(writtenLine(notes, op.op as string, r.id))
    if (op.op === 'noteDecision' && op.closes !== undefined) outcome.written.push(writtenLine(notes, 'closeOpen', String(op.closes)))
  })
  return { notes, outcome }
}

// ── 第二十八轮：智能体写设计记录（AP-11、DL-110、TS-3）──

/** DL-110：开着的交接条目（没有 outcome 的，含 after: merge 的延后项） */
export const openHandoffs = (n: DesignNotes): NoteHandoff[] => n.handoffs.filter(h => !h.outcome)

/** DL-110：拦认可的交接条目（开着且不是延后项） */
export const blockingHandoffs = (n: DesignNotes): NoteHandoff[] => openHandoffs(n).filter(h => h.after !== 'merge')

export interface HandoffAddInput {
  text: unknown
  module?: unknown
  file?: unknown
  command?: unknown
  after?: unknown
}

/** DL-110：加一条交接（开着）。键 = 原话|去处；同键已有开着的条目时不重复加、返回原编号（added: false） */
export function addHandoff(n: DesignNotes, input: HandoffAddInput, by: NoteAuthor, at: string): NotesResult & { added?: boolean } {
  const text = str(input.text)
  if (!text) return { ok: false, reason: '交接条目要有原话（要人做的事）' }
  if (input.after !== undefined && input.after !== 'merge') return { ok: false, reason: 'after 只能是 merge' }
  const module = str(input.module)
  const file = str(input.file)
  const command = str(input.command)
  const key = [text, module ?? file ?? command ?? ''].join('|')
  const same = n.handoffs.find(h => h.key === key && !h.outcome)
  if (same) return { ok: true, id: same.id, notes: n, added: false }
  const [id, seq] = nextId(n, 'handoffs')
  const entry: NoteHandoff = {
    id,
    key,
    text,
    ...(module ? { module } : {}),
    ...(file ? { file } : {}),
    ...(command ? { command } : {}),
    ...(input.after === 'merge' ? { after: 'merge' as const } : {}),
    at,
    by,
  }
  return { ok: true, id, notes: { ...n, seq, handoffs: [...n.handoffs, entry] }, added: true }
}

/** DL-110：按编号关一条交接（只认 h<N>，找不到拒绝、不新建）；已关的再关改写去向 */
export function closeHandoffById(n: DesignNotes, id: unknown, outcome: unknown, by: NoteAuthor, at: string): NotesResult {
  const hid = str(id)
  const target = hid ? n.handoffs.find(h => h.id === hid) : undefined
  if (!hid || !target) return { ok: false, reason: `没有交接条目 ${String(id)}（只认编号 h<N>，见 design status 的 handoffs）` }
  const o = (HANDOFF_OUTCOMES as readonly unknown[]).includes(outcome) ? (outcome as HandoffOutcome) : null
  if (!o) return { ok: false, reason: '交接关项的 outcome 只能是 done / dropped' }
  return { ok: true, id: hid, notes: { ...n, handoffs: n.handoffs.map(h => (h === target ? { ...h, outcome: o, at, by } : h)) } }
}

/** TS-3：调整一项的阶段（同一项再调改写）；项键是否存在由调用方按任务单判 */
export function setStage(n: DesignNotes, input: { task: unknown; stage: unknown; why?: unknown }, by: NoteAuthor, at: string): NotesResult {
  const task = str(input.task)
  const stage = Number.isInteger(input.stage) && (input.stage as number) > 0 ? (input.stage as number) : null
  if (!task) return { ok: false, reason: 'setStage 要给 task（任务项的键）' }
  if (!stage) return { ok: false, reason: 'setStage 的 stage 要是正整数' }
  const why = str(input.why)
  return { ok: true, id: task, notes: { ...n, stages: [...(n.stages ?? []).filter(x => x.task !== task), { task, stage, ...(why ? { why } : {}), at, by }] } }
}

/** AP-11：design note 收的操作（saveDoc 由写入层写 notes/<名>.md，不进 notes.yaml） */
export const AGENT_NOTE_OPS = ['noteDecision', 'noteLineage', 'noteOpen', 'closeOpen', 'voidNote', 'setStage', 'saveDoc'] as const

/** DR-5：要人的原话的记录操作——带 keeps 的 noteDecision、voidNote（人对漂移与记录不一致的表态） */
export const needsSaid = (op: unknown): boolean =>
  isObj(op) && (op.op === 'voidNote' || (op.op === 'noteDecision' && strList(op.keeps) !== undefined))

/** AP-11：智能体的一条记录操作（by 记 ai）；saveDoc 不在这里 */
export function applyAgentNoteOp(n: DesignNotes, op: unknown, at: string): NotesResult {
  if (!isObj(op) || typeof op.op !== 'string') return { ok: false, reason: '记录操作要是带 op 的对象' }
  switch (op.op) {
    case 'noteDecision':
    case 'noteLineage':
    case 'noteOpen':
    case 'closeOpen':
      return applyNoteOp(n, op as { op: string }, at)
    case 'voidNote':
      return voidNote(n, op.id, op.reason, at)
    case 'setStage':
      return setStage(n, op as { task: unknown; stage: unknown; why?: unknown }, 'ai', at)
    default:
      return { ok: false, reason: `不是 design note 的操作：${op.op}（可用：${AGENT_NOTE_OPS.join('、')}）` }
  }
}
