<script setup lang="ts">
/**
 * 画在边层的标记（不是线，ADR-0087）：
 *   框外芯片的差异聚合（原型 12 号⑤「无承载 4 / 35」）——带色调的 pill，贴在芯片朝框的一侧；单击停在这一处（GraphCanvas）。
 *   承载链的第三个节点（V23：端口定义模块、总线、组装者）——选中交互时临时出现的中性灰虚框（原型 2 号④：#f3f4f7 底、#4d5767 1.5px 虚线框、圆角 7），
 *   放在框边临时区或框外，不占带、不动节点。
 */
import { computed } from 'vue'
import type { RouteEdgeData } from '@/layout/canvas'
import EdgePill, { type PillPart } from './EdgePill.vue'

const props = defineProps<{ id: string; data: RouteEdgeData }>()
const mark = computed(() => props.data.mark ?? null)
const parts = computed<PillPart[]>(() => (props.data.tones ?? []).map(t => ({ text: t.text, warn: t.tone !== 'plain', tone: t.tone })))
</script>

<template>
  <g v-if="mark?.kind === 'chip'" class="mark-chip" :data-mark="id" :data-place="mark.place" :opacity="data.dim ? 0.35 : 1">
    <title v-if="data.title">{{ data.title }}</title>
    <EdgePill :x="mark.at.x" :y="mark.at.y" :segments="parts" pill />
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
