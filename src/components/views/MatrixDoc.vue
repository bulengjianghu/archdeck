<script setup lang="ts">
/**
 * 矩阵标签（MX，ADR-0084；需求 2-3）：当前主语换一个维度的投影，答「哪对最多、缺口分布、没画出来的线在哪」。
 * 不持有状态、不决定位置（ADR-0080 决策 2）：三态、选中、悬停、定位都从外面来；单击一格 = 选中那一束（emit select），
 * 悬停 = 统一悬停（emit hover）；自己只有「共变」开关与汇总粒度（视图区本地的读法，不进地址栏）。
 * 投影由视图状态层给（desk.facts.matrix，W-01：呈现层只依赖契约），本地读法（粒度、展开的带、共变）由 MatrixView 持有、经 props / 事件往返；接线在 MatrixView.vue。
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import {
  cellKey,
  stratumByKey,
  type Carrier,
  type CarrierRole,
  type ContrastPlace,
  type LevelContrast,
  type LevelView,
  type MatrixAxis,
  type MatrixCell,
  type MatrixGrain,
  type MatrixProjection,
  type MatrixSelection,
  type ModelIndex,
} from '@/model'
import { matrixHits, matrixLocated } from '@/state/desk/browse/facts'
import {
  cellText,
  diffOutline,
  diffText,
  followText,
  INNER_BG,
  LOCATE_BG,
  LOCATE_HEAD_BG,
  marksOf,
  shadeOf,
  SHADES,
  SUMMARY_TEXT,
  tipText,
  UPWARD_BG,
  widthMode,
  fitNarrow,
  colWidth,
  textPx,
} from './matrixCell'

type Sel = { kind: string; id: string } | null

const props = withDefaults(
  defineProps<{
    index: ModelIndex
    view: LevelView
    /** 矩阵投影（视图状态层 desk.facts.matrix 给，三态、对照、过滤都已在里面） */
    projection: MatrixProjection
    /** 对照结果（细节区读处的成员、交互判定、依赖差异；四处同源的同一份） */
    contrast?: (Pick<LevelContrast, 'claims' | 'deps'> & { places?: readonly (Pick<ContrastPlace, 'key'> & Partial<Pick<ContrastPlace, 'members'>>)[] }) | null
    /** 视图区本地的读法（MatrixView 持有）：粒度、展开的带 */
    grain?: MatrixGrain
    expand?: readonly string[]
    selection?: Sel
    hover?: Sel
    /** C7 定位：从「+N 条未画」或输入输出「层内 N 条」来 */
    locate?: { rows: string[]; pairs?: string[]; note: string } | null
    /** 对照态细节区的承载链（K20） */
    carrierOf?: ((relationId: string) => Carrier | null) | null
    /** 画布已收起（视图区占满）：细节区给「展开画布」 */
    canvasCollapsed?: boolean
    /** V24 逐处导航的位置（G 的 facts.place，从选中推出）：第 k 处、成员 m（从 0 起）、处数 */
    cursor?: { place: number | null; member: number | null; total: number } | null
    /** 测试与截图用：固定宽度，不量容器 */
    width?: number
  }>(),
  {
    contrast: null,
    grain: 'auto',
    expand: () => [],
    selection: null,
    hover: null,
    locate: null,
    carrierOf: null,
    canvasCollapsed: false,
    cursor: null,
    width: undefined,
  },
)
const emit = defineEmits<{
  select: [selection: MatrixSelection]
  hover: [selection: MatrixSelection | null]
  showIo: []
  expandCanvas: []
  /** 本地读法的改动：粒度、展开 / 收起一条带、共变开关 */
  'update:grain': [grain: MatrixGrain]
  'update:expand': [expand: string[]]
  'update:couple': [couple: boolean]
}>()

const m = computed(() => props.projection)
const lens = computed(() => props.projection.lens)
const max = computed(() => Math.max(0, ...[...m.value.cells.values()].filter(c => !c.inner).map(c => c.count)))
const follow = computed(() => followText(lens.value, m.value.couple))
const cell = (r: MatrixAxis, c: MatrixAxis): MatrixCell | undefined => m.value.cells.get(cellKey(r.id, c.id))

