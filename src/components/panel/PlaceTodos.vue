<script setup lang="ts">
/**
 * 一处对应的核对件（CV-7、TD-13，ADR-0096 决策 7；H4「在核对里看这 N 件 ›」）：处、条、件各有定义、不相加，这里把这一处对应的件（稳定键）列出来，
 * 每件一句结论 +「依据 ›」（t: 锚点，同核对卡）。主语仍是这一处（不切到别的主语），件回到处走核对卡的「在图上 ›」。
 * 读 desk.code.todosAt（待确认、待修两组；提示不算件）。
 */
import { computed, ref } from 'vue'
import { useDesk } from '@/state/inject'
import EvidenceLink from './EvidenceLink.vue'

const props = defineProps<{ place: string }>()
const desk = useDesk()
const items = computed(() => desk.code.todosAt(props.place))
const open = ref(false)
</script>

<template>
  <div class="place-todos" data-testid="place-todos" :data-count="items.length">
    <button v-if="items.length" type="button" class="link" data-testid="place-todos-open" :aria-expanded="open" @click="open = !open">
      在核对里看这 {{ items.length }} 件 {{ open ? '▾' : '›' }}
    </button>
    <span v-else class="muted">核对里没有对应的件</span>
    <ul v-if="open" class="plain">
      <li v-for="it in items" :key="it.key" :data-todo-key="it.key">
        <span class="t">{{ it.conclusion ?? it.text }}</span>
        <EvidenceLink :anchor="`t:${it.key}`" />
      </li>
    </ul>
  </div>
</template>

<style scoped>
.place-todos {
  font-size: 12px;
}

.link {
  border: none;
  background: none;
  padding: 0;
  color: var(--accent);
  font-size: 12px;
  cursor: pointer;
}

.muted {
  color: var(--text-2);
}

.plain {
  margin: 4px 0 0;
  padding: 0 0 0 10px;
  list-style: none;
}

.plain li {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 6px;
  padding: 2px 0;
}

.t {
  color: var(--text);
}
</style>
