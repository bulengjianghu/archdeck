/**
 * agent 的薄协议（DL-11，ADR-0063 §7.1）：子进程的输出只认三种事件，一行一个 JSON——
 * `{ type: 'text', text }` 文本片段（流式显示，不落）、`{ type: 'block', block }` 结构化块（一轮说完时一次性落）、`{ type: 'done' }` 结束。
 * 结构化块有五种：问答卡 answer（DA-3）、梳理卡 digest（DA-7）、重讲 renarrate（DA-4、DL-8）、草图里的改动 edit（DA-6、DA-9）、机制图 diagram（DA-6、DL-40）；
 * 另有交给人 handoff（DL-63）与设计里的图解 explainer（DL-80，R1）。
 * 坏块只丢自己（DA-12，ADR-0065）：形状不合法的块换成一块 invalid（原因与原文，在原位说明），整行不是协议的也记成 invalid、只丢这一行；
 * 逐行的读法（机制图后跟原样 SVG 段、转义错的兜底）在 reader.ts。真实 claude 的流式 JSON 由接入层的适配器翻译成本协议，假 agent 直接说本协议。
 * 换一个前端（命令行、导出脚本）这层协议照样成立，所以在模型层。
 */

import { parseSayResponse } from './say'

/**
 * 问答卡引用的字段（DL-13，DA-12 补齐描述里可引的字段）：一句话、职责、不变式、原则、切分原则、包含、不包含、数据结构、提供、代码位置、接口、关系；
 * `explainer` 指向题解（单击打开题解）。不在表里的字段写了也不收（这条引用不显示，回答照常）
 */
export const CITE_FIELDS = [
  'summary',
  'responsibility',
  'invariants',
  'principle',
  'abstraction',
  'includes',
  'excludes',
  'dataStructures',
  'provides',
  'codeRefs',
  'interfaces',
  'relations',
  'explainer',
  /** F5（第二十七轮审核）：引用一条关系——写 {relation: 关系 ID}，原文（两端、类型、说明）由架构台填 */
  'relation',
] as const
export type CiteField = (typeof CITE_FIELDS)[number]

export interface Citation {
  /** 模块 ID；引用关系时为关系的起点（解析时由架构台补，AI 可以不写） */
  module: string
  field: CiteField
  /** F5：引用关系时的关系 ID（field 为 relation） */
  relation?: string
}

/** F5：一条引用的读法——`{module, field}` 引模块的字段；`{relation}`（可带 field: relation）引一条关系；其余不收 */
export function readCitation(c: unknown): Citation | null {
  if (!c || typeof c !== 'object') return null
  const o = c as Record<string, unknown>
  if (typeof o.relation === 'string' && o.relation.trim()) return { module: typeof o.module === 'string' ? o.module : '', field: 'relation', relation: o.relation.trim() }
  if (typeof o.module === 'string' && o.field !== 'relation' && (CITE_FIELDS as readonly unknown[]).includes(o.field)) return { module: o.module, field: o.field as CiteField }
  return null
}

/** 问答卡的一段：推断的段标「推断」（DA-3） */
export interface AnswerPart {
  text: string
  inferred?: boolean
  cites?: Citation[]
}

/**
 * DL-57：问答卡里可以画的方案（DA-14）——label 是按钮上的短名（如「方案 C：按领域拆」），plan 是按这个方案要在草图上做什么（1–3 句）。
 * 页面每个方案给一个「画成设计稿」，点了以「按方案画」作为「改」的一轮输入
 */
export interface AnswerOption {
  label: string
  plan: string
}

/** DL-57：一张问答卡至多几个可画的方案（多出的丢掉） */
export const MAX_ANSWER_OPTIONS = 4

export interface AnswerBlock {
  kind: 'answer'
  parts: AnswerPart[]
  options?: AnswerOption[]
}

/** 梳理卡四组（DA-7）：对上 / 对不上 / 多（画了、代码里没有）/ 少（系统有、没画） */
export const DIGEST_GROUPS = ['matched', 'mismatched', 'extra', 'missing'] as const
export type DigestGroup = (typeof DIGEST_GROUPS)[number]

