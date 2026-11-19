<script setup lang="ts">
/**
 * 标签位（L26②，ADR-0041）：线中点的 pill，至多两段——异常段（警示色）在前、修饰段（中性）在后，段间留一点空；
 * 只有一个 <text>（各段一个 tspan），整串文字读得出（段之间垫一个不可见的「 · 」）。段宽按实际文字量，量不到时（测试环境）按估宽（labelWidth）。
 * 对照态与承载链（V21–V23，ADR-0087）的段带色调：无承载、违规红底；缺段琥珀；已登记的违规只留浅色描边（Q8）；未解释中性深；承载链齐全绿描边（原型 2、12 号）。
 * 尺寸照原型（A-03）：字号 10、左右内边距各 7、高 16。
 */
import { computed, ref, watchPostEffect } from 'vue'
import { PILL_GAP, labelWidth, type PillSegment } from '@/layout/canvas'
import type { ContrastTone } from '@/layout/canvas/contrast'

export type PillPart = PillSegment & { tone?: ContrastTone }

const props = defineProps<{ x: number; y: number; segments: PillPart[]; pill: boolean }>()

const PAD_Y = 2
const H = 16
const padX = computed(() => (props.pill ? 7 : 4))
const radius = computed(() => (props.segments.some(s => s.tone) ? 4 : props.pill ? 8 : 4))

const spans: (SVGTSpanElement | null)[] = []
const measured = ref<number[] | null>(null)
watchPostEffect(() => {
  const texts = props.segments.map(s => s.text)
  try {
    const w = texts.map((_, i) => spans[i]?.getComputedTextLength?.() ?? 0)
    measured.value = w.every(n => n > 0) ? w : null
  } catch {
    measured.value = null
  }
})

/** 各段的盒子（相对 pill 左沿），整体以 (x, y) 为中心 */
const boxes = computed(() => {
  let at = 0
  const out = props.segments.map((s, i) => {
    const text = measured.value?.[i] ?? labelWidth(s.text) - 14
    const w = text + padX.value * 2
    const box = { ...s, x: at, w, cls: s.tone ? `tone-${s.tone}` : s.warn ? 'warn' : 'plain' }
    at += w + PILL_GAP
    return box
  })
  return { items: out, w: Math.max(0, at - PILL_GAP) }
})
</script>

<template>
  <g class="edge-pill" :transform="`translate(${x - boxes.w / 2}, ${y - H / 2})`">
    <rect
      v-for="(b, i) in boxes.items"
      :key="`bg${i}`"
      class="vue-flow__edge-textbg"
      :class="b.cls"
      :x="b.x"
      :y="0"
      :width="b.w"
      :height="H"
      :rx="radius"
      :ry="radius"
    />
    <text class="vue-flow__edge-text" :y="H / 2 + PAD_Y / 2" dominant-baseline="middle">
      <template v-for="(b, i) in boxes.items" :key="`t${i}`">
        <tspan v-if="i" class="pill-sep" visibility="hidden"> · </tspan>
        <tspan
          :ref="el => (spans[i] = el as SVGTSpanElement | null)"
          class="pill-text"
          :class="b.cls"
          :data-tone="b.tone"
          :x="b.x + padX"
          :y="H / 2 + PAD_Y / 2"
          >{{ b.text }}</tspan
        >
      </template>
    </text>
  </g>
</template>

<style scoped>
.vue-flow__edge-text {
  font-size: 10px;
}

/* 警示色只给异常段；修饰段中性（L26②） */
.pill-text.warn {
  fill: var(--warning);
}

.pill-text.plain {
  fill: var(--text-2);
}

.vue-flow__edge-textbg.warn {
  stroke: var(--warning);
}

/* V21–V23 色调（原型 2、12 号静态页的样式值）；描边压过全局「含异常的 pill 警示色描边」（styles.css .edge-label-warn） */
.vue-flow__edge-textbg.tone-none,
.vue-flow__edge-textbg.tone-violation,
.vue-flow__edge-textbg.tone-up {
  fill: #fde8e6;
  stroke: #e5a39b !important;
}
.pill-text.tone-none,
.pill-text.tone-violation,
.pill-text.tone-up {
  fill: #b42318;
  font-weight: 600;
}
.vue-flow__edge-textbg.tone-gap {
  fill: #fff4e0;
  stroke: #e0b44b !important;
}
.pill-text.tone-gap {
  fill: #7a5200;
  font-weight: 600;
}
/* Q8：已登记的违规弱一档——白底、浅色描边、浅字 */
.vue-flow__edge-textbg.tone-known {
  fill: var(--surface);
  stroke: #efc9c4 !important;
}
.pill-text.tone-known {
  fill: #c97f78;
  font-weight: 500;
}
.vue-flow__edge-textbg.tone-undescribed {
  fill: #eef1f6;
  stroke: #9aa3b0 !important;
}
.pill-text.tone-undescribed {
  fill: #2c3440;
  font-weight: 600;
}
.vue-flow__edge-textbg.tone-chain {
  fill: var(--surface);
  stroke: #9fd3ae !important;
}
.pill-text.tone-chain {
  fill: #2c3440;
  font-weight: 500;
}
.vue-flow__edge-textbg.tone-plain {
  fill: var(--surface);
  stroke: var(--border-strong) !important;
}
.pill-text.tone-plain {
  fill: var(--text-2);
}
</style>
