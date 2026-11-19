<script setup lang="ts">
/** 边界框（A7、L4）：系统框（根层只有它）或当前父模块框（下钻后在系统框之内），标题在框线左上；不参与交互。
 * 代表当前父模块的框带本层计数「共用件 N · 折叠 M」（右上，O11）与共用件架的字样（O9） */
import type { NodeData } from './types'

defineProps<{ data: NodeData }>()
</script>

<template>
  <div class="frame-node">
    <span class="label">{{ data.name }}</span>
    <span v-if="data.counts" class="counts" data-testid="level-counts">共用件 {{ data.counts.shared }} · 折叠 {{ data.counts.folded }}</span>
    <span v-if="data.shelfAt !== undefined" class="shelf-label" :style="{ top: `${data.shelfAt}px` }">共用件</span>
  </div>
</template>

<style scoped>
/* 第二十六轮「密度」（原型 1、13 号）：框实线细边、圆角 11、近白底，标题 12 px 粗体写在框内左上 */
.frame-node {
  width: 100%;
  height: 100%;
  border: 1px solid var(--border-strong);
  border-radius: 11px;
  background: var(--surface);
  pointer-events: none;
}

.label {
  position: absolute;
  top: 8px;
  left: 14px;
  font-size: 12px;
  font-weight: 600;
  color: var(--text);
}

.counts {
  position: absolute;
  top: 9px;
  right: 14px;
  font-size: 10px;
  color: var(--text-3);
}

.shelf-label {
  position: absolute;
  left: 18px;
  transform: translateY(-50%);
  font-size: 10px;
  color: var(--text-3);
}
</style>
