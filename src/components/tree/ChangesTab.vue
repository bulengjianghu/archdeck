<script setup lang="ts">
/**
 * 「改动」资料标签（LY-17，第二十四轮 R4，D5；原导航树「改动」页签 CI-4）：草图情境视图区下组常驻、不可关。
 * 认可前：顶部是认可前检查单（LY-18，页面算出，每项可点、跳到那一张 / 那个模块 / 对话），全绿时信息条「认可」高亮；
 * 其下六类计数（0 不显示）、筛选（全部 / 本轮 / 各张草图，分段按钮）、撤回本轮；一项一行（LY-24）：#n · 类别芯片 · 「谁 → 去哪」 · 小字 ID · 第几轮 · 谁，
 * 行首 ▸ 展开看这一项的几步，「撤回」悬停才出现；选中（单击过的）与悬停底色不同，行上不挂重复内容的悬停提示，只有居中图标带「单击：画布居中」。
 * 单击行：画布切到那张草图并居中；单击画布上的徽标：清单滚到那一行；悬停：两边一起高亮，删除项在原位置显示虚框（CI-3）。
 * 撤回一项 = 恢复到基线（有级联时先确认）；撤回本轮 = 最近一轮（撤销）。只读编辑分组的改动项、只发意图（desk.edit.changes）。
 * 任务模式（DL-38，TK-2–TK-4）：设计已认可时标签名变成「任务单」，号不变，每行多一列状态（✓ / 待做 / 不核验，由核验推出、不能勾），撤回变灰，
 * 顶部「复制给 agent」与「导出 Markdown」（与 npm run arch -- tasks 逐字相同，LY-20），对不上号的偏差列在最后；当前版本重新生成后随描述重新加载自动重算。
 * 认可已撤回时顶部标「认可已撤回」。
 * 第二十六轮（DL-99、DL-98，ADR-0088）：清单顶「本回合 N · 全部 M」（本回合 = 上次发给 AI 之后人的改动，含撤回；全部 = 还在的项，侧栏、标签取同一份）；
 * 来源写「你」/「AI」（需求 1-3、原型 10 号「换带 · 你」，第二十六轮审核 G6）。AI 回合中清单只读——撤回换成「只读」，刚随那句交出去的人的改动写「已交给 AI」。换带项（X51）标题「模块名：原带 → 新带」。
 */
import { computed, nextTick, ref, watch } from 'vue'
import { useDesk } from '@/state/inject'
import ChecklistCard from './ChecklistCard.vue'
import AcceptDeviation from './AcceptDeviation.vue'
import { sixCounts } from '../sketch/labels'
import { CHANGE_CHIP, changeRowTitle, changeSteps } from './changeRow'

const desk = useDesk()
const changes = desk.edit.changes
/** 只有设计的草图有改动编号与认可（CI-4）；持久草图在这里只给一句说明 */
const isDesign = computed(() => desk.edit.target?.kind === 'design')
/** LY-18：认可前检查单（认可后不再显示） */
const checks = computed(() => (isDesign.value && !taskMode.value ? desk.edit.checklist.value : null))
const approval = desk.edit.approval
/** X50：提前生效（人来做一组的动作） */
const early = desk.edit.early
const earlyOpen = ref(false)
async function openEarly() {
  await early.refresh()
  earlyOpen.value = true
}
async function confirmEarly() {
  const r = await early.apply()
  if (r.ok) earlyOpen.value = false
}
watch(
  () => approval.taskMode.value,
  on => void (on && early.available && early.refresh()),
  { immediate: true },
)
const taskMode = computed(() => approval.taskMode.value)
const tasks = computed(() => approval.tasks.value)
const rowOf = computed(() => new Map((tasks.value?.rows ?? []).filter(r => r.n !== null && !r.provisional).map(r => [r.n!, r])))
const withdrawn = computed(() => tasks.value?.state === 'withdrawn')
const gates = computed(() => approval.preview.value?.gates ?? null)
const STATE = { done: '✓', todo: '待做', unchecked: '不核验' } as const
/** DL-85：落点三组（改代码 / 改说明 / 人来做），任务单按组排 */
const LANDING = { code: '改代码', describe: '改说明', owner: '人来做' } as const
const LANDING_ORDER = { code: 0, describe: 1, owner: 2 } as const
/** 一行的悬停说明：怎样算做到、代码证据、人来做的部分、需要人看或测试证明的 */
type TaskRow = NonNullable<typeof approval.tasks.value>['rows'][number]
const taskTip = (r: TaskRow | undefined) =>
  r
    ? [
        `${LANDING[r.landing]}：${r.landingReason}`,
        ...r.criteria.map(c => `怎样算做到：${c.text}`),
        ...r.owner.map(o => `人来做：${o.what}（${o.file}）`),
        ...r.manual.map(m => `需要人看或测试证明：${m}`),
      ].join('\n')
    : ''
