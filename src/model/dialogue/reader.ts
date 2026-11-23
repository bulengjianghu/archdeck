/**
 * 薄协议的逐行读法（DA-12、DL-52、DL-53，ADR-0065）：接入层把子进程的输出一行一行喂进来，读出事件。
 * - 坏块只丢自己：形状不合法的块换成一块 invalid（原因 + 原文），整行不是协议（不是 JSON、事件类型不认识）也记成一块 invalid、只丢这一行；
 *   一轮从不因为某一块整轮拒绝（崩溃、超时、停止另说，接入层管）。
 * - 机制图的 SVG 不靠手工转义（DL-53）：机制图块不写 svg 字段时，后面紧跟的原样 SVG 段（`<svg` 起、`</svg>` 止，可跨多行，
 *   真实 claude 的适配器把它翻成文本片段也认）就是它的 svg；仍把 SVG 写进 JSON、转义写错的（实测：`\"` 与 `"` 混用）按机制图兜底修一次。
 * - 图解的 HTML 同理（DL-80）：图解块不写 html 字段时，后面紧跟的原样 HTML 段（`<!doctype html` 或 `<html` 起、`</html>` 止）就是它的 html。
 * 纯逻辑、有状态（一轮一个），不碰进程与文件。
 */
import { DIAGRAM_LIMITS } from './diagram'
import { EXPLAINER_BLOCK_LIMIT, invalidBlock, parseBlock, type AgentBlock, type AgentEvent } from './protocol'

/**
 * 跟在块后面的原样段（DL-53 机制图的 SVG；DL-80 图解的 HTML）：块不写这个字段时，下一行起的原样文字就是它。
 * start 找段的开头（返回位置，找不到为 -1），end 是段的结束标记（含在段里，取最后一次出现前的第一次出现）。
 */
interface RawSegment {
  field: 'svg' | 'html'
  start: (text: string) => number
  end: RegExp
  limit: number
  what: string
}
const SEGMENTS: Record<string, RawSegment> = {
  diagram: { field: 'svg', start: t => t.indexOf('<svg'), end: /<\/svg>/, limit: DIAGRAM_LIMITS.bytes * 2, what: '机制图的 SVG 段' },
  explainer: { field: 'html', start: t => t.search(/<!doctype\s+html|<html[\s>]/i), end: /<\/html\s*>/i, limit: EXPLAINER_BLOCK_LIMIT * 2, what: '图解的 HTML 段' },
}

export interface ProtocolReader {
  /** 喂一行（不含换行）；返回这一行读出的事件（可能为空：空行、机制图正在收 SVG 段） */
  feed(line: string): AgentEvent[]
  /** 输出结束：收尾没收完的 SVG 段 */
  end(): AgentEvent[]
}

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)
const kindOf = (x: unknown) => (isObj(x) && typeof x.kind === 'string' ? x.kind : undefined)
const block = (b: AgentBlock): AgentEvent => ({ type: 'block', block: b })

/** 块的形状校验；不合法 → invalid（原文是这一行） */
function checked(raw: unknown, line: string): AgentBlock {
  const r = parseBlock(raw)
  return r.ok ? r.value : invalidBlock(r.error, line, kindOf(raw))
}

/**
 * DL-53 兜底：把 SVG 写进 JSON、转义写错的机制图行（整行不是 JSON 但看得出是机制图）——取 `<svg` 到最后一个 `</svg>` 当原文、
 * 去掉一层转义（`\"`、`\n`、`\/`、`\\`），说明按 JSON 字符串读；读不出说明或 SVG 为 null。
 */
