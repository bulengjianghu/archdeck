<script setup lang="ts">
import Handles from './Handles.vue'
import DiffMark from './DiffMark.vue'
import StructMarks from './StructMarks.vue'
import RimTag from './RimTag.vue'
import CycleMark from './CycleMark.vue'
import ExplainerMark from './ExplainerMark.vue'
import type { NodeData } from './types'

defineProps<{ data: NodeData }>()
</script>

<template>
  <div
    class="core"
    :class="{
      selected: data.selected,
      dim: data.dim,
      target: data.module?.status === 'target',
      [`diff-${data.change}`]: !!data.change,
    }"
  >
    <Handles />
    <DiffMark :data="data" />
    <StructMarks :data="data" />
    <span class="name">{{ data.name }}</span>
    <RimTag v-if="data.rim" :rim="data.rim" />
    <CycleMark :data="data" />
    <ExplainerMark :module-id="data.moduleId" />
    <span v-if="data.childCount > 0" class="drill">⌄ {{ data.childCount }}</span>
  </div>
</template>

<style scoped>
.core {
  position: relative;
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 0 10px;
  background: var(--surface);
  border: 1px solid var(--border-strong);
  border-radius: 6px;
  transition: opacity 0.15s;
}

.core:hover {
  border-color: var(--accent);
}

.core.selected {
  border-color: var(--accent);
  outline: 2px solid var(--accent-soft);
}

.core.dim {
  opacity: 0.3;
}

.core.target {
  border-style: dashed;
}

.name {
  flex: 1;
  text-align: center;
  font-size: 11.5px;
  color: var(--text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.drill {
  flex: none;
  font-size: 11px;
  color: var(--accent);
}
</style>