// ── 指示状态：选中、悬停、定位 ──
const selected = computed(() => matrixHits(m.value, props.selection, props.view))
const hovered = computed(() => matrixHits(m.value, props.hover, props.view))
/** 本地悬停的格（提示文字用；画布那边经 emit hover 同步） */
const hoverKey = ref<string | null>(null)
const located = computed(() => (props.locate ? matrixLocated(m.value, props.locate.rows, props.locate.pairs ?? []) : { rows: [], cells: [] }))

// ── 宽窄（MX-7） ──
const root = ref<HTMLElement>()
const measured = ref(0)
let ro: ResizeObserver | null = null
onMounted(() => {
  if (props.width !== undefined || typeof ResizeObserver === 'undefined' || !root.value) return
  ro = new ResizeObserver(([e]) => (measured.value = e.contentRect.width))
  ro.observe(root.value)
  measured.value = root.value.clientWidth
})
onBeforeUnmount(() => ro?.disconnect())
/** 停在一处时的那一处（C5 places 的一项）；不在任何一处为 null */
const place = computed(() => {
  const i = props.cursor?.place
  return i === null || i === undefined ? null : (props.contrast?.places?.[i] ?? null)
})
/** 选中落到的格：对照态里一处是带对带时只取带里标出差异的格（逐处导航停在那一处，原型 7 号） */
const selectedCells = computed(() => {
  const cells = selected.value.cells
  if (lens.value !== 'contrast' || cells.length < 2) return cells
  const flagged = cells.filter(k => {
    const c = m.value.cells.get(k)
    return !!c?.diff && !c.quiet
  })
  return flagged.length ? flagged : cells
})
const detailCell = computed(() => {
  if (lens.value !== 'contrast' || m.value.couple) return null
  const k = selectedCells.value[0]
  return k ? (m.value.cells.get(k) ?? null) : null
})
const avail = computed(() => props.width ?? (measured.value || 560))
/** 窄版：按行头宽与列数算格宽（20–27 px），行头放不下全名时改短名 */
const narrowFit = computed(() => {
  const note = (a: MatrixAxis) => (a.kind === 'boundary' ? 30 : 0)
  const px = (s: string) => Math.ceil((textPx(s) * 11) / 12)
  const full = Math.max(40, ...m.value.rows.map(r => px(r.label) + note(r))) + 22
  const short = Math.max(24, ...m.value.rows.map(r => px(r.short) + (r.kind === 'boundary' ? 12 : 0))) + 22
  return fitNarrow(avail.value - 28, m.value.cols.length, full, short)
})
const mode = computed(() => (widthMode(avail.value, m.value.cols.length, false) === 'wide' ? 'wide' : narrowFit.value.mode))
const cellPx = computed(() => (mode.value === 'wide' ? 38 : narrowFit.value.cell))
/** 宽版里列名放得下就横写（原型 13、14 号），格随列名加宽；放不下才竖写（原型 7 号） */
const flatCols = computed(() => {
  if (mode.value !== 'wide') return null
  const widths = m.value.cols.map(c => colWidth(c.label))
  const rowPx = Math.max(...m.value.rows.map(r => textPx(r.label) + (r.kind === 'boundary' ? 70 : 0)), 40) + 16
  const need = rowPx + widths.reduce((a, b) => a + b, 0) + 60 + (detailCell.value ? 350 : 0)
  return need <= (props.width ?? (measured.value || 560)) && widths.every(w => w <= 96) ? new Map(m.value.cols.map((c, i) => [c.id, widths[i]])) : null
})

// ── 分块粗线：块不同的相邻实体之间；参与者与本体不另起块 ──
const breaks = (axes: MatrixAxis[]) => {
  const out = new Set<string>()
  for (let i = 1; i < axes.length; i++) {
    const a = axes[i - 1]
    const b = axes[i]
    if (a.block !== b.block && !['actor', 'body'].includes(a.kind) && !['actor', 'body'].includes(b.kind)) out.add(b.id)
  }
  return out
}
const rowBreaks = computed(() => breaks(m.value.rows))
const colBreaks = computed(() => breaks(m.value.cols))

const sideNote = (a: MatrixAxis) =>
  a.kind === 'boundary' ? (mode.value === 'wide' ? `${a.note} · 框外` : mode.value === 'tight' ? a.note! : `（${a.note}）`) : ''
