<script setup lang="ts">
/**
 * 画在边层的标记（不是线，ADR-0087）：
 *   框外芯片的差异聚合（原型 12 号⑤「无承载 4 / 35」）——带色调的 pill，贴在芯片朝框的一侧；单击停在这一处（GraphCanvas）。
 *   承载链的第三个节点（V23：端口定义模块、总线、组装者）——选中交互时临时出现的中性灰虚框（原型 2 号④：#f3f4f7 底、#4d5767 1.5px 虚线框、圆角 7），
 *   放在框边临时区或框外，不占带、不动节点。
 */
import { computed } from 'vue'
import { labelWidth, type RouteEdgeData } from '@/layout/canvas'
import { useDesk } from '@/state/inject'
import EdgePill, { type PillPart } from './EdgePill.vue'

const props = defineProps<{ id: string; data: RouteEdgeData }>()
const desk = useDesk()
const mark = computed(() => props.data.mark ?? null)
/** 「到上级」pill 的宽：字宽加左右各 12 */
const upW = computed(() => labelWidth(props.data.label ?? '') + 24)
const parts = computed<PillPart[]>(() => (props.data.tones ?? []).map(t => ({ text: t.text, warn: t.tone !== 'plain', tone: t.tone })))
</script>

<template>
  <g v-if="mark?.kind === 'chip'" class="mark-chip" :data-mark="id" :data-place="mark.place" :opacity="data.dim ? 0.35 : 1">
    <title v-if="data.title">{{ data.title }}</title>
    <EdgePill :x="mark.at.x" :y="mark.at.y" :segments="parts" pill />
  </g>
  <!-- 审核 I4、原型 11 号⑦：事实态框上沿「到上级 · N 条」（虚线框，单击选中第一条，GraphCanvas） -->
  <g v-else-if="mark?.kind === 'up'" class="mark-up" :class="{ selected: data.selected }" :data-mark="id" data-testid="up-deps">
    <title v-if="data.title">{{ data.title }}</title>
    <rect :x="mark.at.x - upW / 2" :y="mark.at.y - 11" :width="upW" height="22" rx="11" class="up-box" />
    <text :x="mark.at.x" :y="mark.at.y + 3.5" class="up-text">{{ data.label }}</text>
  </g>
  <!-- 2-4、裁决 23：场景后续步的空心步号（单击指向那一步） -->
  <g v-else-if="mark?.kind === 'future'" class="mark-future" :data-mark="id">
    <g v-for="(s, i) in mark.steps" :key="s.n" class="future-step" :data-step="s.n" @click.stop="desk.seek(s.frameId)">
      <title>第 {{ s.n }} 步（还没走到）——单击指向这一步</title>
      <circle :cx="mark.at.x + (i - (mark.steps.length - 1) / 2) * 20" :cy="mark.at.y" r="9" class="future-ring" />
      <text :x="mark.at.x + (i - (mark.steps.length - 1) / 2) * 20" :y="mark.at.y + 3.5" class="future-n">{{ s.n }}</text>
    </g>
  </g>
  <g v-else-if="mark?.kind === 'third'" class="mark-third" :data-mark="id">
    <title>{{ mark.name }}——承载链的第三个节点，只在选中时临时出现，不占带、不动节点（V23）</title>
    <rect :x="mark.box.x" :y="mark.box.y" :width="mark.box.w" :height="mark.box.h" rx="7" class="third-box" />
    <text :x="mark.box.x + 10" :y="mark.box.y + 15" class="third-name">{{ mark.name }}</text>
    <text :x="mark.box.x + 10" :y="mark.box.y + 29" class="third-role">{{ mark.role }}</text>
  </g>
</template>

<style scoped>
.mark-chip {
  cursor: pointer;
}

.mark-up {
  cursor: pointer;
}

.up-box {
  fill: var(--surface);
  stroke: #9aa3b0;
  stroke-width: 1;
  stroke-dasharray: 4 3;
}

.mark-up.selected .up-box {
  stroke: var(--text);
  stroke-width: 1.6;
  stroke-dasharray: none;
}

.up-text {
  font-size: 10.5px;
  text-anchor: middle;
  fill: var(--text);
}

.future-step {
  cursor: pointer;
}

.future-ring {
  fill: var(--surface);
  stroke: var(--text-3);
  stroke-width: 1.2;
}

.future-n {
  font-size: 10px;
  font-weight: 600;
  text-anchor: middle;
  fill: var(--text-3);
}

.third-box {
  fill: #f3f4f7;
  stroke: #4d5767;
  stroke-width: 1.5;
  stroke-dasharray: 4 3;
}

.third-name {
  font-size: 11.5px;
  font-weight: 600;
  fill: var(--text);
}

.third-role {
  font-size: 9.5px;
  fill: var(--text-3);
}

.mark-third {
  pointer-events: none;
}
</style>