export function repairDiagramLine(line: string): { kind: 'diagram'; svg: string; caption: string } | null {
  if (!/"kind"\s*:\s*"diagram"/.test(line)) return null
  const start = line.indexOf('<svg')
  const end = line.lastIndexOf('</svg>')
  if (start < 0 || end < start) return null
  const svg = line
    .slice(start, end + '</svg>'.length)
    .replace(/\\(["/\\n])/g, (_, c: string) => (c === 'n' ? '\n' : c))
  // 说明在 SVG 之外找（SVG 前后各找一次）
  const outside = line.slice(0, start) + line.slice(end)
  const m = /"caption"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(outside)
  if (!m) return null
  let caption: string
  try {
    caption = JSON.parse(`"${m[1]}"`) as string
  } catch {
    return null
  }
  return { kind: 'diagram', svg, caption }
}

export function createProtocolReader(): ProtocolReader {
  /** 正在收原样段的块（不带 svg / html 的那一行）、段的规则与已收到的文字 */
  let pending: { block: Record<string, unknown>; line: string; seg: RawSegment; text: string } | null = null

  const flushPending = (why?: string): AgentEvent[] => {
    if (!pending) return []
    const p = pending
    pending = null
    const kind = p.seg.field === 'svg' ? 'diagram' : 'explainer'
    return [block(invalidBlock(why ?? `${p.seg.what}没写完`, `${p.line}\n${p.text}`.trim(), kind))]
  }

  /** 收原样段：吃下这段文字返回读出的事件；不是段（段没开始就来了别的）返回 false */
  const takeSegment = (text: string): AgentEvent[] | false => {
    const p = pending!
    const piece = text.endsWith('\n') ? text : `${text}\n`
    if (!p.text) {
      const t = text.trim()
      if (!t || t.startsWith('```')) return []
      const at = p.seg.start(piece)
      if (at < 0) return false
      p.text = piece.slice(at)
    } else p.text += piece
    const close = p.seg.end.exec(p.text)
    if (close) {
      const body = p.text.slice(0, close.index + close[0].length)
      const b = p.block
      pending = null
      return [block(checked({ ...b, [p.seg.field]: body }, `${JSON.stringify(b)}\n${body}`))]
    }
    if (p.text.length > p.seg.limit) return flushPending(`${p.seg.what}太长，一直没有结束标记`)
    return []
  }

  function feed(line: string): AgentEvent[] {
    const t = line.trim()
    let raw: unknown
    let json = false
    if (t.startsWith('{')) {
      try {
        raw = JSON.parse(t)
        json = true
      } catch {
        /* 下面按「不是 JSON」处理 */
      }
    }
    // 正在收原样段：原样的行与文本片段都算段里的文字
    if (pending) {
      const text = json && isObj(raw) && raw.type === 'text' && typeof raw.text === 'string' ? raw.text : json ? null : line
      if (text !== null) {
        const r = takeSegment(text)
        if (r !== false) return r
      }
      // 段没开始就来了别的：这块没写成，接着按普通的一行读
      const what = pending.seg.field === 'svg' ? '机制图块后面没有跟 SVG 段（也没写 svg 字段）' : '图解块后面没有跟 HTML 段（也没写 html 字段）'
      return [...flushPending(what), ...(t ? feed(line) : [])]
    }
    if (!t) return []
    if (!json) {
      const fixed = repairDiagramLine(t)
      if (fixed) return [block(checked(fixed, t))]
      return [block(invalidBlock('这一行不是协议（不是 JSON），已丢', t))]
    }
    if (!isObj(raw)) return [block(invalidBlock('这一行不是协议（不是对象），已丢', t))]
    if (raw.type === 'text') return typeof raw.text === 'string' ? [{ type: 'text', text: raw.text }] : []
    if (raw.type === 'done') return [{ type: 'done' }]
    if (raw.type === 'block') {
      const b = raw.block
      // DL-53、DL-80：不带 svg 的机制图块、不带 html 的图解块——后面跟原样段
      const seg = isObj(b) && typeof b.kind === 'string' ? SEGMENTS[b.kind] : undefined
      if (isObj(b) && seg && b[seg.field] === undefined) {
        pending = { block: b, line: t, seg, text: '' }
        return []
      }
      return [block(checked(b, t))]
    }
    return [block(invalidBlock(`这一行不是协议（不认识的事件类型：${String(raw.type)}），已丢`, t))]
  }

  return {
    feed,
    end: () => (pending ? flushPending(pending.seg.field === 'svg' ? '机制图的 SVG 段没写完（没有 </svg>）' : '图解的 HTML 段没写完（没有 </html>）') : []),
  }
}
