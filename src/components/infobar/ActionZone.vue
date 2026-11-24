<script setup lang="ts">
/**
 * 信息条的动作区（F-61，E-1–E-3、SK-6、SK-9、DV-10，ADR-0024、ADR-0025）：
 * - 提交版本 / 设计轮次：说明（根层的设计说明与变更清单）；
 * - 设计的草图（DL-38，TK-1）：保存（⌘S）· 放弃（本次未保存的改动）· 撤销 / 重做 · 校验（全设计的格式错误与语义提示）· 认可 ▾（先开认可前总览；
 *   下拉保留「复制展开指令」＝原「交给 AI 展开一轮」「保存并交给 AI」，只复制指令、不跑 AI，复制后在按钮下弹出可见提示，LY-25）；
 *   已认可时「拆成任务」（主色）与「回到起草」（次要按钮，放在最后、隔一道竖线，联调 64 A-5；二次确认，指纹作废、任务单标「认可已撤回」）（「拆成任务」W4 A9：任务单作为原话经 R3 记成 GIX 线索，立项走 GIX；
 *   记过后写「已拆：L-n / 任务号 ↗」）；「归档」按钮删除——归档条件（archive.ts 三关）不变，改由合入事件触发（GIX 侧执行机跑 `arch sketch archive <设计>`，
 *   三关不过不执行），这里只写「全部合入且核对一致后自动归档」与第一道没过的关；已实现 / 已放弃只看；
 * - 持久草图：保存（⌘S）、撤销 / 重做、保存并拆成任务（没有未保存改动时为「拆成任务」，W4 A9 取代「交给 AI」：展开指令作为原话经 R3 记成 GIX 线索；
 *   全设计有格式错误或语义提示时禁用，F-52）、
 *   说明（全设计变更清单按血缘分组的弹层，F-53；持久草图另有一节「交给 AI 时的改动摘要」——与去掉这张草图贡献后的当前版本比，不进计数，X17）、退出（脏时三选保存 / 放弃 / 取消，退出回到进入草图之前的版本，#20b、leave.ts）；
 * - 文件已在外部改动：整个区换成横幅「重新加载并重放 / 放弃本次改动」，重放有失败时列出失败的操作。
 * ⌘S 与撤销 / 重做的快捷键由草图画布处理；输入框里的 ⌘S 在这里接：先失焦提交，再保存。
 * 窄屏（< 1100px）按钮只剩图标，名称在 aria-label 与 title 里。
 * DL-101（第二十六轮，ADR-0088）：AI 回合中保存、撤销 / 重做、放弃、认可、复制展开指令、退出、「重新加载并重放 / 放弃本次改动」都置灰，悬停写原因；停止在对话里。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useDesk } from '@/state/inject'
import { ask } from '../edit/useEditDialog'
import { confirmLeave, leaveSketch } from '../edit/leave'
import ChangeGroups from './ChangeGroups.vue'
import AcceptDialog from './AcceptDialog.vue'
import { describedAt, designLead } from '@/state/desk/browse/todoRoutes'
import { useGixLink, whereLabel } from '@/state/sync/gix'
import { GIX_NOT_CONNECTED } from '@/model'

const props = defineProps<{ mode: 'commit' | 'round' | 'sketch' }>()
const desk = useDesk()
const router = useRouter()
const e = desk.edit
const note = ref('')
const failed = ref<string[]>([])
const copied = ref(false)
const handing = ref(false)
const notesOpen = ref(false)
const notesRoot = ref<HTMLElement>()
const editing = computed(() => props.mode === 'sketch' && e.active.value)
/** DL-38：设计的草图走「认可」主路径；持久草图仍是「保存并交给 AI」 */
const isDesign = computed(() => e.target?.kind === 'design')
const status = computed(() => e.approval.status.value)
const locked = computed(() => !!e.statusLock.value)
/** DL-101：AI 回合中的只读原因（编辑按钮置灰、悬停写它） */
const aiLock = computed(() => (e.aiBusy.value ? e.lockReason.value : null))
const accepting = ref(false)
const menuOpen = ref(false)
const checkOpen = ref(false)
const menuRoot = ref<HTMLElement>()
const checkRoot = ref<HTMLElement>()
/** 校验（全设计）：格式错误与语义提示，都没有时说可以认可 */
const checkLines = computed(() => [
  ...e.designErrors.value.map(x => `错误 · 「${x.mount}」${x.message}`),
  ...e.designWarnings.value.map(x => `提示 · 「${x.mount}」${x.message}`),
])
/** LY-21：被拦时不 flash 在行尾——原因贴着按钮弹出，并展开「改动」标签里的检查单（与检查单同一个说法，DL-94） */
const acceptWhy = ref('')
function openAccept() {
  const why = e.approval.acceptBlocked.value
  if (why) {
    acceptWhy.value = why
    e.revealChecklist()
    return
  }
  acceptWhy.value = ''
  accepting.value = true
}
async function withdraw() {
  if (
    !(await ask({
      title: '回到起草？',
      lines: ['设计回到「起草中」，草图解锁', '认可时记下的草图指纹作废', '任务单标「认可已撤回」：改完重新认可后再复制给 agent'],
      ok: '回到起草',
    }))
  )
    return
  const r = await e.approval.withdraw()
  flash(r.ok ? '已回到起草' : r.reason)
}
const errors = computed(() => e.designErrors.value.length)
const warnings = computed(() => e.designWarnings.value.length)
const noteTitle = computed(() =>
  props.mode === 'commit' ? '变更清单（根层面板）' : props.mode === 'sketch' ? '全设计的变更清单（按血缘分组）' : '设计说明与变更清单',
)
/** F-52：有格式错误或语义提示时禁用，悬停说明原因 */
const handBlocked = computed(() =>
  errors.value
    ? `有 ${errors.value} 个格式错误（见面板顶部，${e.designErrors.value[0].message}），改正后才能拆成任务`
    : warnings.value
      ? `有 ${warnings.value} 个语义提示（见面板顶部，${e.designWarnings.value[0].message}），处理后才能拆成任务`
      : '',
)
const handTitle = computed(
  () =>
    handBlocked.value ||
    (e.dirty.value ? '先保存整个设计，再' : '') + '把各张草图全文、变更摘要与 04 §5「按草图扩展」一节作为原话记成 GIX 线索（R3），在 GIX 立项拆任务',
)
/** 「复制展开指令」（设计草图下拉里的预览）的悬停 */
const copyTitle = computed(
  () =>
    handBlocked.value ||
    (e.dirty.value ? '先保存整个设计，再' : '') + '把各张草图全文、变更摘要与 04 §5「按草图扩展」一节作为指令复制到剪贴板，交给 AI 起草下一轮',
)

