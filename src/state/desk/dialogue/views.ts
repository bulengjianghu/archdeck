/**
 * 卡片派生（DL-13、DL-15、DL-41–DL-43；设计 dialogue-layers 的「卡片派生」）：从描述与回答块派生给呈现层的数据——引用原文、机制图检查、
 * 梳理卡，以及图与设计说明图段的显示数据；每轮带的记忆里最近几轮的摘要（DL-69）。规则本身在对话的模型（model.review.dialogue）里，这里只调用。
 */
import {
  CITE_FIELD_LABELS,
  MEMORY_LIMITS,
  checkDiagram,
  digestView,
  resolveCitation,
  type DiagramCheck,
  type ExplainerRef,
  type AgentBlock,
  type Citation,
  type DigestBlock,
  type ModelIndex,
  type RecentRound,
} from '@/model'
import type { DialogueEntry } from './state'

/**
 * DL-13：问答卡的引用——原文由架构台从描述填；解析不了的（模块不在、字段为空）不显示（DA-12：不画划掉的「引用无效」）。
 * label 是字段的中文名：卡上折叠成一行「模块 · 字段」，点开看原文（DL-56）
 */
export type CiteView = { ok: true; cite: Citation; module: string; name: string; label: string; text: string; relation?: string }
export function citeViews(index: ModelIndex | null, list: readonly Citation[] | undefined): CiteView[] {
  if (!index) return []
  return (list ?? []).flatMap(c => {
    const r = resolveCitation(index, c)
    return r.ok
      ? [
          {
            ok: true as const,
            cite: c,
            module: r.module,
            name: r.name,
            label: CITE_FIELD_LABELS[c.field],
            text: r.text,
            ...(r.relation ? { relation: r.relation } : {}),
          },
        ]
      : []
  })
}

/**
 * DL-41：一轮说完时检查其中的机制图块（只拒那一块，文字照常）；known 当前版本上是描述（含系统根），草图里是当前张。
 * 没有图块时为空对象。
 */
export function checkDiagrams(blocks: readonly AgentBlock[], known: (id: string) => boolean): Record<number, DiagramCheck> {
  const out: Record<number, DiagramCheck> = {}
  blocks.forEach((b, k) => {
    if (b.kind === 'diagram') out[k] = checkDiagram(b, known)
  })
  return out
}

/** DL-42：一张图的显示数据（aspect = 高 / 宽）——通过检查的给 SVG、说明与要填入的引用；被拒的给原因 */
export type DiagramView =
  | { ok: true; svg: string; caption: string; refs: Record<string, ExplainerRef>; aspect: number }
  | { ok: false; caption: string; reasons: string[]; source?: string }

/** DL-43：设计说明正文的一段——文字，或一张图（只过形状、安全与尺寸检查） */
export type NoteSegmentView = { kind: 'text'; text: string } | ({ kind: 'diagram' } & DiagramView)

/** DL-15：梳理卡的渲染数据 */
export const digestOf = (index: ModelIndex | null, block: AgentBlock) => (block.kind === 'digest' && index ? digestView(index, block as DigestBlock) : null)

/**
 * 每轮带的记忆（DL-69）：最近几轮的摘要由页面从转录取——问题取那一轮用户原话的开头，结论取回答第一段的第一句；
 * 没有回答时取改动块的一句话、记录的第一条，出错 / 停止写一句。AI 不再自己翻整份转录。
 */

const cut = (x: string) => {
  const t = x.replace(/\s+/g, ' ').trim()
  return t.length > MEMORY_LIMITS.chars ? `${t.slice(0, MEMORY_LIMITS.chars)}…` : t
}

