/**
 * 设计里的图解在对话里的一面（R1，ADR-0069）：图解块的判别（DL-81）、生成一轮的请求文字（DL-83）、上下文包的图解段（DL-82）。
 * 图解本身的存放、回落、依据与归档在 explainer/design.ts（EX-11–EX-18）。
 */
import { notesDigest, type DesignNotes } from '../design/notes'
import { DESIGN_EXPLAINER, isDesignExplainerTarget } from '../explainer/design'
import type { ModelIndex } from '../types'
import type { ExplainerBlock } from './protocol'
import type { Anchor } from './contextPack'

export type ExplainerVerdict = { ok: true; target: string; html: string } | { ok: false; reasons: string[] }

/**
 * DL-81：判别一块图解——目标是设计索引里的模块或 `_design`、文件名安全；HTML 有 <body> 或 <html>。
 * 引用对不上的模块不拒（显示时划删除线，EX-14）；脚本与外部资源由显示时的沙箱与 CSP 管（EX-3），不在这里拒。
 */
export function judgeExplainerBlock(design: ModelIndex, block: ExplainerBlock): ExplainerVerdict {
  const reasons: string[] = []
  const t = block.target
  if (!isDesignExplainerTarget(t)) reasons.push(`目标「${t}」不是模块 ID 也不是 ${DESIGN_EXPLAINER}`)
  else if (t !== DESIGN_EXPLAINER && !design.modules.has(t)) reasons.push(`模块「${t}」不在这份设计里`)
  if (!/<(html|body)[\s>]/i.test(block.html)) reasons.push('HTML 不完整（没有 <html> 或 <body>）')
  return reasons.length ? { ok: false, reasons } : { ok: true, target: t, html: block.html }
}

/** DL-82：锚点 → 缺省的图解目标（锚在框上为那个框；锚在当前张的挂载点上、或没有锚点为设计图解，同 EX-12） */
export function explainTargetOf(anchor: Anchor, rootId: string): string {
  return anchor.kind === 'module' && anchor.module !== rootId && anchor.module !== anchor.sheet ? anchor.module : DESIGN_EXPLAINER
}

/** DL-83：生成 / 重新生成一份图解的那一轮说的话（「图解」标签的按钮发出；name 是模块名） */
export function explainerRequest(target: string, name: string, again = false): string {
  if (target === DESIGN_EXPLAINER)
    return again ? '讲讲这份设计：设计改了，重新生成设计图解（改之前 / 改之后 / 怎么变过来）。' : '讲讲这份设计：生成设计图解（改之前 / 改之后 / 怎么变过来）。'
  return again ? `「${name}」（${target}）在设计里改了，重新生成它的图解。` : `给「${name}」（${target}）生成图解。`
}

/** DL-82：接入层读好、交给上下文包的设计图解材料 */
export interface ExplainContext {
  design: string
  /** 缺省的目标（按锚点，explainTargetOf） */
  target: string
  /** 设计里已有图解的目标 */
  existing: string[]
  /** 缺省目标已有的图解原文（重新生成时以它为底） */
  html?: string
  /** 设计记录 designs/<设计>/notes.yaml 全文（R5，03 §2.1）；没有为空 */
  notes?: string
}

/** DL-82：上下文包里的图解段 */
export interface ExplainSection extends ExplainContext {
  guide: string[]
}

/** DL-82：图解段的写法与输出约定（04 §3.11 的要点 + 设计图解三段式，D2） */
export const EXPLAIN_GUIDE = [
  '什么时候出图解块：用户要图解（「给 X 生成图解」「讲讲这份设计」「重新生成图解」），或说「讲讲」整份设计时；其余的问与改不出图解块。一轮至多一块。',
  `图解块：先一行 {"type":"block","block":{"kind":"explainer","target":"<模块 ID 或 ${DESIGN_EXPLAINER}>"}}（不写 html 字段），紧接着下一行起原样写完整的 HTML（不转义、不加围栏，以 <!doctype html> 开头、</html> 结尾）；架构台写进 designs/<设计>/explainers/<target>.html，盖上依据，「图解」标签立即显示。缺省 target 见本段的 target。`,
  '图解讲「这个机制为什么这样设计」，不搬事实：结构、职责、接口、关系在架构台的「描述」里，图解只讲原理与理由；多图少文——标题一句点题，导语不超过 2 句，之后每节一张内联 SVG，图下不超过 3 句；不超过三屏。',
  '形态：一个自包含 HTML，样式与 SVG 内联，不引外部脚本、样式、字体、图片；颜色写成 CSS 变量并在 @media (prefers-color-scheme: dark) 里重定义，color-scheme: light dark；SVG 的 viewBox 宽约 480，正文字号 ≥ 10.5px；中文短句。',
  '引用模块：<span data-arch="<模块 ID>">名称</span>，图里的框用 <g data-arch="…"> 包住（单击即在草图上选中）；ID 取这份设计里的（sketch.current、sketch.others 里的框，新模块也算）；不要抄写职责原文；不要写 arch-basis（架构台盖）。',
  '模块图解：父模块讲子模块之间怎么配合、为什么这样切，子模块讲自己内部；只写设计里定下来的样子（目标态）。',
  `设计图解（target 为 ${DESIGN_EXPLAINER}）固定三段，每段一张图为主：①「改之前」——这一片现在长什么样、问题在哪（按基线 sketch.baseline）；②「改之后」——新结构；③「怎么变过来」——搬了什么、拆了什么、合了什么、为什么。`,
  '「怎么变过来」里的决定与血缘取设计记录（本段 notes）：引用一条写 <span data-note="<条目 id>">一句话</span>（如 data-note="d1"、"l2"），架构台悬停显示记录原文；记录里没有的不要编。',
  '已有图解（本段 html）时在它的基础上改：保留仍然成立的图，只改设计里变了的部分。',
]

/** DL-82：上下文包的图解段（设计里每轮都带，A 线的合一输入据此路由「要图解」） */
export const explainSection = (ctx: ExplainContext): ExplainSection => ({ ...ctx, existing: [...ctx.existing], guide: [...EXPLAIN_GUIDE] })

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
