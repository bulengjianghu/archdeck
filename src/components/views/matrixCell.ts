/**
 * 矩阵的呈现（MX-3–MX-7，ADR-0084）：格的底色、标记、提示文字。纯函数，数值取自原型 6、7 号静态页（04 已知差异 D1、D15：「逆」改为「向上」）。
 * 三种指示状态各自可辨（MX-4、需求 2-3）：定位 = 淡紫底整行加「▸」；悬停 = 黄色虚框画在格外沿（不盖数字）；选中 = 深色描边加光晕。
 */
import type { MatrixAxis, MatrixCell, MatrixLens, MatrixProjection, RelationType } from '@/model'
import { RELATION_TYPE_LABELS } from '../shared/labels'

/** 条数深浅：四档蓝（对数刻度，相对本矩阵最大值） */
export const SHADES = ['#e3ebfc', '#c9d8f7', '#9db8f0', '#5f8ae6'] as const
export const INNER_BG = '#eef1f6'
export const UPWARD_BG = '#f6d4d4'
export const LOCATE_HEAD_BG = '#f1eefb'
export const LOCATE_BG = '#f7f5fd'

export function shadeOf(count: number, max: number): number {
  if (count <= 0 || max <= 0) return -1
  const t = Math.log(1 + count) / Math.log(1 + max)
  return t < 0.2 ? 0 : t < 0.45 ? 1 : t < 0.7 ? 2 : 3
}

export type CellMark = { text: string; tone: 'none' | 'partial' | 'undescribed' | 'violation' | 'known' | 'unjudged' | 'inner' }

/** 格右上角的小字标记（对照态的差异；层内 / 带内） */
export function marksOf(c: MatrixCell, summary: MatrixProjection['summary']): CellMark[] {
  const out: CellMark[] = []
  if (c.inner) out.push({ text: summary === 'layer' ? '层内' : '带内', tone: 'inner' })
  const d = c.diff
  if (!d) return out
  const n = c.relations.length
  if (d.none) out.push({ text: d.none === n ? '无' : `无${d.none}`, tone: 'none' })
  if (d.partial) out.push({ text: d.partial === n ? '缺' : `缺${d.partial}`, tone: 'partial' })
  if (d.violation) out.push({ text: `违${d.violation > 1 ? d.violation : ''}`, tone: 'violation' })
  if (d.known) out.push({ text: `违${d.known > 1 ? d.known : ''}`, tone: 'known' })
  if (d.undescribed && n > 0) out.push({ text: '┄', tone: 'undescribed' })
  return out
}

/** 对照态格的虚框（画在格内沿，与悬停的外沿虚框区分）：无承载红、缺段琥珀、未解释深灰 */
export function diffOutline(c: MatrixCell): string | null {
  const d = c.diff
  if (!d) return null
  if (d.none) return '2px dashed #b42318'
  if (d.partial) return '2px dashed #c27c00'
  if (d.undescribed) return '2px dashed #4d5767'
  return null
}

/** 格里显示的数字：0 不写；对照态只有未解释依赖、没有交互的格写「┄」 */
export function cellText(c: MatrixCell | undefined, lens: MatrixLens, couple: boolean): string {
  if (!c) return ''
  if (!couple && lens === 'contrast' && c.relations.length === 0 && c.diff?.undescribed) return '┄'
  return c.count > 0 ? String(c.count) : ''
}

/** 跟随画布的一行说明（MX-3） */
export function followText(lens: MatrixLens, couple: boolean): { lens: string; hint: string } {
  // CV-8（ADR-0096 能力去向，H7、H23）：跟随「代码 ▾」——关 = 交互条数；对照 = 交互条数 + 同源差异记号；只看依赖 = 依赖条数
  const name = lens === 'claim' ? '代码关' : lens === 'contrast' ? '对照' : '只看依赖'
  if (couple) return { lens: name, hint: '共变：同提交次数' }
  return { lens: name, hint: lens === 'claim' ? '交互条数' : lens === 'contrast' ? '交互条数 + 差异' : '依赖条数' }
}

export const SUMMARY_TEXT: Record<MatrixProjection['summary'], string> = { layer: '按层汇总', band: '按带汇总', module: '模块粒度' }

const typeText = (types: MatrixCell['types']) =>
  (Object.entries(types) as [RelationType, number][])
    .sort((a, b) => b[1] - a[1])
    .map(([t, n]) => `${RELATION_TYPE_LABELS[t] ?? t} ${n}`)
    .join(' · ')

