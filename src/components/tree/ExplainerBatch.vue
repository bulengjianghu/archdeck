<script setup lang="ts">
/**
 * 认可前检查单「没有图解的新模块」一组（EX-21，R6，ADR-0079）：每条带「生成」，组头「为全部 N 个生成」，排队中给「停」。
 * 逐个排队成对话的一轮（desk.explainerQueue），图解写成后这一条自然从检查单消失。单击条目文字同检查单其他条目：跳到那个模块。
 * 只读检查单条目、只发意图；条目渲染的其余部分（勾选、展开）归检查单组件。
 */
import { computed } from 'vue'
import { useDesk } from '@/state/inject'
import type { CheckItem } from '@/state/desk/edit/checklist'

const props = defineProps<{ items: readonly CheckItem[]; fold: number; unfolded: boolean }>()
const emit = defineEmits<{ jump: [item: CheckItem]; unfold: [] }>()
const desk = useDesk()
const q = desk.explainerQueue
const targets = computed(() => props.items.flatMap(it => (it.module ? [it.module] : [])))
const shown = computed(() => (props.unfolded ? props.items : props.items.slice(0, props.fold)))
const busy = computed(() => q.busy())
const STATUS = { queued: '排队中', running: '生成中…', done: '已发出', stopped: '已停' } as const
</script>

<template>
  <div class="batch" data-testid="explainer-batch">
    <div class="batch-head">
      <button v-if="!busy" class="act" data-testid="explainer-generate-all" :disabled="!targets.length" @click="q.enqueue(targets)">
        为全部 {{ targets.length }} 个生成
      </button>
      <button v-else class="act stop" data-testid="explainer-generate-stop" title="还没发出的不再发；正在生成的这一轮停下" @click="q.stop()">停</button>
    </div>
    <ul>
      <li v-for="(it, k) in shown" :key="k" class="row">
        <button class="check-item" data-testid="check-item" :title="it.text" @click="emit('jump', it)">{{ it.text }}</button>
        <span v-if="it.module && q.statusOf(it.module)" class="st" :data-status="q.statusOf(it.module)" data-testid="explainer-job">{{
          STATUS[q.statusOf(it.module)!]
        }}</span>
        <button
          v-if="it.module && !['queued', 'running'].includes(q.statusOf(it.module) ?? '')"
          class="act"
          data-testid="explainer-generate-one"
          :title="`给「${it.text.replace(/ 还没有图解$/, '')}」生成图解（发一轮对话）`"
          @click="q.enqueue([it.module])"
        >
          生成
        </button>
      </li>
    </ul>
    <button v-if="items.length > fold && !unfolded" class="link" @click="emit('unfold')">还有 {{ items.length - fold }} 条</button>
  </div>
</template>

<style scoped>
.batch-head {
  display: flex;

  margin: 2px 0;
}

ul {
  margin: 0;
  padding: 0;
  list-style: none;
}

.row {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.check-item {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  padding: 1px 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  text-align: left;
  text-overflow: ellipsis;
  white-space: nowrap;
  cursor: pointer;
}

.check-item:hover {
  color: var(--accent);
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

.act.stop {
  color: var(--danger);
}

.act:disabled {
  opacity: 0.5;
  cursor: default;
}

.st {
  flex: none;
  font-size: 11px;
  color: var(--text-2);
}

.link {
  padding: 0;
  border: 0;
  background: none;
  color: var(--accent);
  font-size: 11.5px;
  cursor: pointer;
}
</style>
