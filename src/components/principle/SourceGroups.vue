<script setup lang="ts">
/**
 * 文件页顶部的两组（第二十九轮 ⑰；ADR-0101）：
 * - 「来源 · 只读」：结论指向的文档（ADR、需求原文），行尾数字 = 从这篇抽出的结论数，⚠ = 有段落改过、结论待复核；
 *   单击在视图区开「来源」资料标签（按段看抽出的结论）。每组先列 3 篇，其余折叠「其余 N 篇 ▸」。
 * - 「已由结构取代」：来源登记里 fate = replaced 的文档（AN-6），写说明与接替它的结构（单击模块即定位），不再编辑。
 * 只在有原则链时出现；来源列表与 `arch anchor check` 同源，取代列表与 `arch principles` 的 sources 同源。
 */
import { computed, ref } from 'vue'
import { useDesk } from '@/state/inject'
import type { SourceDocRow } from '@/state/desk/browse/principles'
import { docTitle } from '../dock/docTitle'

const desk = useDesk()
const P = desk.principles
const open = ref(true)
const openReplaced = ref(false)
const more = ref(new Set<string>())
const SHOW = 3
const GROUPS: { key: SourceDocRow['group']; name: string }[] = [
  { key: 'adr', name: '架构决策记录' },
  { key: 'req', name: '需求原文' },
  { key: 'other', name: '其他文档' },
]
const groups = computed(() => GROUPS.map(g => ({ ...g, rows: P.sourceDocs.value.filter(r => r.group === g.key) })).filter(g => g.rows.length))
const titleOf = (path: string) => {
  const t = docTitle(path)
  return t.startsWith('ADR-') ? t.slice(4) : t
}
const nameOf = (path: string) =>
  (path.split('/').pop() ?? path)
    .replace(/\.md$/i, '')
    .replace(/^\d{4}-/, '')
    .replace(/-/g, ' ')
const replaced = computed(() => (P.doc.value?.sources ?? []).filter(s => s.fate === 'replaced'))
const refName = (ref: string) => {
  const id = ref.replace(/^m:/, '')
  return desk.index.value?.modules.get(id)?.name ?? id
}
const goRef = (ref: string) => ref.startsWith('m:') && desk.revealModule(ref.slice(2))
const pick = (doc: string) => desk.workspace.open({ kind: 'sourceDoc', doc })
const active = computed(() => {
  const t = desk.workspace.state.value
  return new Set(t.groups.flatMap(g => g.tabs).flatMap(tab => (tab.kind === 'doc' && tab.doc.kind === 'sourceDoc' ? [tab.doc.doc] : [])))
})
const toggleMore = (k: string) => {
  const s = new Set(more.value)
  if (s.has(k)) s.delete(k)
  else s.add(k)
  more.value = s
}
</script>

<template>
  <div v-if="P.status.value === 'ready' && (P.sourceDocs.value.length || replaced.length)" class="source-groups" data-testid="source-groups">
    <button class="gh" :aria-expanded="open" @click="open = !open">
      <span>来源 · 只读</span><span class="mut">结论指向它们 {{ open ? '▾' : '▸' }}</span>
    </button>
    <template v-if="open">
      <div v-for="g in groups" :key="g.key" class="grp" :data-group="g.key">
        <div class="gname">
          <span>{{ g.name }}</span
          ><span class="mut">{{ g.rows.length }}</span>
        </div>
        <button
          v-for="r in more.has(g.key) ? g.rows : g.rows.slice(0, SHOW)"
          :key="r.doc"
          class="row"
          :class="{ on: active.has(r.doc) }"
          :data-source="r.doc"
          :title="r.doc"
          @click="pick(r.doc)"
        >
          <span class="t"
            ><span v-if="g.key === 'adr'" class="num">{{ titleOf(r.doc) }}</span> {{ nameOf(r.doc) }}</span
          >
          <span class="n"
            ><span v-if="r.drift" class="warn" :title="`${r.drift} 段改过，结论待复核`">⚠ {{ r.drift }}</span
            ><template v-else>{{ r.conclusions }}</template></span
          >
        </button>
        <button v-if="g.rows.length > SHOW" class="row more" @click="toggleMore(g.key)">
          {{ more.has(g.key) ? '收起' : `… 其余 ${g.rows.length - SHOW} 篇 ▸` }}
        </button>
      </div>
    </template>
    <template v-if="replaced.length">
      <button class="gh" :aria-expanded="openReplaced" data-testid="replaced-toggle" @click="openReplaced = !openReplaced">
        <span>已由结构取代</span><span class="mut">{{ replaced.length }} {{ openReplaced ? '▾' : '▸' }}</span>
      </button>
      <template v-if="openReplaced">
        <div v-for="r in replaced" :key="r.doc" class="rep" :data-replaced="r.doc" :title="r.doc">
          <div class="row static">
            <span class="t">{{ docTitle(r.doc) }}</span>
          </div>
          <p v-if="r.note" class="note mut">{{ r.note }}</p>
          <p v-if="r.replacedBy?.length" class="by">
            由 <button v-for="ref in r.replacedBy" :key="ref" class="link" @click="goRef(ref)">{{ refName(ref) }}</button> 接替
          </p>
        </div>
      </template>
    </template>
    <p class="foot mut">行尾数字 = 从这篇抽出的结论数；⚠ = 有段落改过、结论待复核</p>
  </div>
</template>

<style scoped>
.source-groups {
  display: flex;
  flex-direction: column;
  padding: 4px 8px 8px;
  border-bottom: 1px solid var(--border);
  font-size: 12.5px;
}

.gh,
.row {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  padding: 4px 6px;
  border: none;
  border-radius: 6px;
  background: none;
  text-align: left;
  font-size: 12.5px;
}

.gh {
  font-weight: 600;
  margin-top: 4px;
}

.gname {
  display: flex;
  justify-content: space-between;
  padding: 4px 6px 2px;
  font-size: 11.5px;
  color: var(--text-3);
}

.row:not(.static):hover,
.row.on {
  background: var(--accent-soft);
}

.row .t {
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.num {
  font-family: var(--mono);
  font-size: 11.5px;
  color: var(--text-3);
}

.n {
  flex: none;
  color: var(--text-3);
}

.warn {
  color: #8a5608;
}

.more {
  color: var(--text-3);
}

.tag {
  flex: none;
  font-size: 11px;
  color: var(--text-3);
}

.rep .note,
.rep .by {
  margin: 0 6px 4px;
  font-size: 11.5px;
}

.rep .by .link {
  margin-right: 6px;
  padding: 0;
  border: none;
  background: none;
  color: var(--accent);
  font-size: 11.5px;
  cursor: pointer;
}

.foot {
  margin: 6px 6px 0;
  font-size: 11px;
}

.mut {
  color: var(--text-3);
  font-weight: 400;
}
</style>
