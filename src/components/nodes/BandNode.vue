<script setup lang="ts">
import { computed } from 'vue'
import Handles from './Handles.vue'
import DiffMark from './DiffMark.vue'
import EditMark from '../edit/EditMark.vue'
import StructMarks from './StructMarks.vue'
import CycleMark from './CycleMark.vue'
import ExplainerMark from './ExplainerMark.vue'
import LayerStatus from './LayerStatus.vue'
import type { NodeData } from './types'

const props = defineProps<{ data: NodeData }>()
/** 「N 个模块」，折叠时加「只露核心」，有共用件时写架上几个（原型 13、14 号） */
const countText = computed(() => {
  const b = props.data.band
  // 单成员层的成员本身是叶子（带里没有子模块）时不写「0 个模块」
  if (!b || !b.members) return ''
  const parts = [`${b.members} 个模块`]
  if (b.hiddenCount) parts.push('只露核心')
  if (props.data.counts?.shared) parts.push(`共用件 ${props.data.counts.shared}`)
  return parts.join(' · ')
})
const countLines = computed(() => {
  const b = props.data.band
  if (!b || !b.members) return []
  return [`${b.members} 个模块`, ...(b.hiddenCount ? ['只露核心'] : []), ...(props.data.counts?.shared ? [`共用件 ${props.data.counts.shared}`] : [])]
})
const deps = computed(() => (props.data.band?.mayDependOn.length ? props.data.band.mayDependOn.join(' · ') : '无'))
const abstraction = computed(() => `${props.data.name}：${props.data.band?.abstraction || '（未填写抽象原则）'}`)
</script>

<template>
  <!-- 第二十六轮「密度」：非根层照原型 1 号——左侧标签列（带名 12 px 粗体、状态徽标、「N 个模块」）与右侧「可依赖」列；
       根层照原型 13 号——带名一行在带的上沿（「呈现层 16 个模块 · 只露核心 … 层内 88」）。抽象原则（长说明）不上画布，悬停带名看，面板「描述」「图解」里有 -->
  <div
    class="band"
    :class="{ root: data.band?.root, selected: data.selected, dim: data.dim, target: data.module?.status === 'target', [`diff-${data.change}`]: !!data.change }"
  >
    <Handles />
    <DiffMark :data="data" />
    <EditMark :data="data" />
    <StructMarks :data="data" />
    <CycleMark :data="data" band />
    <template v-if="data.band?.root">
      <div class="head">
        <span class="name" :title="abstraction">{{ data.name }}</span
        ><ExplainerMark :module-id="data.moduleId" band />
        <LayerStatus v-if="data.band?.status" :status="data.band.status" />
        <span class="count" data-testid="band-counts">{{ countText }}</span>
        <span
          v-if="data.band?.inner"
          class="inner"
          data-testid="band-inner"
          :data-count="data.band.inner"
          :title="`层内 ${data.band.inner} 条：这一层子模块之间的关系，下钻进这一层时画出；不计入「+N 条未画」（L62、裁决 20），矩阵按层汇总时在对角格`"
          >层内 <b>{{ data.band.inner }}</b></span
        >
      </div>
    </template>
    <template v-else>
      <div class="left" :class="{ wide: data.band?.empty }">
        <div class="name" :title="abstraction">{{ data.name }}<ExplainerMark :module-id="data.moduleId" band /></div>
        <div v-if="data.band?.status" class="status"><LayerStatus :status="data.band.status" /></div>
        <!-- 标签列只有 80 宽：「N 个模块」「只露核心」「共用件 N」各占一行，不出省略号（验收 round1） -->
        <div v-if="countLines.length" class="counts" data-testid="band-counts">
          <div v-for="l in countLines" :key="l" class="count">{{ l }}</div>
        </div>
        <div
          v-if="data.band?.inner"
          class="inner"
          data-testid="band-inner"
          :data-count="data.band.inner"
          :title="`层内 ${data.band.inner} 条：这一层子模块之间的关系，下钻进这一层时画出；不计入「+N 条未画」（L62、裁决 20）`"
        >
          层内 <b>{{ data.band.inner }}</b>
        </div>
      </div>
      <div class="right">
        <div class="label">可依赖</div>
        <div class="deps" :title="deps">{{ deps }}</div>
      </div>
    </template>
    <span v-if="data.shelfAt !== undefined" class="shelf-label" :style="{ top: `${data.shelfAt}px` }">共用件</span>
  </div>
</template>

<style scoped>
.band {
  position: relative;
  width: 100%;
  height: 100%;
  background: var(--layer-bg);
  border: 1px solid transparent;
  border-radius: 8px;
  transition: opacity 0.15s;
}

.band.selected {
  border-color: var(--accent);
}

.band.dim {
  opacity: 0.45;
}

.band.target {
  border-style: dashed;
  border-color: var(--layer-border);
}

.name {
  font-size: 12px;
  font-weight: 600;
  color: var(--text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.count {
  font-size: 10px;
  color: var(--text-3);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* 非根层：左侧标签列（原型 1 号：带左沿起 10，宽约 84） */
.left {
  position: absolute;
  left: 10px;
  top: 0;
  bottom: 0;
  width: 80px;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 3px;
}

/* 带里没有块（单成员层的成员是叶子）：标签列伸到「可依赖」列之前，带名写全 */
.left.wide {
  width: calc(100% - 70px);
}

.counts .count {
  line-height: 13px;
}

.status :deep(.layer-status) {
  margin-left: 0;
}

/* 右侧「可依赖」列（原型 1 号：标签 9.5 px 浅灰、层名 10 px，竖线分隔） */
.right {
  position: absolute;
  right: 4px;
  top: 0;
  bottom: 0;
  width: 38px;
  display: flex;
  flex-direction: column;
  justify-content: center;
  border-left: 1px solid var(--layer-border);
  padding-left: 5px;
}

.label {
  font-size: 9.5px;
  color: var(--text-3);
}

.deps {
  font-size: 10px;
  color: var(--text-2);
  line-height: 1.4;
  overflow: hidden;
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  word-break: break-all;
}

/* 根层：带名一行在上沿（原型 13 号：带名 12 px 粗体、计数 10 px、右端「层内 N」10.5 px） */
.head {
  position: absolute;
  left: 10px;
  right: 10px;
  top: 6px;
  height: 18px;
  display: flex;
  align-items: baseline;
  gap: 6px;
}

.head .name {
  flex: none;
  max-width: 40%;
}

.head .count {
  flex: 1;
}

.inner {
  font-size: 10.5px;
  color: var(--text);
  white-space: nowrap;
}

.head .inner {
  flex: none;
}

.inner b {
  font-weight: 600;
}

.shelf-label {
  position: absolute;
  left: 100px;
  transform: translateY(-50%);
  font-size: 10px;
  color: var(--text-3);
}
</style>
