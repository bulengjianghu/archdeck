/**
 * 定位图的 SVG 序列化（SL-6–SL-8，契约 X2 §2.2、§2.3）：把排好的定位图（节点盒子、线的走线）写成一个 `<svg>` 片段，由智能体内联进 GIX 方案图解。
 * - 一个 `<svg>` 元素；无脚本、无 on* 事件、无外部资源（marker 只引页内 #id），样式自带、限定在 svg.ax-slice 下，深色模式用 prefers-color-scheme；
 * - 文字只用人话名称（模块名、线上的短标签）；模块 `<g data-anchor="m:<ID>">`，线 `<g data-anchor="r:…|d:…">`；不出 data-ref；
 * - 约定要加的用目标态（淡底 + 「约定」角标，不用虚线；用词与任务视角统一，D6），偏离黄、违规红（一条线既黄又红取红），消失的依赖淡色、中点打叉。
 * 纯函数：同样的输入同样的输出（页内 id 按内容哈希取前缀，同一页内联多张图也不冲突）。
 */
import { createHash } from 'node:crypto'
import { nameWidth, type Box, type EdgeRoute, type Point } from '../../src/layout/layout'
import type { SliceLine, SliceNode, SliceSpec } from '../../src/model'

export interface SliceGeometry {
  nodes: ReadonlyMap<string, Box>
  /** 线的锚点 → 走线；走不出来的线不画 */
  lines: ReadonlyMap<string, EdgeRoute>
}

/** 契约 §2.3 的颜色（浅色 / 深色）；GIX 不改色，只显示 */
export const SLICE_COLORS = {
  light: {
    ink: '#263238',
    muted: '#78909c',
    line: '#607d8b',
    node: '#ffffff',
    nodeStroke: '#455a64',
    target: '#e3f2fd',
    targetStroke: '#1e88e5',
    yellow: '#f9a825',
    red: '#c62828',
    faint: '#b0bec5',
  },
  dark: {
    ink: '#eceff1',
    muted: '#90a4ae',
    line: '#90a4ae',
    node: '#263238',
    nodeStroke: '#b0bec5',
    target: '#0d2a40',
    targetStroke: '#64b5f6',
    yellow: '#fdd835',
    red: '#ef5350',
    faint: '#546e7a',
  },
} as const

/** SL-9（联调 48 A-4）：结点少时不放大到满宽——最多按自然尺寸的 1.25 倍显示（字约 13px） */
export const MAX_SCALE = 1.25

const FONT = 'system-ui,-apple-system,"PingFang SC","Microsoft YaHei",sans-serif'
const PAD = 16
const LEGEND_ROW = 22

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const r1 = (n: number) => Math.round(n * 10) / 10
/** 估宽：与布局同一口径（nameWidth：中文按字号、其余 0.58 倍） */
const textW = (t: string, size: number) => nameWidth(t, size)
/** 放不下就截断加省略号（全名在 <title> 里） */
function fit(text: string, w: number, size: number): string {
  if (textW(text, size) <= w) return text
  const cs = [...text]
  while (cs.length > 1 && textW(`${cs.join('')}…`, size) > w) cs.pop()
  return `${cs.join('')}…`
}

function pathD(r: EdgeRoute): string {
  const p = r.points
  if (!p.length) return ''
  if (r.curve && p.length === 4)
    return `M${r1(p[0].x)} ${r1(p[0].y)}C${p
      .slice(1)
      .map(q => `${r1(q.x)} ${r1(q.y)}`)
      .join(' ')}`
  return `M${p.map(q => `${r1(q.x)} ${r1(q.y)}`).join('L')}`
}

function midpoint(points: readonly Point[]): Point {
  if (points.length < 2) return points[0] ?? { x: 0, y: 0 }
  const seg = points.slice(1).map((q, i) => ({ a: points[i], b: q, len: Math.hypot(q.x - points[i].x, q.y - points[i].y) }))
  let half = seg.reduce((n, s) => n + s.len, 0) / 2
  for (const s of seg) {
    if (half <= s.len) {
      const t = s.len ? half / s.len : 0
      return { x: s.a.x + (s.b.x - s.a.x) * t, y: s.a.y + (s.b.y - s.a.y) * t }
    }
    half -= s.len
  }
  return points[points.length - 1]
}

/** 一条线的类名（SL-5：红优先于黄） */
export function lineClasses(l: SliceLine): string[] {
  return ['ax-line', l.kind === 'dep' ? 'ax-dep' : 'ax-relation', `ax-${l.state}`, ...(l.violation ? ['ax-violation'] : l.deviation ? ['ax-deviation'] : [])]
}
export function nodeClasses(n: SliceNode): string[] {
  return ['ax-node', `ax-${n.role}`, ...(n.violation ? ['ax-violation'] : n.deviation ? ['ax-deviation'] : [])]
}