/** 编号表里没有号的任务单行（如认可后才有的张级分层改动，DL-86）：任务单暂编号（DL-89），列在清单后面 */
const unnumbered = computed(() => (taskMode.value ? (tasks.value?.rows ?? []).filter(r => r.n === null || r.provisional) : []))
const copied = ref(false)
async function copyTasks() {
  try {
    await navigator.clipboard.writeText(approval.markdown())
    copied.value = true
    setTimeout(() => (copied.value = false), 1500)
  } catch {
    note.value = '复制到剪贴板失败'
  }
}
function exportMarkdown() {
  const url = URL.createObjectURL(new Blob([approval.markdown()], { type: 'text/markdown' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `tasks-${tasks.value?.design ?? 'design'}.md`
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
const items = computed(() => changes.items.value)
/** DL-99：清单顶的两个数（与侧栏、标签、对话提示条同一份清单） */
const tally = computed(() => changes.tally.value)
/** DL-99（原型 10 号④）：拖动换带中、还没松手的待定项 */
const draft = computed(() => changes.dragDraft.value)
const tallyText = computed(() =>
  draft.value ? `本回合 ${tally.value.round + 1} 待定 · 全部 ${tally.value.all} + 1` : `本回合 ${tally.value.round} · 全部 ${tally.value.all}`,
)
/** DL-98：AI 回合中只读；刚交出去的人的改动写「已交给 AI」 */
const aiTurn = computed(() => desk.edit.aiBusy.value)
const handed = (i: (typeof items.value)[number]) => aiTurn.value && !!i.handedAt && i.handedAt === changes.lastHandoff.value
const filter = ref<'all' | 'round' | string>('all')
const sheets = computed(() => [...new Set(items.value.map(i => i.mount))].sort())
const latest = computed(() => changes.latest.value)
const shown = computed(() => {
  const list = items.value.filter(i =>
    filter.value === 'all' ? true : filter.value === 'round' ? latest.value !== null && i.round === latest.value && i.by === 'ai' : i.mount === filter.value,
  )
  // DL-85、DL-46：任务模式下按落点分三组，组内待做在前、不核验其次、✓ 留在最后（同态按号）
  if (!taskMode.value) return list
  const land = (n: number) => LANDING_ORDER[rowOf.value.get(n)?.landing ?? 'code']
  return [...list].sort((a, b) => land(a.n) - land(b.n) || approval.taskRank(a.n) - approval.taskRank(b.n) || a.n - b.n)
})
/** W7：为 0 的类别不显示 */
const six = computed(() => sixCounts(changes.counts.value as Parameters<typeof sixCounts>[0]).filter(c => c.n > 0))
/** W4：展开看几步；选中（单击过的）一行 */
const expanded = ref(new Set<number>())
const toggle = (n: number) => {
  const next = new Set(expanded.value)
  if (!next.delete(n)) next.add(n)
  expanded.value = next
}
const selected = ref<number | null>(null)
function focusRow(n: number) {
  selected.value = n
  changes.focusItem(n)
}
const titleOf = (i: (typeof items.value)[number]) => changeRowTitle(i, id => desk.edit.nameOf(id) ?? id)
const sheetName = (m: string) => (m === 'root' ? '根' : (desk.edit.nameOf(m) ?? m))
const note = ref('')
function say(r: { ok: boolean; reason?: string }) {
  note.value = !r.ok && r.reason && !changes.pending.value ? r.reason : ''
}
const withdraw = (n: number) => say(changes.withdrawItem(n))
const withdrawRound = () => latest.value !== null && say(changes.withdrawRound(latest.value))

// 单击画布徽标：滚到那一行并闪一下
const list = ref<HTMLElement | null>(null)
const flash = ref<number | null>(null)
watch(
  () => changes.reveal.value,
  r => {
    if (!r) return
    filter.value = 'all'
    flash.value = r.n
    void nextTick(() => list.value?.querySelector(`[data-n="${r.n}"]`)?.scrollIntoView({ block: 'nearest' }))
    setTimeout(() => flash.value === r.n && (flash.value = null), 1200)
  },
  { immediate: true },
)
/** C3（线 H，ADR-0089）：悬停一项 = 统一悬停它的模块（没有模块时第一条关系）——画布、视图区读同一个通道；号的高亮仍在清单里 */
function hoverItem(it: { n: number; modules: string[]; relations: string[] } | null) {
  changes.setHover(it?.n ?? null)
  const m = it?.modules[0]
  const r = it?.relations[0]
  desk.setHover(m ? { kind: 'module', id: m } : r ? { kind: 'relation', id: r } : null)
}
</script>

<template>
  <div class="changes-tab" :class="{ tasks: taskMode }" data-testid="changes-tab">
    <p v-if="!isDesign" class="muted pad">改动编号与认可只在设计的草图里：持久草图的变更清单在信息条「说明」里。</p>
    <!-- LY-18、LY-22：认可前检查单（EX-21 的逐条生成与为全部生成在检查单组件里） -->
    <ChecklistCard v-if="checks" />
    <header v-if="isDesign" class="head">
      <div v-if="taskMode && tasks" class="task-head" data-testid="task-head">
        <span class="task-note">任务单 · {{ tasks.note }}</span>
        <span class="task-counts" data-testid="task-counts"
          >✓ {{ tasks.counts.done }} · 待做 {{ tasks.counts.todo
          }}<template v-if="tasks.counts.unchecked"> · 不核验 {{ tasks.counts.unchecked }}</template></span
        >
        <span class="task-landings" data-testid="task-landings"
          >改代码 {{ tasks.landings.code }} · 改说明 {{ tasks.landings.describe }} · 人来做 {{ tasks.landings.owner }}</span
        >
        <div class="task-out">
          <button data-testid="copy-tasks" title="把任务单（Markdown）复制给写代码的 agent；与 npm run arch -- tasks 同一份" @click="copyTasks">
            {{ copied ? '已复制' : '复制给 agent' }}
          </button>
          <button data-testid="export-tasks" title="导出任务单 Markdown；与 npm run arch -- tasks 逐字相同" @click="exportMarkdown">导出 Markdown</button>
        </div>
      </div>
      <!-- X50：「人来做」一组的提前生效——先看将写的每一处，人确认才写；生效中可撤回 -->
      <div v-if="taskMode && tasks && early.available && (tasks.landings.owner || early.state.value?.active)" class="early" data-testid="task-early">
        <template v-if="early.state.value?.active">
          <span class="early-on" data-testid="early-active" :title="early.state.value.active.what.join('\n')"
            >意图已先行（{{ early.state.value.active.at.slice(0, 10) }}，{{ early.state.value.active.what.length }} 处）：代码还没跟上的显示为「待实现」</span
          >
          <button data-testid="early-revert" :disabled="early.busy.value" @click="early.revert()">撤回提前生效</button>
        </template>
        <template v-if="earlyOpen && early.state.value">
          <p class="muted">提前生效会把下面这些写进人拥有的意图文件并登记（归档时不再重复写）：</p>
          <ul class="early-plan">
            <li v-for="(x, k) in early.state.value.plan" :key="k">{{ x.file }}：{{ x.what }}</li>
          </ul>
          <p v-if="!early.state.value.plan.length" class="muted">意图文件已与草图一致，没有要写的。</p>
          <button data-testid="early-confirm" class="ok" :disabled="early.busy.value || !early.state.value.plan.length" @click="confirmEarly">
            确认提前生效
          </button>
          <button @click="earlyOpen = false">取消</button>
        </template>
        <button
          v-else-if="!early.state.value?.active"
          data-testid="early-open"
          :disabled="early.busy.value"
          title="实施中需要新的分层、角色先生效（如测试依赖它）时由人点"
          @click="openEarly"
        >
          提前生效…
        </button>
        <span v-if="early.error.value" class="bad">{{ early.error.value }}</span>
      </div>
      <!-- DL-50：三关（归档条件），随描述与文件变化重算 -->
      <p v-if="taskMode && gates" class="gates" data-testid="task-gates">
        <span v-for="g in gates.gates" :key="g.key" :class="g.skipped ? 'skip' : g.ok ? 'ok' : 'bad'" :data-gate="g.key" :title="g.detail"
          >{{ g.skipped ? '–' : g.ok ? '✓' : '✗' }} {{ g.label }}</span
        >
        <span v-if="gates.first" class="why" data-testid="task-gate-why" :title="gates.first.detail">{{ gates.first.detail }}</span>
        <span v-else class="why ok">三关全绿，可以归档</span>
      </p>
      <p v-else-if="withdrawn" class="withdrawn" data-testid="task-withdrawn">{{ tasks?.note }}</p>
      <div class="six" data-testid="changes-six">
        <span v-for="c in six" :key="c.key" class="six-n" :class="c.key" :title="c.label">{{ c.mark }} {{ c.n }}</span>
      </div>
      <p class="tally" data-testid="changes-tally">{{ tallyText }}</p>
      <div class="filters" role="group" aria-label="筛选改动">
        <button :class="{ on: filter === 'all' }" @click="filter = 'all'">全部 {{ items.length }}</button>
        <button :class="{ on: filter === 'round' }" :disabled="latest === null" data-testid="filter-round" @click="filter = 'round'">本轮</button>
        <!-- W7：按草图筛选用分段按钮，不用下拉 -->
        <template v-if="sheets.length > 1">
          <button
            v-for="m in sheets"
            :key="m"
            :class="{ on: filter === m }"
            data-testid="filter-sheet"
            :data-sheet="m"
            :aria-pressed="filter === m"
            @click="filter = filter === m ? 'all' : m"
          >
            {{ sheetName(m) }}
          </button>
        </template>
        <span class="sp" />
        <button
          class="danger-link"
          :disabled="latest === null || desk.edit.locked.value"
          data-testid="tab-withdraw-round"
          title="撤回最近一轮（一步撤销，可重做）"
          @click="withdrawRound"
        >
          撤回本轮
        </button>
      </div>
    </header>
    <p v-if="note" class="muted pad">{{ note }}</p>
    <p v-if="!shown.length" class="muted pad">{{ items.length ? '没有符合筛选条件的改动。' : '还没有改动：说一句想法，或直接在画布上改。' }}</p>
    <ul ref="list" class="items">
      <li v-if="draft" class="item draft" data-testid="change-draft">
        <div class="line">
          <span class="caret" aria-hidden="true" />
          <span class="row">
            <span class="n">待定</span>
            <span class="kind restratified">{{ CHANGE_CHIP.restratified }}</span>
            <span class="title">{{ draft.name }}：{{ draft.from }} → {{ draft.to }}</span>
            <span class="meta">你 · 松手后加入</span>
          </span>
        </div>
      </li>
      <li
        v-for="i in shown"
        :key="i.n"
        class="item"
        :class="[i.kind, { flash: flash === i.n, hot: changes.hover.value === i.n, sel: selected === i.n, open: expanded.has(i.n) }]"
        :data-n="i.n"
        data-testid="change-row"
        @mouseenter="hoverItem(i)"
        @mouseleave="hoverItem(null)"
      >
        <div class="line">
          <button class="caret" :aria-expanded="expanded.has(i.n)" :aria-label="`展开 #${i.n} 的几步`" data-testid="change-expand" @click="toggle(i.n)">
            {{ expanded.has(i.n) ? '▾' : '▸' }}
          </button>
          <button class="row" @click="focusRow(i.n)">
            <span class="n">#{{ i.n }}</span>
            <span class="kind" :class="i.kind" data-testid="change-chip">{{ CHANGE_CHIP[i.kind] }}</span>
            <span class="title" data-testid="change-title">{{ titleOf(i).title }}</span>
            <span class="aim" title="单击：画布居中" aria-hidden="true">⌖</span>
            <span class="meta"
              ><span class="id">{{ titleOf(i).sub }}</span> · {{ i.round ? `第 ${i.round} 轮` : '起始' }} · {{ i.by === 'ai' ? 'AI' : '你'
              }}<template v-if="sheets.length > 1"> · {{ sheetName(i.mount) }}</template
              ><span v-if="handed(i)" class="handed" data-testid="change-handed"> · 已交给 AI</span
              ><span v-else-if="i.pending" class="pending" data-testid="change-pending"> · 还没交给 AI</span></span
            >
          </button>
          <span v-if="taskMode && rowOf.get(i.n)" class="landing" :class="rowOf.get(i.n)!.landing" data-testid="task-landing">{{
            LANDING[rowOf.get(i.n)!.landing]
          }}</span>
          <span v-if="taskMode" class="state" :class="rowOf.get(i.n)?.state" data-testid="task-state" :title="taskTip(rowOf.get(i.n))">{{
            STATE[rowOf.get(i.n)?.state ?? 'todo']
          }}</span>
          <span v-if="aiTurn" class="readonly" data-testid="change-readonly" title="AI 回合中清单只读：这一轮说完后再撤回">只读</span>
          <button
            v-else
            class="withdraw"
            :disabled="desk.edit.locked.value"
            data-testid="withdraw-item"
            :title="`撤回 #${i.n}：恢复成基线的样子（一步，可反悔）`"
            @click="withdraw(i.n)"
          >
            撤回
          </button>
        </div>
        <!-- LY-23：待做项的偏差就地「认可偏差（写理由）」 -->
        <AcceptDeviation
          v-if="taskMode && !withdrawn && rowOf.get(i.n)?.state === 'todo'"
          :deviations="rowOf.get(i.n)?.remaining ?? []"
          :landing="rowOf.get(i.n)?.landing"
        />
        <ol v-if="expanded.has(i.n)" class="steps" data-testid="change-steps">
          <li v-for="(st, k) in changeSteps(i)" :key="k">{{ st }}</li>
        </ol>
      </li>
    </ul>
    <section v-if="unnumbered.length" class="unmatched" data-testid="task-unnumbered">
      <p class="cap">暂编的项 {{ unnumbered.length }}<span class="muted">（编号表里没有：认可后才算出的张级改动）</span></p>
      <p v-for="r in unnumbered" :key="r.key" class="pad un-row" :title="taskTip(r)">
        <span class="n">{{ r.n === null ? '—' : `#${r.n}` }}</span>
        <span class="landing" :class="r.landing">{{ LANDING[r.landing] }}</span>
        <span class="state" :class="r.state">{{ STATE[r.state] }}</span>
        {{ r.summary }}
      </p>
    </section>
    <section v-if="taskMode && tasks?.unmatched.length" class="unmatched" data-testid="task-unmatched">
      <p class="cap">对不上号 {{ tasks.unmatched.length }}</p>
      <p v-for="d in tasks.unmatched" :key="d.key" class="muted pad" :title="d.reason">{{ d.message }}</p>
      <AcceptDeviation v-if="!withdrawn" :deviations="tasks.unmatched" />
    </section>
  </div>
</template>

<style scoped>
.early {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 8px;
  align-items: center;
  margin: 4px 0;
}

.early-on {
  color: var(--accent);
}

.early-plan {
  margin: 2px 0;
  padding-left: 16px;
}

.landing {
  flex: none;
  padding: 0 5px;
  border-radius: 8px;
  font-size: 11px;
  color: var(--text-2);
  background: var(--surface-2, rgb(0 0 0 / 5%));
}

.landing.owner {
  color: var(--accent);
}

.task-landings {
  color: var(--text-2);
}

.un-row {
  display: flex;
  gap: 6px;
  align-items: center;
}

.gates {
  display: flex;
  flex-wrap: wrap;
  gap: 2px 10px;
  margin: 2px 12px 4px;
  font-size: 11.5px;
}

.gates .ok {
  color: var(--ok, #2e8b57);
}

.gates .bad {
  color: var(--danger);
}

.gates .skip {
  color: var(--text-2);
}

/* 没过的那一关的说明最多三行，全文在悬停里 */
.gates .why {
  display: -webkit-box;
  flex-basis: 100%;
  overflow: hidden;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  color: var(--text-2);
}

.pad {
  padding: 4px 12px;
  margin: 0;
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
  font-size: 12px;
}
.head {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 4px 10px 8px;
  border-bottom: 1px solid var(--border);
}
.six {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  font-size: 12px;
}
.filters {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  align-items: center;
}
.filters button {
  padding: 1px 8px;
  font-size: 12px;
}
.filters button.on {
  background: var(--accent-soft);
  color: var(--accent);
  border-color: var(--accent);
}
.sp {
  flex: 1;
}
.danger-link {
  color: var(--danger);
}
/* DL-34：锁定时撤回变灰 */
.danger-link:disabled,
.withdraw:disabled {
  color: var(--text-3);
  opacity: 0.55;
  cursor: not-allowed;
}
.items {
  list-style: none;
  margin: 0;
  padding: 0;
}
.item {
  padding: 2px 8px 2px 2px;
  border-bottom: 1px solid var(--border-soft, var(--border));
}
.line {
  display: flex;
  align-items: flex-start;
  gap: 2px;
}
/* LY-24：悬停浅底，选中（单击过的）深一档，闪一下同选中 */
.item.hot {
  background: var(--surface-2);
}
.item.sel,
.item.flash {
  background: var(--accent-soft);
}
.caret {
  flex: none;
  width: 18px;
  margin-top: 4px;
  padding: 0;
  border: none;
  background: none;
  color: var(--text-3);
  font-size: 11px;
  cursor: pointer;
}
.row {
  flex: 1;
  min-width: 0;
  display: grid;
  grid-template-columns: auto auto minmax(0, 1fr) auto;
  gap: 2px 6px;
  text-align: left;
  border: none;
  background: none;
  padding: 4px;
  font-size: 12.5px;
}
.row .title {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.row .aim {
  color: var(--text-3);
  opacity: 0;
}
.item:hover .aim {
  opacity: 1;
}
.row .id {
  font-family: var(--mono);
  font-size: 11px;
}
.steps {
  margin: 0 0 4px 40px;
  padding-left: 16px;
  font-size: 12px;
  color: var(--text-2);
}
.row .n {
  font-weight: 600;
  color: var(--accent);
}
.row .kind {
  align-self: start;
  white-space: nowrap;
  padding: 0 5px;
  border-radius: 8px;
  font-size: 11px;
  background: var(--surface-2);
}
.row .kind.restratified {
  color: #fff;
  background: #6a4fc4;
}
.item.draft {
  background: #f3edfb;
  border: 1px dashed #b9a6e6;
  border-radius: 6px;
}
.tally {
  margin: 0 0 2px;
  font-size: 11.5px;
  color: var(--text-2);
}
.meta .handed {
  color: #3d2a73;
}
.meta .pending {
  color: #5b3fa8;
}
.readonly {
  flex: none;
  margin-top: 6px;
  font-family: var(--mono);
  font-size: 11px;
  color: var(--text-3);
}
.row .meta {
  grid-column: 1 / -1;
  color: var(--text-3);
  font-size: 11.5px;
}
.task-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 8px;
  font-size: 12px;
}
.task-note {
  color: var(--diff-added);
}
.task-counts {
  color: var(--text-2);
}
.task-out {
  display: flex;
  gap: 4px;
  margin-left: auto;
}
.task-out button {
  padding: 1px 8px;
  font-size: 12px;
}
.withdrawn {
  margin: 0;
  font-size: 12px;
  color: var(--danger);
}
.state {
  flex: none;
  margin-top: 6px;
  padding: 0 6px;
  border-radius: 8px;
  font-size: 11.5px;
  white-space: nowrap;
}
.state.done {
  color: var(--diff-added);
  background: var(--diff-added-soft);
}
.state.todo {
  color: var(--diff-changed);
  background: var(--diff-changed-soft);
}
.state.unchecked {
  color: var(--text-3);
}
.unmatched {
  padding: 6px 4px;
}
.cap {
  margin: 0 8px;
  font-size: 12px;
  color: var(--text-2);
}
.withdraw {
  flex: none;
  margin-top: 4px;
  padding: 1px 6px;
  font-size: 11.5px;
  opacity: 0;
}
/* W8：「撤回」悬停（或键盘聚焦在行内）才出现 */
.item:hover .withdraw,
.item:focus-within .withdraw {
  opacity: 1;
}
</style>
