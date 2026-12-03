<script setup lang="ts">
/**
 * 一轮说一说的三项回应（ADR-0100、M1）：每项「还差 · 覆盖」或「已说到 · 升维」，还差的点名对着哪项改动、哪条结论；
 * 本轮要紧的 1–2 点在底部（G3）。只读，不打分、不改写人的话。
 */
import { computed } from 'vue'
import { useDesk } from '@/state/inject'
import { SAY_DIMS, responseItems, type SayResponse } from '@/state/desk/say'
import { sayRefs } from './sayRefs'

const props = defineProps<{ response: SayResponse; approve?: boolean }>()
const desk = useDesk()
const refs = sayRefs(desk)
const rows = computed(() =>
  SAY_DIMS.map(d => {
    const items = responseItems(props.response, d.key)
    const ok = props.response[d.key].ok && !items.length
    return { key: d.key, label: d.label, ok, items }
  }).sort((a, b) => Number(a.ok) - Number(b.ok)),
)
</script>

<template>
  <div class="sy-agent" data-testid="say-response" :data-done="response.done ? '' : undefined">
    <div v-for="r in rows" :key="r.key" class="sy-gap" :class="r.ok ? 'hit' : 'miss'" :data-dimension="r.key">
      <b>{{ r.ok ? '已说到' : '还差' }} · {{ r.label }}</b>
      <span v-if="r.ok && !r.items.length">{{
        r.key === 'coverage' ? '改动与牵动的模块都说到了' : r.key === 'consistency' ? '和现行原则、结论没有矛盾' : '连到了原则或目标'
      }}</span>
      <span v-for="(it, k) in r.items" :key="k">
        {{ it.note
        }}<template v-if="it.ref"
          >（<span class="ref" :title="it.ref">{{ refs.refText(it.ref) }}</span
          >）</template
        >
      </span>
    </div>
    <!-- SY-7（S5-3）：设计未定不是理解问题、不计数；认可时对应改动标「待定」 -->
    <div v-for="(u, k) in response.undecided" :key="'u' + k" class="sy-gap undecided" data-testid="say-undecided">
      <b>设计未定 · 不计数</b>
      <span
        >{{ u.note }}（<span class="ref" :title="u.change">{{ refs.refText(u.change) }}</span
        >）</span
      >
    </div>
    <div v-if="response.focus.length && !response.done" class="sy-gap focus">
      <b>这一轮先看</b>
      <span v-for="(f, k) in response.focus" :key="k">{{ f }}</span>
    </div>
    <div v-else-if="response.done" class="sy-gap hit"><b>都说到了</b><span v-if="approve">可以认可</span></div>
  </div>
</template>

<style scoped>
.ref {
  color: var(--accent);
}
.undecided b {
  color: var(--warning);
}
.focus b {
  color: var(--text-2);
}
</style>
