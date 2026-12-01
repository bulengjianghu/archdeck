<script setup lang="ts">
/**
 * 「依据 ›」（第二十八轮 IA-20，ADR-0095 决策 5，W6：依据只有一种开法）：行内只给一行摘要，点「依据 ›」在视图区唯一的预览位打开 H25 的形态。
 * 锚点（agent-interface §6）由调用方给键（不带上下文），上下文按当前打开的版本补上（desk.basis.anchorOf）；内容与 `arch evidence` 同源。
 */
import { useDesk } from '@/state/inject'

const props = defineProps<{ anchor: string; summary?: string }>()
const desk = useDesk()
</script>

<template>
  <span class="ev-line" :data-evidence="anchor">
    <span v-if="summary" class="sum">{{ summary }}</span>
    <button type="button" class="link ev" data-testid="evidence-open" :title="`看依据：${anchor}`" @click.stop="desk.basis.open(props.anchor)">依据 ›</button>
  </span>
</template>

<style scoped>
.ev-line {
  display: inline-flex;
  align-items: baseline;
  gap: 6px;
  font-size: 12px;
  white-space: nowrap;
}
.sum {
  color: var(--text-2);
  white-space: normal;
}
.ev {
  border: none;
  background: none;
  padding: 0;
  color: var(--accent);
  font-size: 12px;
  cursor: pointer;
}
.ev:hover {
  text-decoration: underline;
}
</style>
