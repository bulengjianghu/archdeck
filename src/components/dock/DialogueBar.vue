<script setup lang="ts">
/**
 * 对话条（LY-36、DL-102–DL-105，ADR-0092；原「对话」资料标签）：常驻视图区底部。
 * - 收着：一行页头「对话 · ⌃ 展开」+ 输入框（左下主语芯片「关于：<主语> ✕」）；点「展开」或开始输入即展开；进草图不自动展开（Q7）。
 * - 展开：占视图区下半（比例 = 工作区 dialogue.height，本机记住），上半仍是当前标签；分隔条可拖（在视图区 DockPane 里）。
 *   页头「对话 ▾ <这条对话的标题>」——下拉里找回「新对话」收起的旧对话；右侧「新对话 · ⌄ 收起」。
 * - 对话是一条连续的线：主语换了只换芯片，不清空（锚点在会话里，DA-2）；「新对话」开一条新的（AI 回合中不行）。
 * 正文（转录、草图提示、只读锁、停止）是 DialogueDoc，规则照第二十六轮。只读对话会话与工作区、只发意图。
 * 放在 data-region="views" 之内、testid 仍是 dialogue（E2E 的 dialogue(page) 选择器不用改）。
 * 第二十九轮（R2、G1，ADR-0100）：页头左端分「问一问 / 说一说」两种；说一说时对话转录收起、只留说一说的输入（SayInput），
 * 说一说的各轮在视图区正文（SayPane），不进对话转录。
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useDesk } from '@/state/inject'
import { threadTitle } from '@/state/desk/dialogue'
import DialogueDoc from './DialogueDoc.vue'
import SayInput from '../say/SayInput.vue'

const desk = useDesk()
const ws = desk.workspace
const dlg = desk.dialogue
const sayMode = computed(() => desk.say.state.value.barMode === 'say')
const open = computed(() => ws.state.value.dialogue.open && !sayMode.value)
function setMode(m: 'ask' | 'say') {
  desk.say.setBarMode(m)
  // 说一说：展开的问答收起（说一说的各轮在视图区正文）
  if (m === 'say' && ws.state.value.dialogue.open) collapse()
}
const s = computed(() => dlg.state.value)
const running = computed(() => s.value.run.status === 'running')
const threads = computed(() => s.value.threads ?? [])
const title = computed(() => (s.value.transcript.length ? threadTitle(s.value.transcript) : ''))
const expand = () => ws.setDialogueBar({ open: true })
const collapse = () => ws.setDialogueBar({ open: false })

const menuOpen = ref(false)
const menuEl = ref<HTMLElement>()
const onDoc = (e: MouseEvent) => {
  if (menuOpen.value && menuEl.value && !menuEl.value.contains(e.target as Node)) menuOpen.value = false
}
onMounted(() => document.addEventListener('mousedown', onDoc))
onBeforeUnmount(() => document.removeEventListener('mousedown', onDoc))
function pickThread(id: string) {
  menuOpen.value = false
  dlg.switchThread(id)
}
</script>

<template>
  <section class="dialogue-bar" :class="{ open }" aria-label="对话" data-dialogue-bar :data-open="open ? '' : undefined">
    <header class="dh">
      <span ref="menuEl" class="title">
        <span class="seg" role="group" aria-label="对话方式">
          <button :class="{ on: !sayMode }" :aria-pressed="!sayMode" data-testid="bar-ask" title="问一问：问这个主语，AI 回答" @click="setMode('ask')">
            问一问
          </button>
          <button
            :class="{ on: sayMode }"
            :aria-pressed="sayMode"
            data-testid="bar-say"
            title="说一说：用你的话讲你的理解，AI 按覆盖 / 一致 / 升维回应"
            @click="setMode('say')"
          >
            说一说
          </button>
        </span>
        <template v-if="open">
          <button
            class="pick"
            data-testid="dialogue-threads"
            :aria-expanded="menuOpen"
            aria-haspopup="menu"
            :disabled="!threads.length"
            :title="threads.length ? '找回之前的对话' : '还没有收起的对话'"
            @click="menuOpen = !menuOpen"
          >
            ▾
          </button>
          <span v-if="title" class="cur muted" :title="title">{{ title }}</span>
          <span v-if="menuOpen" class="menu" role="menu" aria-label="之前的对话">
            <button v-for="t in threads" :key="t.id" role="menuitem" :disabled="running" data-testid="dialogue-thread" @click="pickThread(t.id)">
              {{ t.title }}<span class="muted"> · {{ t.transcript.filter(e => e.role === 'user').length }} 问</span>
            </button>
          </span>
        </template>
      </span>
      <span class="sp" />
      <template v-if="open">
        <button
          class="lk"
          data-testid="dialogue-new"
          :disabled="running || !s.transcript.length"
          :title="running ? 'AI 回合中，等它说完或先停止' : '开一条新对话（这一条收进左边的下拉）'"
          @click="dlg.newThread()"
        >
          新对话
        </button>
        <span class="dot">·</span>
        <button class="lk" data-testid="dialogue-collapse" title="收起对话（只留输入框）" @click="collapse">⌄ 收起</button>
      </template>
      <button v-else-if="!sayMode" class="lk" data-testid="dialogue-expand" title="展开对话（占视图区下半）" @click="expand">⌃ 展开</button>
    </header>
    <SayInput v-if="sayMode" />
    <DialogueDoc v-else :collapsed="!open" @expand="expand" />
  </section>
</template>

<style scoped>
.dialogue-bar {
  flex: none;
  display: flex;
  flex-direction: column;
  min-height: 0;
  background: var(--surface);
  border-top: 1px solid var(--border);
}

.dialogue-bar.open {
  flex: 1 1 0;
}

.dh {
  flex: none;
  display: flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  padding: 0 12px 0 14px;
  font-size: 12.5px;
}

.title {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
}

.seg {
  display: inline-flex;
  border: 1px solid var(--border);
  border-radius: 8px;
  overflow: hidden;
}
.seg button {
  height: 24px;
  padding: 0 10px;
  border: 0;
  background: var(--surface);
  font: inherit;
  font-size: 12px;
  color: var(--text-2);
  cursor: pointer;
}
.seg button.on {
  background: var(--text);
  color: var(--surface);
}

.cur {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 220px;
}

.muted {
  color: var(--text-3);
}

.sp {
  flex: 1 1 auto;
}

.pick,
.lk {
  padding: 1px 4px;
  border: none;
  border-radius: 5px;
  background: none;
  font-size: 12.5px;
  color: var(--text-2);
}

.pick:hover:not(:disabled),
.lk:hover:not(:disabled) {
  color: var(--text);
  background: var(--surface-2);
}

.pick:disabled,
.lk:disabled {
  opacity: 0.45;
}

.dot {
  color: var(--text-3);
}

.menu {
  position: absolute;
  top: 24px;
  left: 0;
  z-index: 20;
  display: grid;
  min-width: 220px;
  max-width: 320px;
  padding: 4px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 8px;
  box-shadow: 0 8px 24px rgb(0 0 0 / 10%);
}

.menu button {
  padding: 5px 8px;
  border: none;
  border-radius: 5px;
  background: none;
  text-align: left;
  font-size: 12.5px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.menu button:hover:not(:disabled) {
  background: var(--surface-2);
}

/* 收着时 DialogueDoc 只剩输入框，不撑开 */
.dialogue-bar:not(.open) :deep(.dialogue) {
  flex: none;
}
</style>
