<script setup lang="ts">
/**
 * 事实 / 对照态的节点角标（ADR-0031；第二十六轮 ADR-0086 修订）：
 * - L17 修订：左缘色条 = 不稳定度三档（稳定 / 居中 / 易变），只在「显示」里打开时画（27 1.15）；节点上不再写「入 · 出」「表面 W」「界外」——
 *   入出在矩阵行列合计与面板「结构」一节，界外在框外芯片的「入 · 出」；
 * - K15b：面板查询影响面时闭包里的节点——上边框左侧标方向与距离（牵动 = 传入、依赖 = 传出、双向），外圈按距离由深到浅；
 *   K15d：可能波及的外圈与标记浅一档（不加字，悬停说明）。
 * 位置按 L37 的位置表（ADR-0043）：影响面在上边左（状态）；静息态超出上限时按 restHidden 收起。
 */
import { computed } from 'vue'
import type { NodeData } from './types'

const props = defineProps<{ data: NodeData }>()
const STABILITY = { stable: '稳定', balanced: '居中', unstable: '易变' } as const
const DIRECTION = { in: '牵动', out: '依赖', both: '双向' } as const
const st = computed(() => props.data.stability)
const stabilityTitle = computed(() => {
  const x = st.value
  if (!x) return ''
  const i = x.instability === null ? '—' : x.instability.toFixed(2)
  return `不稳定度 I ${i}（${STABILITY[x.band]}）：扇入 Ca ${x.ca} · 扇出 Ce ${x.ce}（K16、L17；入出的明细在矩阵与面板「结构」）`
})
const imp = computed(() => (props.data.restHidden?.includes('state') ? undefined : props.data.impact))
const dist = computed(() => (imp.value ? (imp.value.distance >= 3 ? '3+' : String(imp.value.distance)) : ''))
const impactTitle = computed(() => {
  const x = imp.value
  if (!x) return ''
  const what = x.direction === 'in' ? '改选中的模块会牵动它（影响面）' : x.direction === 'out' ? '选中的模块要它才能工作（依赖面）' : '既在影响面又在依赖面'
  const maybe = x.possible
    ? '；可能波及——只经可截断处（只用具名契约：端口、具名接口、声明的数据结构，或只是再导出）到达，改内部实现时变更可能在那里停下（K15d）'
    : ''
  return `${what}，距离 ${x.distance}${x.inCycle ? '，在模块环中' : ''}${maybe}（K15）`
})
</script>

<template>
  <span v-if="st" class="stability" :class="st.band" :data-band="st.band" data-testid="node-stability" :title="stabilityTitle" />
  <span v-if="imp" class="impact-ring" :class="[imp.direction, `d${Math.min(imp.distance, 3)}`, { possible: imp.possible }]" />
  <span
    v-if="imp"
    class="impact-mark"
    :class="[imp.direction, { possible: imp.possible }]"
    data-testid="impact-mark"
    :data-distance="dist"
    :data-possible="imp.possible ? '' : undefined"
    :title="impactTitle"
    >{{ DIRECTION[imp.direction] }} {{ dist }}<template v-if="imp.inCycle"> ↻</template></span
  >
</template>

<style scoped>
.stability {
  position: absolute;
  left: 2px;
  top: 6px;
  bottom: 6px;
  width: 4px;
  border-radius: 2px;
  pointer-events: auto;
}

.stability.stable {
  background: var(--stability-stable);
}

.stability.balanced {
  background: var(--stability-mid);
}

.stability.unstable {
  background: var(--stability-unstable);
}

.impact-ring {
  position: absolute;
  inset: -5px;
  border: 2px solid var(--impact-color);
  border-radius: calc(var(--radius) + 4px);
  pointer-events: none;
}

.impact-ring.d2 {
  border-style: dashed;
  opacity: 0.75;
}

.impact-ring.d3 {
  border-style: dotted;
  opacity: 0.6;
}

.impact-ring,
.impact-mark {
  --impact-color: var(--impact-in);
}

.impact-ring.out,
.impact-mark.out {
  --impact-color: var(--impact-out);
}

.impact-ring.both,
.impact-mark.both {
  --impact-color: var(--impact-both);
}

.impact-ring.possible {
  opacity: 0.4;
}

/* K15d：可能波及浅一档——底色换成方向色的浅底、字用方向色，不加字 */
.impact-mark.possible {
  color: var(--impact-color);
  background: var(--surface);
  box-shadow: inset 0 0 0 1px var(--impact-color);
  opacity: 0.75;
}

.impact-mark {
  position: absolute;
  top: -10px;
  left: 10px;
  z-index: 2;
  padding: 0 6px;
  font-size: 11px;
  font-weight: 600;
  line-height: 16px;
  color: var(--surface);
  background: var(--impact-color);
  border-radius: 8px;
  white-space: nowrap;
  pointer-events: auto;
}
</style>
