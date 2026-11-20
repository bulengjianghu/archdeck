<script setup lang="ts">
/**
 * IO（ADR-0085）：视图区「输入输出」标签的正文——当前主语的端口行（二级图，ADR-0080 决策 2）。
 * 只读 DeskState（索引、本层视图、选中、统一悬停、表面与文件归属），算 ioProjection，交给 IoRows 呈现；
 * 只发意图：单击 = desk.select（端口 p:、成员 m:），悬停 = desk.setHover（端口 p:、芯片 b:、成员 m:），「层内 N 条」= desk.workspace.locate（C7）。
 * 投影出自 desk.facts.io（端口次序 portOrder K25、交互命中端口按交互散开），画布的端口联动读同一份（V21⑱）。
 */
import { computed } from 'vue'
import { useDesk } from '@/state/inject'
import type { Selection } from '@/state/transition'
import type { IoSubject } from '@/model'
import IoRows, { type IoTarget } from './IoRows.vue'

const desk = useDesk()

/** 与画布的端口联动同一份投影（desk.facts.io，V21⑱） */
const projection = computed(() => desk.facts.io(desk.selection.value as IoSubject | null))
const unavailable = computed(() => desk.facts.ioUnavailable())
/** IO-5：选中端口的来去方（desk.facts.ioFocus） */
const focus = computed(() => (desk.selection.value?.kind === 'port' ? desk.facts.ioFocus(projection.value, desk.selection.value.id) : null))

const asSelection = (t: IoTarget) => t as Selection
const onSelect = (t: IoTarget) => desk.select(asSelection(t))
const onHover = (t: IoTarget | null) => desk.setHover(t ? asSelection(t) : null)
const onLocate = (t: { rows: string[]; pairs: string[]; note: string }) => desk.workspace.locate({ view: 'matrix', ...t })
</script>

<template>
  <div class="io-doc" data-testid="io-doc">
    <p v-if="unavailable" class="empty">{{ unavailable }}</p>
    <IoRows
      v-else-if="projection"
      :projection="projection"
      :selection="desk.selection.value"
      :hover="desk.hover.value"
      :focus="focus"
      @select="onSelect"
      @hover="onHover"
      @locate="onLocate"
    />
    <p v-else class="empty" data-testid="io-empty">输入输出跟着模块：选中一个模块或端口，或下钻进一个模块</p>
  </div>
</template>

<style scoped>
.io-doc {
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
  scrollbar-width: thin;
}
.empty {
  padding: 12px 14px;
  color: var(--text-3);
  font-size: 12px;
}
</style>
