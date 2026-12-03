<script setup lang="ts">
/**
 * 关系边与临时线（L10、ADR-0018、ADR-0029）：一个通道一个维度——
 * 颜色 = 关系类型（查询低饱和 + 半透明、委托实色、未分类中性灰）；线型 = 行为还是依赖（L18，ADR-0035：交互实线，依赖类的线虚线）；箭头 = 同步实心、异步空心；
 * 插座 = 经端口（L12，目标端与箭头叠放；与标签「端口」并存）；线宽 = 聚合条数三档；标签位 = ×N 与 L26 的异常和修饰，一律画成 pill（EdgePill）：
 * 至多两段——异常段（违规、向上……，警示色）在前、修饰段（机制 L35、混合、经上层，中性）在后，标签至多两个、其余「+k」（ADR-0041）；
 * 晕 = 设计变更、选中（强调色窄晕）、回放当前（宽晕 + 流动）。
 * 对照态（V21、V22，ADR-0087）：对得上的安静画（降不透明度）；全部无承载的空心线；含缺段的线在标签处断开、标签写「缺段」、两端短竖线（带文字的断口）；
 *   全部不判定的灰显；违规是线外红色光晕加徽标（线芯保留种类色），已登记的不加光晕、徽标浅一档（Q8）；选中的一处加灰色光晕。
 * 承载链（V23，裁决 35）：中性深灰依赖虚线，缺段是带文字的断口，不画点线。依赖类的线（依赖差异线、组装叠加、承载链）用依赖的端点记号（UmlMarker）。
 */
import { computed } from 'vue'
import { BaseEdge } from '@vue-flow/core'
import type { RouteEdgeData } from '@/layout/canvas'
import { labelWidth } from '@/layout/canvas'
import type { Point } from '@/layout/layout'
import { horizontalCurve, retractEnd, roundedPolyline, verticalCurve } from './routePath'
import ArrowMarker from './ArrowMarker.vue'
import SocketMarker from './SocketMarker.vue'
import EdgePill, { type PillPart } from './EdgePill.vue'
import UmlMarker from './UmlMarker.vue'
import { EDIT_STYLE } from '@/layout/canvas'
import { DOT_ARROW, FLOW, HIT_WIDTH, LENS, arrowDepth, arrowSize, isDependencyLine, strokeColor, strokeStyle } from './edgeStyle'
import { depEnds, umlDepth } from './depStyle'

const props = defineProps<{ id: string; data: RouteEdgeData }>()

const draw = (pts: Point[]) => {
  const c = props.data.route.curve
  if (c && pts.length === 2) return c === 'h' ? horizontalCurve(pts[0], pts[1]) : verticalCurve(pts[0], pts[1])
  return roundedPolyline(pts, 8, props.data.jumps)
}

const look = computed(() => ({ ...props.data, type: props.data.edge.type }))
const color = computed(() => strokeColor(look.value))
/** V21：空心线——外缘加宽，芯画背景色 */
const hollow = computed(() => !props.data.temp && props.data.lens?.look === 'hollow' && !props.data.dim)
const base = computed(() => {
  const s = { ...strokeStyle(look.value), ...(props.data.temp ? {} : { transition: 'opacity 0.15s' }) }
  return hollow.value ? { ...s, strokeWidth: Number(s.strokeWidth) + LENS.hollowOuter } : s
})
/** L25：悬停的边加粗一档、不透明度拉满（查询线悬停时也变实）；衬边比线宽 4px */
const style0 = computed(() => (props.data.hovered ? { ...base.value, strokeWidth: Number(base.value.strokeWidth) + 1, opacity: 1 } : base.value))
const casing = computed(() => (props.data.hovered || props.data.hoverPair ? Number(style0.value.strokeWidth) + (props.data.hovered ? 9 : 4) : 0))
/** L20②、L23a②（ADR-0036 返工）：散开到端口点的一段（`#to:`）——走线终点就是点的边缘，箭头小一档 */
const toDot = computed(() => props.id.includes('#to:'))
/** 箭头大小随线宽档；线在箭头处回缩一个箭头深度（晕仍沿完整走线） */
const size = computed(() => (toDot.value ? DOT_ARROW : arrowSize(props.data.weight)))
const path = computed(() => draw(props.data.route.points))
/** L18、L16：依赖类的线用依赖的端点记号——组装叠加依赖方一端实心菱形、被依赖方开口箭头；依赖差异线与承载链开口箭头 */
const dep = computed(() => (isDependencyLine(props.data) ? depEnds(props.data.temp === 'assembly' ? 'assembly' : 'use') : null))
const linePath = computed(() => {
  const { points, curve } = props.data.route
  if (!dep.value) return draw(retractEnd(points, curve, arrowDepth(size.value)))
  let pts = retractEnd(points, curve, umlDepth(dep.value.end, size.value))
  if (dep.value.start) pts = retractEnd([...pts].reverse(), curve, umlDepth(dep.value.start, size.value)).reverse()
  return draw(pts)
})

