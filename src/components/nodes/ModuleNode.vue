<script setup lang="ts">
import Handles from './Handles.vue'
import DiffMark from './DiffMark.vue'
import EditMark from '../edit/EditMark.vue'
import StructMarks from './StructMarks.vue'
import RimTag from './RimTag.vue'
import CycleMark from './CycleMark.vue'
import ExplainerMark from './ExplainerMark.vue'
import NodeMarks from './NodeMarks.vue'
import { principleClasses } from './nodeClasses'
import type { NodeData } from './types'
import { useDesk } from '@/state/inject'

defineProps<{ data: NodeData }>()
const desk = useDesk()
</script>

<template>
  <!-- 第二十六轮「密度」（原型 12a 号）：76×32 的块，名称一行 11.5 px，放不下省略号、悬停给全名；职责与类别在面板。
       身份注记（边界角色、环编号、图解）挂在上沿右端，核心写「核」在左下，可下钻「⌄ N」在右下，热度小方块在右上（L37 槽位不变） -->
  <div
    class="module-node"
    :class="{
      selected: data.selected,
      dim: data.dim,
      target: data.module?.status === 'target',
      deprecated: data.module?.status === 'deprecated',
      drillable: data.childCount > 0,
      core: !!data.core,
      [`rim-${data.rim}`]: !!data.rim,
      [`diff-${data.change}`]: !!data.change,
      ...principleClasses(desk, data.moduleId),
    }"
  >
    <Handles />
    <DiffMark :data="data" />
    <EditMark :data="data" />
    <StructMarks :data="data" />
    <NodeMarks v-if="data.moduleId" :module-id="data.moduleId" />
    <span class="name" :title="data.name">{{ data.name }}</span>
    <span class="tags">
      <!-- 裁决 31、V21⑩（ADR-0087）：对照态「内 N」——子树内部还有差异，点它下钻（原型 12 号：红字 9 px） -->
      <button
        v-if="data.innerDiff"
        class="inner-diff"
        data-testid="inner-diff"
        :data-count="data.innerDiff"
        :title="`内部差异 ${data.innerDiff} 条（无承载、缺段、未解释、新违规）——单击下钻`"
        @click.stop="desk.drillInto(data.moduleId)"
      >
        内 {{ data.innerDiff }}
      </button>
      <RimTag v-if="data.rim" :rim="data.rim" />
      <CycleMark :data="data" />
      <ExplainerMark :module-id="data.moduleId" />
    </span>
    <span v-if="data.core" class="core-tag" title="核心模块（role: core）">核</span>
    <span v-if="data.childCount > 0" class="drill" :title="`可下钻：${data.childCount} 个子模块`">⌄ {{ data.childCount }}</span>
  </div>
</template>

<style scoped>
.module-node {
  position: relative;
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0 8px;
  background: var(--surface);
  border: 1px solid var(--border-strong);
  border-radius: 6px;
  /* 不裁切：变更角标、身份注记骑在上边框 */
  overflow: visible;
  transition: opacity 0.15s;
}

.module-node.drillable {
  box-shadow:
    2px 2px 0 -1px var(--surface),
    2px 2px 0 0 var(--border-strong);
}

.module-node.core {
  border-color: var(--accent);
}

.module-node.selected {
  border-color: var(--accent);
  outline: 2px solid var(--accent-soft);
}

.module-node.dim {
  opacity: 0.28;
}

.module-node.target {
  border-style: dashed;
}

.module-node.deprecated .name {
  text-decoration: line-through;
  color: var(--text-3);
}

.name {
  min-width: 0;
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
  font-size: 9px;
}

.tags :deep(.rim-tag),
.tags :deep(.cycle-mark) {
  font-size: 9px;
  line-height: 13px;
  padding: 0 3px;
}

.inner-diff {
  padding: 0 4px;
  font-size: 9px;
  font-weight: 600;
  line-height: 13px;
  color: #b42318;
  background: #fde8e6;
  border: 1px solid #e5a39b;
  border-radius: 4px;
  cursor: pointer;
  pointer-events: auto;
}

.tags :deep(.explainer-mark) {
  font-size: 10px;
  line-height: 13px;
  background: var(--surface);
}

.core-tag {
  position: absolute;
  left: 3px;
  bottom: 1px;
  font-size: 8.5px;
  line-height: 10px;
  color: var(--accent);
}

.drill {
  position: absolute;
  right: 3px;
  bottom: 1px;
  font-size: 8.5px;
  line-height: 10px;
  color: var(--accent);
}
</style>
