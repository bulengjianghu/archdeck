/**
 * 设计里的图解（R1，ADR-0069，EX-11–EX-18）：设计阶段为设计里的模块与整份设计生成的图解。
 * - 存放（EX-11）：`designs/<设计>/explainers/<模块 ID>.html` 与设计图解 `_design.html`；AI 拥有、不登记指纹、不进 lint:model。
 * - 显示（EX-12、EX-13）：选中非根模块看它的图解，设计根或没有选中模块看设计图解；设计里没有时回落到当前版本的图解（标「当前版本」）。
 * - 引用（EX-14）按设计的索引解析；依据（EX-15）记在 arch-basis（d1），设计里的模块改了职责或关系即「可能过期」。
 * - 归档（EX-16）：模块图解复制到当前版本 explainers/，同名不覆盖。
 * 换一个前端（命令行归档、上下文包）这些照样要，所以在模型层。
 */
import { notesDigest, type DesignNotes } from '../design/notes'
import { hash64 } from '../review/hash'
import type { ModelIndex } from '../types'
import { basisEntries, basisHash, diffBasis, formatBasis, parseBasis } from './basis'
import { htmlRefs, explainerOf } from './lookup'
import { readBasisMeta, writeBasisMeta } from './html'
import { BASIS_META, EXPLAINERS_DIR, type BasisChange, type ExplainerBasis, type ExplainerRef } from './types'

/** EX-11：设计图解的保留目标名（文件 `_design.html`） */
export const DESIGN_EXPLAINER = '_design'
/** EX-15：设计里的图解的依据版本（与当前版本的 v1 区分：当前版本读到 d1 当作「未记录依据」） */
export const DESIGN_BASIS_VERSION = 'd1'

/** EX-11：目标名——设计图解，或文件名安全的模块 ID（不许路径分隔、不许以点开头） */
export const isDesignExplainerTarget = (t: unknown): t is string =>
  typeof t === 'string' && (t === DESIGN_EXPLAINER || /^[A-Za-z0-9][\w.:-]{0,199}$/.test(t))

/** EX-11：设计目录里图解文件的相对路径（相对设计目录） */
export const designExplainerFile = (target: string): string => `${EXPLAINERS_DIR}/${target}.html`

/** EX-11：设计目录下 explainers/ 里的一个文件名 → 目标；不是图解文件为 null（讲法要求 .notes.md 等不算） */
export function designExplainerTargetOf(fileName: string): string | null {
  const m = /^(.+)\.html$/i.exec(fileName)
  return m && !fileName.includes('/') && isDesignExplainerTarget(m[1]) ? m[1] : null
}

/** EX-17：设计里有图解的模块 ID 集合（不含设计图解）——给认可前检查单的「没有图解的新模块」（03 §2.3） */
export function designExplainerModules(files: Readonly<Record<string, string>> | null | undefined): Set<string> {
  return new Set(Object.keys(files ?? {}).filter(t => t !== DESIGN_EXPLAINER))
}

/** EX-12：草图里「图解」标签的目标——选中非根模块为它，设计根、没有选中模块（含选中关系等别的对象）为设计图解 */
export function designExplainerTarget(selection: { kind: string; id?: string } | null | undefined, rootId: string): string {
  return selection?.kind === 'module' && selection.id && selection.id !== rootId ? selection.id : DESIGN_EXPLAINER
}

const short = (text: string) => hash64(text).slice(0, 8)
const norm = (s: string | undefined) => (s ?? '').replace(/\s+/g, ' ').trim()

/**
 * EX-15：设计里的图解的依据——
 * 模块：EX-6 的依据（本模块的确认摘要与 summary / invariants、直接子模块的、子模块之间的关系）加本模块自己的关系（有一端是它）；
 * 设计图解：设计索引里每个模块的名称、父模块与职责，加全部关系。目标不在设计里为 null。
 */