const LEGEND_TEXT: Record<string, string> = {
  'ax-touched': '这次动到的',
  'ax-neighbor': '相邻的（没动）',
  'ax-target': '约定要加的',
  'ax-existing': '现有的交互',
  'ax-added': '新增的依赖',
  'ax-removed': '消失的依赖',
  'ax-deviation': '和约定对不上',
  'ax-violation': '违反架构规矩',
}

function style(p: string): string {
  const css = (c: Record<keyof (typeof SLICE_COLORS)['light'], string>) =>
    [
      `svg.ax-slice{font-family:${FONT};color:${c.ink}}`,
      `svg.ax-slice text{fill:${c.ink};font-size:11.5px}`,
      `svg.ax-slice .ax-node rect{fill:${c.node};stroke:${c.nodeStroke};stroke-width:1}`,
      `svg.ax-slice .ax-touched rect{stroke-width:2}`,
      `svg.ax-slice .ax-touched text{font-weight:600}`,
      `svg.ax-slice .ax-neighbor{opacity:.55}`,
      `svg.ax-slice .ax-neighbor rect{stroke:${c.muted}}`,
      `svg.ax-slice .ax-target rect{fill:${c.target};stroke:${c.targetStroke};stroke-width:1.5}`,
      `svg.ax-slice .ax-badge rect{fill:${c.targetStroke};stroke:none}`,
      `svg.ax-slice .ax-badge text{fill:#fff;font-size:9.5px}`,
      `svg.ax-slice .ax-node.ax-deviation rect{stroke:${c.yellow};stroke-width:2.5}`,
      `svg.ax-slice .ax-node.ax-violation rect{stroke:${c.red};stroke-width:2.5}`,
      `svg.ax-slice .ax-line path{fill:none;stroke:${c.line};stroke-width:1.5}`,
      `svg.ax-slice .ax-line text{font-size:10.5px;fill:${c.muted}}`,
      `svg.ax-slice .ax-target path{stroke:${c.targetStroke};stroke-width:2}`,
      `svg.ax-slice .ax-added path{stroke:${c.nodeStroke};stroke-width:2}`,
      `svg.ax-slice .ax-removed path{stroke:${c.faint};stroke-width:1.5}`,
      `svg.ax-slice .ax-removed .ax-cross{stroke:${c.faint};stroke-width:2}`,
      `svg.ax-slice .ax-line.ax-deviation path{stroke:${c.yellow};stroke-width:2.5}`,
      `svg.ax-slice .ax-line.ax-deviation text{fill:${c.yellow}}`,
      `svg.ax-slice .ax-line.ax-violation path{stroke:${c.red};stroke-width:2.5}`,
      `svg.ax-slice .ax-line.ax-violation text{fill:${c.red};font-weight:600}`,
      `svg.ax-slice .ax-label-bg{fill:${c.node};opacity:.9}`,
      `svg.ax-slice .ax-legend text{font-size:10.5px;fill:${c.muted}}`,
      `svg.ax-slice .${p}-tip{fill:${c.line}}`,
      `svg.ax-slice .${p}-tip-target{fill:${c.targetStroke}}`,
      `svg.ax-slice .${p}-tip-added{fill:${c.nodeStroke}}`,
      `svg.ax-slice .${p}-tip-removed{fill:${c.faint}}`,
      `svg.ax-slice .${p}-tip-deviation{fill:${c.yellow}}`,
      `svg.ax-slice .${p}-tip-violation{fill:${c.red}}`,
    ].join('')
  return `${css(SLICE_COLORS.light)}@media (prefers-color-scheme:dark){${css(SLICE_COLORS.dark)}}`
}

const TIPS = ['', 'target', 'added', 'removed', 'deviation', 'violation'] as const
const tipOf = (l: SliceLine) => (l.violation ? 'violation' : l.deviation ? 'deviation' : l.state === 'existing' ? '' : l.state)

