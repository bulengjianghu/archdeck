<script setup lang="ts">
/**
 * 页头「…」菜单里的「对比…」（第二十九轮 ⑥、E1、R1）：选一个基线日期，地图与视图区按同一套颜色标出从那时到现在的差异。
 * 对比是全局状态（ViewState.cmp，URL `cmp=`）；履历的「和这时比 ›」是另一个入口。只在有原则链时出现。
 */
import { computed, ref } from 'vue'
import { useDesk } from '@/state/inject'
import { baseRefOf, eventSummary, shortDate } from '@/state/desk/browse/principles'

const props = defineProps<{ close: () => void }>()
const desk = useDesk()
const P = desk.principles
const open = ref(false)
const events = computed(() => {
  const h = P.history()
  // 设计事件优先；没有设计事件（只有回填提交）时列最近的提交
  if (h.status !== 'ok') return []
  const ds = h.value.events.filter(e => e.kind === 'design')
  return (ds.length ? ds : h.value.events).slice(0, 6)
})
function pick(base: string | null) {
  desk.setCompare(base)
  props.close()
}
</script>

<template>
  <template v-if="P.status.value === 'ready'">
    <button class="it" role="menuitem" data-testid="compare-open" :aria-expanded="open" @click="open = !open">
      <span>对比…</span><span class="k">{{ desk.state.value.cmp ? `${P.compareLabel(desk.state.value.cmp)} → 现在` : open ? '▾' : '▸' }}</span>
    </button>
    <div v-if="open" class="cmp-list" role="group" aria-label="对比基线">
      <button v-for="e in events" :key="e.at + (e.design ?? '')" class="it" role="menuitem" :data-base="baseRefOf(e)" @click="pick(baseRefOf(e))">
        <span class="t">{{ eventSummary(e).text }}之前</span><span class="k">{{ shortDate(e.at) }}</span>
      </button>
      <button v-if="desk.state.value.cmp" class="it" role="menuitem" @click="pick(null)"><span>关闭对比</span></button>
    </div>
    <div class="sep" />
  </template>
</template>

<style scoped>
.cmp-list {
  display: flex;
  flex-direction: column;
  padding-left: 8px;
}

.cmp-list .it {
  font-size: 12.5px;
}

.cmp-list .t {
  max-width: 260px;
  overflow: hidden;
  text-overflow: ellipsis;
}

.sep {
  height: 1px;
  margin: 4px 6px;
  background: var(--border);
}
</style>