export function designBasis(index: ModelIndex, target: string): ExplainerBasis | null {
  const items: Record<string, string> = {}
  const rel = (id: string) => {
    const r = index.relations.get(id)!
    items[`rel:${id}`] = short(JSON.stringify([r.type, r.from, r.to, norm(r.purpose)]))
  }
  if (target === DESIGN_EXPLAINER) {
    for (const m of index.modules.values()) items[`${m.id}#place`] = short(JSON.stringify([m.parentId, norm(m.name), norm(m.responsibility ?? m.summary)]))
    for (const id of index.relations.keys()) rel(id)
  } else {
    if (!index.modules.has(target)) return null
    for (const [k, v] of basisEntries(index, target)) items[k] = short(v)
    for (const id of [...(index.outRelations.get(target) ?? []), ...(index.inRelations.get(target) ?? [])]) if (index.relations.has(id)) rel(id)
  }
  return { hash: basisHash(items), items }
}

/** EX-15：一份设计图解的依据状态 */
export interface DesignExplainerStatus {
  recorded: ExplainerBasis | null
  current: ExplainerBasis | null
  changes: BasisChange[]
  /** 可能过期：记录与现在不一致、没有记录、或目标已不在设计里 */
  stale: boolean
  /** 目标模块已不在设计里 */
  gone: boolean
}

export function designExplainerStatus(index: ModelIndex, target: string, html: string): DesignExplainerStatus {
  const recorded = parseBasis(readBasisMeta(html), DESIGN_BASIS_VERSION)
  const current = designBasis(index, target)
  const changes = recorded && current ? diffBasis(index, recorded, current) : []
  return { recorded, current, changes, gone: !current, stale: !current || !recorded || recorded.hash !== current.hash }
}

/** EX-15：写入设计图解前盖上现在的依据（目标不在设计里时原样返回） */
export function stampDesignBasis(index: ModelIndex, target: string, html: string): string {
  const b = designBasis(index, target)
  return b ? writeBasisMeta(html, formatBasis(b, DESIGN_BASIS_VERSION)) : html
}

/** EX-16：去掉 arch-basis（设计的依据搬到当前版本不成立，按「未记录依据」核对） */
export function stripBasisMeta(html: string): string {
  return html.replace(new RegExp(`[ \\t]*<meta\\b[^>]*\\bname\\s*=\\s*["']${BASIS_META}["'][^>]*>\\n?`, 'i'), '')
}

/** EX-13：「图解」标签在设计里显示哪一份 */
export type DesignExplainerView =
  | { source: 'design'; target: string; html: string; refs: Record<string, ExplainerRef>; status: DesignExplainerStatus }
  | { source: 'current'; target: string; html: string; refs: Record<string, ExplainerRef> }
  | { source: 'none'; target: string }

export interface DesignExplainerInput {
  /** 设计的索引（会话里的各张草图） */
  design: ModelIndex
  /** 设计里的图解：目标 → HTML */
  files: Readonly<Record<string, string>>
  /** 当前版本（带它的图解）；没有时不回落 */
  current: ModelIndex | null
}

/**
 * EX-14：引用按设计的索引解析（新模块也能点）——设计里有的按 EX-2 填，只在当前版本有的也给名称（不在设计里的划删除线由页面做：这里不列）；
 * 「图解 ›」看设计里或当前版本里有没有它的图解
 */
export function designRefs(input: DesignExplainerInput, html: string, self: string | null): Record<string, ExplainerRef> {
  const refs = htmlRefs(input.design, html, self)
  for (const [id, r] of Object.entries(refs))
    r.explainer = id !== self && (id in input.files || (!!input.current && (input.current.modules.has(id) || id === input.current.rootId) && !!explainerOf(input.current, id)))
  return refs
}

/** EX-13：设计里的优先；没有时模块回落到当前版本的图解（设计图解不回落）；都没有为 none */
export function resolveDesignExplainer(input: DesignExplainerInput, target: string): DesignExplainerView {
  const own = input.files[target]
  if (own !== undefined) return { source: 'design', target, html: own, refs: designRefs(input, own, target), status: designExplainerStatus(input.design, target, own) }
  const cur = input.current
  if (target !== DESIGN_EXPLAINER && cur && cur.modules.has(target)) {
    const p = explainerOf(cur, target)
    const html = p ? cur.model.explainers?.[p] : undefined
    if (html !== undefined) return { source: 'current', target, html, refs: designRefs(input, html, target) }
  }
  return { source: 'none', target }
}

