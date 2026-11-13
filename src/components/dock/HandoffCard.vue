<script setup lang="ts">
/**
 * 交给人（DL-63，ADR-0066）：AI 做不了、要人做的事列成待办，每条带「去做」——草图（挂载点）打开那一张、模块在画布上定位
 * （草图里切到它所在的那一张并选中），文件路径与命令复制到剪贴板。勾选只在本次会话里（提醒自己做过了），不落盘；
 * 勾选记在编辑分组（desk.edit.handoffDone），「改动」标签的认可前检查单按它数还没勾的（LY-18）。
 */
import { ref } from 'vue'
import { useDesk } from '@/state/inject'
import { handoffKey } from '@/state/desk/edit/checklist'
import type { DialogueEntry } from '@/state/desk/dialogue'

type AgentBlock = Extract<DialogueEntry, { role: 'agent' }>['blocks'][number]
type Handoff = Extract<AgentBlock, { kind: 'handoff' }>
type Item = Handoff['items'][number]

defineProps<{ block: Handoff }>()
const desk = useDesk()
const e = desk.edit
const isDone = (it: Item) => e.handoffDone.value.has(handoffKey(it))
const note = ref('')
/** DL-70：目标草稿——「采纳为目标」写 design.yaml（登记指纹）；只在起草中 */
const adopted = ref<Record<number, string>>({})
const canAdopt = () => !!desk.record.design && !e.statusLock.value
async function adopt(n: number, it: Item) {
  if (!it.goal) return
  const r = await desk.record.adoptGoal(it.goal)
  adopted.value = { ...adopted.value, [n]: r.ok ? '已采纳为目标（design.yaml 已更新）' : `没采纳：${r.error}` }
  // 采纳了就算做过了（检查单不再数它，LY-18）
  if (r.ok) e.toggleHandoff(handoffKey(it), true)
}

/** 模块所在的那一张（会话里的）：挂载点或根 */
function sheetOf(id: string): string | null {
  for (const [mount, def] of Object.entries(e.session.value?.doc.sketches ?? {})) {
    const walk = (list: NonNullable<typeof def.modules>): boolean => list.some(m => m.id === id || walk(m.children ?? []))
    if (walk(def.modules ?? [])) return mount
  }
  return null
}
const label = (it: Item) => (it.sheet ? '打开那一张' : it.module ? '定位' : it.command ? '复制命令' : it.file ? '复制路径' : '')
async function go(it: Item) {
  note.value = ''
  if (it.sheet && e.active.value) {
    const r = e.openMount(it.sheet)
    if (!r.ok) note.value = r.reason ?? ''
    return
  }
  if (it.module) {
    const at = e.active.value ? sheetOf(it.module) : null
    if (at && at !== e.mount.value) e.openMount(at)
    if (e.active.value) desk.select({ kind: 'module', id: it.module })
    else desk.revealModule(it.module)
    return
  }
  const text = it.command ?? it.file
  if (!text) return
  try {
    await navigator.clipboard.writeText(text)
    note.value = `已复制：${text}`
  } catch {
    note.value = `复制不了，请手动复制：${text}`
  }
}
</script>

<template>
  <div class="card handoff" data-testid="handoff-card">
    <p class="head">需要你做的事 <span class="muted">（AI 做不了）</span></p>
    <ul>
      <li v-for="(it, n) in block.items" :key="n" :class="{ done: isDone(it) }" data-testid="handoff-item">
        <label class="todo">
          <input type="checkbox" :checked="isDone(it)" @change="e.toggleHandoff(handoffKey(it), ($event.target as HTMLInputElement).checked)" />
          <span>{{ it.text }}</span>
        </label>
        <code v-if="it.command || it.file" class="where">{{ it.command ?? it.file }}</code>
        <button v-if="label(it)" class="link" data-testid="handoff-go" @click="go(it)">去做 · {{ label(it) }} ›</button>
        <details v-if="it.goal" class="goal" data-testid="handoff-goal" open>
          <summary>目标草稿</summary>
          <pre>{{ it.goal }}</pre>
          <button v-if="canAdopt() && !adopted[n]?.startsWith('已')" class="small" data-testid="handoff-adopt" @click="adopt(n, it)">采纳为目标</button>
          <span v-if="adopted[n]" class="muted small">{{ adopted[n] }}</span>
        </details>
      </li>
    </ul>
    <p v-if="note" class="muted small">{{ note }}</p>
  </div>
</template>

<style scoped>
.goal {
  margin: 4px 0 2px 20px;
}
.goal pre {
  margin: 4px 0;
  padding: 6px 8px;
  white-space: pre-wrap;
  font: inherit;
  font-size: 12px;
  background: var(--surface-2);
  border-radius: 6px;
}
.card {
  padding: 8px 10px;
  border: 1px solid var(--border);
  border-left: 3px solid var(--warning, var(--accent));
  border-radius: 8px;
  background: var(--surface);
  font-size: 12.5px;
}
.head {
  margin: 0 0 4px;
  font-weight: 600;
}
ul {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.todo {
  display: flex;
  gap: 6px;
  align-items: baseline;
}
li.done .todo span {
  color: var(--text-3);
  text-decoration: line-through;
}
.where {
  display: block;
  margin: 2px 0 0 20px;
  font-size: 11.5px;
  color: var(--text-2);
  word-break: break-all;
}
.link {
  margin-left: 20px;
}
.muted {
  color: var(--text-3);
  font-weight: normal;
}
.small {
  margin: 4px 0 0;
  font-size: 11.5px;
}
</style>
