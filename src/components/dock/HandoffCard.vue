<script setup lang="ts">
/**
 * 交给人（DL-63，ADR-0066）：AI 做不了、要人做的事列成待办，每条带「去做」——草图（挂载点）打开那一张、模块在画布上定位
 * （草图里切到它所在的那一张并选中），文件路径与命令复制到剪贴板。勾选 =「已做」，落盘为设计记录的交接结项（DL-90，ADR-0075 改判 ADR-0066 Q7），
 * 下次打开还记得；「改动」标签的认可前检查单与这里同一份（LY-18、DL-91）。
 * 第二十四轮 R9（DA-23）：紧凑卡，紫色点；类别行「需要你做的事 · N 件」，结论一句话，分项是勾选项 + 文件 / 命令 + 「去做 ›」。
 */
import { computed, ref } from 'vue'
import { useDesk } from '@/state/inject'
import { handoffKey } from '@/state/desk/edit/checklist'
import { firstSentence, type DialogueEntry } from '@/state/desk/dialogue'
import CompactCard from './CompactCard.vue'

type AgentBlock = Extract<DialogueEntry, { role: 'agent' }>['blocks'][number]
type Handoff = Extract<AgentBlock, { kind: 'handoff' }>
type Item = Handoff['items'][number]

const props = defineProps<{ block: Handoff }>()
const desk = useDesk()
const e = desk.edit
const isDone = (it: Item) => desk.record.notes.value.handoffs.some(h => h.key === handoffKey(it))
/** DL-90：勾上 = 已做（落盘）；取消 = 去掉结项 */
async function toggle(it: Item, on: boolean) {
  const r = await desk.record.act({ op: 'closeHandoff', key: handoffKey(it), text: it.text, outcome: on ? 'done' : null })
  note.value = r.ok ? '' : `没记上：${r.error}`
}
const note = ref('')
const conclusion = computed(() => {
  const list = props.block.items
  const open = list.filter(it => !isDone(it)).length
  // 一件时取它的第一句；第一句就是全文（会重复一遍）时给一句概括
  if (list.length === 1) {
    const f = firstSentence(list[0].text)
    if (f.length < list[0].text.trim().length) return f
  }
  return open ? `${open} 件 AI 做不了、要你来做的事，做完勾上。` : '都做完了。'
})
/** DL-70：目标草稿——「采纳为目标」写 design.yaml（登记指纹）；只在起草中 */
const adopted = ref<Record<number, string>>({})
const canAdopt = () => !!desk.record.design && !e.statusLock.value
async function adopt(n: number, it: Item) {
  if (!it.goal) return
  const r = await desk.record.adoptGoal(it.goal)
  adopted.value = { ...adopted.value, [n]: r.ok ? '已采纳为目标（design.yaml 已更新）' : `没采纳：${r.error}` }
  // 采纳了就算做过了（检查单不再数它，LY-18）
  if (r.ok) await toggle(it, true)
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
  <CompactCard kind="handoff" :label="`需要你做的事 · ${block.items.length} 件`" class="handoff" data-testid="handoff-card">
    {{ conclusion }}
    <template #body>
      <div v-for="(it, n) in block.items" :key="n" class="item" :class="{ done: isDone(it) }" data-testid="handoff-item">
        <label class="todo">
          <input type="checkbox" :checked="isDone(it)" @change="toggle(it, ($event.target as HTMLInputElement).checked)" />
          <span class="tx">{{ it.text }}</span>
        </label>
        <div v-if="it.command || it.file || label(it)" class="where">
          <code v-if="it.command || it.file">{{ it.command ?? it.file }}</code>
          <button v-if="label(it)" class="linkbtn" data-testid="handoff-go" @click="go(it)">去做 · {{ label(it) }} ›</button>
        </div>
        <details v-if="it.goal" class="goal" data-testid="handoff-goal" open>
          <summary>目标草稿</summary>
          <pre>{{ it.goal }}</pre>
          <button v-if="canAdopt() && !adopted[n]?.startsWith('已')" class="small" data-testid="handoff-adopt" @click="adopt(n, it)">采纳为目标</button>
          <span v-if="adopted[n]" class="muted small">{{ adopted[n] }}</span>
        </details>
      </div>
      <p v-if="note" class="muted small">{{ note }}</p>
    </template>
  </CompactCard>
</template>

<style scoped>
.item {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.item + .item {
  margin-top: 4px;
}

.todo {
  display: flex;
  align-items: flex-start;
  gap: 8px;
}

.todo input {
  margin-top: 3px;
  accent-color: var(--accent);
}

.tx {
  flex: 1;
  min-width: 0;
  font-size: 13px;
  line-height: 1.5;
  color: var(--text);
}

.item.done .tx {
  color: var(--text-3);
  text-decoration: line-through;
}

.where {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-left: 21px;
}

.where code {
  font-size: 11.5px;
  color: var(--text-2);
  word-break: break-all;
}

.goal {
  margin: 4px 0 2px 21px;
}

.muted {
  color: var(--text-3);
}

.small {
  margin: 4px 0 0;
  font-size: 11.5px;
}
</style>