/**
 * EX-19：设计图解引用设计记录（R5，notes.yaml）——`data-note="<条目 id>"` 的元素悬停显示记录原文（空元素填入原文）；
 * 条目 id → 一行（与上下文包同一写法 notesDigest）。记录里没有的 id 显示时划删除线
 */
export function noteRefs(notes: DesignNotes | null | undefined): Record<string, string> {
  if (!notes) return {}
  const ids = [...notes.decisions, ...notes.lineage, ...notes.open].map(x => x.id)
  const lines = notesDigest(notes)
  return Object.fromEntries(ids.map((id, k) => [id, lines[k]]))
}

/** EX-16：归档时图解的去向——复制、同名已有不覆盖、模块不在当前版本不复制 */
export interface ExplainerCopyPlan {
  copy: { module: string; file: string; html: string }[]
  /** 当前版本已有同名图解（不覆盖） */
  kept: string[]
  /** 模块不在当前版本（没实现或改了 ID） */
  skipped: string[]
}

export function explainerCopyPlan(files: Readonly<Record<string, string>>, current: ModelIndex): ExplainerCopyPlan {
  const out: ExplainerCopyPlan = { copy: [], kept: [], skipped: [] }
  const have = current.model.explainers ?? {}
  for (const target of Object.keys(files).sort()) {
    if (target === DESIGN_EXPLAINER) continue
    if (!current.modules.has(target)) out.skipped.push(target)
    else if (explainerOf(current, target) || `${EXPLAINERS_DIR}/${target}.html` in have) out.kept.push(target)
    else out.copy.push({ module: target, file: `${EXPLAINERS_DIR}/${target}.html`, html: stripBasisMeta(files[target]) })
  }
  return out
}

/** EX-16：归档报告里的一行（没有设计图解时为空串） */
export function explainerCopyLine(p: Pick<ExplainerCopyPlan, 'kept' | 'skipped'> & { copied: string[] }): string {
  const parts = [
    p.copied.length ? `复制 ${p.copied.length} 份到当前版本作初稿` : '',
    p.kept.length ? `当前版本已有、未覆盖 ${p.kept.length} 份（${p.kept.join('、')}）` : '',
    p.skipped.length ? `模块不在当前版本、未复制 ${p.skipped.length} 份（${p.skipped.join('、')}）` : '',
  ].filter(Boolean)
  return parts.length ? `图解：${parts.join('；')}` : ''
}

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** EX-18：机制图块「存为图解」——一张图加说明，包成一份自包含的图解 HTML（形态同 04 §3.11：深浅色变量、一节一图） */
export function diagramExplainerHtml(svg: string, caption: string, title: string): string {
  return [
    '<!doctype html>',
    '<html lang="zh-CN">',
    '<head>',
    '<meta charset="utf-8">',
    `<title>${escapeHtml(title)}</title>`,
    '<style>',
    ':root{color-scheme:light dark;--fg:#1f2328;--muted:#59636e;--bg:#fff}',
    '@media (prefers-color-scheme: dark){:root{--fg:#e6edf3;--muted:#9198a1;--bg:#0d1117}}',
    'body{margin:0;padding:12px 16px;font:13px/1.6 system-ui,sans-serif;color:var(--fg);background:var(--bg)}',
    'h1{font-size:14px;margin:0 0 8px}figure{margin:0}figure svg{width:100%;height:auto;display:block}figcaption{color:var(--muted);font-size:12px;margin-top:6px}',
    '</style>',
    '</head>',
    '<body>',
    `<h1>${escapeHtml(title)}</h1>`,
    '<figure>',
    svg.trim(),
    `<figcaption>${escapeHtml(caption)}</figcaption>`,
    '</figure>',
    '</body>',
    '</html>',
    '',
  ].join('\n')
}