const rowLabel = (a: MatrixAxis) => (mode.value === 'tight' ? a.short : a.label)

function cellStyle(r: MatrixAxis, c: MatrixAxis): Record<string, string> {
  const x = cell(r, c)
  const k = cellKey(r.id, c.id)
  const s: Record<string, string> = {}
  const inner = r.id === c.id
  let bg = ''
  if (inner) bg = INNER_BG
  else if (x && x.count > 0) {
    if (lens.value === 'contrast' && !m.value.couple && x.quiet) {
      bg = INNER_BG
      s.color = '#8a93a0'
    } else if (x.upward) bg = UPWARD_BG
    else {
      const t = shadeOf(x.count, max.value)
      if (t >= 0) bg = SHADES[t]
      if (t === 3) s.color = '#fff'
    }
  }
  if (!bg && located.value.rows.includes(r.id)) bg = LOCATE_BG
  if (located.value.cells.includes(k)) bg = '#e6dff8'
  if (bg) s.background = bg
  if (rowBreaks.value.has(r.id)) s.borderTop = '2.5px solid #4d5767'
  if (colBreaks.value.has(c.id)) s.borderLeft = '2.5px solid #4d5767'
  const isSel = selectedCells.value.includes(k)
  const isHover = hoverKey.value === k || hovered.value.cells.includes(k)
  const dash = x && lens.value === 'contrast' && !m.value.couple ? diffOutline(x) : null
  if (isSel) {
    s.outline = '2.5px solid #1c2330'
    s.outlineOffset = '-2px'
    s.boxShadow = '0 0 0 4px rgba(28,35,48,.14)'
    s.zIndex = '2'
  } else if (isHover) {
    s.outline = '2.5px dashed #b58a00'
    s.outlineOffset = '1px'
    s.zIndex = '2'
  } else if (dash) {
    s.outline = dash
    s.outlineOffset = '-3px'
  }
  if (x?.select) s.cursor = 'pointer'
  return s
}

function enter(r: MatrixAxis, c: MatrixAxis) {
  hoverKey.value = cellKey(r.id, c.id)
  emit('hover', cell(r, c)?.select ?? null)
}
function leave() {
  hoverKey.value = null
  emit('hover', null)
}
function pick(r: MatrixAxis, c: MatrixAxis) {
  const s = cell(r, c)?.select
  if (s) emit('select', s)
}
function pickAxis(a: MatrixAxis) {
  if (a.select) emit('select', a.select)
}

const tip = computed(() => {
  if (!hoverKey.value) return null
  const [rid, cid] = hoverKey.value.split('|')
  const r = m.value.rows.find(a => a.id === rid)
  const c = m.value.cols.find(a => a.id === cid)
  return r && c ? tipText(m.value, r, c, cell(r, c)) : null
})

