<script setup lang="ts">
/** R5：侧栏页头「待回忆 N 题 ›」——回到项目时选了「稍后」，回忆留在这里；单击开始回忆（主语「回忆：起 → 止」） */
import { computed } from 'vue'
import { useDesk } from '@/state/inject'

const desk = useDesk()
const p = computed(() => desk.say.state.value.pendingRecall)
const show = computed(() => !!p.value && !desk.say.state.value.reentry && !desk.say.state.value.recall)
</script>

<template>
  <button v-if="show" class="recall-entry" data-testid="recall-entry" @click="desk.say.startRecall()">
    <span>待回忆 {{ p!.questions.length }} 题</span><span>›</span>
  </button>
</template>

<style scoped>
.recall-entry {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin: 6px 10px 2px;
  height: 30px;
  padding: 0 10px;
  border: 0;
  border-radius: 6px;
  background: var(--accent-soft);
  color: #1e4fb0;
  font: inherit;
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
}
</style>