export interface DigestItem {
  /** 照片上读到的框或线 */
  label: string
  /** 对到的模块 */
  modules?: string[]
  note?: string
  /** 读得不确定（DA-7） */
  uncertain?: boolean
}

export interface DigestBlock {
  kind: 'digest'
  groups: Record<DigestGroup, DigestItem[]>
}

/**
 * 草图里「改」的产出（DA-6、DA-9、DL-21）：一串设计级编辑操作（与编辑器同一族，T2.1）、要撤回的号（「撤回 #3」由架构台做，DL-2）、一句话说明。
 * 协议这里只看块的形状（ops 是带 op 的对象）；每条操作的形状与「AI 不许出的操作」由改动项的模型（changes/ops.ts validateEditBlock）判，
 * 接入层收块时一起调——对话的模型挂在确认层下、只许依赖类型契约，不直接依赖编辑操作族（rules.yaml）。
 */
export interface EditBlock {
  kind: 'edit'
  /** 设计级编辑操作（DesignEditOp）；validateEditBlock 通过后才可按 DesignEditOp 用 */
  ops: { op: string; [k: string]: unknown }[]
  withdraw?: number[]
  summary?: string
}

/** 重讲的产出（DL-8）：讲法要求（一条一行）与按要求重新生成的题解 HTML；其他任何键都不许出现 */
export interface RenarrateBlock {
  kind: 'renarrate'
  module: string
  notes: string[]
  html: string
}

/**
 * 机制图（DA-6、DL-40）：一张自包含的内联 SVG 加一句说明，与问答卡同在一条回答里。
 * 协议只看形状；内容（脚本、外部资源、尺寸、data-arch 指向的模块）由 checkDiagram 判（DL-41），不合格只拒这一块、文字照常。
 */
export interface DiagramBlock {
  kind: 'diagram'
  svg: string
  caption: string
}

/**
 * DA-12、DL-52：没收下的一块（或不是协议的一行）——在原位说明，原文可展开看；of 是它自称的块种类（读不出为空）。
 * 只是记录：不应用、不写任何东西；随设计的转录照样落盘。
 */
export interface InvalidBlock {
  kind: 'invalid'
  of?: string
  error: string
  raw: string
}

/** 原文最多留这么多字（被拒原文页面上可展开看；超出截断） */
export const INVALID_RAW_LIMIT = 16_000
export const invalidBlock = (error: string, raw: string, of?: string): InvalidBlock => ({
  kind: 'invalid',
  ...(of ? { of } : {}),
  error,
  raw: raw.length > INVALID_RAW_LIMIT ? `${raw.slice(0, INVALID_RAW_LIMIT)}…（截断）` : raw,
})

/**
 * DL-63（ADR-0066）：交给人——AI 做不了、必须人来做的事，列成待办（DL-65 收紧：只收改动块做不了的设计改动与要人拍板的取舍，
 * 流程动作与认可后的实现工作不列）；
 * 每条一句话，可带去做的落点：文件（相对路径）、模块、草图（挂载点）或命令。页面在提议卡旁列出，带「去做」。
 */
export interface HandoffItem {
  text: string
  /** DL-70：设计目标的全文草稿（目标归人，页面给「采纳为目标」） */
  goal?: string
  file?: string
  module?: string
  sheet?: string
  command?: string
}

export interface HandoffBlock {
  kind: 'handoff'
  items: HandoffItem[]
}

/**
 * DL-80（R1，ADR-0069）：设计里的图解——给设计里的一个模块（target 为模块 ID）或整份设计（target 为 "_design"）生成的完整图解 HTML。
 * 协议只看形状；HTML 不写进 JSON 时紧跟原样 HTML 段（reader.ts）。判别与写盘见 dialogue/explainer.ts（DL-81）与接入层。
 */
export interface ExplainerBlock {
  kind: 'explainer'
  target: string
  html: string
}

/** DL-80：图解块 HTML 的上限 */
export const EXPLAINER_BLOCK_LIMIT = 256 * 1024

