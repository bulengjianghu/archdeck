<script setup lang="ts">
/**
 * 认可前检查单「没有图解的新模块」一组的组头（EX-21，R6，ADR-0079）：「为全部 N 个生成」，排队中给「停」。
 * 逐个排队成对话的一轮（desk.explainerQueue），图解写成后条目自然从检查单消失。每条的「生成」与状态见 ExplainerJob；
 * 条目渲染的其余部分（勾选、展开、跳转）归检查单组件 ChecklistCard（第二十五轮合并：B 线的条目 + D 线的生成）。
 */
import { computed } from 'vue'
import { useDesk } from '@/state/inject'
import type { CheckItem } from '@/state/desk/edit/checklist'

const props = defineProps<{ items: readonly CheckItem[] }>()
const q = useDesk().explainerQueue
const targets = computed(() => props.items.flatMap(it => (it.module ? [it.module] : [])))
const busy = computed(() => q.busy())
</script>

<template>
  <span class="batch" data-testid="explainer-batch">
    <button v-if="!busy" class="act" data-testid="explainer-generate-all" :disabled="!targets.length" @click="q.enqueue(targets)">
      为全部 {{ targets.length }} 个生成
    </button>
    <button v-else class="act stop" data-testid="explainer-generate-stop" title="还没发出的不再发；正在生成的这一轮停下" @click="q.stop()">停</button>
  </span>
</template>

<style scoped>
.batch {
  margin-left: 6px;
}

.act {
  padding: 0 6px;
  border: 1px solid var(--border);
  border-radius: 4px;
  background: var(--surface);
  color: var(--accent);
  font-size: 11px;
  line-height: 18px;
  cursor: pointer;
}

.act.stop {
  color: var(--danger);
}

.act:disabled {
  opacity: 0.5;
  cursor: default;
}
</style>