/** 每条边自带箭头 marker，颜色跟随线色 */
const markerId = computed(() => `arrow-${props.id.replace(/[^\w-]/g, c => `_${c.charCodeAt(0)}`)}`)
const depStartId = computed(() => `${markerId.value}-start`)
const maskId = computed(() => `${markerId.value}-gap`)
/** L12：经端口的边在目标端加插座记号（沿完整走线的终点定向，与箭头叠放） */
const socket = computed(() => !!props.data.port)
const socketId = computed(() => `socket-${markerId.value.slice('arrow-'.length)}`)
/** L26：标签位——变淡时不写；没给段的整串为一段，按 warn 着色；对照态与承载链按色调分段 */
/** C8、X59（线 H，ADR-0089）：「含换带 N」贴在标签位右侧（原型 9 号③：底 #e5defa、字 #3d2a73 9.5 粗，高 17）；没有标签位时贴在线中点 */
const editNote = computed(() => {
  const text = props.data.editNote
  const at = props.data.route.label
  if (!text || props.data.dim || !at) return null
  const w = Math.round(text.length * 9.5 + 10)
  const left = pill.value ? labelWidth(props.data.label) / 2 + 6 : -w / 2
  return { x: at.x + left, y: at.y - 8.5, w, text }
})
const pill = computed(() => {
  const { label, dim, route, segments, warn, tones, labelFolded, hovered, selected } = props.data
  // F4：收进悬停的标签只在悬停或选中这条线时写
  if (dim || !label || !route.label || (labelFolded && !hovered && !selected)) return null
  const parts: PillPart[] = tones?.length
    ? tones.map(t => ({ text: t.text, warn: t.tone !== 'plain', tone: t.tone }))
    : (segments ?? [{ text: label, warn: !!warn }])
  return { x: route.label.x, y: route.label.y, segments: parts }
})
/**
 * V21、V23：带文字的断口——缺段的线（对照态含缺段、承载链缺的一段）在标签处断开：遮住标签与两侧留白，两端各一条短竖线（垂直于线的走向）
 */
const gap = computed(() => {
  const p = pill.value
  const d = props.data
  if (!p || !(d.chain?.state === 'missing' || (!d.temp && d.lens?.look === 'gap'))) return null
  const w = p.segments.reduce((n, s) => n + labelWidth(s.text), 0) + 3 * Math.max(0, p.segments.length - 1)
  const pts = d.route.points
  let horizontal = true
  // 断口落在线上：标签贴在竖线旁边时（审核 I3，标签避让），断口取标签中心在最近一段上的投影
  let q = { x: p.x, y: p.y }
  if (d.route.curve || pts.length < 2) {
    const a = pts[0]
    const b = pts[pts.length - 1]
    horizontal = !!a && !!b && Math.abs(b.x - a.x) >= Math.abs(b.y - a.y)
  } else {
    let best = Infinity
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1]
      const b = pts[i]
      const vertical = Math.abs(a.x - b.x) < 0.5
      const dist = vertical
        ? Math.abs(p.x - a.x) + Math.max(0, Math.min(a.y, b.y) - p.y, p.y - Math.max(a.y, b.y))
        : Math.abs(p.y - a.y) + Math.max(0, Math.min(a.x, b.x) - p.x, p.x - Math.max(a.x, b.x))
      if (dist < best) {
        best = dist
        horizontal = !vertical
        q = vertical
          ? { x: a.x, y: Math.min(Math.max(p.y, Math.min(a.y, b.y)), Math.max(a.y, b.y)) }
          : { x: Math.min(Math.max(p.x, Math.min(a.x, b.x)), Math.max(a.x, b.x)), y: a.y }
      }
    }
  }
  const pad = LENS.gapPad
  const t = LENS.gapTick
  const hw = w / 2 + pad
  const hh = 8 + pad
  const rect = horizontal ? { x: q.x - hw, y: q.y - 12, w: hw * 2, h: 24 } : { x: q.x - 40, y: q.y - hh, w: 80, h: hh * 2 }
  const ticks = horizontal
    ? `M${q.x - hw},${q.y - t} V${q.y + t} M${q.x + hw},${q.y - t} V${q.y + t}`
    : `M${q.x - t},${q.y - hh} H${q.x + t} M${q.x - t},${q.y + hh} H${q.x + t}`
  return { rect, ticks }
})
const style = computed(() => (gap.value ? { ...style0.value, mask: `url(#${maskId.value})` } : style0.value))
/** V21：违规光晕（新的红色，已登记的不加，Q8）与选中一处的灰色光晕 */
const halo = computed(() => (props.data.lens?.violation === 'new' && !props.data.dim ? Number(style0.value.strokeWidth) + LENS.haloExtra : 0))
const placeHalo = computed(() => (props.data.selected && props.data.lens ? Number(style0.value.strokeWidth) + LENS.placeHaloExtra + (halo.value ? 4 : 0) : 0))
</script>

