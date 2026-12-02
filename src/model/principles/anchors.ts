/**
 * 来源段落的锚点与双向指纹（ADR-0101；AN-1–AN-8、EV-22）。纯函数：文档原文由接入层读（vite/readDocs.ts），这里只切段、算指纹、判状态。
 *
 * - 段（AN-1）：空行分隔的块；代码块整块一段；**表格每一行一段**（首格为行键，领域规则用它）；标题行不算段，段号按标题下从 1 数。
 * - 指纹（AN-2）：NFC、去行首尾空白、连续空白并成一个、去 `*` `_` `` ` `` 后的 sha1 前 12 位。
 * - 定位（AN-3）：整篇找同指纹的段（挪了位置照样找到）→ 按标题路径 + 段号取（指纹不同 = 漂移）→ 都找不到 = 失效。
 * - 双向（AN-4、AN-5）：fp ≠ 段落现在的指纹 → anchor.drift（文档改了，结论待复核）；
 *   conclusionFp ≠ 结论现行版文字的指纹 → anchor.doc-behind（结论改了、活文档没跟）；只读来源（sources.readonly）不报 doc-behind。
 */
import { matchRef } from '../source'
import { conclusionLabel, type SourceAnchor } from '../contracts/principles'
import type { Issue, ModelIndex } from '../types'
import { principlesOf, type PrincipleFinding } from './check'
import { currentVersion, latestVersion } from './index'
import { sha1Hex } from './sha1'

/** EV-22：标题路径各级的连接符（空格 + U+203A + 空格） */
export const HEADING_JOIN = ' › '

export interface DocParagraph {
  heading: string[]
  /** 标题下第几段（从 1 起） */
  para: number
  /** 原文（多行原样） */
  text: string
  /** 起始行号（从 1 起） */
  line: number
  /** 表格行的首格（领域规则的行键） */
  rule?: string
  fp: string
}

