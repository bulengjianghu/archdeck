<script setup lang="ts">
import Handles from './Handles.vue'
import BundleCount from './BundleCount.vue'
import DiffMark from './DiffMark.vue'
import EditMark from '../edit/EditMark.vue'
import StructMarks from './StructMarks.vue'
import RimTag from './RimTag.vue'
import CycleMark from './CycleMark.vue'
import ExplainerMark from './ExplainerMark.vue'
import NodeMarks from './NodeMarks.vue'
import { principleClasses } from './nodeClasses'
import { useDesk } from '@/state/inject'
import type { NodeData } from './types'

defineProps<{ data: NodeData }>()
const desk = useDesk()
</script>

<template>
  <div
    class="core"
    :class="{
      selected: data.selected,
      dim: data.dim,
      lit: !!data.bundleLit,
      target: data.module?.status === 'target',
      [`diff-${data.change}`]: !!data.change,
      ...principleClasses(desk, data.moduleId),
    }"
  >
    <Handles />
    <BundleCount :data="data" />
    <DiffMark :data="data" />
    <EditMark :data="data" />
    <StructMarks :data="data" />
    <NodeMarks v-if="data.moduleId" :module-id="data.moduleId" />
    <span class="name" :title="data.name">{{ data.name }}</span>
    <span class="tags">
      <RimTag v-if="data.rim" :rim="data.rim" />
      <CycleMark :data="data" />
      <ExplainerMark :module-id="data.moduleId" />
    </span>
    <span v-if="data.childCount > 0" class="drill" :title="`可下钻：${data.childCount} 个子模块`">⌄ {{ data.childCount }}</span>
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
  justify-content: center;
  padding: 0 8px;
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

.core.lit {
  border-color: var(--accent);
  border-width: 1.5px;
}

.core.dim {
  opacity: 0.3;
}

.core.target {
  border-style: dashed;
}

.name {
  min-width: 0;
  text-align: center;
  font-size: 11.5px;
  color: var(--text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.tags {
  position: absolute;
  top: -8px;
  right: 4px;
  display: flex;
  gap: 2px;
}

.tags :deep(.rim-tag),
.tags :deep(.cycle-mark) {
  font-size: 9px;
  line-height: 13px;
  padding: 0 3px;
}

.tags :deep(.explainer-mark) {
  font-size: 10px;
  line-height: 13px;
  background: var(--surface);
}

/* 原型 1 号：可下钻的提示在右下角（9 px） */
.drill {
  position: absolute;
  right: 3px;
  bottom: 1px;
  font-size: 8.5px;
  line-height: 10px;
  color: var(--accent);
}
</style>
