<script setup lang="ts">
/**
 * 搜索面板（TB-4、N4）：工具栏的 ⌕ 或 ⌘K（Ctrl+K）打开，在工具栏中央下拉；结果写法（名称 · 所在路径，最多 12 条）与键盘
 * （↑ ↓ 选择、Enter 跳转）沿用原搜索框。选中结果、Esc、单击面板外都关闭。开关由项目视图持有（v-model:open）。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useDesk } from '@/state/inject'
import type { ModuleEntity } from '@/model'
import type { Selection } from '@/state/transition/types'

/** 第二十九轮 ⑧：结果分组——目标 / 原则 / 结论（来自 desk.principles，单击换主语）在前，模块在后 */
interface Hit {
  key: string
  group: string
  name: string
  where: string
  pick: () => void
}

const open = defineModel<boolean>('open', { required: true })
const desk = useDesk()
const query = ref('')
const active = ref(0)
const root = ref<HTMLElement>()
const input = ref<HTMLInputElement>()

const results = computed<ModuleEntity[]>(() => {
  const q = query.value.trim().toLowerCase()
  const idx = desk.index.value
  if (!q || !idx) return []
  const hits: { m: ModuleEntity; score: number }[] = []
  for (const m of idx.modules.values()) {
    const name = m.name.toLowerCase()
    const id = m.id.toLowerCase()
    const score = name === q ? 0 : name.startsWith(q) ? 1 : name.includes(q) ? 2 : id.includes(q) ? 3 : -1
    if (score >= 0) hits.push({ m, score })
  }
  return hits
    .sort((a, b) => a.score - b.score || a.m.seq - b.m.seq)
    .slice(0, 12)
    .map(h => h.m)
})

function pathLabel(m: ModuleEntity): string {
  const idx = desk.index.value!
  return (
    (idx.pathOf.get(m.parentId) ?? [])
      .slice(1)
      .map(id => idx.modules.get(id)?.name ?? id)
      .join(' / ') || idx.model.system.name
  )
}

const principleHits = computed<Hit[]>(() => {
  const q = query.value.trim().toLowerCase()
  const doc = desk.principles.doc.value
  if (!q || !doc) return []
  const match = (...s: (string | undefined)[]) => s.some(x => x?.toLowerCase().includes(q))
  const sel = (s: Selection) => () => desk.select(s)
  const out: Hit[] = []
  for (const g of doc.goals)
    if (match(g.name, g.id)) out.push({ key: `go:${g.id}`, group: '目标', name: g.name, where: g.id, pick: sel({ kind: 'goal', id: g.id }) })
  for (const p of doc.principles)
    if (match(p.name, p.id)) out.push({ key: `pr:${p.id}`, group: '原则', name: p.name, where: `${p.id} · 系统级`, pick: sel({ kind: 'principle', id: p.id }) })
  for (const c of doc.conclusions) {
    if (c.status === 'superseded' || !match(c.name, c.id, c.label)) continue
    out.push({ key: `cl:${c.id}`, group: '结论', name: c.name, where: c.label ?? c.id, pick: sel({ kind: 'conclusion', id: c.id }) })
  }
  return out.slice(0, 8)
})
const hits = computed<Hit[]>(() => [
  ...principleHits.value,
  ...results.value.map(m => ({ key: `m:${m.id}`, group: '模块', name: m.name, where: pathLabel(m), pick: () => desk.revealModule(m.id) })),
])

/** 只有一组（只有模块）时不写组名，沿用原来的样子 */
const grouped = computed(() => new Set(hits.value.map(h => h.group)).size > 1)

function close() {
  open.value = false
  query.value = ''
  active.value = 0
}

function pick(h: Hit) {
  h.pick()
  close()
}

function onKey(e: KeyboardEvent) {
  if (e.key === 'ArrowDown') active.value = Math.min(active.value + 1, hits.value.length - 1)
  else if (e.key === 'ArrowUp') active.value = Math.max(active.value - 1, 0)
  else if (e.key === 'Enter' && hits.value[active.value]) pick(hits.value[active.value])
  else if (e.key === 'Escape') close()
  else return
  e.preventDefault()
  e.stopPropagation()
}

watch(open, o => o && void nextTick(() => input.value?.focus()), { immediate: true })
const onDoc = (e: MouseEvent) => {
  if (open.value && root.value && !root.value.contains(e.target as Node) && !(e.target as HTMLElement).closest?.('[data-search-toggle]')) close()
}
onMounted(() => document.addEventListener('mousedown', onDoc))
onBeforeUnmount(() => document.removeEventListener('mousedown', onDoc))
</script>

<template>
  <div v-if="open" ref="root" class="search-palette" role="dialog" aria-label="搜索模块">
    <input ref="input" v-model="query" placeholder="搜索模块、原则、结论（⌘K）" aria-label="搜索模块" @input="active = 0" @keydown="onKey" />
    <ul v-if="hits.length" class="results">
      <template v-for="(h, i) in hits" :key="h.key">
        <li v-if="grouped && (i === 0 || hits[i - 1].group !== h.group)" class="gh" aria-hidden="true">{{ h.group }}</li>
        <li :class="{ active: i === active }" :data-hit="h.key" @mousedown.prevent="pick(h)">
          <span class="name">{{ h.name }}</span>
          <span class="where">{{ h.where }}</span>
        </li>
      </template>
    </ul>
    <ul v-else-if="query.trim()" class="results">
      <li class="none">没有匹配的模块、原则或结论</li>
    </ul>
  </div>
</template>

<style scoped>
.search-palette {
  position: absolute;
  top: calc(100% + 4px);
  left: 50%;
  transform: translateX(-50%);
  z-index: 30;
  width: min(440px, calc(100% - 24px));
  padding: 6px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 10px;
  box-shadow: 0 6px 24px rgb(0 0 0 / 14%);
}

input {
  width: 100%;
  padding: 6px 10px;
  border: 1px solid var(--border);
  border-radius: 8px;
  font-size: 13px;
}

.results {
  margin: 4px 0 0;
  padding: 0;
  list-style: none;
  max-height: 60vh;
  overflow: auto;
}

.results li {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding: 5px 8px;
  border-radius: 6px;
  cursor: pointer;
}

.results li.active,
.results li:hover {
  background: var(--accent-soft);
}

.results .where {
  color: var(--text-3);
  font-size: 12px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.results li.gh {
  padding: 6px 8px 2px;
  font-size: 11px;
  color: var(--text-3);
  cursor: default;
  background: none;
}

.results .none {
  color: var(--text-3);
  cursor: default;
}
</style>