/** 第一句：去掉 Markdown 的行首记号，取到第一个句末标点（含）或第一行 */
export function firstSentence(text: string): string {
  const line =
    text
      .split('\n')
      .map(l => l.replace(/^\s*(#{1,6}\s+|[-*]\s+|\d+\.\s+|>\s*)/, '').trim())
      .find(Boolean) ?? ''
  const m = /^.*?[。！？!?](?=\s|$|[^。！？!?])/.exec(line)
  return (m ? m[0] : line).replace(/\*\*/g, '')
}

function conclusionOf(e: DialogueEntry): string {
  if (e.role === 'error') return `出错：${e.message}`
  if (e.role === 'stopped') return '已停止，这一轮什么都没落'
  if (e.role !== 'agent') return ''
  const answer = e.blocks.find(b => b.kind === 'answer')
  if (answer?.kind === 'answer' && answer.parts[0]) return firstSentence(answer.parts[0].text)
  const edit = e.blocks.find(b => b.kind === 'edit')
  if (edit?.kind === 'edit') return `改了草图：${edit.summary ?? `${edit.ops.length} 条操作`}`
  const o = e.outcome
  if (o && 'kind' in o && o.kind === 'record' && o.record.written[0]) return o.record.written[0]
  return e.text ? firstSentence(e.text) : '（没有文字回答）'
}

/** DL-69、DA-21：一轮的问题摘要——用户原话（空白压成一个空格，截到 MEMORY_LIMITS.chars）；只贴了图写「贴了 N 张图」。上下文包的最近几轮与对话标签的折叠行同用这一个 */
export function questionOf(e: Extract<DialogueEntry, { role: 'user' }>): string {
  return cut(e.input.text.trim() || (e.input.images.length ? `（贴了 ${e.input.images.length} 张图）` : ''))
}

/**
 * O4（第二十八轮 1a）：这一轮改动没落、没收下的原因（含「已有这个 ID：改用 updateModule…」的改法），原样带进下一轮的记忆——
 * AI 下一轮据此改正，不靠人转述。不截断（条数本来就少）
 */
function notLandedOf(e: DialogueEntry): string[] {
  if (e.role !== 'agent') return []
  const o = e.outcome
  if (!o || !('kind' in o) || o.kind !== 'proposal') return []
  if (!o.applied) return [...o.reasons]
  return [...(o.failed ?? []).map(f => `「${f.sheet}」${f.op ? `第 ${f.op} 条` : `${f.ops} 条`}没落：${f.reason}`), ...(o.skipped ?? [])]
}

/** DL-69：最近 n 轮（一问一答成一轮；还没回答的那一问不算）的问题与结论 */
export function recentRounds(transcript: readonly DialogueEntry[], n: number = MEMORY_LIMITS.rounds): RecentRound[] {
  const out: RecentRound[] = []
  transcript.forEach((e, k) => {
    if (e.role !== 'user') return
    const reply = transcript[k + 1]
    if (!reply || reply.role === 'user') return
    const gaps = notLandedOf(reply)
    out.push({ question: questionOf(e), conclusion: cut(conclusionOf(reply)), ...(gaps.length ? { notLanded: gaps } : {}) })
  })
  return out.slice(-n)
}

/**
 * 对话标签按轮分组（DA-20、DA-21，第二十四轮 R9）：一句用户的话起一轮，之后的回答、出错、停止都归这一轮；第一句话之前的条目（恢复的）自成一轮、问题为空。
 * 每轮给一行摘要：问题（与 DL-69 的最近几轮同源，questionOf）+ 结果（回答 / 改了 N 项 / 部分生效 / 没落 / 出错 / 已停止 / 重讲……）与色调。
 */
export type TurnTone = 'ok' | 'warn' | 'err' | ''
export interface TurnView {
  /** 这一轮在转录里的条目下标 [start, end) */
  start: number
  end: number
  question: string
  result: string
  tone: TurnTone
  /** 从设计目录恢复的一轮（DL-51）：不是本次打开页面后才说的 */
  restored: boolean
}

/** DA-21：一轮的结果（看这一轮最后一个回答 / 出错 / 停止条目；还没回答时为空） */
export function turnResult(entries: readonly DialogueEntry[]): { result: string; tone: TurnTone } {
  const last = [...entries].reverse().find(e => e.role !== 'user')
  if (!last) return { result: '', tone: '' }
  if (last.role === 'error') return { result: '出错', tone: 'err' }
  if (last.role === 'stopped') return { result: '已停止', tone: '' }
  if (last.role !== 'agent') return { result: '', tone: '' }
  const o = last.outcome
  if (o && 'kind' in o && o.kind === 'proposal') {
    if (!o.applied) return { result: '没落', tone: 'warn' }
    if (o.failed?.length || o.skipped?.length) return { result: '部分生效', tone: 'warn' }
    return { result: `改了 ${o.numbers.length} 项`, tone: 'ok' }
  }
  if (o && 'kind' in o && o.kind === 'record') return { result: `记了 ${o.record.written.length} 条`, tone: 'ok' }
  if (o && !('kind' in o)) return o.applied ? { result: '重讲了题解', tone: 'ok' } : { result: '重讲被拒', tone: 'warn' }
  const kinds = new Set(last.blocks.map(b => b.kind))
  if (kinds.has('edit')) return { result: '改动（已随设计保存）', tone: 'ok' }
  const answer = last.blocks.find(b => b.kind === 'answer')
  if (answer?.kind === 'answer') return { result: answer.options?.length ? `回答 · ${answer.options.length} 个方案` : '回答', tone: '' }
  if (kinds.has('explainer')) return { result: '图解', tone: '' }
  if (kinds.has('diagram')) return { result: '图', tone: '' }
  if (kinds.has('digest')) return { result: '梳理卡', tone: '' }
  if (kinds.has('handoff')) return { result: '需要你做的事', tone: '' }
  if (kinds.has('invalid')) return { result: '没读懂', tone: 'warn' }
  return { result: '回答', tone: '' }
}

export function turnsOf(transcript: readonly DialogueEntry[]): TurnView[] {
  const out: TurnView[] = []
  transcript.forEach((e, k) => {
    if (e.role === 'user' || !out.length)
      out.push({ start: k, end: k + 1, question: e.role === 'user' ? questionOf(e) : '', result: '', tone: '', restored: false })
    else out[out.length - 1].end = k + 1
  })
  for (const t of out) {
    const entries = transcript.slice(t.start, t.end)
    Object.assign(t, turnResult(entries), { restored: entries.some(e => (e.role === 'agent' || e.role === 'user') && !!e.restored) })
  }
  return out
}

/**
 * DA-22：哪些轮展开——最近 MEMORY_LIMITS.rounds 轮（与上下文包带的最近几轮同一个数），以及本次打开页面后才说的轮（不是从设计目录恢复的）；
 * 其余折成一行摘要。人单击折叠行后以人的为准（呈现层记）。
 */
export function openTurns(turns: readonly TurnView[], n: number = MEMORY_LIMITS.rounds): boolean[] {
  return turns.map((t, k) => k >= turns.length - n || !t.restored)
}

/**
 * 重讲一个模块的状态（W5，ADR-0098 决策 3；高保真 H28；第二十八轮 L-UI EX-30，议）：
 * 讲解中（这一轮在跑、是重讲、锚在这个模块）→ running；否则看转录里最后一次对这个模块的重讲：落了 → applied，被拒 → rejected（带原因）；
 * 停止、出错或从没讲过 → idle。只看这一次会话的转录（不落盘的当前版本对话；设计里随设计转录恢复）。
 */
export type RenarrateView = { state: 'idle' } | { state: 'running' } | { state: 'applied' } | { state: 'rejected'; reasons: string[] }

export function renarrateView(
  transcript: readonly DialogueEntry[],
  run: { status: 'idle' } | { status: 'running'; turn: string; mode: string },
  module: string,
): RenarrateView {
  const last = transcript[transcript.length - 1]
  const onModule = (e: DialogueEntry | undefined) =>
    e?.role === 'user' && e.input.mode === 'renarrate' && e.anchor.kind === 'module' && e.anchor.module === module
  if (run.status === 'running' && run.mode === 'renarrate' && onModule(last)) return { state: 'running' }
  for (let k = transcript.length - 1; k >= 0; k--) {
    const u = transcript[k]
    if (u.role !== 'user' || u.input.mode !== 'renarrate') continue
    if (!onModule(u)) continue
    const r = transcript[k + 1]
    if (r?.role !== 'agent' || !r.outcome || 'kind' in r.outcome) return { state: 'idle' }
    return r.outcome.applied ? { state: 'applied' } : { state: 'rejected', reasons: r.outcome.reasons }
  }
  return { state: 'idle' }
}
