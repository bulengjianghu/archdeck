<script setup lang="ts">
/**
 * 矩阵标签的接线（C7 registry，ADR-0084）：从 DeskState 取主语与三态、只发意图——单击 = desk.select，悬停 = desk.setHover（统一悬停），
 * 「在输入输出里看」= 激活输入输出标签，「展开画布」= 取消视图区占满。正文在 MatrixDoc（只吃 props）。
 * 对照结果读浏览侧的 facts.contrast（线 G 接，C5 四处同源）；G 合入前没有这个计算属性，对照态退化为不标差异。
 */
import { computed, type Ref } from 'vue'
import type { LevelContrast, MatrixSelection } from '@/model'
import type { Lens, Selection } from '@/state/useDeskState'
import { useDesk } from '@/state/inject'
import MatrixDoc from './MatrixDoc.vue'

const desk = useDesk()
/** C5：G 在 facts 里加的 contrast（computed）；没有时为 null */
const contrast = computed<LevelContrast | null>(() => (desk.facts as { contrast?: Ref<LevelContrast | null> }).contrast?.value ?? null)
const lens = computed<Lens>(() => desk.lens.value)
const locate = computed(() => desk.workspace.state.value.locate ?? null)
const collapsed = computed(() => desk.workspace.state.value.fill === 'view')
const couples = computed(() => desk.evolution.stats.value?.couplings ?? null)

/** 矩阵的选中对象是 C3 Selection 的子集（同种类、同写法） */
const toSelection = (s: MatrixSelection): Selection => s
</script>

<template>
  <MatrixDoc
    v-if="desk.index.value && desk.view.value"
    :index="desk.index.value"
    :view="desk.view.value"
    :lens="lens"
    :contrast="contrast"
    :report="desk.facts.report.value"
    :couples="couples"
    :relation-types="desk.toggles.relationTypes"
    :current-only="desk.toggles.currentOnly"
    :selection="desk.selection.value"
    :hover="desk.hover.value"
    :locate="locate"
    :carrier-of="desk.facts.carrierOf"
    :canvas-collapsed="collapsed"
    @select="s => desk.select(toSelection(s))"
    @hover="s => desk.setHover(s ? toSelection(s) : null)"
    @show-io="desk.workspace.showView('io')"
    @expand-canvas="desk.workspace.setFill('none')"
  />
</template>