<template>
  <defs>
    <UmlMarker v-if="dep" :id="markerId" :end="dep.end" :color="color" :size="size" :line-width="style0.strokeWidth" />
    <ArrowMarker v-else :id="markerId" :kind="data.arrow" :color="color" :size="size" :line-width="style0.strokeWidth" />
    <UmlMarker v-if="dep?.start" :id="depStartId" :end="dep.start" :color="color" :size="size" :line-width="style0.strokeWidth" start />
    <SocketMarker v-if="socket" :id="socketId" :color="color" :size="size" />
    <mask v-if="gap" :id="maskId" maskUnits="userSpaceOnUse" x="-100000" y="-100000" width="200000" height="200000">
      <rect x="-100000" y="-100000" width="200000" height="200000" fill="white" />
      <rect :x="gap.rect.x" :y="gap.rect.y" :width="gap.rect.w" :height="gap.rect.h" fill="black" />
    </mask>
  </defs>
  <path
    v-if="data.change"
    :d="path"
    class="edge-diff"
    fill="none"
    :stroke="`var(--diff-${data.change})`"
    :stroke-width="9"
    stroke-linecap="round"
    stroke-linejoin="round"
    :opacity="data.dim ? 0.06 : 0.28"
  />
  <path
    v-if="data.editHalo"
    :d="path"
    class="edge-edit-halo"
    :data-halo="data.editHalo"
    fill="none"
    :stroke="EDIT_STYLE.halo[data.editHalo]"
    stroke-width="10"
    stroke-linecap="round"
    stroke-linejoin="round"
    :opacity="data.dim ? 0.3 : 1"
  />
  <path v-if="placeHalo" :d="path" class="edge-place-halo" fill="none" :stroke-width="placeHalo" stroke-linejoin="round" />
  <path
    v-if="halo"
    :d="path"
    class="edge-violation-halo"
    fill="none"
    :stroke-width="halo"
    stroke-linejoin="round"
    :style="gap ? { mask: `url(#${maskId})` } : undefined"
  />
  <path
    v-if="casing"
    :d="linePath"
    class="edge-hover-casing"
    :class="{ pair: !data.hovered }"
    fill="none"
    :stroke-width="casing"
    stroke-linecap="round"
    stroke-linejoin="round"
  />
  <path v-if="data.selected && !data.lens" :d="path" class="edge-selected-glow" fill="none" stroke-linecap="round" stroke-linejoin="round" />
  <path v-if="data.temp === 'carried'" :d="path" class="edge-carried-glow" fill="none" stroke-linecap="round" stroke-linejoin="round" />
  <path v-if="data.play === 'current' || data.play === 'hover'" :d="path" class="edge-glow" :class="data.play" fill="none" stroke-linecap="round" />
  <g
    :class="{ 'edge-label-pill': data.pill, 'edge-label-warn': data.warn }"
    :data-temp="data.temp"
    :data-mixed="data.mixed ? '' : undefined"
    :data-look="data.lens?.look"
    :data-violation="data.lens?.violation"
    :data-chain="data.chain?.state"
    :data-place="data.lens?.place"
  >
    <title v-if="data.title">{{ data.title }}</title>
    <BaseEdge
      :id="id"
      :path="linePath"
      :marker-end="`url(#${markerId})`"
      :marker-start="dep?.start ? `url(#${depStartId})` : undefined"
      :style="style"
      :interaction-width="HIT_WIDTH"
      :class="{ 'edge-selected': data.selected, 'edge-core': data.core }"
    />
    <path
      v-if="hollow"
      :d="linePath"
      class="edge-hollow"
      fill="none"
      :stroke-width="LENS.hollowInner"
      stroke-linejoin="round"
      :style="gap ? { mask: `url(#${maskId})` } : undefined"
    />
    <path v-if="gap" :d="gap.ticks" class="edge-gap-tick" fill="none" :stroke="color" stroke-width="2" />
    <EdgePill v-if="pill" :x="pill.x" :y="pill.y" :segments="pill.segments" :pill="!!data.pill" />
    <g v-if="editNote" class="edge-edit-note" data-testid="edit-note">
      <rect :x="editNote.x" :y="editNote.y" :width="editNote.w" height="17" rx="4" :fill="EDIT_STYLE.note.fill" />
      <text :x="editNote.x + editNote.w / 2" :y="editNote.y + 12" font-size="9.5" font-weight="600" text-anchor="middle" :fill="EDIT_STYLE.note.text">{{
        editNote.text
      }}</text>
    </g>
  </g>
  <path v-if="socket" :d="path" class="edge-socket" fill="none" stroke="none" :opacity="style0.opacity" :marker-end="`url(#${socketId})`" />
  <template v-if="data.play === 'current'">
    <path :d="linePath" class="edge-flow-base" fill="none" stroke-linecap="round" :stroke-width="FLOW.baseWidth" />
    <path
      :d="linePath"
      class="edge-flow"
      :class="{ reverse: data.flowReverse }"
      fill="none"
      stroke-linecap="round"
      :stroke-width="FLOW.width"
      :stroke-dasharray="FLOW.dash"
    />
  </template>
