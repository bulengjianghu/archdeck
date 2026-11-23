<script setup lang="ts">
/** EX-21：检查单「没有图解的新模块」一条的生成状态与「生成」（排队成对话的一轮，desk.explainerQueue） */
import { computed } from 'vue'
import { useDesk } from '@/state/inject'

const props = defineProps<{ module: string; text: string }>()
const q = useDesk().explainerQueue
const status = computed(() => q.statusOf(props.module))
const STATUS = { queued: '排队中', running: '生成中…', done: '已发出', stopped: '已停' } as const
</script>

<template>
  <span v-if="status" class="st" :data-status="status" data-testid="explainer-job">{{ STATUS[status] }}</span>
  <button
    v-if="!['queued', 'running'].includes(status ?? '')"
    class="act"
    data-testid="explainer-generate-one"
    :title="`给「${text.replace(/ 还没有图解$/, '')}」生成图解（发一轮对话）`"
    @click="q.enqueue([module])"
  >
    生成
  </button>
</template>

<style scoped>
.st {
  flex: none;
  font-size: 11px;
  color: var(--text-2);
}

.act {
  flex: none;
  padding: 0 6px;
  border: 1px solid var(--border);
  border-radius: 4px;
  background: var(--surface);
  color: var(--accent);
  font-size: 11px;
  line-height: 18px;
  cursor: pointer;
}
</style>
