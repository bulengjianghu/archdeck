<script setup lang="ts">
/**
 * DL-95（ADR-0077）：连不上架构台服务时的全局横条——不等到某个动作失败才知道（与出错卡互补）。
 * 只读连通性（state/sync/connection.ts），浮在页面顶上、不挤动布局；服务恢复后 Vite 客户端整页刷新，横条随之消失。
 * 这里用整行横条而不是胶囊（偏离原则 11）：服务没了时页面上的一切都不可信，要压过当前工作（第二十五轮需求 3-2「顶部马上提示」）。
 */
import { onBeforeUnmount } from 'vue'
import { httpProbe, watchConnection, type ConnectionEvents } from '@/state/sync/connection'

const { state, dispose } = watchConnection(import.meta.hot as unknown as ConnectionEvents | undefined, { probe: httpProbe(import.meta.env.BASE_URL) })
onBeforeUnmount(dispose)
</script>

<template>
  <div v-if="state === 'down'" class="server-banner" role="alert" data-testid="server-banner">
    <strong>架构台服务没有响应</strong>
    <span>页面上的内容可能已过时，操作不会保存；服务恢复后页面会自动刷新。</span>
  </div>
</template>

<style scoped>
.server-banner {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  z-index: 10000;
  display: flex;
  gap: 12px;
  align-items: baseline;
  padding: 8px 16px;
  background: var(--danger-soft);
  color: var(--danger);
  border-bottom: 1px solid var(--danger);
  font-size: 13px;
}
.server-banner span {
  color: var(--text-2);
}
</style>