</template>

<style scoped>
.edge-diff,
.edge-socket,
.edge-hollow,
.edge-gap-tick,
.edge-violation-halo,
.edge-place-halo {
  pointer-events: none;
}

/* V21：空心线的芯（背景色） */
.edge-hollow {
  stroke: var(--surface);
}

/* V21：违规——线外红色光晕（线芯保留交互种类色，裁决 23） */
.edge-violation-halo {
  stroke: #f6c3bd;
}

/* C3：选中的一处——灰色光晕（原型 2、12 号） */
.edge-place-halo {
  stroke: rgba(28, 35, 48, 0.13);
}

/* L22：反向高亮的承载交互——强调色宽一档的晕 */
.edge-carried-glow {
  pointer-events: none;
  stroke: var(--accent);
  stroke-width: 9;
  opacity: 0.28;
}

/* L25（第十一轮）：悬停——线下垫背景色衬边并加投影，线本身加粗一档、不透明；配对边（L24）只垫衬边、不加投影 */
.edge-hover-casing {
  pointer-events: none;
  /* 原型 6 号②（审核 G13）：悬停是线下的黄色光晕（线宽 + 9） */
  stroke: var(--hover-halo);
}

.edge-hover-casing.pair {
  /* L24：配对的正向边只垫背景色衬边 */
  stroke: var(--surface);
}

/* 选中：强调色窄晕，与回放当前步骤的宽晕区分；线宽不变 */
.edge-selected-glow {
  pointer-events: none;
  stroke: var(--accent);
  stroke-width: 6;
  opacity: 0.35;
}

.edge-glow {
  pointer-events: none;
  stroke: var(--accent);
  stroke-width: 12;
  opacity: 0.18;
}

.edge-glow.hover {
  stroke: var(--warning);
}

/* 当前消息：沿步骤自己的方向流动（P10），与边的箭头相反时反向。
   底线加粗为强调色，上面走一串浅色短点——不管边本身什么颜色、多粗都看得出流动 */
.edge-flow-base {
  pointer-events: none;
  stroke: var(--accent);
}

.edge-flow {
  pointer-events: none;
  stroke: var(--surface);
  animation: flow 0.9s linear infinite;
}

.edge-flow.reverse {
  animation-direction: reverse;
}

@keyframes flow {
  to {
    stroke-dashoffset: -36;
  }
}
</style>
