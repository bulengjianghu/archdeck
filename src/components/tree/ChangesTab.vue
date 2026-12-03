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
 * 第二十八轮（IA-34、IA-35、IA-37，ADR-0095、ADR-0098）：只读加认可——顶部分段按钮「我改了什么 相对基线 ｜ 实现还差什么 相对当前版本」（与按草图筛选是两个独立控件）；
 * 认可前底部「设计认可」（检查单有阻塞时不可点并写「还有 N 项要先处理」）；认可后顶部决定记录卡（谁 · 何时 · 理由）。
 * 撤掉（归智能体）：撤回一项 / 撤回本轮、提前生效 / 撤回、本回合计数与拖动待定项、「已交给 AI」。归档三关只显示（判定在智能体执行 design archive 时）。
 * 第二十六轮（DL-99、DL-98，ADR-0088）：清单顶「本回合 N · 全部 M」（本回合 = 上次发给 AI 之后人的改动，含撤回；全部 = 还在的项，侧栏、标签取同一份）；
 * 来源写「你」/「AI」（需求 1-3、原型 10 号「换带 · 你」，第二十六轮审核 G6）。AI 回合中清单只读——撤回换成「只读」，刚随那句交出去的人的改动写「已交给 AI」。换带项（X51）标题「模块名：原带 → 新带」。
 */
import { computed, nextTick, ref, watch } from 'vue'
import { useDesk } from '@/state/inject'
import ChecklistCard from './ChecklistCard.vue'
import AcceptDeviation from './AcceptDeviation.vue'
import EvidenceLink from '../panel/EvidenceLink.vue'
import AcceptDialog from '../infobar/AcceptDialog.vue'
import { sixCounts } from '../sketch/labels'
import { CHANGE_CHIP, changeRowTitle, changeSteps } from './changeRow'
import { sayRefs } from '../say/sayRefs'
import { sayChecklistLine } from '@/state/desk/say'

