<script setup lang="ts">
/**
 * 认可前检查单（LY-18、LY-22，第二十五轮 R4）：「改动」标签顶部，只读编辑分组的检查单、只发意图。
 * 每条：前面一个勾（只有「需要你做的事」能勾 = 已做，落盘为设计记录的结项，DL-90）、一行结论（▸ 展开全文）、右边跳转 ↗；
 * 按类给就地动作——基线之后已变：按当前版本更新草图 / 保留草图写法 / 跳到画布（DL-92）；记录与草图不一致：让 AI 按这条补草图 / 这条作废（DL-93）；
 * 需要你做的事：已做 / 不用做了，带「第 N 轮」（DL-91）。「认可」被拦时点它，这里滚到可见处并闪一下（LY-21）。
 */
import { computed, nextTick, ref, watch } from 'vue'
import { useDesk } from '@/state/inject'
import ExplainerBatch from './ExplainerBatch.vue'
import ExplainerJob from './ExplainerJob.vue'
import { CHECK_KIND_LABELS, CHECK_KINDS, CHECK_REMINDERS, type CheckItem, type CheckKind } from '@/state/desk/edit/checklist'

const desk = useDesk()
const e = desk.edit
const checks = computed(() => e.checklist.value)
// DL-97（第二十五轮合并：D 线 R5「检查单也显示影响面」）：与认可总览同一份数据，按当前描述估
const ov = computed(() => e.approval.overview.value)
const GROUP_LABEL = { structure: '结构', text: '文字', intent: '张级意图' } as const
const FOLD = 5
const unfolded = ref(new Set<CheckKind>())
const open = ref(new Set<string>())
const busy = ref(false)
const note = ref('')
const groups = computed(() => CHECK_KINDS.map(kind => ({ kind, items: checks.value?.items.filter(x => x.kind === kind) ?? [] })).filter(g => g.items.length))
const keyOf = (it: CheckItem, k: number) => `${it.kind}:${it.handoff ?? it.drift?.key ?? it.record?.id ?? it.module ?? it.relation ?? it.mount ?? ''}:${k}`
const hasTarget = (it: CheckItem) => !!(it.mount || it.module || it.relation || it.kind === 'handoff' || it.kind === 'record')
const toggleOpen = (key: string) => {
  const next = new Set(open.value)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  open.value = next
}

/** 跳：切到那一张、选中模块 / 关系；「需要你做的事」与记录只给了话的 → 激活对话标签 */
function jump(it: CheckItem) {
  if (it.mount && it.mount !== e.mount.value) {
    const r = e.openMount(it.mount)
    if (!r.ok) return void (note.value = r.reason ?? '')
  }
  if (it.module) desk.select({ kind: 'module', id: it.module })
  else if (it.relation) desk.select({ kind: 'relation', id: it.relation })
  else if (it.kind === 'handoff' || it.kind === 'record') desk.workspace.dispatch({ type: 'activate', id: 'dlg' })
}

/** 记录操作的形状取自记录分组（呈现层不直接依赖模型层） */
type PageNoteOp = Parameters<typeof desk.record.act>[0]
async function record(op: PageNoteOp, done: string) {
  if (busy.value) return
  busy.value = true
  const r = await desk.record.act(op)
  busy.value = false
  note.value = r.ok ? done : `没记上：${r.error}`
}

/** DL-90：已做 / 不用做了（落盘结项；下次打开还记得） */
const closeHandoff = (it: CheckItem, outcome: 'done' | 'dropped') =>
  it.handoff &&
  record(
    { op: 'closeHandoff', key: it.handoff, text: it.text, ...(it.round ? { round: it.round } : {}), outcome },
    outcome === 'done' ? '记为已做' : '记为不用做了',
  )

/** DL-92：按当前版本更新草图（一步，进撤销） */
function refresh(it: CheckItem) {
  if (!it.drift) return
  const r = e.refreshDrift(it.drift.key)
  note.value = r.ok ? '已按当前版本更新草图（可撤销），记得保存' : (r.reason ?? '')
}
/** DL-92：保留草图写法——记一条带 keeps 的决定 */
const keep = (it: CheckItem) => it.drift && record({ op: 'keepSketch', ids: [it.drift.id] }, '已记一条决定：保留草图写法')