/** AP-74（ADR-0100）：说一说的三项回应（say 模式唯一的产出），结构见 say.ts */
export interface SayBlock {
  kind: 'say'
  response: import('./say').SayResponse
}

export type AgentBlock = SayBlock | AnswerBlock | DigestBlock | RenarrateBlock | EditBlock | DiagramBlock | HandoffBlock | ExplainerBlock | InvalidBlock

export type AgentEvent = { type: 'text'; text: string } | { type: 'block'; block: AgentBlock } | { type: 'done' }

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string }

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)
const isStr = (x: unknown): x is string => typeof x === 'string'

/** DL-11：一行 → 事件；空行返回 null（跳过） */
export function parseEventLine(line: string): Parsed<AgentEvent> | null {
  const t = line.trim()
  if (!t) return null
  let raw: unknown
  try {
    raw = JSON.parse(t)
  } catch {
    return { ok: false, error: `不是 JSON：${t.slice(0, 60)}` }
  }
  if (!isObj(raw)) return { ok: false, error: '事件不是对象' }
  if (raw.type === 'text') return isStr(raw.text) ? { ok: true, value: { type: 'text', text: raw.text } } : { ok: false, error: 'text 事件缺 text' }
  if (raw.type === 'done') return { ok: true, value: { type: 'done' } }
  if (raw.type === 'block') {
    const b = parseBlock(raw.block)
    return b.ok ? { ok: true, value: { type: 'block', block: b.value } } : b
  }
  return { ok: false, error: `不认识的事件类型：${String(raw.type)}` }
}

