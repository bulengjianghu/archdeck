<script setup lang="ts">
/**
 * 核对条目的去向（W4 A5）：「在 GIX：K-n · 等你 / L-n / 任务号 ↗」；还没发过的给「交给 GIX」（R1 决定请求或 R4 线索，发请求不是处理）。
 * GIX 没接上时写「GIX 没接上」、不发请求（55 §0）。去向由核对卡按 request_id 批量查（gix.lookup），这里只读 gix.where。
 */
import { computed, ref } from 'vue'
import { useDesk } from '@/state/inject'
import type { TodoRoute } from '@/state/desk/browse/todoRoutes'
import { useGixLink, whereLabel } from '@/state/sync/gix'
import { GIX_NOT_CONNECTED } from '@/model'

const props = defineProps<{ route: TodoRoute }>()
const desk = useDesk()
const gix = useGixLink(desk.project ?? '')
const where = computed(() => gix.where.value.get(props.route.request_id) ?? null)
const url = computed(() => {
  const w = where.value
  return w ? (w.kind === 'card' ? w.url : (w.url ?? gix.pending.value?.url ?? null)) : null
})
const busy = ref(false)
const error = ref<string | null>(null)
const title = computed(() => (props.route.via === 'decision' ? '发到 GIX「等你」的说明书组，由人在 GIX 决定（R1）' : '记成 GIX 线索，在 GIX 立项后修（R4）'))
async function send() {
  busy.value = true
  error.value = null
  const r = props.route
  const out = r.via === 'decision' ? await gix.decide(r.body) : await gix.lead(r.body)
  busy.value = false
  if (!out.ok) error.value = out.error
}
</script>

<template>
  <span class="where" data-testid="check-where" :data-via="route.via">
    <template v-if="where">
      <a v-if="url" :href="url" target="_blank" rel="noopener">在 GIX：{{ whereLabel(where) }} ↗</a>
      <span v-else>在 GIX：{{ whereLabel(where) }}</span>
    </template>
    <span v-else-if="gix.connected.value === false" class="muted">{{ GIX_NOT_CONNECTED }}</span>
    <button v-else class="link" data-testid="check-to-gix" :disabled="busy || gix.connected.value === null" :title="error ?? title" @click="send">
      {{ error ? '重试交给 GIX' : '交给 GIX' }}
    </button>
  </span>
</template>

<style scoped>
.where {
  white-space: nowrap;
  font-size: 12px;
}

.where a {
  color: var(--accent);
  text-decoration: none;
}

.where a:hover {
  text-decoration: underline;
}
</style>
