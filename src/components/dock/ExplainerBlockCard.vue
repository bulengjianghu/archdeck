<script setup lang="ts">
/**
 * 对话里的图解块（DL-84，R1）：一行说明这块图解写进了设计没有——写成了给「打开」（选中目标并激活图解标签），没写成列原因；
 * 恢复的转录（没有本次的写入结果）看设计里有没有这份图解。图解全文不在对话里显示（在「图解」标签里看）。
 */
import { computed } from 'vue'
import { useDesk } from '@/state/inject'

const props = defineProps<{ target: string; turn: string; k: number }>()
const desk = useDesk()
const ex = desk.designExplainers
const outcome = computed(() => ex.outcome(props.turn, props.k))
const name = computed(() => (props.target === '_design' ? '设计图解' : `「${ex.nameOf(props.target)}」的图解`))
const exists = computed(() => props.target === '_design' || ex.has(props.target))

/** 设计图解 = 没有选中模块（不换张）；模块 = 选中它（EX-12） */
function open() {
  if (props.target === '_design') {
    desk.select(null)
    desk.workspace.showView('explainer')
  } else desk.readExplainer(props.target)
}
</script>

<template>
  <div class="card explainer-block" :class="{ rejected: outcome && !outcome.ok }" data-testid="explainer-block" :data-target="target">
    <template v-if="outcome && !outcome.ok">
      {{ name }}没写成：
      <ul>
        <li v-for="(r, n) in outcome.reasons" :key="n">{{ r }}</li>
      </ul>
    </template>
    <template v-else>
      {{ outcome ? `${name}已写进设计` : name }}
      <button v-if="outcome || exists" class="link" data-testid="explainer-block-open" @click="open">打开 ›</button>
    </template>
  </div>
</template>

<style scoped>
.explainer-block {
  font-size: 12.5px;
  color: var(--text-2);
}

.explainer-block.rejected {
  color: var(--warning);
}

.explainer-block ul {
  margin: 4px 0 0;
  padding-left: 18px;
}

.link {
  margin-left: 6px;
  padding: 0;
  border: none;
  background: none;
  color: var(--accent);
  font-size: 12.5px;
}
</style>
