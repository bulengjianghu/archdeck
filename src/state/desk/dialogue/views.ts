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
export type CiteView = { ok: true; cite: Citation; module: string; name: string; label: string; text: string }
export function citeViews(index: ModelIndex | null, list: readonly Citation[] | undefined): CiteView[] {
  if (!index) return []
  return (list ?? []).flatMap(c => {
    const r = resolveCitation(index, c)
    return r.ok ? [{ ok: true as const, cite: c, module: r.module, name: r.name, label: CITE_FIELD_LABELS[c.field], text: r.text }] : []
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

/** DL-69：最近 n 轮（一问一答成一轮；还没回答的那一问不算）的问题与结论 */
export function recentRounds(transcript: readonly DialogueEntry[], n: number = MEMORY_LIMITS.rounds): RecentRound[] {
  const out: RecentRound[] = []
  transcript.forEach((e, k) => {
    if (e.role !== 'user') return
    const reply = transcript[k + 1]
    if (!reply || reply.role === 'user') return
    const question = e.input.text.trim() || (e.input.images.length ? `（贴了 ${e.input.images.length} 张图）` : '')
    out.push({ question: cut(question), conclusion: cut(conclusionOf(reply)) })
  })
  return out.slice(-n)
}