// ── A9：拆成任务（R3）——设计（已认可）发任务单，持久草图发展开指令；去向按 request_id 查 ──
const gix = useGixLink(desk.project ?? '')
const gixOff = computed(() => gix.connected.value === false)
const splitting = ref(false)
const splitId = ref<string | null>(null)
const designName = computed(() => desk.versions.design.value?.name ?? (e.target?.kind === 'design' ? e.target.design : (e.target?.id ?? '')))
/** 设计已认可：幂等键只看「设计 + 认可时刻」，所以进来就能查到以前拆过没有 */
const acceptedLead = computed(() => {
  const t = e.target
  if (!desk.project || t?.kind !== 'design' || status.value !== 'accepted') return null
  return designLead(desk.project, {
    target: { kind: 'design', design: t.design, approvedAt: e.approval.approvedAt() },
    name: designName.value,
    text: e.approval.markdown(),
    ref: describedAt(desk.index.value),
  })
})
watch(
  [() => acceptedLead.value?.request_id, () => gix.connected.value],
  ([rid, on]) => {
    if (rid && on) void gix.lookup({ decisions: [], leads: [rid] })
  },
  { immediate: true },
)
const splitWhere = computed(() => {
  const rid = acceptedLead.value?.request_id ?? splitId.value
  return rid ? (gix.where.value.get(rid) ?? null) : null
})
const splitUrl = computed(() => {
  const w = splitWhere.value
  return w ? (w.kind === 'card' ? w.url : (w.url ?? gix.pending.value?.url ?? null)) : null
})
async function splitAccepted() {
  const l = acceptedLead.value
  if (!l) return
  splitting.value = true
  const r = await gix.lead(l.body)
  splitting.value = false
  if (!r.ok) flash(`没拆成：${r.error}`)
}
/** 持久草图：有未保存改动时先保存并重新读入，展开指令带上刚保存的草图（同原「保存并交给 AI」） */
async function splitSketch() {
  const t = e.target
  if (!desk.project || t?.kind !== 'persistent') return
  splitting.value = true
  try {
    const r = await e.saveAndHandToAi()
    if (!r.ok) return flash(r.reason)
    const l = designLead(desk.project, { target: { kind: 'persistent', id: t.id }, name: designName.value, text: r.prompt, ref: describedAt(desk.index.value) })
    const out = await gix.lead(l.body)
    if (!out.ok) return flash(`没拆成：${out.error}`)
    splitId.value = l.request_id
  } finally {
    splitting.value = false
  }
}