/** 悬停提示（放在矩阵下方，MX-7、原型 6 号⑧） */
export function tipText(m: MatrixProjection, row: MatrixAxis, col: MatrixAxis, c: MatrixCell | undefined): string {
  const head = `${row.label} → ${col.label}`
  if (!c) return `${head} · 没有${m.couple ? '共变' : m.lens === 'fact' ? '依赖' : '交互'}`
  if (c.inner)
    return `${row.label} ${m.summary === 'layer' ? '层内' : '带内'} ${c.count} 条（画布上写在${m.summary === 'layer' ? '层带头' : '带内或「+N 条未画」'}）`
  const parts: string[] = []
  if (m.couple) parts.push(`${head} · 同提交 ${c.count} 次`, c.couple && c.couple.pairs.length > 1 ? `${c.couple.pairs.length} 对模块` : '')
  else if (m.lens === 'fact') parts.push(`${head} · 依赖 ${c.count} 条`, c.typeOnly ? `另有只引类型 ${c.typeOnly} 条未计入` : '')
  else {
    parts.push(`${head} · ${c.relations.length} 条`, typeText(c.types), c.sources > 1 ? `来自 ${c.sources} 个模块` : '')
    if (c.upward) parts.push('含向上（不是控制反转的）')
    if (m.lens === 'contrast') parts.push(m.missing ? '' : diffText(c, true) || '对得上')
  }
  if (c.select) parts.push('单击 = 选中这一束')
  return parts.filter(Boolean).join('　')
}

/**
 * 差异的文字（细节区与提示共用）。CV-6、CV-26（裁决：不采纳首层括号）：首层只写四类人话与条数——
 * 「缺代码依据 n · 没写进描述 n · 违反规则 n · 暂时核不了 n」；技术细分（无承载 / 缺段、已登记）只在格的悬停（tech）与「依据 ›」里。
 */
export function diffText(c: MatrixCell, tech = false): string {
  const d = c.diff
  if (!d) return ''
  const out: string[] = []
  const none = d.none ?? 0
  const partial = d.partial ?? 0
  const sub = [none ? `无承载 ${none}` : '', partial ? `缺段 ${partial}` : ''].filter(Boolean).join('、')
  if (none + partial) out.push(`缺代码依据 ${none + partial}${tech ? `（${sub}）` : ''}`)
  if (d.undescribed) out.push(`没写进描述 ${d.undescribed}`)
  const v = (d.violation ?? 0) + (d.known ?? 0)
  if (v) out.push(`违反规则 ${v}${tech && d.known ? `（已登记 ${d.known}）` : ''}`)
  if (d.unjudged) out.push(`暂时核不了 ${d.unjudged}`)
  return out.join(' · ')
}

/** 宽窄：放得下全名竖排列头（每格 38 px）就用宽版，否则窄版（列头两字短名）；窄版里的格宽与行头用全名还是短名见 fitNarrow */
export function widthMode(width: number, cols: number, detail: boolean): 'wide' | 'narrow' | 'tight' {
  const extra = detail ? 350 : 0
  if (width >= 190 + cols * 40 + extra) return 'wide'
  if (width >= 150 + cols * 29) return 'narrow'
  return 'tight'
}

/** 估文字宽（12px：中文一字 12、拉丁约 7） */
export const textPx = (s: string) => [...s].reduce((n, ch) => n + (/[ -~]/.test(ch) ? 7 : 12), 0)
/** 横写列名时的列宽：至少 38，放得下列名 */
export const colWidth = (label: string) => Math.max(38, textPx(label) + 12)

/** 窄版格宽的上下限与「出」一列的宽 */
export const CELL_MAX = 27
export const CELL_MIN = 20
const TOTAL_PX = 34

/**
 * 窄版的格宽（MX-7，议-10 修订）：格宽 = 余下的宽 ÷ 列数，夹在 20–27 px；行头用全名时每格还有 24 px 就用全名（narrow），
 * 否则行头改短名（tight）再算一次。行头宽按 11px 字估（含方位注与定位的「▸」）。仍放不下时最小 20 px、横向滚动。
 */
export function fitNarrow(width: number, cols: number, fullLabelPx: number, shortLabelPx: number): { mode: 'narrow' | 'tight'; cell: number } {
  const per = (label: number) => Math.floor((width - label - TOTAL_PX) / Math.max(cols, 1))
  const full = per(fullLabelPx)
  if (full >= 24) return { mode: 'narrow', cell: Math.min(CELL_MAX, full) }
  return { mode: 'tight', cell: Math.max(CELL_MIN, Math.min(CELL_MAX, per(shortLabelPx))) }
}
