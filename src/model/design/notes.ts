/**
 * 设计记录（DL-66–DL-70，ADR-0068）：`designs/<设计>/notes.yaml`，AI 拥有、不登记指纹；人在设计面板上能看、能改、能删。
 * 三类条目：决定（问题、选项、选择、理由）、血缘（新 ID ← 旧 ID，搬移 / 合并 / 拆分）、待定（问题、选项、推荐，结项后带 closed）。
 * 格式见 04 §5「设计记录」。本文件只有类型、读写与纯的增删改；写盘在接入层（vite/designNotes.ts），读给 AI 在上下文包。
 * 换一个前端（命令行、导出脚本）这份记录照样要读，所以在模型层。
 */
import { parse, stringify } from 'yaml'

export const DESIGN_NOTES_FILE = 'notes.yaml'

/** 最后写这一条的是谁 */
export type NoteAuthor = 'ai' | 'human'

export interface NoteDecision {
  id: string
  question: string
  options?: string[]
  choice: string
  why?: string
  at: string
  by: NoteAuthor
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

/** 下一个号（DL-67：删除后不复用）；缺省按现有最大号 + 1 */
export interface NoteSeq {
  d: number
  l: number
  q: number
}

export interface DesignNotes {
  decisions: NoteDecision[]
  lineage: NoteLineage[]
  open: NoteOpen[]
  seq: NoteSeq
}

export type NoteSection = 'decisions' | 'lineage' | 'open'
const PREFIX: Record<NoteSection, keyof NoteSeq> = { decisions: 'd', lineage: 'l', open: 'q' }
const SECTION_OF: Record<keyof NoteSeq, NoteSection> = { d: 'decisions', l: 'lineage', q: 'open' }

export const emptyNotes = (): DesignNotes => ({ decisions: [], lineage: [], open: [], seq: { d: 1, l: 1, q: 1 } })

export const isEmptyNotes = (n: DesignNotes): boolean => !n.decisions.length && !n.lineage.length && !n.open.length

/** 条目 ID 属于哪一类：d<N> 决定、l<N> 血缘、q<N> 待定 */
export function sectionOf(id: string): NoteSection | null {
  const m = /^([dlq])(\d+)$/.exec(id)
  return m ? SECTION_OF[m[1] as keyof NoteSeq] : null
}

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)
const str = (x: unknown): string | undefined => (typeof x === 'string' && x.trim() ? x.trim() : typeof x === 'number' ? String(x) : undefined)
const strList = (x: unknown): string[] | undefined => {
  const list = (Array.isArray(x) ? x : x === undefined ? [] : [x]).map(str).filter((s): s is string => !!s)
  return list.length ? list : undefined
}
const author = (x: unknown): NoteAuthor => (x === 'human' ? 'human' : 'ai')
const numOf = (id: string) => Number(id.slice(1))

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
    notes.decisions.push({ id: str(o.id)!, question, ...(options ? { options } : {}), choice, ...(why ? { why } : {}), at: str(o.at) ?? '', by: author(o.by) })
  })
  list('lineage').forEach((it, i) => {
    const o = take('lineage', i, it)
    if (!o) return
    const from = strList(o.from)
    const to = strList(o.to)
    const kind = (LINEAGE_KINDS as readonly unknown[]).includes(o.kind) ? (o.kind as LineageKind) : null
    if (!from || !to || !kind) return void issues.push(`血缘 ${String(o.id)} 要有 from、to 与 kind（move / merge / split）`)
    const note = str(o.note)
    notes.lineage.push({ id: str(o.id)!, from, to, kind, ...(note ? { note } : {}), at: str(o.at) ?? '', by: author(o.by) })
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
  // DL-67：下一个号——文件里记的与现有最大号 + 1 取大者
  const seqRaw = isObj(root.seq) ? root.seq : {}
  for (const k of ['d', 'l', 'q'] as const) {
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
  const seq: Partial<NoteSeq> = {}
  for (const k of ['d', 'l', 'q'] as const) {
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
  const [id, seq] = nextId(n, 'decisions')
  return { ok: true, id, notes: { ...n, seq, decisions: [...n.decisions, { id, question, ...(options ? { options } : {}), choice, ...(why ? { why } : {}), at, by }] } }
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

/** 给 AI 的一行一条（上下文包、设计图解引用）：结项的待定标「已结」 */
export function notesDigest(n: DesignNotes): string[] {
  const lines: string[] = []
  for (const d of n.decisions) lines.push(`${d.id} 决定：${d.question} → ${d.choice}${d.why ? `（${d.why}）` : ''}`)
  for (const l of n.lineage) lines.push(`${l.id} 血缘（${LINEAGE_KIND_LABEL[l.kind]}）：${l.to.join('、')} ← ${l.from.join('、')}${l.note ? `：${l.note}` : ''}`)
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