/** AN-2：段落 / 结论文字的指纹 */
export function anchorFingerprint(text: string): string {
  const norm = text
    .normalize('NFC')
    .split(/\r?\n/)
    .map(l => l.trim())
    .join(' ')
    .replace(/[*_`]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  return sha1Hex(norm).slice(0, 12)
}

const isSeparatorRow = (line: string) => /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line.trim())
const firstCell = (line: string) =>
  line
    .trim()
    .replace(/^\|/, '')
    .split('|')[0]
    .replace(/[*_`]/g, '')
    .trim()

/** AN-1：切段 */
export function paragraphsOf(md: string): DocParagraph[] {
  const lines = md.split(/\r?\n/)
  const out: DocParagraph[] = []
  const stack: { level: number; text: string }[] = []
  let counter = 0
  let block: string[] = []
  let blockLine = 0
  const heading = () => stack.map(h => h.text)
  const emit = (text: string, line: number, rule?: string) => {
    counter++
    out.push({ heading: heading(), para: counter, text, line, ...(rule ? { rule } : {}), fp: anchorFingerprint(text) })
  }
  const flush = () => {
    if (block.length) emit(block.join('\n'), blockLine)
    block = []
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const fence = /^\s*(```|~~~)/.exec(line)
    if (fence) {
      flush()
      const start = i
      const body = [line]
      for (i++; i < lines.length; i++) {
        body.push(lines[i])
        if (lines[i].trim().startsWith(fence[1])) break
      }
      emit(body.join('\n'), start + 1)
      continue
    }
    const h = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line)
    if (h) {
      flush()
      const level = h[1].length
      while (stack.length && stack[stack.length - 1].level >= level) stack.pop()
      stack.push({ level, text: h[2].trim() })
      counter = 0
      continue
    }
    if (!line.trim()) {
      flush()
      continue
    }
    if (line.trim().startsWith('|')) {
      flush()
      if (!isSeparatorRow(line)) emit(line, i + 1, firstCell(line) || undefined)
      continue
    }
    if (!block.length) blockLine = i + 1
    block.push(line)
  }
  flush()
  return out
}

/** EV-22：锚点写法 `sd:<文档>#<标题路径>~<段号>` 或 `sd:<文档>#rule:<编号>` */
export function sdAnchor(a: Pick<SourceAnchor, 'doc' | 'heading' | 'para' | 'rule'>): string {
  if (a.rule) return `sd:${a.doc}#rule:${a.rule}`
  return `sd:${a.doc}#${(a.heading ?? []).join(HEADING_JOIN)}~${a.para ?? 1}`
}

/** 解析 `[sd:]<文档>#<标题路径>[~<段号>|/<段号>]` 或 `#rule:<编号>`；段号缺省 1 */
export function parseSdAnchor(text: string): { doc: string; heading?: string[]; para?: number; rule?: string } | null {
  const s = text.replace(/^sd:/, '')
  const at = s.indexOf('#')
  if (at <= 0) return null
  const doc = s.slice(0, at)
  const rest = s.slice(at + 1)
  const rule = /^rule:(.+)$/.exec(rest)
  if (rule) return { doc, rule: rule[1].trim() }
  const m = /^(.*?)(?:[~/](\d+))?$/.exec(rest)!
  const heading = m[1] ? m[1].split(/\s*›\s*/).map(x => x.trim()) : []
  return { doc, heading, para: m[2] ? Number(m[2]) : 1 }
}

const sameHeading = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, i) => x === b[i])
/** 锚点的标题路径可以只写最后几级：按尾部对齐 */
const headingMatches = (full: readonly string[], anchor: readonly string[]) =>
  sameHeading(full, anchor) || (anchor.length > 0 && full.length >= anchor.length && sameHeading(full.slice(-anchor.length), anchor))

/** AN-3：按标题路径 + 段号取段（标题路径按尾部对齐：锚点可以只写最后几级） */
export function paragraphAt(paras: readonly DocParagraph[], heading: readonly string[], para = 1): DocParagraph | undefined {
  return paras.find(p => p.para === para && sameHeading(p.heading, heading)) ?? paras.find(p => p.para === para && headingMatches(p.heading, heading))
}

export type AnchorState = 'ok' | 'drift' | 'doc-behind' | 'missing'

export interface AnchorLocation {
  status: 'ok' | 'drift' | 'missing'
  paragraph?: DocParagraph
  /** 指纹在别处找到（段挪了位置）：新的位置 */
  moved?: { heading: string[]; para: number } | null
}

/** AN-3：在一篇文档里定位一个锚点 */
export function locateAnchor(paras: readonly DocParagraph[], a: SourceAnchor): AnchorLocation {
  if (a.rule) {
    const row = paras.find(p => p.rule === a.rule)
    if (!row) return { status: 'missing' }
    return { status: row.fp === a.fp ? 'ok' : 'drift', paragraph: row, moved: null }
  }
  const heading = a.heading ?? []
  const para = a.para ?? 1
  const same = paras.find(p => p.fp === a.fp)
  if (same) {
    const here = headingMatches(same.heading, heading) && same.para === para
    return { status: 'ok', paragraph: same, moved: here ? null : { heading: same.heading, para: same.para } }
  }
  const at = paragraphAt(paras, heading, para)
  return at ? { status: 'drift', paragraph: at, moved: null } : { status: 'missing' }
}

export interface AnchorStatus {
  /** 锚点所在：`cl:<结论>`、`pr:<原则>`、`go:<目标>` */
  owner: string
  /** 第几个来源（从 0 起） */
  k: number
  anchor: string
  status: AnchorState
  /** 来源（只读）：不报 doc-behind（AN-5、AN-6） */
  readonly: boolean
  fp: { stored: string; now: string | null }
  /** 只有结论有 */
  conclusionFp: { stored: string | null; now: string } | null
  moved: { heading: string[]; para: number } | null
  /** 待办锚点 `t:anchor.<状态>:<所在>:<k>`（EV-23）；ok 时没有 */
  todo: string | null
  /** 文档里那一段（定位到时） */
  paragraph?: { text: string; line: number }
}

export interface AnchorCheck {
  anchors: AnchorStatus[]
  summary: { ok: number; drift: number; docBehind: number; missing: number }
  /** 读不到的文档（AN-9：与代码事实同口径报 source.missing，这些文档上的锚点不判） */
  unreadable: string[]
}

/** 结论现行版文字的指纹（没有现行版时取最新一版） */
export function conclusionFingerprint(c: { versions: { v: number; text: string; state: string }[] }): string {
  const v = currentVersion(c as never) ?? latestVersion(c as never)
  return anchorFingerprint(v?.text ?? '')
}

/**
 * R-13：`anchor check` / `GET /api/anchors` 的文档 → reworkList 的 anchors 输入（页面与命令行同一个 checkAnchors，一件事一个数）。
 * 文档头等别的字段忽略；缺 unreadable 按空。
 */
export const anchorCheckOf = (doc: { anchors: AnchorCheck['anchors']; summary: AnchorCheck['summary']; unreadable?: string[] }): AnchorCheck => ({
  anchors: doc.anchors,
  summary: doc.summary,
  unreadable: doc.unreadable ?? [],
})

/** 某个文档是不是只读来源 */
export const isReadonlyDoc = (readonly: readonly string[], doc: string) => readonly.some(g => matchRef(g, doc))

/**
 * AN-7：全部锚点的状态。docs：文档路径 → 原文（读不到为 null；没给的文档也算读不到）。
 * `onlyDoc` 只看一篇（`anchor check --doc`）。
 */
export function checkAnchors(index: Pick<ModelIndex, 'principles'>, docs: ReadonlyMap<string, string | null>, onlyDoc?: string): AnchorCheck {
  const p = index.principles
  const out: AnchorStatus[] = []
  const unreadable = new Set<string>()
  const parsed = new Map<string, DocParagraph[]>()
  const parasOf = (doc: string) => {
    if (!parsed.has(doc)) {
      const text = docs.get(doc)
      if (typeof text === 'string') parsed.set(doc, paragraphsOf(text))
    }
    return parsed.get(doc)
  }
  const owners: { owner: string; source: SourceAnchor[]; cfp: string | null }[] = p
    ? [
        ...[...p.goals.values()].map(g => ({ owner: `go:${g.id}`, source: g.source ?? [], cfp: null })),
        ...[...p.principles.values()].map(x => ({ owner: `pr:${x.id}`, source: x.source ?? [], cfp: null })),
        ...[...p.conclusions.values()].map(c => ({ owner: `cl:${c.id}`, source: c.source ?? [], cfp: conclusionFingerprint(c) })),
      ]
    : []
  for (const o of owners)
    o.source.forEach((a, k) => {
      if (onlyDoc && a.doc !== onlyDoc) return
      const paras = parasOf(a.doc)
      if (!paras) {
        unreadable.add(a.doc)
        return
      }
      const loc = locateAnchor(paras, a)
      const ro = isReadonlyDoc(p?.readonly ?? [], a.doc) || !!p?.sources.some(s => s.doc === a.doc && s.fate === 'replaced')
      const behind = o.cfp !== null && !ro && loc.status === 'ok' && !!a.conclusionFp && a.conclusionFp !== o.cfp
      const status: AnchorState = behind ? 'doc-behind' : loc.status
      out.push({
        owner: o.owner,
        k,
        anchor: sdAnchor(a),
        status,
        readonly: ro,
        fp: { stored: a.fp, now: loc.paragraph?.fp ?? null },
        conclusionFp: o.cfp !== null ? { stored: a.conclusionFp ?? null, now: o.cfp } : null,
        moved: loc.moved ?? null,
        todo: status === 'ok' ? null : `t:anchor.${status}:${o.owner}:${k}`,
        ...(loc.paragraph ? { paragraph: { text: loc.paragraph.text, line: loc.paragraph.line } } : {}),
      })
    })
  const n = (s: AnchorState) => out.filter(x => x.status === s).length
  return { anchors: out, summary: { ok: n('ok'), drift: n('drift'), docBehind: n('doc-behind'), missing: n('missing') }, unreadable: [...unreadable] }
}

/** 锚点种类的人话 */
const ownerName = (index: Pick<ModelIndex, 'principles'>, owner: string): string => {
  const [kind, id] = [owner.slice(0, 2), owner.slice(3)]
  const p = index.principles
  if (kind === 'cl') return `结论 ${conclusionLabel(id)}${p?.conclusions.get(id) ? `「${p.conclusions.get(id)!.name}」` : ''}`
  if (kind === 'pr') return `原则「${p?.principles.get(id)?.name ?? id}」`
  return `目标「${p?.goals.get(id)?.name ?? id}」`
}

/** 锚点的待办（AN-5，待确认）：drift 与 doc-behind 各一件；missing 是错误，走 anchorIssues */
export function anchorFindings(index: Pick<ModelIndex, 'principles'>, check: AnchorCheck): PrincipleFinding[] {
  const p = index.principles
  if (!p) return []
  return check.anchors
    .filter(a => a.status === 'drift' || a.status === 'doc-behind')
    .map(a => {
      const id = a.owner.slice(3)
      const principles = a.owner.startsWith('pr:') ? [id] : a.owner.startsWith('cl:') ? principlesOf(p, id) : []
      const who = ownerName(index, a.owner)
      return {
        kind: a.status === 'drift' ? ('anchor.drift' as const) : ('anchor.doc-behind' as const),
        key: a.todo!.slice(2),
        owner: a.owner,
        module: null,
        ...(a.owner.startsWith('cl:') ? { conclusion: id } : {}),
        principles,
        text: a.status === 'drift' ? `${who}的来源改过了，待复核（${a.anchor.replace(/^sd:/, '')}）` : `${who}修订了，活文档那段还没跟（${a.anchor.replace(/^sd:/, '')}）`,
      }
    })
}

/** lint:model：锚点失效是错误（anchor.missing），漂移两种是提醒；读不到的文档报 source.missing（AN-9） */
export function anchorIssues(index: Pick<ModelIndex, 'principles'>, check: AnchorCheck): Issue[] {
  const out: Issue[] = []
  for (const a of check.anchors) if (a.status === 'missing') out.push({ severity: 'error', code: 'anchor.missing', message: `${ownerName(index, a.owner)}的来源锚点找不到：${a.anchor.replace(/^sd:/, '')}（AN-3）` })
  for (const f of anchorFindings(index, check)) out.push({ severity: 'warning', code: f.kind, message: f.text })
  for (const d of check.unreadable) out.push({ severity: 'error', code: 'source.missing', message: `读不到来源文档 ${d}（AN-9，源码在本地是前提）` })
  return out
}

/** AN-7 `anchor locate`：一段原文与从它抽出的结论（指纹或位置对得上的锚点） */
export function locateParagraph(
  index: Pick<ModelIndex, 'principles'>,
  paras: readonly DocParagraph[],
  query: { doc: string; heading?: string[]; para?: number; rule?: string },
): { paragraph: { text: string; line: number; heading: string[]; para: number } | null; conclusions: { id: string; version?: number; status?: string }[] } {
  const p = index.principles
  const at = query.rule ? paras.find(x => x.rule === query.rule) : paragraphAt(paras, query.heading ?? [], query.para ?? 1)
  if (!at) return { paragraph: null, conclusions: [] }
  const conclusions: { id: string; version?: number; status?: string }[] = []
  for (const c of p?.conclusions.values() ?? []) {
    const hit = (c.source ?? []).some(a => a.doc === query.doc && locateAnchor(paras, a).paragraph === at)
    if (hit) conclusions.push({ id: c.id, ...(currentVersion(c) ? { version: currentVersion(c)!.v } : {}), ...(p?.statusOf(c.id) ? { status: p.statusOf(c.id) } : {}) })
  }
  return { paragraph: { text: at.text, line: at.line, heading: at.heading, para: at.para }, conclusions }
}

/** 一处锚点的建议值（回填时用，04 §3.12「指纹由命令行算」）：按位置取段，给 fp；结论另给 conclusionFp */
export function suggestAnchor(paras: readonly DocParagraph[], q: { doc: string; heading?: string[]; para?: number; rule?: string }, conclusionText?: string): SourceAnchor | null {
  const at = q.rule ? paras.find(x => x.rule === q.rule) : paragraphAt(paras, q.heading ?? [], q.para ?? 1)
  if (!at) return null
  const base: SourceAnchor = q.rule ? { doc: q.doc, rule: q.rule, fp: at.fp } : { doc: q.doc, heading: at.heading, para: at.para, fp: at.fp }
  return conclusionText !== undefined ? { ...base, conclusionFp: anchorFingerprint(conclusionText) } : base
}
