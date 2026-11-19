<script setup lang="ts">
/**
 * 框外芯片（L4、L58、L60；第二十六轮 ADR-0086）：按层序方位摆（布局给位置），写名称与「上层 · 入 81」这类量感（以当前框为准，裁决 28）；
 * 写在父模块本身的交互另写「+ 本体出 2」（1-7b）。样式照原型 1 号：浅底、实线细边、圆角 7。
 * 不再挂入出角标、端口记号（1-7）；外部模块所在的路径进悬停。
 */
import { computed } from 'vue'
import Handles from './Handles.vue'
import DiffMark from './DiffMark.vue'
import StructMarks from './StructMarks.vue'
import CycleMark from './CycleMark.vue'
import { CHIP_SIDE_TEXT, chipCounts } from '@/layout/canvas'
import type { NodeData } from './types'

const props = defineProps<{ data: NodeData }>()
const side = computed(() => (props.data.chip?.side ? CHIP_SIDE_TEXT[props.data.chip.side] : '外部'))
const counts = computed(() => (props.data.chip ? (props.data.chip.background ? '' : chipCounts(props.data.chip)) : ''))
const title = computed(() =>
  [
    `${props.data.name}（${props.data.path ?? ''}）`,
    props.data.chip?.background
      ? `${side.value} · 主张背景：事实态里芯片只是位置背景，不写交互条数（不是依赖条数）；到芯片的依赖选中一端看，条数在矩阵`
      : `${side.value}${counts.value ? ` · ${counts.value}` : ''}：与当前框之间的关系条数（入 = 进当前框，出 = 出当前框）`,
    props.data.chip?.bodyIn || props.data.chip?.bodyOut ? '本体 = 写在父模块本身、没落到子模块的交互（1-7b），矩阵里是「本体」一行' : '',
    '静息不画到芯片的线；选中一端时画一跳（L4）',
  ]
    .filter(Boolean)
    .join('\n'),
)
</script>

<template>
  <div
    class="boundary-node"
    :class="{ selected: data.selected, dim: data.dim, [`diff-${data.change}`]: !!data.change }"
    :data-side="data.chip?.side"
    data-testid="boundary-chip"
    :title="title"
  >
    <Handles />
    <DiffMark :data="data" />
    <StructMarks :data="data" />
    <div class="name">{{ data.name }} <CycleMark :data="data" /></div>
    <div class="sub" data-testid="chip-counts">
      {{ side }}<template v-if="data.chip?.background"> · <span class="bg-note" data-testid="chip-background">主张背景</span></template
      ><template v-else-if="counts">
        · <b>{{ counts }}</b></template
      >
    </div>
  </div>
</template>

<style scoped>
.bg-note {
  color: var(--text-3);
}

.boundary-node {
  position: relative;
  width: 100%;
  height: 100%;
  padding: 4px 10px;
  border: 1px solid var(--border-strong);
  border-radius: 7px;
  background: var(--bg);
  color: var(--text);
  transition: opacity 0.15s;
}

.boundary-node.selected {
  border-color: var(--accent);
  outline: 2px solid var(--accent-soft);
}

.boundary-node.dim {
  opacity: 0.25;
}

.name {
  font-size: 11.5px;
  line-height: 16px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.sub {
  font-size: 10px;
  line-height: 15px;
  color: var(--text-3);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.sub b {
  font-weight: 600;
  color: var(--text);
}
</style>
