<script setup lang="ts">
/** ADR-0091（L69，高保真 D6）：选中按层收束时节点右上角的 ×n——和选中节点之间的关系条数；收成一束的带里相关模块描强调色边 */
import type { NodeData } from './types'

defineProps<{ data: NodeData }>()
</script>

<template>
  <span v-if="data.bundleCount" class="bundle-count" data-testid="bundle-count" :title="`和选中节点之间 ${data.bundleCount} 条关系`"
    >×{{ data.bundleCount }}</span
  >
</template>

<style scoped>
.bundle-count {
  position: absolute;
  top: -9px;
  right: -6px;
  z-index: 2;
  padding: 0 5px;
  height: 16px;
  line-height: 14px;
  font-size: 10px;
  font-weight: 600;
  color: var(--accent);
  background: var(--surface);
  border: 1px solid var(--accent);
  border-radius: 8px;
  pointer-events: none;
  white-space: nowrap;
}
</style>
