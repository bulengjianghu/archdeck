<script setup lang="ts">
/**
 * 信息条的动作区（F-61，E-1–E-3、SK-6、SK-9、DV-10，ADR-0024、ADR-0025；第二十八轮 IA-32、IA-36、IA-37，ADR-0095、ADR-0098）：
 * - 提交版本 / 设计轮次：说明（根层的设计说明与变更清单）；
 * - 草图（设计的草图、持久草图）：界面只读——左边一枚状态（「只读 · 改动按基线标出」，认可后「已认可 · 只读」），
 *   「…」里只有「复制展开指令」（复制给智能体的引用，IA-37），说明（全设计变更清单按血缘分组的弹层，F-53）、退出（回到进入草图之前的版本）。
 * 撤掉（归智能体 CLI / MCP，ADR-0098 决策 3）：保存、撤销 / 重做、放弃、校验 N、回到起草、拆成任务、归档说明、外部改动的重放横幅。
 * 「设计认可」只在「改动」页底部（检查单之下，IA-34），这里不重复。
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { useDesk } from '@/state/inject'
import { leaveSketch } from '../edit/leave'
import ChangeGroups from './ChangeGroups.vue'

const props = defineProps<{ mode: 'commit' | 'round' | 'sketch' }>()
const desk = useDesk()
const router = useRouter()
const e = desk.edit
const note = ref('')
const copied = ref(false)
const notesOpen = ref(false)
const notesRoot = ref<HTMLElement>()
const menuOpen = ref(false)
const menuRoot = ref<HTMLElement>()
const editing = computed(() => props.mode === 'sketch' && e.active.value)
const isDesign = computed(() => e.target?.kind === 'design')
const status = computed(() => e.approval.status.value)
/** 状态一枚：认可后、已实现、已放弃都只读；起草中写「改动按基线标出」 */
const stateText = computed(() =>
  !isDesign.value
    ? '只读 · 人拥有的长期约束'
    : status.value === 'accepted'
      ? '已认可 · 只读'
      : status.value === 'implemented' || status.value === 'abandoned'
        ? '只读'
        : e.compareMode.value === 'baseline'
          ? '只读 · 改动按基线标出'
          : '只读 · 改动按当前版本标出',
)
const noteTitle = computed(() =>
  props.mode === 'commit' ? '变更清单（根层面板）' : props.mode === 'sketch' ? '全设计的变更清单（按血缘分组）' : '设计说明与变更清单',
)

function flash(text: string) {
  note.value = text
  setTimeout(() => note.value === text && (note.value = ''), 3000)
}

function showNotes() {
  if (props.mode === 'sketch') return void (notesOpen.value = !notesOpen.value)
  const idx = desk.index.value
  if (idx) desk.goTo(idx.rootId, null)
}

/** IA-37：复制展开指令（复制给智能体的引用）——各张草图全文、变更摘要与 04 §5「按草图扩展」一节，只复制、不跑 AI */
async function copyExpand() {
  menuOpen.value = false
  try {
    const r = await e.saveAndHandToAi()
    if (!r.ok) return flash(r.reason)
    await navigator.clipboard.writeText(r.prompt)
    copied.value = true
    setTimeout(() => (copied.value = false), 2500)
  } catch {
    flash('复制到剪贴板失败')
  }
}

/** 退出：回到进入草图之前的版本（界面不改草图，没有未保存的东西要问） */
function exit() {
  e.exit(true)
  leaveSketch(router, desk.project!)
}

function onDocDown(ev: MouseEvent) {
  if (notesOpen.value && notesRoot.value && !notesRoot.value.contains(ev.target as Node)) notesOpen.value = false
  if (menuOpen.value && menuRoot.value && !menuRoot.value.contains(ev.target as Node)) menuOpen.value = false
}
function onEsc(ev: KeyboardEvent) {
  if (!(notesOpen.value || menuOpen.value) || ev.key !== 'Escape') return
  ev.stopImmediatePropagation()
  notesOpen.value = menuOpen.value = false
}
onMounted(() => {
  window.addEventListener('keydown', onEsc, true)
  document.addEventListener('mousedown', onDocDown)
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onEsc, true)
  document.removeEventListener('mousedown', onDocDown)
})
</script>

<template>
  <div class="actions" aria-label="动作">
    <span v-if="editing" class="ro-chip" data-testid="sketch-readonly">{{ stateText }}</span>
    <span ref="notesRoot" class="notes-wrap">
      <button aria-label="说明" :title="noteTitle" :aria-expanded="mode === 'sketch' ? notesOpen : undefined" @click="showNotes">
        <span class="ico">ⓘ</span><span class="txt">说明</span>
      </button>
      <div v-if="notesOpen && mode === 'sketch'" class="pop" role="dialog" aria-label="变更清单">
        <p v-if="desk.versions.design.value?.goal" class="goal">{{ desk.versions.design.value.goal }}</p>
        <p class="cap">
          全设计 · {{ e.compareMode.value === 'baseline' ? '相对基线' : '相对当前版本' }}
          <span v-if="e.baselineFallback.value && e.compareMode.value === 'baseline'" class="muted">（没有基线提交，即相对当前版本）</span>
        </p>
        <ChangeGroups :view="e.comparison.value" :name-of="e.nameOf" />
      </div>
    </span>
    <span v-if="editing && isDesign && !e.statusLock.value" ref="menuRoot" class="split">
      <button class="caret" aria-label="更多" data-testid="sketch-more" :aria-expanded="menuOpen" @click="menuOpen = !menuOpen">…</button>
      <div v-if="menuOpen" class="menu" role="menu">
        <button role="menuitem" data-testid="copy-expand" title="把各张草图全文、变更摘要与展开规则复制到剪贴板，交给你的智能体" @click="copyExpand">
          复制展开指令<span class="muted">复制给智能体的引用</span>
        </button>
      </div>
      <span v-if="copied" class="copied-tip" role="status" data-testid="handoff-copied">已复制展开指令：贴给你的智能体，它按指令展开一轮</span>
    </span>
    <button v-if="editing" class="ghost" aria-label="退出" data-testid="exit-sketch" title="退出草图，回到进入草图之前的版本" @click="exit">
      <span class="ico">✕</span><span class="txt">退出</span>
    </button>
    <span v-if="note" class="note" role="status">{{ note }}</span>
  </div>