/** SL-6–SL-8：排好的定位图 → `<svg>` 片段 */
export function sliceSvg(spec: SliceSpec, geo: SliceGeometry): string {
  const boxes = spec.nodes.flatMap(n => (geo.nodes.has(n.id) ? [geo.nodes.get(n.id)!] : []))
  const pts = [...geo.lines.values()].flatMap(r => r.points)
  const xs = [...boxes.flatMap(b => [b.x, b.x + b.w]), ...pts.map(p => p.x)]
  const ys = [...boxes.flatMap(b => [b.y, b.y + b.h]), ...pts.map(p => p.y)]
  const x0 = Math.min(...xs, 0) - PAD
  const y0 = Math.min(...ys, 0) - PAD
  const used = new Set<string>()
  for (const n of spec.nodes) for (const c of nodeClasses(n)) used.add(c)
  for (const l of spec.lines) if (geo.lines.has(l.anchor)) for (const c of lineClasses(l)) used.add(c)
  const legend = Object.keys(LEGEND_TEXT).filter(c => used.has(c))
  const legendW = legend.reduce((n, c) => n + 26 + textW(LEGEND_TEXT[c], 10.5) + 16, 0)
  const graphW = Math.max(...xs, 0) + PAD - x0
  const width = Math.ceil(Math.max(graphW, legendW + PAD * 2, 240))
  const graphH = Math.max(...ys, 0) + PAD - y0
  const height = Math.ceil(graphH + (legend.length ? LEGEND_ROW + 8 : 0))
  const dx = -x0 + (width - graphW) / 2
  const dy = -y0
  const p = `ax${createHash('sha1').update(JSON.stringify(spec)).digest('hex').slice(0, 6)}`

  const out: string[] = []
  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" class="ax-slice" viewBox="0 0 ${width} ${height}" width="100%" style="max-width:${Math.ceil(width * MAX_SCALE)}px" role="img" aria-label="${esc(spec.title)}">`,
    `<title>${esc(spec.title)}</title>`,
    `<style>${style(p)}</style>`,
    '<defs>',
    ...TIPS.map(
      t =>
        `<marker id="${p}-tip${t ? `-${t}` : ''}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path class="${p}-tip${t ? `-${t}` : ''}" d="M0 0L10 5L0 10z"/></marker>`,
    ),
    '</defs>',
    `<g transform="translate(${r1(dx)} ${r1(dy)})">`,
    '<g class="ax-lines">',
  )
  for (const l of spec.lines) {
    const r = geo.lines.get(l.anchor)
    if (!r) continue
    const tip = tipOf(l)
    const mid = r.label ?? midpoint(r.points)
    out.push(`<g class="${lineClasses(l).join(' ')}" data-anchor="${esc(l.anchor)}"><title>${esc(l.title)}</title>`)
    out.push(`<path d="${pathD(r)}" marker-end="url(#${p}-tip${tip ? `-${tip}` : ''})"/>`)
    if (l.state === 'removed')
      out.push(
        `<path class="ax-cross" d="M${r1(mid.x - 5)} ${r1(mid.y - 5)}L${r1(mid.x + 5)} ${r1(mid.y + 5)}M${r1(mid.x + 5)} ${r1(mid.y - 5)}L${r1(mid.x - 5)} ${r1(mid.y + 5)}"/>`,
      )
    else if (l.label) {
      const w = textW(l.label, 10.5) + 8
      out.push(`<rect class="ax-label-bg" x="${r1(mid.x - w / 2)}" y="${r1(mid.y - 8)}" width="${r1(w)}" height="16" rx="3"/>`)
      out.push(`<text x="${r1(mid.x)}" y="${r1(mid.y + 3.5)}" text-anchor="middle">${esc(l.label)}</text>`)
    }
    out.push('</g>')
  }
  out.push('</g>', '<g class="ax-nodes">')
  for (const n of spec.nodes) {
    const b = geo.nodes.get(n.id)
    if (!b) continue
    out.push(`<g class="${nodeClasses(n).join(' ')}" data-anchor="m:${esc(n.id)}"><title>${esc(n.name)}</title>`)
    out.push(`<rect x="${r1(b.x)}" y="${r1(b.y)}" width="${r1(b.w)}" height="${r1(b.h)}" rx="6"/>`)
    out.push(`<text x="${r1(b.x + b.w / 2)}" y="${r1(b.y + b.h / 2 + 4)}" text-anchor="middle">${esc(fit(n.name, b.w - 12, 11.5))}</text>`)
    if (n.role === 'target')
      out.push(
        `<g class="ax-badge"><rect x="${r1(b.x + b.w - 26)}" y="${r1(b.y - 7)}" width="28" height="14" rx="7"/><text x="${r1(b.x + b.w - 12)}" y="${r1(b.y + 3)}" text-anchor="middle">约定</text></g>`,
      )
    out.push('</g>')
  }
  out.push('</g>', '</g>')
  if (legend.length) {
    out.push(`<g class="ax-legend" transform="translate(${PAD} ${r1(graphH + 8)})">`)
    let x = 0
    for (const c of legend) {
      const sample =
        c === 'ax-touched' || c === 'ax-neighbor' || c === 'ax-target'
          ? `<g class="ax-node ${c}"><rect x="${x}" y="2" width="18" height="12" rx="3"/></g>`
          : `<g class="ax-line ${c}"><path d="M${x} 8L${x + 18} 8"/></g>`
      out.push(`${sample}<text x="${x + 24}" y="12">${esc(LEGEND_TEXT[c])}</text>`)
      x += 26 + textW(LEGEND_TEXT[c], 10.5) + 16
    }
    out.push('</g>')
  }
  out.push('</svg>')
  return out.join('')
}
