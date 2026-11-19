<script setup lang="ts">
/**
 * 编辑层（C8，X56、X57，ADR-0089；1-3、2-5；原型 10、16 号）：叠在画布之上，只负责拖动换带的手势与反馈，不画节点、不画线。
 *   拖起：按下在模块上、移动超过阈值才算拖（短按仍是点击选中）；先问 refusal(模块)——根层、依赖深度的行、「未归层」、AI 回合中等
 *     不能拖时，指针处一个禁止记号加原因，松手消失，什么都不留。
 *   拖动中：原节点和线不动；原位一圈浅色描边；色块跟手；原位到色块一条中性色细实线加箭头（Q4）；
 *     在另一条可落的带上：整条带高亮，提示「松手：换到「X」带」，会多出 / 少掉向上的关系时第二行写条数（previewRestratum，裁决 40）；
 *     并发 draft（改动清单顶上的待定行，I 的 setDragDraft）；离开目标带、松手、Esc 时发 draft(null)。
 *   松手：在可落的带上发 drop(模块, 层)，由调用方走 desk.edit.restratify；其他地方松手 = 取消。Esc 取消，什么都不留。
 * 自己不读 desk：位置、行、视口、名称、拒绝原因、预览都由调用方给（第二段由 GraphCanvas 挂载、DeskView 接 desk.edit）。
 * 监听挂在编辑层的父元素（画布容器）上、捕获阶段；拖动中拦下指针事件，不让画布平移、不触发选中。层本身 pointer-events: none。
 */
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import type { LayoutRow, PositionedView } from '@/layout/layout'
import { upwardHint } from '@/layout/canvas'
import { UNSTRATIFIED_STRATUM } from '@/model'
import { RESTRATIFY_ROOT, RESTRATIFY_UNDECLARED } from '@/state/desk/edit/commands/commands'
import {
  bandAt,
  boxToScreen,
  DRAG_STYLE,
  DRAG_THRESHOLD,
  dropBands,
  dropHint,
  GHOST,
  localStratum,
  moduleAt,
  rowOfModule,
  toFlow,
  type DropBand,
  type Point,
  type Viewport,
} from './editDrag'

export interface DragDraft {
  module: string
  name: string
  from: string
  to: string
}

const props = defineProps<{
  positioned: PositionedView
  rows: readonly LayoutRow[]
  viewport: Viewport
  /** 模块的显示名 */
  nameOf: (id: string) => string
  /** 层（局部 ID）的显示名 */
  stratumName: (stratum: string) => string
  /** 拖起（不给层）与落点（给层）的拒绝原因；null = 可以（I 的 restratifyRefusal） */
  refusal: (id: string, stratum?: string) => string | null
  /** 松手后向上的关系条数的变化（previewRestratum） */
  preview: (id: string, stratum: string) => number
}>()

const emit = defineEmits<{
  draft: [draft: DragDraft | null]
  drop: [id: string, stratum: string]
}>()

const el = ref<SVGSVGElement | null>(null)
const host = shallowRef<HTMLElement | null>(null)

/** 按下还没过阈值 */
const pressed = shallowRef<{ id: string; at: Point; pointer: number } | null>(null)
/** 正在拖 */
const drag = shallowRef<{ id: string; from: string; at: Point; target: DropBand | null; why: string | null } | null>(null)
/** 拖起被拒：原因与位置（松手消失） */
const refused = shallowRef<{ at: Point; why: string } | null>(null)

const bands = computed(() => dropBands(props.positioned, props.rows))

const local = (e: PointerEvent): Point => {
  const r = host.value!.getBoundingClientRect()
  return { x: e.clientX - r.left, y: e.clientY - r.top }
}