function flash(text: string) {
  note.value = text
  setTimeout(() => note.value === text && (note.value = ''), 3000)
}

function showNotes() {
  if (props.mode === 'sketch') return void (notesOpen.value = !notesOpen.value)
  const idx = desk.index.value
  if (idx) desk.goTo(idx.rootId, null)
}

async function save(): Promise<boolean> {
  if (errors.value) return (flash(`有 ${errors.value} 个格式错误，先改正再保存`), false)
  const r = await e.save()
  const dropped = r.ok ? r.dropped.flatMap(d => d.ids) : []
  flash(
    r.ok
      ? dropped.length
        ? `已保存（丢掉没有关系的引用：${dropped.join('、')}）`
        : '已保存'
      : r.conflict
        ? '文件已变，重新加载并重放后再保存'
        : `保存失败：${r.error}`,
  )
  return r.ok
}

/** F-52、#20a：保存并交给 AI 一步（有未保存改动时先保存并重新读入，指令带上刚保存的草图） */
async function handToAi() {
  handing.value = true
  try {
    const r = await e.saveAndHandToAi()
    if (!r.ok) return flash(r.reason)
    await navigator.clipboard.writeText(r.prompt)
    copied.value = true
    setTimeout(() => (copied.value = false), 2500)
  } catch {
    copied.value = false
    flash('复制到剪贴板失败')
  } finally {
    handing.value = false
  }
}

/** X7a、#20b：脏时三选（保存 / 放弃 / 取消，与切换版本同一个对话框）；退出回到进入草图之前的版本 */
async function exit() {
  const why = e.leaveRefusal()
  if (why) return flash(why)
  if (!(await confirmLeave(e, 'exit', flash))) return
  e.exit(true)
  leaveSketch(router, desk.project!)
}

async function replay() {
  const r = await e.replayOnReload()
  if (r.reason) return flash(r.reason)
  failed.value = r.failed.map(op => JSON.stringify(op))
  flash(r.failed.length ? `${r.failed.length} 个操作重放失败` : '已重放到新文件上')
}

async function discard() {
  const why = e.dropRefusal()
  if (why) return flash(why)
  if (e.dirty.value && !(await ask({ title: '放弃本次未保存的改动？', lines: ['草图回到上次保存（或读取）时的内容'], ok: '放弃改动', danger: true }))) return
  failed.value = []
  const r = await e.discard()
  if (!r.ok) flash(r.reason)
}

/** 输入框里的 ⌘S（画布不接输入框里的按键）：先让正在输入的字段失焦提交，再保存 */
async function onKey(ev: KeyboardEvent) {
  if (!e.active.value || !(ev.metaKey || ev.ctrlKey) || ev.key.toLowerCase() !== 's') return
  const t = ev.target as HTMLElement | null
  if (!t?.closest?.('input, textarea, select, [contenteditable="true"]')) return
  ev.preventDefault()
  t.blur?.()
  await nextTick()
  if (e.dirty.value && !e.stale.value) void save()
}
function onDocDown(ev: MouseEvent) {
  if (notesOpen.value && notesRoot.value && !notesRoot.value.contains(ev.target as Node)) notesOpen.value = false
  if (menuOpen.value && menuRoot.value && !menuRoot.value.contains(ev.target as Node)) menuOpen.value = false
  if (checkOpen.value && checkRoot.value && !checkRoot.value.contains(ev.target as Node)) checkOpen.value = false
  if (acceptWhy.value && menuRoot.value && !menuRoot.value.contains(ev.target as Node)) acceptWhy.value = ''
}
function onEsc(ev: KeyboardEvent) {
  if (!(notesOpen.value || menuOpen.value || checkOpen.value || acceptWhy.value) || ev.key !== 'Escape') return
  ev.stopImmediatePropagation()
  notesOpen.value = menuOpen.value = checkOpen.value = false
  acceptWhy.value = ''
}
onMounted(() => {
  window.addEventListener('keydown', onKey)
  window.addEventListener('keydown', onEsc, true)
  document.addEventListener('mousedown', onDocDown)
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey)
  window.removeEventListener('keydown', onEsc, true)
  document.removeEventListener('mousedown', onDocDown)
})
</script>

