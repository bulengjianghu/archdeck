<script setup lang="ts">
/**
 * 节点注记的位置表（L37，ADR-0043；第二十六轮 ADR-0086 修订）：上边左 = 状态（设计版本的「新增 / 修改」「△N」、组装根 O12）；
 * 热度色块固定在右上角内（J5，样式照原型 1 号：7 px 圆角小方块）。环编号在名称行（CycleMark）。
 * 「共用 ×N」「另直连 N」撤掉（27 P：共用、另直连 → 「+N 条未画」或矩阵）。
 * 静息态超出上限时按 restHidden 收起（悬停或选中节点时全部出现）。
 */
import { computed } from 'vue'
import type { NodeData } from './types'

const props = defineProps<{ data: NodeData }>()
const showState = computed(() => !props.data.restHidden?.includes('state'))
</script>

<template>
  <div v-if="showState && (data.change || data.touched || data.assemblyRoot)" class="diff-mark">
    <span v-if="data.change === 'added'" class="diff-tag added">新增</span>
    <span v-else-if="data.change === 'changed'" class="diff-tag changed">修改</span>
    <span v-if="data.touched" class="diff-tag touched">△ {{ data.touched }}</span>
    <span
      v-if="data.assemblyRoot"
      class="assembly-root"
      :title="`组装根：组装了别的模块、自身不被任何模块组装${data.assemblyRoot > 1 ? `（含 ${data.assemblyRoot} 个组装根）` : ''}（O12、K13）`"
      >组装根{{ data.assemblyRoot > 1 ? ` ×${data.assemblyRoot}` : '' }}</span
    >
  </div>
  <span
    v-if="data.heat"
    class="heat-badge"
    :class="[`tier-${data.heat.tier}`]"
    :data-tier="data.heat.tier"
    :title="`${data.heat.kind === 'fixes' ? '缺陷' : '修改'}热度 ${['低', '中', '高'][data.heat.tier - 1]}：${data.heat.kind === 'fixes' ? '缺陷修复' : '修改'} ${data.heat.count} 次，热度 ${Math.round(data.heat.value)}`"
  />
</template>

<style scoped>
.heat-badge {
  position: absolute;
  top: 4px;
  right: 4px;
  z-index: 1;
  width: 7px;
  height: 7px;
  border-radius: 2px;
  pointer-events: none;
}

.heat-badge.tier-1 {
  background: var(--heat-1);
}

.heat-badge.tier-2 {
  background: var(--heat-2);
}

.heat-badge.tier-3 {
  background: var(--heat-3);
}

.assembly-root {
  padding: 0 6px;
  font-size: 11px;
  line-height: 16px;
  color: var(--assembly);
  background: var(--surface);
  border: 1px dashed var(--assembly);
  border-radius: 8px;
}

.diff-mark {
  position: absolute;
  top: -9px;
  left: 10px;
  display: flex;
  gap: 4px;
  z-index: 1;
  pointer-events: none;
}
</style>