// ── 对照态细节区（原型 7 号⑤） ──
const ROLE: Record<CarrierRole, string> = {
  call: '调用',
  'use-port': '用端口',
  implement: '实现',
  assemble: '组装',
  publish: '发布',
  subscribe: '订阅',
  register: '注册',
  'contract-from': '契约（发起方）',
  'contract-to': '契约（接收方）',
}
const NO = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨']
const nameOf = (id: string) => props.index.modules.get(id)?.name ?? id
// CV-6、CV-26（批 4；CV-26 裁决不采纳首层括号）：差异详情首层四类人话；技术细分（无承载 / 缺段、已登记）在格的悬停与「依据 ›」
const DIFF_TAG: Record<string, string> = { none: '缺代码依据', partial: '缺代码依据', undescribed: '没写进描述', violation: '违反规则' }
const relText = (id: string) => {
  const r = props.index.relations.get(id)
  return r ? `${nameOf(r.from)} → ${nameOf(r.to)}` : id
}
const depText = (k: string) => {
  const [a, b] = k.split('->')
  return `依赖 ${nameOf(a)} → ${nameOf(b)}`
}
/** 一个视图节点（选中键 b: 的一端）的名字：带写带名，框外写模块名，本体写「本体」 */
const nodeLabel = (id: string): string => {
  const a = [...m.value.rows, ...m.value.cols].find(x => x.node === id && x.kind !== 'module')
  if (a) return a.label
  if (id.startsWith('s:')) return stratumByKey(props.index, id.slice(2))?.name ?? id
  if (id.startsWith('body:')) return '本体'
  return nameOf(id.replace(/^boundary:/, ''))
}
/** 细节区说的那一束（I5）：停在一处时是那一处，选中 b: 时是那一对；其余为 null（退回到格） */
const bundle = computed(() => {
  const key = place.value?.key ?? (props.selection?.kind === 'pair' ? props.selection.id : null)
  if (!key) return null
  const [a, b] = key.split('=>')
  if (!a || !b) return null
  const cells = matrixHits(m.value, { kind: 'pair', id: key }, props.view)
    .cells.map(k => m.value.cells.get(k))
    .filter((c): c is MatrixCell => !!c)
  const diff: NonNullable<MatrixCell['diff']> = {}
  for (const c of cells) for (const [k, n] of Object.entries(c.diff ?? {})) diff[k as keyof typeof diff] = (diff[k as keyof typeof diff] ?? 0) + (n ?? 0)
  return {
    title: `${nodeLabel(a)} ⇒ ${nodeLabel(b)}`,
    count: cells.reduce((n, c) => n + c.relations.length, 0),
    upward: cells.some(c => c.upward),
    diff,
  }
})
/** 细节与矩阵并排要的宽：放得下矩阵本体再加细节 350 px，否则细节放到矩阵下方（I5：矩阵本体始终可见） */
const tableEl = ref<HTMLElement>()
const tableW = ref(0)
let tro: ResizeObserver | null = null
onMounted(() => {
  if (typeof ResizeObserver === 'undefined' || !tableEl.value) return
  tro = new ResizeObserver(() => (tableW.value = tableEl.value?.offsetWidth ?? 0))
  tro.observe(tableEl.value)
})
onBeforeUnmount(() => tro?.disconnect())
const detailBelow = computed(() => {
  // 表的自然宽（格有最小宽，挤不小）；测不到时（jsdom、首帧）按格宽估
  const est =
    Math.max(40, ...m.value.rows.map(r => textPx(mode.value === 'tight' ? r.short : r.label) + (r.kind === 'boundary' ? 60 : 0))) +
    16 +
    (flatCols.value ? [...flatCols.value.values()].reduce((a, b) => a + b, 0) : m.value.cols.length * cellPx.value) +
    40
  return avail.value < (tableW.value || est) + 350
})
const detailOpen = ref(true)
const detail = computed(() => {
  const c = detailCell.value
  if (!c) return null
  const r = m.value.rows.find(a => a.id === c.row)!
  const col = m.value.cols.find(a => a.id === c.col)!
  const places = props.contrast?.places ?? []
  const at = places.findIndex(p => p.key === `${r.node}=>${col.node}`)
  const members = c.relations
    .map(id => ({ id, rel: props.index.relations.get(id), verdict: props.contrast?.claims.get(id)?.verdict ?? 'complete' }))
    .filter(x => x.verdict === 'none' || x.verdict === 'partial' || x.verdict === 'unjudged')
  const cur = props.cursor?.member != null && place.value ? (place.value.members?.[props.cursor.member] ?? null) : null
  const curRel =
    cur?.kind === 'relation' ? { id: cur.id, rel: props.index.relations.get(cur.id), verdict: props.contrast?.claims.get(cur.id)?.verdict ?? 'complete' } : null
  const first = curRel ?? members[0] ?? (c.relations[0] ? { id: c.relations[0], rel: props.index.relations.get(c.relations[0]), verdict: 'complete' } : null)
  const carrier = first && props.carrierOf ? props.carrierOf(first.id) : null
  const deps = c.deps
    .map(k => ({ k, d: props.contrast?.deps.get(k) }))
    .filter(x => x.d && (x.d.undescribed || x.d.violation))
    .map(({ k, d }) => {
      const [a, b] = k.split('->')
      return { k, text: `${nameOf(a)} → ${nameOf(b)}`, tag: d!.undescribed ? '没写进描述' : d!.violation === 'known' ? '违反规则（已登记）' : '违反规则' }
    })
  return {
    head:
      place.value && props.cursor?.place != null
        ? `选中的格 · 第 ${props.cursor.place + 1} 处（共 ${props.cursor.total} 处）· 成员 ${props.cursor.member != null ? props.cursor.member + 1 : '–'} / ${place.value.members?.length ?? 0}`
        : at >= 0
          ? `选中的格 · 第 ${at + 1} 处（共 ${places.length} 处）`
          : '选中的格',
    members: (place.value?.members ?? []).map((x, i: number) => ({
      i,
      sel: { kind: x.kind, id: x.id } as MatrixSelection,
      on: props.cursor?.member === i,
      text: x.kind === 'relation' ? relText(x.id) : depText(x.id),
      tag: DIFF_TAG[x.diff] + (x.known ? '（已登记）' : ''),
      tone: x.diff === 'undescribed' ? '' : x.diff === 'partial' ? 'amber' : 'red',
    })),
    title: bundle.value?.title ?? `${r.label} → ${col.label}`,
    count: bundle.value?.count ?? c.relations.length,
    tags: [
      ...((bundle.value?.diff ?? c.diff)?.none || (bundle.value?.diff ?? c.diff)?.partial
        ? [{ t: '缺代码依据', w: (bundle.value?.diff ?? c.diff)?.none ? 'red' : 'amber' }]
        : []),
      ...((bundle.value?.diff ?? c.diff)?.undescribed ? [{ t: '没写进描述', w: '' }] : []),
      ...((bundle.value?.upward ?? c.upward) ? [{ t: '向上', w: 'red' }] : []),
      ...(!bundle.value && first?.rel ? [{ t: first.rel.type === 'streams' ? '流' : (first.rel.via ?? first.rel.type), w: '' }] : []),
    ],
    summary: props.contrast ? diffText(bundle.value ? { ...c, diff: bundle.value.diff } : c) || '对得上' : '对照结果还没有接入：暂不判差异',
    relation: first?.rel ? `${nameOf(first.rel.from)} → ${nameOf(first.rel.to)}` : null,
    carrier: carrier
      ? carrier.segments.map((s, i) => ({
          text: `${NO[i] ?? i + 1} ${ROLE[s.role]}：${nameOf(s.from)} ┄▸ ${nameOf(s.to)}${(s.port?.name ?? s.element) ? `（${s.port?.name ?? s.element}）` : ''}`,
          status: s.missing || !s.edge ? '缺' : s.moduleLevel ? '模块级' : '齐全',
        }))
      : [],
    deps,
  }
})