/** DL-93：让 AI 按这条补草图（发一轮「改」）/ 这条作废 */
function fill(it: CheckItem) {
  const r = it.record
  if (!r) return
  desk.dialogue.send({
    text: `设计记录里的${r.kind === 'lineage' ? '血缘' : '决定'} ${r.id} 和草图对不上：草图里没有 ${r.missing.join('、')}。请按这条记录把草图补上（画出这些模块与它们的关系）。`,
    mode: 'edit',
    images: [],
  })
  desk.workspace.dispatch({ type: 'activate', id: 'dlg' })
}
const voidIt = (it: CheckItem) => it.record && record({ op: 'voidNote', id: it.record.id, reason: '认可前检查：与草图不一致，作废' }, `已作废 ${it.record.id}`)

// LY-21：「认可」被拦时点它——滚到检查单并闪一下
const root = ref<HTMLElement | null>(null)
const flash = ref(false)
watch(
  () => e.checklistReveal.value,
  n => {
    if (!n) return
    void nextTick(() => root.value?.scrollIntoView({ block: 'start' }))
    flash.value = true
    setTimeout(() => (flash.value = false), 1200)
  },
)
</script>

<template>
  <section v-if="checks" ref="root" class="checks" :class="{ green: checks.green, flash }" data-testid="checklist">
    <p class="checks-head" data-testid="checklist-head">
      <template v-if="checks.green"
        >✓ 认可前检查全绿<template v-if="checks.counts.explainer"> · {{ checks.counts.explainer }} 条提醒</template></template
      >
      <template v-else>认可前还差 {{ checks.blocking }} 项</template>
    </p>
    <p v-if="ov.impact" class="impact" data-testid="checklist-impact" title="影响面，按当前描述估（DL-97）：与认可总览同一份">
      影响面：直接改动 {{ ov.impact.directCount }} 个模块<template v-if="ov.direct.length"
        >（<span v-for="(g, k) in ov.direct" :key="g.group" :data-group="g.group">{{ k ? ' · ' : '' }}{{ GROUP_LABEL[g.group] }} {{ g.modules.length }}</span
        >）</template
      >
      · 直接受影响 {{ ov.impact.dependents.length }} 个<template v-if="ov.impact.closure"> · 更远的牵连 {{ ov.impact.closure }} 个</template>
    </p>
    <div v-for="g in groups" :key="g.kind" class="check-group" :data-check="g.kind">
      <p class="check-cap" :class="{ remind: CHECK_REMINDERS.has(g.kind) }">
        {{ CHECK_KIND_LABELS[g.kind] }} {{ g.items.length }}<span v-if="CHECK_REMINDERS.has(g.kind)" class="muted">（提醒，不拦认可）</span>
        <!-- EX-21：没有图解的新模块——组头「为全部生成」，每条「生成」（排队逻辑在 desk.explainerQueue） -->
        <ExplainerBatch v-if="g.kind === 'explainer'" :items="g.items" />
      </p>
      <ul>
        <li
          v-for="(it, k) in unfolded.has(g.kind) ? g.items : g.items.slice(0, FOLD)"
          :key="keyOf(it, k)"
          class="check-row"
          :class="{ open: open.has(keyOf(it, k)) }"
          data-testid="check-item"
        >
          <span class="line">
            <input
              v-if="it.kind === 'handoff'"
              type="checkbox"
              class="tick"
              :disabled="busy || e.locked.value"
              title="已做：记进设计记录，下次打开还记得"
              data-testid="check-done"
              @change="closeHandoff(it, 'done')"
            />
            <span v-else class="dot" aria-hidden="true" />
            <button class="text" :aria-expanded="open.has(keyOf(it, k))" title="展开 / 收起全文" @click="toggleOpen(keyOf(it, k))">
              <span class="caret" aria-hidden="true">▸</span>{{ it.text }}
            </button>
            <span v-if="it.round" class="round">第 {{ it.round }} 轮</span>
            <button v-if="hasTarget(it)" class="go" title="跳到那一处" aria-label="跳到那一处" data-testid="check-jump" @click="jump(it)">↗</button>
          </span>
          <span v-if="it.kind === 'drift' || it.kind === 'record' || it.kind === 'handoff' || (it.kind === 'explainer' && it.module)" class="acts">
            <ExplainerJob v-if="it.kind === 'explainer' && it.module" :module="it.module" :text="it.text" />
            <template v-else-if="it.kind === 'drift'">
              <button
                v-if="it.drift?.refresh"
                :disabled="e.locked.value"
                data-testid="drift-refresh"
                title="把草图的这一处改成当前版本的样子（一步，可撤销）"
                @click="refresh(it)"
              >
                按当前版本更新草图
              </button>
              <button :disabled="busy" data-testid="drift-keep" title="记一条决定：这一处保留草图的写法，任务单照草图做" @click="keep(it)">保留草图写法</button>
              <button data-testid="drift-jump" @click="jump(it)">跳到画布</button>
            </template>
            <template v-else-if="it.kind === 'record'">
              <button :disabled="e.locked.value || e.aiBusy.value" data-testid="record-fill" title="发一轮「改」：让 AI 按这条记录把草图补上" @click="fill(it)">
                让 AI 按这条补草图
              </button>
              <button :disabled="busy" data-testid="record-void" title="这条记录作废（留痕，不再拦认可）" @click="voidIt(it)">这条作废</button>
            </template>
            <template v-else>
              <button :disabled="busy" data-testid="handoff-dropped" title="不用做了：记进设计记录，不再拦认可" @click="closeHandoff(it, 'dropped')">
                不用做了
              </button>
            </template>
          </span>
        </li>
      </ul>
      <button v-if="g.items.length > FOLD && !unfolded.has(g.kind)" class="link" @click="unfolded = new Set([...unfolded, g.kind])">
        还有 {{ g.items.length - FOLD }} 条
      </button>
    </div>
    <p v-if="checks.handoffHidden" class="muted small" data-testid="handoff-hidden" :title="checks.handoffHiddenWhy">
      另有 {{ checks.handoffHidden }} 条旧交接不列（已写进记录 / 流程动作 / 已结项 / 认可之后的实现工作）
    </p>
    <p v-if="note" class="muted small">{{ note }}</p>
  </section>
