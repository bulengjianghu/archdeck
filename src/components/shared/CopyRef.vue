<script setup lang="ts">
/**
 * 「复制给智能体的引用」（ADR-0098 决策 2、SPEC 第 0 节；第二十八轮 L-UI PO-22）：界面不改的事，复制一段话给人自己的智能体去办——
 * 次要按钮，不到处放；复制后按钮上短暂写「已复制」，失败写原因。文字由调用方给（视图状态层算好的引用或指令）。
 */
import { ref } from 'vue'

const props = withDefaults(defineProps<{ text: string; label?: string; title?: string }>(), {
  label: '复制引用',
  title: '复制给你的智能体：界面不改，交给它去办',
})
const state = ref<'idle' | 'done' | 'fail'>('idle')
async function copy() {
  try {
    await navigator.clipboard.writeText(props.text)
    state.value = 'done'
  } catch {
    state.value = 'fail'
  }
  setTimeout(() => (state.value = 'idle'), 1800)
}
</script>

<template>
  <button type="button" class="copy-ref" data-testid="copy-ref" :title="title" @click="copy">
    {{ state === 'done' ? '已复制' : state === 'fail' ? '复制失败' : label }}
  </button>
</template>

<style scoped>
.copy-ref {
  border: none;
  background: none;
  padding: 0;
  color: var(--accent);
  font-size: 12px;
  cursor: pointer;
  white-space: nowrap;
}
.copy-ref:hover {
  text-decoration: underline;
}
</style>