function toggleGrain() {
  emit('update:grain', props.grain === 'module' ? 'auto' : 'module')
  emit('update:expand', [])
}
function toggleBand(id: string) {
  emit('update:expand', props.expand.includes(id) ? props.expand.filter(x => x !== id) : [...props.expand, id])
}
</script>

<template>
  <div ref="root" class="mx-doc" :class="mode" :style="{ '--cell': `${cellPx}px` }" data-testid="matrix">
    <div class="head">
      <span class="follow">
        <b>{{ follow.lens }}</b> · {{ follow.hint }}<template v-if="m.summary !== 'module' || grain === 'module'"> · {{ SUMMARY_TEXT[m.summary] }}</template>
      </span>
      <label class="couple"
        ><input :checked="m.couple" type="checkbox" data-testid="matrix-couple" @change="emit('update:couple', ($event.target as HTMLInputElement).checked)" />
        共变</label
      >
    </div>
    <div v-if="locate" class="locate" role="status" data-testid="matrix-locate">{{ locate.note }}</div>
    <div v-if="m.missing" class="missing">{{ m.missing }}</div>
    <div class="body" :class="{ below: detailBelow }">
      <div class="grid-wrap">
        <table ref="tableEl" class="grid" :aria-label="`${view.parentId} 矩阵：行调用列`" @mouseleave="leave">
          <thead>
            <tr>
              <th></th>
              <th
                v-for="c in m.cols"
                :key="c.id"
                class="col"
                :class="{ brk: colBreaks.has(c.id), on: selected.axes.includes(c.id), flat: !!flatCols }"
                :style="flatCols ? { width: `${flatCols.get(c.id)}px`, minWidth: `${flatCols.get(c.id)}px` } : undefined"
                :title="c.label"
                @click="pickAxis(c)"
              >
                {{ mode === 'wide' ? c.label : c.short }}
              </th>
              <th class="sum">出</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="r in m.rows" :key="r.id" :data-row="r.id">
              <th
                class="row"
                :class="{ brk: rowBreaks.has(r.id), loc: located.rows.includes(r.id), on: selected.axes.includes(r.id) || hovered.axes.includes(r.id) }"
                :style="located.rows.includes(r.id) ? { background: LOCATE_HEAD_BG } : undefined"
                :title="r.label"
                @click="pickAxis(r)"
              >
                <template v-if="located.rows.includes(r.id)">▸ </template>{{ rowLabel(r) }}<span v-if="sideNote(r)" class="note">{{ sideNote(r) }}</span>
              </th>
              <td
                v-for="c in m.cols"
                :key="c.id"
                class="cell"
                :data-cell="`${r.id}|${c.id}`"
                :style="cellStyle(r, c)"
                @mouseenter="enter(r, c)"
                @click="pick(r, c)"
              >
                {{ cellText(cell(r, c), lens, m.couple)
                }}<template v-if="cell(r, c)"
                  ><i v-for="(k, i) in marksOf(cell(r, c)!, m.summary)" :key="i" class="mark" :class="k.tone">{{ k.text }}</i></template
                >
              </td>
              <td class="total" :class="{ brk: rowBreaks.has(r.id) }">{{ m.out.get(r.id) || '·' }}</td>
            </tr>
            <tr class="in">
              <th class="row">入</th>
              <td v-for="c in m.cols" :key="c.id" :class="{ brk: colBreaks.has(c.id) }">{{ m.in.get(c.id) || '·' }}</td>
              <td class="grand">{{ m.total }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <aside v-if="detail" class="detail" :class="{ closed: !detailOpen }" data-testid="matrix-detail">
        <div class="d-head">
          <span>{{ detail.head }}</span
          ><button v-if="detailBelow" class="d-fold" data-testid="matrix-detail-fold" :aria-expanded="detailOpen" @click="detailOpen = !detailOpen">
            {{ detailOpen ? '收起' : '展开' }}
          </button>
        </div>
        <template v-if="detailOpen || !detailBelow">
          <div class="d-title">
            {{ detail.title }} <span class="mono">{{ detail.count }}</span>
          </div>
          <div class="d-tags">
            <span v-for="t in detail.tags" :key="t.t" class="tag" :class="t.w">{{ t.t }}</span>
          </div>
          <div class="d-sum">{{ detail.summary }}</div>
          <template v-if="detail.members.length">
            <div class="d-sub">这一处的成员</div>
            <button v-for="x in detail.members" :key="x.i" class="d-seg d-mem" :class="{ on: x.on }" :data-member="x.i" @click="emit('select', x.sel)">
              <span>{{ x.i + 1 }}. {{ x.text }}</span
              ><span class="tag" :class="x.tone">{{ x.tag }}</span>
            </button>
          </template>
          <template v-if="detail.carrier.length">
            <div class="d-sub">
              承载链<template v-if="detail.relation">（{{ detail.relation }}）</template>
            </div>
            <div v-for="s in detail.carrier" :key="s.text" class="d-seg">
              <span>{{ s.text }}</span
              ><span class="tag" :class="s.status === '缺' ? 'amber' : s.status === '齐全' ? 'green' : ''">{{ s.status }}</span>
            </div>
          </template>
          <template v-if="detail.deps.length">
            <div class="d-sub">依赖</div>
            <div v-for="d in detail.deps" :key="d.k" class="d-seg">
              <span>{{ d.text }}</span
              ><span class="tag" :class="d.tag === '没写进描述' ? '' : 'red'">{{ d.tag }}</span>
            </div>
          </template>
          <div class="d-btns">
            <button v-if="canvasCollapsed" class="btn" @click="emit('expandCanvas')">展开画布</button>
            <button class="btn" @click="emit('showIo')">看接口来去 ›</button>
          </div>
        </template>
      </aside>
    </div>
    <div v-if="m.expandable.length || m.canModule" class="grain">
      <button v-for="b in m.expandable" :key="b.id" class="btn" @click="toggleBand(b.id)">
        {{ b.open ? `收起${b.label}带` : `展开${b.label}带（${b.count} 个模块）` }}
      </button>
      <button v-if="m.canModule && (m.summary !== 'module' || grain === 'module')" class="btn" data-testid="matrix-grain" @click="toggleGrain">
        {{ grain === 'module' ? `回到${view.parentId === index.rootId ? '按层' : '按带'}汇总` : '切到模块粒度' }}
      </button>
    </div>
    <div class="lg">
      <span><b class="lg-line"></b> 带的分界</span>
      <span v-if="!m.couple && lens !== 'fact'"><i class="lg-sw" :style="{ background: UPWARD_BG }"></i> 向上（不是控制反转的）</span>
      <template v-if="lens === 'contrast' && !m.couple">
        <span><b class="red">无</b> 缺代码依据（无承载）</span>
        <span><b class="amber">缺</b> 缺代码依据（缺段）</span>
        <span>┄ 没写进描述</span>
        <span><b class="red">违</b> 违反规则（浅色为已登记）</span>
        <span>模块级、外部：算对得上</span>
      </template>
      <span v-if="lens === 'fact' && m.typeOnly">只引类型 {{ m.typeOnly }} 条未计入</span>
      <span>行合计 = 出 · 列合计 = 入</span>
      <span v-if="lens === 'claim' && !m.couple">代码 ▾ 关时不标差异（打开对照看）</span>
    </div>
    <div v-if="tip" class="tip" role="tooltip" data-testid="matrix-tip">{{ tip }}</div>
  </div>
</template>

<style scoped>
.mx-doc {
  padding: 8px 14px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
  font-size: 12px;
  color: #1c2330;
}
.mx-doc.wide {
  padding: 12px 20px;
  gap: 10px;
}
.head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  color: #4d5767;
}
.head b {
  color: #1c2330;
}
.couple {
  display: flex;
  gap: 6px;
  align-items: center;
}
.locate {
  font-size: 11.5px;
  color: #3d2a73;
  background: #f1eefb;
  border: 1px solid #d9cdf2;
  border-radius: 6px;
  padding: 5px 9px;
}
.missing {
  font-size: 11.5px;
  color: #667080;
}
.body {
  display: flex;
  gap: 20px;
  align-items: flex-start;
}
.body.below {
  flex-direction: column;
  gap: 10px;
}
.body.below .detail {
  width: 100%;
  max-width: 560px;
  border-left: none;
  border-top: 1px solid #eef0f3;
  padding: 8px 0 0;
}
.d-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
}
.d-fold {
  border: none;
  background: none;
  color: #2f6fe4;
  font: inherit;
  cursor: pointer;
  padding: 0;
}
.grid-wrap {
  overflow-x: auto;
  max-width: 100%;
}
.grid {
  border-collapse: collapse;
  font-family:
    JetBrains Mono,
    ui-monospace,
    monospace;
  font-size: 10.5px;
}
.wide .grid {
  font-size: 12px;
}
th.col {
  font-weight: 400;
  font-size: 9.5px;
  color: #667080;
  text-align: center;
  height: 16px;
  white-space: nowrap;
  cursor: pointer;
  font-family:
    Inter,
    PingFang SC,
    system-ui,
    sans-serif;
}
.wide th.col {
  writing-mode: vertical-rl;
  text-align: left;
  height: 104px;
  padding: 0 0 6px;
  vertical-align: bottom;
  font-size: 12px;
  color: #4d5767;
}
.wide th.col.flat {
  writing-mode: horizontal-tb;
  text-align: center;
  height: 22px;
  padding: 0 4px 4px;
  white-space: nowrap;
}
th.col.brk {
  border-left: 2.5px solid #4d5767;
}
th.col.on,
th.row.on {
  color: #1c2330;
  font-weight: 600;
}
th.sum {
  font-weight: 600;
  font-size: 10px;
  color: #4d5767;
  padding-left: 6px;
  vertical-align: bottom;
  text-align: left;
}
th.row {
  font-weight: 400;
  color: #4d5767;
  text-align: left;
  padding: 0 8px 0 0;
  white-space: nowrap;
  font-size: 11px;
  height: 27px;
  cursor: pointer;
  font-family:
    Inter,
    PingFang SC,
    system-ui,
    sans-serif;
}
.wide th.row {
  font-size: 12.5px;
  height: 38px;
}
th.row.brk,
td.total.brk {
  border-top: 2.5px solid #4d5767;
}
th.row .note {
  color: #667080;
  font-size: 9.5px;
  margin-left: 2px;
}
.wide th.row .note {
  font-size: 11px;
  margin-left: 6px;
}
td.cell {
  width: var(--cell, 27px);
  min-width: var(--cell, 27px);
  height: 27px;
  border: 1px solid #e4e7ec;
  text-align: center;
  padding: 0;
  position: relative;
}
.wide td.cell {
  width: 38px;
  min-width: 38px;
  height: 38px;
}
.mark {
  position: absolute;
  right: 2px;
  top: 0;
  font-style: normal;
  font-size: 8.5px;
  font-weight: 700;
  line-height: 1.2;
}
.wide .mark {
  font-size: 10px;
}
.mark + .mark {
  top: auto;
  bottom: 0;
}
.mark.none,
.mark.violation {
  color: #b42318;
}
.mark.known {
  color: #d9928b;
}
.mark.partial {
  color: #8a5a00;
}
.mark.undescribed {
  color: #4d5767;
}
.mark.inner {
  color: #8a93a0;
  font-weight: 400;
}
td.total {
  padding: 0 0 0 6px;
  font-weight: 600;
  color: #4d5767;
  text-align: left;
}
tr.in td {
  border-top: 1px solid #c3c9d3;
  text-align: center;
  font-weight: 600;
  color: #4d5767;
  height: 27px;
  font-size: 10px;
}
tr.in td.brk {
  border-left: 2.5px solid #4d5767;
}
tr.in td.grand {
  padding-left: 6px;
  font-weight: 700;
  color: #1c2330;
  text-align: left;
}
.wide tr.in td {
  height: 38px;
  font-size: 11.5px;
}
.detail {
  width: 330px;
  flex: none;
  border-left: 1px solid #eef0f3;
  padding: 4px 0 0 20px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.d-head {
  font-size: 11px;
  color: #667080;
}
.d-title {
  font-size: 16px;
  font-weight: 600;
}
.mono {
  font-family:
    JetBrains Mono,
    monospace;
}
.d-tags {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}
.d-sum {
  font-size: 11.5px;
  color: #4d5767;
}
.d-sub {
  font-size: 11.5px;
  color: #667080;
  margin-top: 6px;
}
.d-seg {
  font-size: 12.5px;
  display: flex;
  justify-content: space-between;
  gap: 8px;
  padding: 4px 0;
  border-bottom: 1px solid #f1f3f6;
}
.d-mem {
  border: none;
  border-bottom: 1px solid #f1f3f6;
  background: none;
  font: inherit;
  color: inherit;
  text-align: left;
  cursor: pointer;
  width: 100%;
}
.d-mem.on {
  font-weight: 600;
  background: #f6f7f9;
}
.d-btns,
.grain {
  display: flex;
  gap: 6px;
  margin-top: 4px;
  flex-wrap: wrap;
}
.tag {
  font-size: 10.5px;
  padding: 1px 6px;
  border-radius: 4px;
  background: #f1f3f6;
  color: #4d5767;
  white-space: nowrap;
}
.tag.amber {
  background: #fff4e0;
  color: #8a5a00;
}
.tag.red {
  background: #fde8e6;
  color: #b42318;
}
.tag.green {
  background: #e5f4ea;
  color: #1f7a3d;
}
.btn {
  border: 1px solid #dde1e7;
  background: #fff;
  border-radius: 7px;
  padding: 4px 10px;
  font-size: 12px;
  color: #4d5767;
  font-family: inherit;
  white-space: nowrap;
  cursor: pointer;
}
.lg {
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
  font-size: 11.5px;
  color: #4d5767;
  align-items: center;
}
.lg-line {
  display: inline-block;
  width: 16px;
  border-top: 2.5px solid #4d5767;
  vertical-align: middle;
}
.lg-sw {
  display: inline-block;
  width: 12px;
  height: 12px;
  vertical-align: -2px;
}
.lg .red {
  color: #b42318;
}
.lg .amber {
  color: #8a5a00;
}
.tip {
  align-self: flex-start;
  background: #1c2330;
  color: #fff;
  font-size: 11.5px;
  padding: 6px 9px;
  border-radius: 6px;
  line-height: 1.55;
  white-space: normal;
  max-width: 100%;
}
</style>