</template>

<style scoped>
.impact {
  margin: 0 0 6px;
  color: var(--text-2);
  font-size: 11.5px;
}

.checks {
  padding: 6px 10px 8px;
  border-bottom: 1px solid var(--border);
  font-size: 12px;
  transition: background 0.3s;
}

.checks.flash {
  background: var(--accent-soft, var(--surface-2));
}

.checks-head {
  margin: 0 0 4px;
  font-weight: 600;
  color: var(--diff-changed);
}

.checks.green .checks-head {
  color: var(--diff-added);
}

.check-group ul {
  list-style: none;
  margin: 0 0 4px;
  padding: 0;
}

.check-cap {
  margin: 4px 0 2px;
  color: var(--text-2);
}

.check-cap.remind {
  color: var(--text-3);
}

.check-row {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 2px 4px;
  border-radius: 4px;
}

.check-row:hover {
  background: var(--surface-2);
}

.line {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  min-width: 0;
}

.tick {
  margin: 3px 0 0;
}

.dot {
  flex: none;
  width: 6px;
  height: 6px;
  margin: 6px 4px 0 3px;
  border-radius: 50%;
  background: var(--diff-changed);
}

.check-group[data-check='explainer'] .dot {
  background: var(--text-3);
}

.text {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  padding: 0;
  border: none;
  background: none;
  text-align: left;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  color: var(--text);
}

.open .text {
  white-space: normal;
}

.caret {
  display: inline-block;
  margin-right: 4px;
  color: var(--text-3);
  transition: transform 0.15s;
}

.open .caret {
  transform: rotate(90deg);
}

.round {
  flex: none;
  color: var(--text-3);
  font-size: 11px;
}

.go {
  flex: none;
  padding: 0 4px;
  border: none;
  background: none;
  color: var(--accent);
  font-size: 12px;
}

.acts {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  padding-left: 18px;
}

.acts button {
  padding: 1px 7px;
  font-size: 11.5px;
}

.link {
  border: none;
  background: none;
  padding: 0 6px;
  font-size: 12px;
  color: var(--accent);
}

.muted {
  color: var(--text-3);
}

.small {
  margin: 4px 0 0;
  font-size: 11.5px;
}
</style>