const desk = useDesk()
const changes = desk.edit.changes
/** 只有设计的草图有改动编号与认可（CI-4）；持久草图在这里只给一句说明 */
const isDesign = computed(() => desk.edit.target?.kind === 'design')
/** LY-18：认可前检查单（认可后不再显示） */
const checks = computed(() => (isDesign.value && !taskMode.value ? desk.edit.checklist.value : null))
const approval = desk.edit.approval
const early = desk.edit.early
const taskMode = computed(() => approval.taskMode.value)
/** IA-35：两种比较（与 CompareZone 同一个值） */
const compare = computed({ get: () => desk.edit.compareMode.value, set: m => desk.edit.setCompareMode(m) })
/** IA-34：认可门（与检查单同一份阻塞原因） */
const draftStatus = computed(() => isDesign.value && approval.status.value === 'draft')
const blocking = computed(() => checks.value?.blocking ?? 0)
const acceptBlocked = computed(() => approval.acceptBlocked.value)
const accepting = ref(false)
/** 验收 #20：检查单过了，说一说还差时不写「可以认可」——与右侧、检查单里那一行同一份 */
const sayLine = computed(() => {
  const d = desk.versions.design.value
  return d ? sayChecklistLine(desk.say.state.value, d.id) : null
})
/** G2（ADR-0100）：认可必须先说——「设计认可」打开视图区的认可前说一说；说完从那里认可 */
function startSay() {
  const d = desk.versions.design.value
  if (d) desk.say.startApprove(d.id, d.name)
}
/** H19：认可的决定记录（design.yaml 的 approval；有项目级决定记录时以它为准） */
const acceptedBy = computed(() => desk.decisions.accepted.value)
/** ⑩b：待定改动的人话（改动 ② 与一句话） */
const sayRefsOf = sayRefs(desk)
const tasks = computed(() => approval.tasks.value)
const rowOf = computed(() => new Map((tasks.value?.rows ?? []).filter(r => r.n !== null && !r.provisional).map(r => [r.n!, r])))
const withdrawn = computed(() => tasks.value?.state === 'withdrawn')
/** 复核 R-09（SY-8）：认可时标待定的改动——不在 rows 里，显示「待定」、不进阶段组、不计待做 */
const pendingOf = computed(() => new Map((tasks.value?.pending ?? []).filter(r => r.n !== null).map(r => [r.n!, r])))
const isPending = (n: number) => taskMode.value && pendingOf.value.has(n)
const gates = computed(() => approval.preview.value?.gates ?? null)
const STATE = { done: '✓', todo: '待做', unchecked: '不核验' } as const
/** DL-85：落点三组（改代码 / 改说明 / 人来做），任务单按组排 */
const LANDING = { code: '改代码', describe: '改说明', owner: '人来做' } as const
const LANDING_ORDER = { code: 0, describe: 1, owner: 2 } as const
/** 一行的悬停说明：怎样算做到、代码证据、人来做的部分、需要人看或测试证明的 */
type TaskRow = NonNullable<typeof approval.tasks.value>['rows'][number]
/** E7（第二十九轮，87 §5 第 4 项）：任务单行接「依据 ›」——模块 m:、关系 r:，上下文按打开的设计补（desk.basis.anchorOf）；接口等没有锚点种类的不接 */
const evidenceKey = (r: TaskRow | undefined) => (r?.entity === 'module' ? `m:${r.id}` : r?.entity === 'relation' ? `r:${r.id}` : null)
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
  const pend = (n: number) => (isPending(n) ? 1 : 0)
  return [...list].sort((a, b) => pend(a.n) - pend(b.n) || land(a.n) - land(b.n) || approval.taskRank(a.n) - approval.taskRank(b.n) || a.n - b.n)
})
/** TS-20（议）：任务模式按阶段分组（阶段汇总取 stagedTaskList 的 stages，不随筛选变）；起草时一组、没有组头 */
const shownGroups = computed(() => {
  const st = approval.staged.value
  const active = shown.value.filter(i => !isPending(i.n))
  const pending = shown.value.filter(i => isPending(i.n))
  // 复核 R-09（SY-8）：待定另成一组，排在最后，不进任何阶段
  const pendingGroup = pending.length ? [{ stage: null as number | null, title: '', done: 0, todo: 0, unchecked: 0, pending: true, items: pending }] : []
  if (!taskMode.value || !st)
    return [{ stage: null as number | null, title: '', done: 0, todo: 0, unchecked: 0, pending: false, items: active }, ...pendingGroup]
  const stageOf = new Map(st.rows.filter(r => r.n !== null).map(r => [r.n!, r.stage]))
  return [
    ...st.stages.map(g => ({ ...g, pending: false, items: active.filter(i => (stageOf.get(i.n) ?? 1) === g.stage) })).filter(g => g.items.length),
    ...pendingGroup,
  ]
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
    <!-- H19：认可后的决定记录卡 -->
    <div v-if="isDesign && taskMode && !withdrawn" class="decision-card" data-testid="accept-record">
      <template v-if="acceptedBy">
        <!-- ⑩b（DR-25、SY-7）：带说一说的认可——理由就是最后一轮原话（公开）；理解缺口计数，设计未定的改动标待定、不计数 -->
        <template v-if="acceptedBy.say">
          设计认可：{{ acceptedBy.who }} · {{ acceptedBy.when }}<template v-if="acceptedBy.say.gaps.length"> · 带缺口 {{ acceptedBy.say.gaps.length }}</template
          ><template v-if="acceptedBy.say.pending.length"> · 待定 {{ acceptedBy.say.pending.length }}</template>
          <span class="muted"> · 说了 {{ acceptedBy.say.rounds }} 轮 · 已写入决定记录</span>
          <div class="said" data-testid="accept-record-say">
            <p class="said-h">认可理由：你最后一轮的原话<span class="muted"> · 公开</span></p>
            <p class="said-t">{{ acceptedBy.say.final }}</p>
            <template v-if="acceptedBy.say.gaps.length">
              <p class="said-h">带着认可的缺口 · 理解缺口 {{ acceptedBy.say.gaps.length }}<span class="muted"> · 公开</span></p>
              <ul>
                <li v-for="(g, k) in acceptedBy.say.gaps" :key="k">{{ g.note }}</li>
              </ul>
            </template>
            <template v-if="acceptedBy.say.pending.length">
              <p class="said-h">待定，先不实现<span class="muted"> · 不计数，不进待做</span></p>
              <ul>
                <li v-for="k in acceptedBy.say.pending" :key="k">{{ sayRefsOf.changeText(k) }}</li>
              </ul>
              <p class="muted">要把它定下来：另开一个后续设计（推荐），或回到起草——那会撤回本次认可。</p>
            </template>
          </div>
        </template>
        <template v-else>
          设计认可：{{ acceptedBy.who }} · {{ acceptedBy.when }}<template v-if="acceptedBy.reason"> · 理由「{{ acceptedBy.reason }}」</template>
          <span class="muted"> · 已写入决定记录</span>
        </template>
      </template>
      <template v-else
        >设计认可：{{ approval.approvedAt()?.slice(0, 16).replace('T', ' ') ?? '' }}<span class="muted"> · 认可时登记了各张草图的指纹</span></template
      >
    </div>
    <!-- IA-35：两种比较——相对基线（我改了什么）｜ 相对当前版本（实现还差什么） -->
    <div v-if="isDesign && desk.edit.twoBases" class="compare-seg" role="group" aria-label="比较对象" data-testid="compare-seg">
      <button :class="{ on: compare === 'baseline' }" :aria-pressed="compare === 'baseline'" data-mode="baseline" @click="compare = 'baseline'">
        我改了什么 <span class="sub">相对基线</span>
      </button>
      <button :class="{ on: compare === 'current' }" :aria-pressed="compare === 'current'" data-mode="current" @click="compare = 'current'">
        实现还差什么 <span class="sub">相对当前版本</span>
      </button>
    </div>
    <!-- LY-18、LY-22：认可前检查单 -->
    <ChecklistCard v-if="checks" />
    <header v-if="isDesign" class="head">
      <div v-if="taskMode && tasks" class="task-head" data-testid="task-head">
        <span class="task-note">任务单 · {{ tasks.note }}</span>
        <span class="task-counts" data-testid="task-counts"
          >✓ {{ tasks.counts.done }} · 待做 {{ tasks.counts.todo }}<template v-if="tasks.counts.unchecked"> · 不核验 {{ tasks.counts.unchecked }}</template
          ><template v-if="tasks.counts.pending"> · 待定 {{ tasks.counts.pending }}</template></span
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
      <!-- X50：提前生效只显示状态（执行与撤回归智能体，带人的原话） -->
      <p v-if="taskMode && early.state.value?.active" class="early-on" data-testid="early-active" :title="early.state.value.active.what.join('\n')">
        意图已先行（{{ early.state.value.active.at.slice(0, 10) }}，{{ early.state.value.active.what.length }} 处）：代码还没跟上的显示为「待实现」
      </p>
      <!-- DL-50：三关（归档条件），随描述与文件变化重算 -->
      <p v-if="taskMode && gates" class="gates" data-testid="task-gates">
        <span v-for="g in gates.gates" :key="g.key" :class="g.skipped ? 'skip' : g.ok ? 'ok' : 'bad'" :data-gate="g.key" :title="g.detail"
          >{{ g.skipped ? '–' : g.ok ? '✓' : '✗' }} {{ g.label }}</span
        >
        <span v-if="gates.first?.skipped" class="why" data-testid="task-gate-why">另两关已过；棘轮在智能体执行归档时判</span>
        <span v-else-if="gates.first" class="why" data-testid="task-gate-why" :title="gates.first.detail">{{ gates.first.detail }}</span>
        <span v-else class="why ok">三关全绿，可以归档（由智能体执行）</span>
      </p>
      <p v-else-if="withdrawn" class="withdrawn" data-testid="task-withdrawn">{{ tasks?.note }}</p>
      <div class="six" data-testid="changes-six">
        <span v-for="c in six" :key="c.key" class="six-n" :class="c.key" :title="c.label">{{ c.mark }} {{ c.n }}</span>
      </div>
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
      </div>
    </header>
    <p v-if="note" class="muted pad">{{ note }}</p>
    <p v-if="!shown.length" class="muted pad">{{ items.length ? '没有符合筛选条件的改动。' : '还没有改动：草图由智能体写入后，这里列出改了什么。' }}</p>
    <ul ref="list" class="items">
      <template v-for="g in shownGroups" :key="g.pending ? 'pending' : (g.stage ?? 0)">
        <li v-if="g.pending" class="stage-head pending-head" data-testid="task-pending-head">
          待定，先不实现 {{ g.items.length }}<span class="muted"> · 认可时还没有决定说明；不计待做，不进阶段</span>
        </li>
        <!-- TS-20（议，H19）：认可后按阶段分组——组头写阶段名与 ✓ / 待做 / 不核验（与 arch tasks 同一个 stagedTaskList） -->
        <li v-if="g.stage" class="stage-head" data-testid="task-stage" :data-stage="g.stage">
          阶段 {{ g.stage }} · {{ g.title
          }}<span class="muted">
            ✓ {{ g.done }} · 待做 {{ g.todo }}<template v-if="g.unchecked"> · 不核验 {{ g.unchecked }}</template></span
          >
        </li>
        <li
          v-for="i in g.items"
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
                }}<template v-if="sheets.length > 1"> · {{ sheetName(i.mount) }}</template></span
              >
            </button>
            <span v-if="taskMode && rowOf.get(i.n)" class="landing" :class="rowOf.get(i.n)!.landing" data-testid="task-landing">{{
              LANDING[rowOf.get(i.n)!.landing]
            }}</span>
            <span
              v-if="isPending(i.n)"
              class="state pending"
              data-testid="task-state"
              data-state="pending"
              title="认可时标了待定：本次不实现；后续设计补上决定、去掉待定后再做"
              >待定</span
            >
            <span v-else-if="taskMode" class="state" :class="rowOf.get(i.n)?.state" data-testid="task-state" :title="taskTip(rowOf.get(i.n))">{{
              STATE[rowOf.get(i.n)?.state ?? 'todo']
            }}</span>
            <EvidenceLink v-if="taskMode && evidenceKey(rowOf.get(i.n))" :anchor="evidenceKey(rowOf.get(i.n))!" />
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
      </template>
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
    <!-- IA-34（H16）：唯一认可门——检查单之下、清单之后；有阻塞项时不可点并写明还差几项 -->
    <footer v-if="draftStatus" class="accept-bar" data-testid="accept-bar">
      <span v-if="acceptBlocked" class="why" data-testid="accept-why" :title="acceptBlocked">{{
        blocking ? `还有 ${blocking} 项要先处理` : acceptBlocked
      }}</span>
      <span v-else class="why" :class="{ ok: sayLine?.state === 'done' }" data-testid="accept-ok">{{
        sayLine?.state === 'done' ? '检查单已过，说一说三项都说到了，可以认可' : `检查单已过 · ${sayLine?.text ?? ''}`
      }}</span>
      <button
        class="accept"
        data-testid="accept-button"
        :disabled="!!acceptBlocked"
        :title="acceptBlocked ?? '认可这份设计：先用你的话说一说（认可前说一说，ADR-0100），再看全设计的改动与影响面'"
        @click="startSay"
      >
        设计认可
      </button>
    </footer>
    <p v-if="isDesign && taskMode" class="ro-foot muted" data-testid="tasks-readonly">
      只读 · 任务单由智能体出；提前生效、撤回、归档、回到起草也由智能体执行，凭你在对话里的原话写决定记录
    </p>
    <AcceptDialog v-if="accepting" @close="accepting = false" />
  </div>