/** DL-11：结构化块的形状校验（只看形状；引用的模块存不存在由 resolveCitation 判，DL-13） */
export function parseBlock(raw: unknown): Parsed<AgentBlock> {
  if (!isObj(raw)) return { ok: false, error: '结构化块不是对象' }
  if (raw.kind === 'answer') {
    // DA-12：不合格的段（没有 text）与引用（字段不在表里、形状不对）各自丢掉，其余照常；一段都不剩才算这块不合法
    // DL-74：parts 之外的常见写法（paragraphs / text / content / body）按 parts 读
    const source = answerPartsSource(raw)
    if (!source.length) return { ok: false, error: '问答卡缺 parts' }
    const parts: AnswerPart[] = []
    for (const p0 of source) {
      const p: Record<string, unknown> | null = isStr(p0) ? { text: p0 } : isObj(p0) ? { ...p0, text: partText(p0) } : null
      if (!p || !isStr(p.text) || !p.text.trim()) continue
      const cites: Citation[] = Array.isArray(p.cites) ? p.cites.flatMap(c => readCitation(c) ?? []) : []
      parts.push({ text: p.text, ...(p.inferred === true ? { inferred: true } : {}), ...(cites.length ? { cites } : {}) })
    }
    if (!parts.length) return { ok: false, error: '问答卡的段都缺 text' }
    // DL-57：可画的方案——缺 label 或 plan 的那条丢掉，至多 MAX_ANSWER_OPTIONS 个
    const options: AnswerOption[] = (Array.isArray(raw.options) ? raw.options : [])
      .filter((o): o is AnswerOption => isObj(o) && isStr(o.label) && !!o.label.trim() && isStr(o.plan) && !!o.plan.trim())
      .slice(0, MAX_ANSWER_OPTIONS)
      .map(o => ({ label: o.label.trim(), plan: o.plan.trim() }))
    return { ok: true, value: { kind: 'answer', parts, ...(options.length ? { options } : {}) } }
  }
  if (raw.kind === 'digest') {
    if (!isObj(raw.groups)) return { ok: false, error: '梳理卡缺 groups' }
    const groups = {} as Record<DigestGroup, DigestItem[]>
    for (const g of DIGEST_GROUPS) {
      const list = raw.groups[g] ?? []
      if (!Array.isArray(list)) return { ok: false, error: `梳理卡的 ${g} 不是数组` }
      groups[g] = []
      for (const it of list) {
        if (!isObj(it) || !isStr(it.label)) return { ok: false, error: `梳理卡 ${g} 的条目缺 label` }
        if (it.modules !== undefined && !(Array.isArray(it.modules) && it.modules.every(isStr))) return { ok: false, error: 'modules 要是字符串数组' }
        groups[g].push({
          label: it.label,
          ...(it.modules ? { modules: it.modules as string[] } : {}),
          ...(isStr(it.note) ? { note: it.note } : {}),
          ...(it.uncertain === true ? { uncertain: true } : {}),
        })
      }
    }
    const extra = Object.keys(raw.groups).filter(k => !(DIGEST_GROUPS as readonly string[]).includes(k))
    if (extra.length) return { ok: false, error: `梳理卡只有四组，多出 ${extra.join('、')}` }
    return { ok: true, value: { kind: 'digest', groups } }
  }
  if (raw.kind === 'edit') {
    const list = raw.ops ?? []
    // DA-12：每条操作的形状由 splitEditBlock 逐条判（不合法的单条不应用、列进提议卡），这里只要求 ops 是数组
    if (!Array.isArray(list)) return { ok: false, error: '改动块：ops 要是数组' }
    const ops = { value: list as EditBlock['ops'] }
    if (raw.withdraw !== undefined && !(Array.isArray(raw.withdraw) && raw.withdraw.every(n => Number.isInteger(n) && n > 0)))
      return { ok: false, error: '改动块的 withdraw 要是号的数组' }
    if (raw.summary !== undefined && !isStr(raw.summary)) return { ok: false, error: '改动块的 summary 要是文字' }
    const extra = Object.keys(raw).filter(k => !['kind', 'ops', 'withdraw', 'summary'].includes(k))
    if (extra.length) return { ok: false, error: `改动块多出 ${extra.join('、')}` }
    const withdraw = (raw.withdraw as number[] | undefined) ?? []
    if (!ops.value.length && !withdraw.length) return { ok: false, error: '改动块既没有操作也没有要撤回的号' }
    return { ok: true, value: { kind: 'edit', ops: ops.value, ...(withdraw.length ? { withdraw } : {}), ...(isStr(raw.summary) ? { summary: raw.summary } : {}) } }
  }
  if (raw.kind === 'diagram') {
    // DL-40：形状不合只丢这一块（DA-12）；内容的检查（DL-41）同样只拒这一块，留给页面在回答到达时做
    if (!isStr(raw.svg) || !raw.svg.trim() || !isStr(raw.caption) || !raw.caption.trim()) return { ok: false, error: '机制图块要有 svg（内联 SVG 文字）与 caption（一句说明）' }
    const extra = Object.keys(raw).filter(k => !['kind', 'svg', 'caption'].includes(k))
    if (extra.length) return { ok: false, error: `机制图块多出 ${extra.join('、')}` }
    return { ok: true, value: { kind: 'diagram', svg: raw.svg, caption: raw.caption.trim() } }
  }
  if (raw.kind === 'explainer') {
    // DL-80：target 与 html 都要有；多出的键不收（DA-12：坏的只丢这一块）
    if (!isStr(raw.target) || !raw.target.trim()) return { ok: false, error: '图解块要有 target（模块 ID 或 _design）' }
    if (!isStr(raw.html) || !/<[a-zA-Z!]/.test(raw.html)) return { ok: false, error: '图解块要有 html（完整的图解 HTML）' }
    if (raw.html.length > EXPLAINER_BLOCK_LIMIT) return { ok: false, error: `图解 HTML 超过 ${EXPLAINER_BLOCK_LIMIT / 1024} KB` }
    const extra = Object.keys(raw).filter(k => !['kind', 'target', 'html'].includes(k))
    if (extra.length) return { ok: false, error: `图解块多出 ${extra.join('、')}` }
    return { ok: true, value: { kind: 'explainer', target: raw.target.trim(), html: raw.html } }
  }
  if (raw.kind === 'say') {
    // AP-74：说一说块——坏的条目只丢自己（parseSayResponse），三项都没有才整块不收
    const r = parseSayResponse(raw)
    return r.ok ? { ok: true, value: { kind: 'say', response: r.value } } : r
  }
  if (raw.kind === 'renarrate') {
    // 形状校验只认三个字段；多出的键（可能是事实字段）留给 DL-8 的判别说清原因，这里不吞
    if (!isStr(raw.module) || !isStr(raw.html) || !Array.isArray(raw.notes) || !raw.notes.every(isStr))
      return { ok: false, error: '重讲块要有 module、notes（字符串数组）、html' }
    return { ok: true, value: raw as unknown as RenarrateBlock }
  }
  if (raw.kind === 'handoff') {
    // DL-63：交给人的待办——每条要有 text，落点只认 file / module / sheet / command；不合格的那条丢掉、别的键不收（DA-12，坏的只丢自己）
    if (!Array.isArray(raw.items)) return { ok: false, error: '交给人块要有 items（至少一条）' }
    const items: HandoffItem[] = []
    for (const it of raw.items) {
      if (!isObj(it) || !isStr(it.text) || !it.text.trim()) continue
      const at = (k: 'file' | 'module' | 'sheet' | 'command') => (isStr(it[k]) && it[k].trim() ? { [k]: (it[k] as string).trim() } : {})
      // DL-70：目标草稿保留原样（多行），只去首尾空白
      const goal = isStr(it.goal) && it.goal.trim() ? { goal: it.goal.trim() } : {}
      items.push({ text: it.text.trim(), ...at('file'), ...at('module'), ...at('sheet'), ...at('command'), ...goal })
    }
    if (!items.length) return { ok: false, error: '交给人块要有 items（至少一条带 text）' }
    const extra = Object.keys(raw).filter(k => !['kind', 'items'].includes(k))
    if (extra.length) return { ok: false, error: `交给人块多出 ${extra.join('、')}` }
    return { ok: true, value: { kind: 'handoff', items } }
  }
  return { ok: false, error: `不认识的结构化块：${String(raw.kind)}` }
}