/** 模块所在带的层（局部 ID）；不在可落的带里为 null */
const stratumOfModule = (id: string): string | null => {
  const row = rowOfModule(props.rows, id)
  if (!row) return null
  const hit = bands.value.find(b => b.row === row.id)?.stratum
  if (hit) return hit
  // 「未归层」带里的模块也能拖进某条带（X60）
  const key = props.positioned.view.bands?.find(b => b.layerId === row.id)?.stratum
  return key && localStratum(key) === UNSTRATIFIED_STRATUM ? UNSTRATIFIED_STRATUM : null
}

const lastDraft = ref<string | null>(null)
function sendDraft(d: DragDraft | null) {
  const key = d ? `${d.module}>${d.to}` : null
  if (key === lastDraft.value) return
  lastDraft.value = key
  emit('draft', d)
}

function reset() {
  if (drag.value) sendDraft(null)
  pressed.value = null
  drag.value = null
  refused.value = null
}

function onDown(e: PointerEvent) {
  if (e.button !== 0) return
  const p = local(e)
  const id = moduleAt(props.positioned, toFlow(p, props.viewport))
  if (!id) return
  // 命令层放行、但它所在的行不是可拖的带（G8：根层带里的核心模块、依赖深度的行）——拖起同样给原因
  const why = props.refusal(id) ?? rowRefusal(id)
  if (why) {
    // 拖起即说明（原型 16 号③）；不拦点击：短按照常选中
    refused.value = { at: p, why }
    return
  }
  pressed.value = { id, at: p, pointer: e.pointerId }
}

/** 行本身不让拖的原因：根层的带（就是层模块）、依赖深度的行；能拖或不在任何行里为 null */
function rowRefusal(id: string): string | null {
  if (stratumOfModule(id)) return null
  const row = rowOfModule(props.rows, id)
  if (!row) return null
  return row.kind === 'depth' || row.kind === 'unstratified' ? RESTRATIFY_UNDECLARED : RESTRATIFY_ROOT
}

/** 拖动换带不能和画布平移抢：按在能拖的模块上时，mousedown 不往下传（Vue Flow 的平移听 mousedown）；空白处照常平移 */
function onMouseDown(e: MouseEvent) {
  if (e.button !== 0 || !host.value) return
  const r = host.value.getBoundingClientRect()
  const id = moduleAt(props.positioned, toFlow({ x: e.clientX - r.left, y: e.clientY - r.top }, props.viewport))
  if (id && stratumOfModule(id)) {
    e.stopPropagation()
    // 不起文字选择与浏览器自带的拖放（它们会发 pointercancel，把拖动打断）；单击照常触发 click（选中）
    e.preventDefault()
  }
}
/** 手势进行中不让浏览器起原生拖放 */
function onDragStart(e: DragEvent) {
  if (pressed.value || drag.value) e.preventDefault()
}

function aim(id: string, p: Point) {
  const from = drag.value!.from
  const band = bandAt(bands.value, toFlow(p, props.viewport))
  const target = band && band.stratum !== from ? band : null
  const why = target ? props.refusal(id, target.stratum) : null
  drag.value = { ...drag.value!, at: p, target, why }
  sendDraft(target && !why ? { module: id, name: props.nameOf(id), from: props.stratumName(from), to: props.stratumName(target.stratum) } : null)
}

function onMove(e: PointerEvent) {
  const p = local(e)
  if (drag.value) {
    e.stopPropagation()
    e.preventDefault()
    aim(drag.value.id, p)
    return
  }
  const pr = pressed.value
  if (!pr || Math.hypot(p.x - pr.at.x, p.y - pr.at.y) < DRAG_THRESHOLD) return
  const from = stratumOfModule(pr.id)
  pressed.value = null
  if (!from) return
  e.stopPropagation()
  drag.value = { id: pr.id, from, at: p, target: null, why: null }
  try {
    host.value?.setPointerCapture?.(pr.pointer)
  } catch {
    /* jsdom 等环境没有指针捕获 */
  }
  aim(pr.id, p)
}