</template>

<style scoped>
.actions {
  display: flex;
  align-items: center;
  gap: 6px;
}

button {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  padding: 2px 9px;
  white-space: nowrap;
}

.ico {
  display: none;
}

button.icon svg {
  fill: none;
  stroke: currentcolor;
  stroke-width: 1.6;
  stroke-linecap: round;
  stroke-linejoin: round;
}

button.icon svg.mirror {
  transform: scaleX(-1);
}

button.icon {
  padding: 4px 7px;
  line-height: 1;
}

kbd {
  font-family: var(--mono);
  font-size: 10.5px;
  opacity: 0.75;
}

.primary:not(:disabled) {
  border-color: var(--accent);
  background: var(--accent);
  color: #fff;
}

.hand {
  border-color: var(--accent);
  color: var(--accent);
}

.split {
  position: relative;
  display: inline-flex;
}

/* LY-18：认可前检查单全绿时「认可」高亮（实底），还差时描边 */
.split .accept {
  border-color: var(--accent);
  background: var(--surface);
  color: var(--accent);
  border-top-right-radius: 0;
  border-bottom-right-radius: 0;
}

.split .accept.ready {
  background: var(--accent);
  color: #fff;
}

/* LY-21：被检查单拦着——不可用的样子，但仍可点（点了展开检查单、原因贴按钮） */
.split .accept.blocked {
  border-color: var(--border);
  color: var(--text-3);
  cursor: help;
}

.pop.why {
  right: auto;
  left: 0;
  width: 300px;
}

.pop.why p {
  margin: 0 0 4px;
}

.split .caret {
  padding: 2px 6px;
  border-color: var(--accent);
  color: var(--accent);
  border-left: none;
  border-top-left-radius: 0;
  border-bottom-left-radius: 0;
}

.copied-tip {
  position: absolute;
  top: calc(100% + 4px);
  right: 0;
  z-index: 30;
  padding: 4px 8px;
  border-radius: 6px;
  background: var(--text);
  color: var(--surface);
  font-size: 12px;
  white-space: nowrap;
  box-shadow: 0 2px 8px rgb(0 0 0 / 18%);
}

.menu {
  position: absolute;
  top: calc(100% + 4px);
  right: 0;
  z-index: 30;
  display: flex;
  flex-direction: column;
  min-width: 180px;
  padding: 4px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  box-shadow: 0 8px 24px rgb(0 0 0 / 14%);
}

.menu button {
  justify-content: space-between;
  border: none;
}

.muted {
  color: var(--text-2);
  font-size: 11px;
}

.withdraw {
  color: var(--text-2);
}

.gap-sep {
  align-self: stretch;
  width: 1px;
  margin: 3px 10px;
  background: var(--border);
}

.split-where {
  font-size: 12px;
  color: var(--accent);
  text-decoration: none;
  white-space: nowrap;
}

a.split-where:hover {
  text-decoration: underline;
}

.archive-note,
.gix-off {
  white-space: nowrap;
  cursor: help;
}

.hand-wrap,
.notes-wrap {
  display: inline-flex;
}

.notes-wrap {
  position: relative;
}

.pop {
  position: absolute;
  top: calc(100% + 6px);
  right: 0;
  z-index: 30;
  width: 380px;
  padding: 10px 12px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  box-shadow: 0 8px 24px rgb(0 0 0 / 14%);
  font-size: 12.5px;
  white-space: normal;
}

.goal {
  margin: 0 0 6px;
  color: var(--text);
}

.cap {
  margin: 0 0 6px;
  font-size: 11.5px;
  color: var(--text-2);
}

.handoff {
  margin-top: 10px;
  padding-top: 8px;
  border-top: 1px solid var(--border);
}

.ro-chip {
  flex: none;
  padding: 1px 10px;
  border-radius: 999px;
  background: var(--surface-2);
  color: var(--text-2);
  font-size: 12px;
  white-space: nowrap;
}

.ghost {
  border-color: transparent;
  color: var(--text-2);
}

.stale {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 2px 8px;
  border-radius: 6px;
  color: var(--danger);
  background: var(--danger-soft);
  white-space: nowrap;
}

.failed {
  color: var(--danger);
  font-size: 12px;
  white-space: nowrap;
}

.note {
  font-size: 12px;
  color: var(--text-2);
  white-space: nowrap;
}

@media (width < 1100px) {
  .ico {
    display: inline;
  }

  .txt {
    display: none;
  }
}
</style>
