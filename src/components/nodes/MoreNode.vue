<script setup lang="ts">
/** O8「+N」占位（第二十七轮 L66：依赖深度不再写在占位块上，审核 S5） */
import BundleCount from './BundleCount.vue'
import type { NodeData } from './types'

defineProps<{ data: NodeData }>()
</script>

<template>
  <div
    class="more"
    :class="{ dim: data.dim, expanded: !!data.expanded, lit: !!data.bundleLit }"
    :title="data.expanded ? '收起临时展开的模块' : data.graphFold ? '单击临时展开（不改层次）' : '单击临时展开（不改层次），双击下钻到这一层'"
  >
    <BundleCount :data="data" />
    <template v-if="data.expanded"
      ><span class="n">收起 {{ data.expanded }} 个</span></template
    >
    <template v-else
      ><span class="n">+{{ data.hiddenCount }} 个</span><span class="sub">其他模块</span></template
    >
  </div>
</template>

<style scoped>
.more {
  position: relative;
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  padding: 0 4px;
  font-size: 10px;
  line-height: 12px;
  color: var(--text-2);
  background: var(--surface);
  border: 1px dashed var(--border-strong);
  border-radius: 6px;
  white-space: nowrap;
}

.more {
  cursor: pointer;
}

.sub {
  font-size: 9px;
  color: var(--text-3);
}

.more.expanded {
  border-style: solid;
  color: var(--accent);
}

.more.lit {
  border-color: var(--accent);
  color: var(--accent);
}

.more.dim {
  opacity: 0.3;
}
</style>