/** DL-74：段文字的别名——text 之外认 content、body */
const partText = (p: Record<string, unknown>): unknown => [p.text, p.content, p.body].find(x => isStr(x) && x.trim())

/** DL-74：问答卡的段从哪里读——parts，没有时 paragraphs / text / content / body（字符串即一段，字符串或对象数组每项一段） */
function answerPartsSource(raw: Record<string, unknown>): unknown[] {
  for (const k of ['parts', 'paragraphs', 'text', 'content', 'body']) {
    const v = raw[k]
    if (Array.isArray(v) && v.length) return v
    if (isStr(v) && v.trim()) return [v]
  }
  return []
}

/**
 * DL-75：读不了的问答卡按原文显示——从被拒的原文（一行 JSON 或一块）里按出现顺序取出全部文字字段（跳过 kind、type、module、field 等标识），
 * 用空行连起来当 Markdown；原文不是 JSON 时就是原文本身
 */
export function answerFallbackText(raw: string): string {
  let v: unknown
  try {
    v = JSON.parse(raw)
  } catch {
    return raw.trim()
  }
  const skip = new Set(['kind', 'type', 'module', 'field', 'of', 'id', 'sheet', 'file', 'command'])
  const out: string[] = []
  const walk = (x: unknown, key?: string) => {
    if (isStr(x)) {
      if (!(key && skip.has(key)) && x.trim()) out.push(x.trim())
    } else if (Array.isArray(x)) x.forEach(y => walk(y, key))
    else if (isObj(x)) for (const [k, y] of Object.entries(x)) walk(y, k)
  }
  walk(v)
  return out.length ? out.join('\n\n') : raw.trim()
}

/**
 * DL-74：读回的旧转录里，按旧读法记成 invalid 的问答卡（如写成 paragraphs 的）按今天的读法再读一次，读得出就换回问答卡；其余原样
 */
export function reviveBlock(b: AgentBlock): AgentBlock {
  if (b.kind !== 'invalid' || b.of !== 'answer') return b
  let raw: unknown
  try {
    raw = JSON.parse(b.raw)
  } catch {
    return b
  }
  const block = isObj(raw) && raw.type === 'block' ? raw.block : raw
  const r = parseBlock(block)
  return r.ok && r.value.kind === 'answer' ? r.value : b
}