<template>
  <div class="actions" aria-label="动作">
    <div v-if="editing && e.stale.value" class="stale" role="alert">
      <span>文件已变：</span>
      <button :disabled="!!e.dropRefusal()" :title="e.dropRefusal() ?? '重新读入文件，把本次的每一步按序重放上去'" @click="replay">重新加载并重放</button>
      <button :disabled="!!e.dropRefusal()" :title="e.dropRefusal() ?? '放弃本次改动，以新文件重新开始'" data-testid="stale-discard" @click="discard">
        放弃本次改动
      </button>
    </div>
    <template v-else>
      <template v-if="editing && isDesign && locked">
        <template v-if="status === 'accepted'">
          <!-- W4 A9：拆成任务（R3）；拆过写去向 -->
          <a v-if="splitWhere && splitUrl" class="split-where" :href="splitUrl" target="_blank" rel="noopener" data-testid="split-where"
            >已拆：{{ whereLabel(splitWhere) }} ↗</a
          >
          <span v-else-if="splitWhere" class="split-where" data-testid="split-where">已拆：{{ whereLabel(splitWhere) }}</span>
          <span v-else-if="gixOff" class="muted gix-off" data-testid="split-tasks" title="开发服务器没设 GIX_URL">{{ GIX_NOT_CONNECTED }}</span>
          <button
            v-else
            class="primary split-tasks"
            aria-label="拆成任务"
            data-testid="split-tasks"
            :disabled="splitting || gix.connected.value === null || !acceptedLead"
            title="把任务单作为原话记成 GIX 线索（R3），在 GIX 立项拆成任务"
            @click="splitAccepted"
          >
            <span class="ico">⇶</span><span class="txt">拆成任务</span>
          </button>
          <!-- W4 A9：「归档」按钮删除；三关不变，由合入事件触发（GIX 执行机跑 arch sketch archive），这里只说状态 -->
          <span
            class="archive-note muted"
            data-testid="archive-note"
            :title="e.approval.archiveBlocked.value ? `还差：${e.approval.archiveBlocked.value}` : '三关全绿：下一次合入后由 GIX 触发归档'"
            >全部合入且核对一致后自动归档</span
          >
          <!-- 联调 64 A-5：「回到起草」降为次要按钮、放到最后并隔开，免得和主色的「拆成任务」挨着点错（仍有二次确认） -->
          <span class="gap-sep" aria-hidden="true"></span>
          <button class="withdraw" aria-label="回到起草" title="回到「起草中」：草图解锁，认可的指纹作废" @click="withdraw">
            <span class="ico">↺</span><span class="txt">回到起草</span>
          </button>
        </template>
      </template>
      <template v-else-if="editing">
        <button
          class="save"
          :class="{ primary: e.dirty.value }"
          aria-label="保存"
          :title="aiLock ?? '保存整个设计（⌘S）'"
          :disabled="!!aiLock || e.saving.value || !e.dirty.value"
          @click="save"
        >
          <span class="ico">⤓</span><span class="txt">保存 <kbd>⌘S</kbd></span>
        </button>
        <button class="icon" aria-label="撤销" :title="aiLock ?? '撤销（⌘Z）'" :disabled="!!aiLock || !e.canUndo.value" @click="e.undo()">
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M6 3 2.5 6.5 6 10M3 6.5h6.5a3.5 3.5 0 0 1 0 7H7" /></svg>
        </button>
        <button class="icon" aria-label="重做" :title="aiLock ?? '重做（⇧⌘Z）'" :disabled="!!aiLock || !e.canRedo.value" @click="e.redo()">
          <svg class="mirror" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M6 3 2.5 6.5 6 10M3 6.5h6.5a3.5 3.5 0 0 1 0 7H7" /></svg>
        </button>
        <template v-if="isDesign">
          <button
            aria-label="放弃改动"
            data-testid="discard-button"
            :title="aiLock ?? '放弃本次未保存的改动，回到上次保存时的草图'"
            :disabled="!!aiLock || !e.dirty.value || e.saving.value"
            @click="discard"
          >
            <span class="ico">⟲</span><span class="txt">放弃</span>
          </button>
          <span ref="checkRoot" class="notes-wrap">
            <button aria-label="校验" title="全设计的格式错误与语义提示（成环、矛盾、待重连）" :aria-expanded="checkOpen" @click="checkOpen = !checkOpen">
              <span class="ico">✓</span><span class="txt">校验{{ checkLines.length ? ` ${checkLines.length}` : '' }}</span>
            </button>
            <div v-if="checkOpen" class="pop" role="dialog" aria-label="校验结果" data-testid="check-pop">
              <p v-if="!checkLines.length">没有格式错误与未解决的提示{{ e.dirty.value ? '；保存后可以认可' : '，可以认可' }}</p>
              <ul v-else>
                <li v-for="(l, i) in checkLines" :key="i">{{ l }}</li>
              </ul>
            </div>
          </span>
          <span ref="menuRoot" class="split">
            <button
              class="accept"
              :class="{ ready: !e.approval.acceptBlocked.value, blocked: !!e.approval.acceptBlocked.value }"
              data-testid="accept-button"
              :aria-disabled="!!e.approval.acceptBlocked.value"
              aria-label="认可"
              :title="e.approval.acceptBlocked.value ?? '认可这张设计：先看全设计的改动清单与影响面，确认后草图锁定、出任务单'"
              @click="openAccept"
            >
              <span class="ico">✔</span><span class="txt">认可</span>
            </button>
            <div v-if="acceptWhy" class="pop why" role="status" data-testid="accept-why">
              <p>{{ acceptWhy }}</p>
              <p class="muted">检查单在右侧「改动」标签顶部，逐条处理完「认可」才可用。</p>
            </div>
            <button class="caret" aria-label="更多认可动作" :aria-expanded="menuOpen" @click="menuOpen = !menuOpen">▾</button>
            <div v-if="menuOpen" class="menu" role="menu">
              <button
                role="menuitem"
                :disabled="!!aiLock || !!handBlocked || handing || e.saving.value"
                :title="aiLock ?? copyTitle"
                @click="((menuOpen = false), handToAi())"
              >
                复制展开指令<span class="muted">可选预览</span>
              </button>
            </div>
            <!-- LY-25（W13）：菜单先关，提示贴在按钮下方弹出，看得见 -->
            <span v-if="copied" class="copied-tip" role="status" data-testid="handoff-copied">已复制展开指令：贴给 AI，它按指令展开一轮</span>
          </span>
        </template>
        <template v-else>
          <a v-if="splitWhere && splitUrl" class="split-where" :href="splitUrl" target="_blank" rel="noopener" data-testid="split-where"
            >已拆：{{ whereLabel(splitWhere) }} ↗</a
          >
          <span v-else-if="gixOff" class="muted gix-off" data-testid="split-tasks" title="开发服务器没设 GIX_URL">{{ GIX_NOT_CONNECTED }}</span>
          <span v-else class="hand-wrap" :title="aiLock ?? handTitle">
            <button
              class="hand"
              data-testid="split-tasks"
              :aria-label="e.dirty.value ? '保存并拆成任务' : '拆成任务'"
              :disabled="!!aiLock || !!handBlocked || splitting || e.saving.value || gix.connected.value === null"
              @click="splitSketch"
            >
              <span class="ico">⇶</span><span class="txt">{{ e.dirty.value ? '保存并拆成任务' : '拆成任务' }}</span>
            </button>
          </span>
        </template>
      </template>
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
          <section v-if="e.handoff.value" class="handoff" data-testid="handoff-summary">
            <p class="cap">交给 AI 时的改动摘要 <span class="muted">与去掉这张草图后的当前版本比，不是偏差</span></p>
            <ChangeGroups :view="e.handoff.value" :name-of="e.nameOf" />
          </section>
        </div>
      </span>
      <button
        v-if="editing"
        class="ghost"
        aria-label="退出"
        data-testid="exit-sketch"
        :title="e.leaveRefusal() ?? '退出草图，回到进入草图之前的版本'"
        :disabled="!!e.leaveRefusal()"
        @click="exit"
      >
        <span class="ico">✕</span><span class="txt">退出</span>
      </button>
    </template>
    <AcceptDialog v-if="accepting" @close="accepting = false" />
    <span v-if="failed.length" class="failed" :title="failed.join('\n')">重放失败 {{ failed.length }} 个操作</span>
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