</template>

<style scoped>
.state.pending {
  color: var(--warn, #c80);
  border-color: var(--warn, #c80);
}
.pending-head {
  color: var(--warn, #c80);
}
.decision-card .said {
  margin-top: 6px;
  font-size: 12px;
}
.decision-card .said-h {
  margin: 6px 0 2px;
  font-weight: 600;
}
.decision-card .said-t {
  margin: 0;
  white-space: pre-wrap;
}
.decision-card .said ul {
  margin: 0;
  padding-left: 16px;
}

.stage-head {
  margin: 8px 10px 2px;
  font-size: 12px;
  font-weight: 600;
}

.stage-head .muted {
  font-weight: 400;
  color: var(--text-2);
}

.decision-card {
  margin: 8px 10px 0;
  padding: 8px 10px;
  border-radius: 8px;
  background: var(--accent-soft);
  font-size: 12px;
  line-height: 1.5;
}

.compare-seg {
  display: flex;
  margin: 8px 10px 0;
  padding: 2px;
  border-radius: 8px;
  background: var(--surface-2);
}

.compare-seg button {
  flex: 1;
  border: none;
  border-radius: 6px;
  background: none;
  padding: 4px 6px;
  font-size: 12px;
  color: var(--text-2);
}

.compare-seg button.on {
  background: var(--surface);
  color: var(--text);
  box-shadow: 0 1px 2px rgb(15 23 42 / 8%);
}

.compare-seg .sub {
  display: block;
  font-size: 10.5px;
  color: var(--text-2);
}

.accept-bar {
  position: sticky;
  bottom: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border-top: 1px solid var(--border);
  background: var(--surface);
}

.accept-bar .why {
  flex: 1;
  font-size: 12px;
  color: var(--text-2);
}

.accept-bar .accept {
  padding: 4px 14px;
  border: none;
  border-radius: 7px;
  background: var(--accent);
  color: #fff;
  font-size: 12.5px;
}

.accept-bar .accept:disabled {
  background: var(--surface-3, #e8ebf0);
  color: var(--text-2);
}

.ro-foot {
  margin: 8px 10px;
  font-size: 11.5px;
}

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
