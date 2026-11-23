<script setup lang="ts">
/**
 * 矩阵标签的接线（C7 registry，ADR-0084）：从 DeskState 取主语与三态、只发意图——单击 = desk.select，悬停 = desk.setHover（统一悬停），
 * 「在输入输出里看」= 激活输入输出标签，「展开画布」= 取消视图区占满。正文在 MatrixDoc（只吃 props）。
 * 投影由视图状态层给（desk.facts.matrix：三态、对照 facts.contrast、过滤都在里面，W-01 呈现层只依赖契约）；
 * 这里只持有视图区本地的读法——粒度、展开的带、共变开关（不进视图状态、不进地址栏，换层次即复位，MX-6、MX-8）。
 */
import { computed, ref, watch } from 'vue'
import type { MatrixGrain, MatrixSelection } from '@/model'
import type { Selection } from '@/state/useDeskState'
import { useDesk } from '@/state/inject'
import MatrixDoc from './MatrixDoc.vue'

const desk = useDesk()
const grain = ref<MatrixGrain>('auto')
const expand = ref<string[]>([])
const couple = ref(false)
watch(
  () => desk.view.value?.parentId,
  () => {
    grain.value = 'auto'
    expand.value = []
  },
)
const projection = computed(() =>
  desk.facts.matrix({ grain: grain.value, expand: expand.value, couple: couple.value, couples: desk.evolution.stats.value?.couplings ?? null }),
)
const locate = computed(() => desk.workspace.state.value.locate ?? null)
const collapsed = computed(() => desk.workspace.state.value.fill === 'view')

/** 矩阵的选中对象是 C3 Selection 的子集（同种类、同写法） */
const toSelection = (s: MatrixSelection): Selection => s
</script>

<template>
  <MatrixDoc
    v-if="desk.index.value && desk.view.value && projection"
    :index="desk.index.value"
    :view="desk.view.value"
    :projection="projection"
    :contrast="desk.facts.contrast.value"
    :grain="grain"
    :expand="expand"
    :selection="desk.selection.value"
    :hover="desk.hover.value"
    :locate="locate"
    :carrier-of="desk.facts.carrierOf"
    :canvas-collapsed="collapsed"
    :cursor="desk.facts.place.value"
    @select="s => desk.select(toSelection(s))"
    @hover="s => desk.setHover(s ? toSelection(s) : null)"
    @show-io="desk.workspace.showView('io')"
    @expand-canvas="desk.workspace.setFill('none')"
    @update:grain="g => (grain = g)"
    @update:expand="e => (expand = e)"
    @update:couple="c => (couple = c)"
  />
</template>