function onUp(e: PointerEvent) {
  if (drag.value) {
    e.stopPropagation()
    e.preventDefault()
    // 落点按松手的位置定（没有最后一次 move 时也对）
    aim(drag.value.id, local(e))
    const d = drag.value
    if (d.target && !d.why) emit('drop', d.id, d.target.stratum)
  }
  reset()
}

/** 拖过之后的那一下点击不算选中 */
const swallow = ref(false)
function onUpCapture(e: PointerEvent) {
  swallow.value = !!drag.value
  onUp(e)
}
function onClick(e: MouseEvent) {
  if (!swallow.value) return
  swallow.value = false
  e.stopPropagation()
  e.preventDefault()
}

function onKey(e: KeyboardEvent) {
  if (e.key !== 'Escape' || (!drag.value && !pressed.value && !refused.value)) return
  e.stopPropagation()
  reset()
}

onMounted(() => {
  host.value = el.value?.parentElement ?? null
  const h = host.value
  if (!h) return
  h.addEventListener('pointerdown', onDown, true)
  h.addEventListener('mousedown', onMouseDown, true)
  h.addEventListener('dragstart', onDragStart, true)
  h.addEventListener('pointermove', onMove, true)
  h.addEventListener('pointerup', onUpCapture, true)
  h.addEventListener('pointercancel', reset, true)
  h.addEventListener('click', onClick, true)
  window.addEventListener('keydown', onKey, true)
})
onBeforeUnmount(() => {
  const h = host.value
  h?.removeEventListener('pointerdown', onDown, true)
  h?.removeEventListener('mousedown', onMouseDown, true)
  h?.removeEventListener('dragstart', onDragStart, true)
  h?.removeEventListener('pointermove', onMove, true)
  h?.removeEventListener('pointerup', onUpCapture, true)
  h?.removeEventListener('pointercancel', reset, true)
  h?.removeEventListener('click', onClick, true)
  window.removeEventListener('keydown', onKey, true)
  if (drag.value) sendDraft(null)
})

const S = DRAG_STYLE

/** 原位（屏幕坐标）：节点盒子外扩一圈 */
const origin = computed(() => {
  const d = drag.value
  const b = d && props.positioned.nodes.get(d.id)
  if (!b) return null
  const s = boxToScreen(b, props.viewport)
  const pad = S.origin.pad
  return { x: s.x - pad, y: s.y - pad, w: s.w + pad * 2, h: s.h + pad * 2 }
})
const ghost = computed(() => (drag.value ? { x: drag.value.at.x - GHOST.dx, y: drag.value.at.y - GHOST.dy, w: GHOST.w, h: GHOST.h } : null))
/** 牵引线：原位底边中点 → 色块顶边中点（色块在原位上方时反过来接） */
const tether = computed(() => {
  const o = origin.value
  const g = ghost.value
  if (!o || !g) return null
  const down = g.y > o.y + o.h / 2
  const a = { x: o.x + o.w / 2, y: down ? o.y + o.h : o.y }
  const b = { x: g.x + g.w / 2, y: down ? g.y : g.y + g.h }
  return { a, b }
})
const target = computed(() => (drag.value?.target && !drag.value.why ? boxToScreen(drag.value.target.box, props.viewport) : null))
/** 提示：目标带可落 → 「松手：换到「X」带」+ 向上的条数；目标带被拒 → 原因 */
const hint = computed(() => {
  const d = drag.value
  const g = ghost.value
  if (!d?.target || !g) return null
  const main = d.why ?? dropHint(props.stratumName(d.target.stratum))
  const sub = d.why ? null : upwardHint(props.preview(d.id, d.target.stratum))
  return { x: g.x + g.w / 2, y: g.y - 52, main, sub, w: Math.max(140, main.length * 11 + 28) }
})
const refusedPill = computed(() => {
  const r = refused.value
  return r ? { x: r.at.x, y: r.at.y - 40, w: Math.max(140, r.why.length * 11 + 28) } : null
})

