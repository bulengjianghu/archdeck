<script setup lang="ts">
/**
 * 履历（融合 W4 A6，契约 X7 §7.4）：视图区「履历」标签的正文——改过当前主语（模块子树里的文件）的 GIX 任务。
 * 每条：任务号与标题、状态与时间、当时的约定摘要（要做到什么、怎样算做完）、放行门上的偏离数、命中的文件数；任务号与「在 GIX 看」都链到 GIX。
 * 只读主语与文件归属（desk.subject、desk.files），取数经 integration/gix（开发服务器转发）；没设 GIX_URL 时只写「GIX 没接上」，不发请求。
 */
import { computed, ref, watch } from 'vue'
import { useDesk } from '@/state/inject'
import { TASK_STATE_TEXT, deviationText, loadHistory, viaText, type HistoryView } from '@/integration/gix/history'

const desk = useDesk()
const module = computed(() => {
  const s = desk.subject.value
  return s?.kind === 'module' ? s.id : null
})
const files = computed(() => (module.value ? desk.files.filesOf(module.value) : []))
const all = computed(() => (desk.files.payload.value?.status === 'local' ? desk.files.payload.value.files : []))

const view = ref<HistoryView | null>(null)
let seq = 0
watch(
  [module, files],
  async () => {
    const n = ++seq
    view.value = null
    const out = await loadHistory({ archProject: desk.project ?? '', module: module.value, files: files.value, all: all.value })
    if (n === seq) view.value = out
  },
  { immediate: true },
)

const day = (iso?: string | null) => (iso ? iso.slice(0, 10) : '')
</script>

<template>
  <div class="history-doc" data-testid="history-doc">
    <p v-if="!view" class="empty">正在向 GIX 取履历…</p>
    <p v-else-if="view.state !== 'ok'" class="empty" :data-testid="`history-${view.state}`">{{ view.text }}</p>
    <template v-else>
      <p class="head" data-testid="history-head">
        改过这个模块的任务 {{ view.tasks.length }} 件<span v-if="view.truncated">（只列最近的）</span>
        <span class="sub"
          >按 {{ view.query.files }} 个文件查<span v-if="view.query.collapsed">，整目录收成 {{ view.query.paths.length }} 条</span
          ><span v-if="view.query.truncated">；只按前 {{ view.query.paths.length }} 条查</span></span
        >
      </p>
      <p v-if="!view.tasks.length" class="empty" data-testid="history-none">GIX 里还没有改过这个模块的任务</p>
      <ul v-else class="tasks">
        <li v-for="t in view.tasks" :key="t.task" class="task" data-testid="history-task" :data-task="t.task">
          <div class="row">
            <a class="id" :href="t.url" target="_blank" rel="noopener">{{ t.task }}</a>
            <span class="title">{{ t.title }}</span>
            <span class="pill" :data-state="t.state">{{ TASK_STATE_TEXT[t.state] ?? t.state }}</span>
            <span v-if="viaText(t)" class="pill via" data-testid="history-via" title="GIX 在一次合入后判出描述或图解过期，自己建的更新任务（G11）">{{
              viaText(t)
            }}</span>
          </div>
          <div class="meta">
            <span>{{ day(t.mergedAt ?? t.updatedAt) }}</span>
            <span data-testid="history-deviations">{{ deviationText(t) }}</span>
            <span>改到 {{ t.matched.length }} 个文件</span>
          </div>
          <div v-if="t.contract" class="contract" data-testid="history-contract">
            <p class="goal">约定：{{ t.contract.goal }}</p>
            <ul v-if="t.contract.done.length" class="done">
              <li v-for="d in t.contract.done" :key="d">{{ d }}</li>
            </ul>
          </div>
          <a class="go" :href="t.url" target="_blank" rel="noopener">在 GIX 看 ↗</a>
        </li>
      </ul>
    </template>
  </div>
</template>

<style scoped>
.history-doc {
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
  scrollbar-width: thin;
  padding: 8px 12px;
  font-size: 12.5px;
}
.empty {
  margin: 0;
  padding: 30px 16px;
  text-align: center;
  color: var(--text-3);
}
.head {
  margin: 0 0 8px;
  color: var(--text-2);
}
.sub {
  margin-left: 6px;
  color: var(--text-3);
  font-size: 11.5px;
}
.tasks {
  list-style: none;
  margin: 0;
  padding: 0;
}
.task {
  padding: 8px 0;
  border-bottom: 1px solid var(--border, rgba(127, 127, 127, 0.2));
}
.row {
  display: flex;
  gap: 6px;
  align-items: baseline;
}
.id {
  font-family: var(--mono, monospace);
  white-space: nowrap;
}
.title {
  flex: 1 1 auto;
  min-width: 0;
}
.pill {
  white-space: nowrap;
  padding: 0 6px;
  border-radius: 999px;
  font-size: 11px;
  background: var(--chip, rgba(127, 127, 127, 0.15));
}
.pill.via {
  color: var(--text-2);
}
.meta {
  display: flex;
  gap: 10px;
  margin-top: 2px;
  color: var(--text-3);
  font-size: 11.5px;
}
.contract {
  margin-top: 4px;
}
.goal {
  margin: 0;
}
.done {
  margin: 2px 0 0;
  padding-left: 18px;
  color: var(--text-2);
}
.go {
  display: inline-block;
  margin-top: 4px;
  font-size: 11.5px;
}
</style>
