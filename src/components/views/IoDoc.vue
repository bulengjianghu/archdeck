<script setup lang="ts">
/**
 * IO（ADR-0085）：视图区「输入输出」标签的正文——当前主语的端口行（二级图，ADR-0080 决策 2）。
 * 只读 DeskState（索引、本层视图、选中、统一悬停、表面与文件归属），算 ioProjection，交给 IoRows 呈现；
 * 只发意图：单击 = desk.select（端口 p:、成员 m:），悬停 = desk.setHover（端口 p:、芯片 b:、成员 m:），「层内 N 条」= desk.workspace.locate（C7）。
 * 端口次序只读 portOrder（K25）；交互命中端口用交互散开数据（D7 interactionBundle，只读）。
 */
import { computed } from 'vue'
import { useDesk } from '@/state/inject'
import type { Selection } from '@/state/transition/types'
import { interactionBundle, ioAvailability, ioProjection, portOrder } from '@/model'
import IoRows, { type IoTarget } from './IoRows.vue'

const desk = useDesk()

const projection = computed(() => {
  const idx = desk.index.value
  const view = desk.view.value
  if (!idx || !view) return null
  const own = desk.files.ownership.value
  const ports = (m: string) => portOrder(idx, m, desk.facts.surfaceOf(m), own)
  const spreads = (m: string, ids: readonly string[]) => interactionBundle(idx, desk.facts.surfaceOf(m), ids)
  return ioProjection(idx, view, desk.selection.value, ports, spreads)
})
const unavailable = computed(() => (desk.index.value && desk.view.value ? ioAvailability(desk.index.value, desk.view.value) : null))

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