/** 供测试与调试：当前状态的简单描述 */
const state = computed(() => (drag.value ? 'dragging' : refused.value ? 'refused' : pressed.value ? 'pressed' : 'idle'))
defineExpose({ cancel: reset, state })
</script>

<template>
  <svg ref="el" class="edit-layer" :data-state="state" aria-hidden="true">
    <defs>
      <marker id="edit-tether-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
        <path d="M0 0 L8 4 L0 8 Z" :fill="S.tether.stroke" />
      </marker>
    </defs>
    <rect
      v-if="target"
      class="edit-target"
      :x="target.x"
      :y="target.y"
      :width="target.w"
      :height="target.h"
      :rx="S.target.rx"
      :fill="S.target.fill"
      fill-opacity="0.6"
      :stroke="S.target.stroke"
      :stroke-width="S.target.width"
      :stroke-dasharray="S.target.dash"
    />
    <rect
      v-if="origin"
      class="edit-origin"
      :x="origin.x"
      :y="origin.y"
      :width="origin.w"
      :height="origin.h"
      :rx="S.origin.rx"
      fill="none"
      :stroke="S.origin.stroke"
      :stroke-width="S.origin.width"
    />
    <line
      v-if="tether"
      class="edit-tether"
      :x1="tether.a.x"
      :y1="tether.a.y"
      :x2="tether.b.x"
      :y2="tether.b.y"
      :stroke="S.tether.stroke"
      :stroke-width="S.tether.width"
      marker-end="url(#edit-tether-arrow)"
    />
    <g v-if="ghost && drag" class="edit-ghost">
      <rect
        :x="ghost.x"
        :y="ghost.y"
        :width="ghost.w"
        :height="ghost.h"
        rx="6"
        :fill="S.ghost.fill"
        :stroke="S.ghost.stroke"
        stroke-width="1.5"
        opacity="0.95"
      />
      <text :x="ghost.x + ghost.w / 2" :y="ghost.y + ghost.h / 2 + 4" :font-size="S.ghost.font" text-anchor="middle" :fill="S.ghost.text">
        {{ nameOf(drag.id) }}
      </text>
    </g>
    <g v-if="hint" class="edit-hint">
      <rect :x="hint.x - hint.w / 2" :y="hint.y" :width="hint.w" :height="S.pill.h" :rx="S.pill.rx" :fill="S.pill.fill" />
      <text class="edit-hint-main" :x="hint.x" :y="hint.y + 15" :font-size="S.pill.font" text-anchor="middle" :fill="S.pill.text">{{ hint.main }}</text>
      <text v-if="hint.sub" class="edit-hint-sub" :x="hint.x" :y="hint.y + 36" :font-size="S.pill.sub" text-anchor="middle" :fill="S.pill.subText">
        {{ hint.sub }}
      </text>
    </g>
    <g v-if="refused && refusedPill" class="edit-refused">
      <g :transform="`translate(${refused.at.x} ${refused.at.y})`">
        <circle cx="0" cy="0" :r="S.forbid.r" fill="#fff" :stroke="S.forbid.stroke" stroke-width="2" />
        <path d="M-6 6 L6 -6" :stroke="S.forbid.stroke" stroke-width="2" />
      </g>
      <rect :x="refusedPill.x - refusedPill.w / 2" :y="refusedPill.y" :width="refusedPill.w" :height="S.pill.h" :rx="S.pill.rx" :fill="S.pill.fill" />
      <text class="edit-refused-why" :x="refusedPill.x" :y="refusedPill.y + 15" :font-size="S.pill.font" text-anchor="middle" :fill="S.pill.text">
        {{ refused.why }}
      </text>
    </g>
  </svg>
</template>

<style scoped>
.edit-layer {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  overflow: visible;
  z-index: 6;
  font-family: inherit;
}
</style>
