<script setup lang="ts">
import Handles from './Handles.vue'
import type { NodeData } from './types'
import { ACTOR_KIND_LABELS } from '../shared/labels'
import { chipCounts } from '@/layout/canvas'

defineProps<{ data: NodeData }>()
const ICON = { user: '👤', system: '⇄', time: '⏱' } as const
</script>

<template>
  <!-- 原型 13、14 号：「参与者 · 入 11」——量感写在第二行，种类（用户 / 外部系统 / 时间）在悬停与图标（审核 I1） -->
  <div
    class="actor-node"
    :class="{ selected: data.selected, dim: data.dim, [`kind-${data.actorKind}`]: true }"
    :title="`${data.name}（外部参与者 · ${ACTOR_KIND_LABELS[data.actorKind ?? 'system']}）`"
  >
    <Handles />
    <span class="icon">{{ ICON[data.actorKind ?? 'system'] }}</span>
    <div class="text">
      <div class="name">{{ data.name }}</div>
      <div class="kind">
        参与者<template v-if="data.chip?.background"> · <span class="bg-note" data-testid="chip-background">主张背景</span></template
        ><template v-else-if="data.chip && chipCounts(data.chip)">
          · <b data-testid="actor-counts">{{ chipCounts(data.chip) }}</b></template
        >
      </div>
    </div>
  </div>
</template>

<style scoped>
.bg-note {
  color: var(--text-3);
}

.actor-node {
  display: flex;
  align-items: center;
  gap: 5px;
  width: 100%;
  height: 100%;
  padding: 3px 8px;
  border: 1px solid var(--actor);
  border-radius: 7px;
  background: var(--actor-soft);
  color: var(--text);
  transition: opacity 0.15s;
}

.actor-node.selected {
  box-shadow: 0 0 0 3px var(--accent-soft);
  border-color: var(--accent);
}

.actor-node.dim {
  opacity: 0.3;
}

.icon {
  font-size: 13px;
  line-height: 1;
}

.text {
  min-width: 0;
}

.name {
  font-size: 11.5px;
  font-weight: 500;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.kind {
  font-size: 10px;
  color: var(--text-3);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* L60：参与者的量感（以当前框为准，原型 13、14 号「架构师 入 11」） */
.kind b {
  font-weight: 600;
  color: var(--text);
}
</style>
