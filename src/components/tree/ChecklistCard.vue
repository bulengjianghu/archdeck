<script setup lang="ts">
/**
 * 认可前检查单（LY-18、LY-22，第二十五轮 R4；第二十八轮 IA-34，ADR-0095、ADR-0098；高保真 H16）：「改动」页顶部，只显示、由智能体处理。
 * 每条：类别 · 一行结论（▸ 展开全文）、一句「待…」说明它等谁做什么，动作只有「在图上定位」「复制引用」（交给自己的智能体）；
 * 唯一的写入是核心模块没有入边时「写理由放行」（W4-2，认可类，写决定记录，这一项解除阻塞）。
 * 撤掉（归智能体，带你的原话）：交接项「已做 / 不用做了」、基线之后已变的「按当前版本更新 / 保留草图写法」、记录不一致的「让 AI 补草图 / 作废」、为全部生成图解。
 * 「认可」被拦时点它，这里滚到可见处并闪一下（LY-21）。
 */
import { computed, nextTick, ref, watch } from 'vue'
import { useDesk } from '@/state/inject'
import CopyRef from '../shared/CopyRef.vue'
import EvidenceLink from '../panel/EvidenceLink.vue'
import WriteForm from '../panel/WriteForm.vue'
import { CHECK_KIND_LABELS, CHECK_KINDS, CHECK_REMINDERS, type CheckItem, type CheckKind } from '@/state/desk/edit/checklist'
import { sayRefs } from '../say/sayRefs'
import { sayChecklistLine } from '@/state/desk/say'

const desk = useDesk()
const e = desk.edit
const checks = computed(() => e.checklist.value)
// DL-97：与认可总览同一份数据，按当前描述估
const ov = computed(() => e.approval.overview.value)
const GROUP_LABEL = { structure: '结构', text: '文字', intent: '张级意图' } as const
/** PO-23（议）：每类一句「待…」——这一项等谁、做什么（界面不处理，智能体处理或人写理由放行） */
const WAITING: Partial<Record<CheckKind | 'structure', string>> = {
  invalid: '待智能体改正草图',
  pending: '待智能体重连这条关系',
  unassigned: '待智能体把它归到一层',
  drift: '待在对话里定：按当前版本更新，或保留草图写法（智能体记录）',
  record: '待智能体补草图，或带你的原话作废这条记录',
  handoff: '待你在对话里决定，智能体记录',
  structure: '待智能体补调用方或改挂',
  open: '提醒：不拦认可；要定就在对话里定，智能体记录',
  explainer: '提醒：智能体写图解，或在图解标签里「重新讲 ›」',
  decision: '待智能体补「基于」，或升为一条新结论并连上原则 / 目标（SY-11）',
}
const FOLD = 5
const unfolded = ref(new Set<CheckKind>())
const open = ref(new Set<string>())
const kinds = computed<CheckKind[]>(() => [...new Set([...CHECK_KINDS, ...(checks.value?.items.map(x => x.kind) ?? [])])])
// 「改动没有决定说明」（Q2）单独列：要按项键标待定，见下面 noDecision
const groups = computed(() =>
  kinds.value
    .filter(k => k !== 'change')
    .map(kind => ({ kind, items: checks.value?.items.filter(x => x.kind === kind) ?? [] }))
    .filter(g => g.items.length),
)
/**
 * SY-13、SY-43（第二十九轮 Q2）：每项改动都要有决定说明——没有的逐项列出，不拦认可；
 * 认可时它要么被决定覆盖、要么标「待定，先不实现」（任务单另列、不进待做），否则认可端点会拒
 */
const refs = sayRefs(desk)
const design = computed(() => (desk.version && 'design' in desk.version ? desk.version.design : null))
const noDecision = computed(() => desk.edit.noDecision.value)
const pendingSet = computed(() => new Set(design.value ? desk.say.pendingOf(design.value) : []))
const togglePending = (key: string) => design.value && desk.say.togglePending(design.value, key)
/** 验收 #20：「说一说：还差 N 条」一行，与右侧认可前说一说同一份（只在起草中的设计里） */
const sayLine = computed(() => (design.value && desk.versions.design.value?.status === 'draft' ? sayChecklistLine(desk.say.state.value, design.value) : null))
const keyOf = (it: CheckItem, k: number) => `${it.kind}:${it.handoff ?? it.drift?.key ?? it.record?.id ?? it.module ?? it.relation ?? it.mount ?? ''}:${k}`
const hasTarget = (it: CheckItem) => !!(it.mount || it.module || it.relation)
/** E7（第二十九轮，87 §5 第 4 项）：条目接「依据 ›」——关系 r:、模块 m:，上下文按打开的设计补（desk.basis.anchorOf）；只关一张草图的不接 */
const evidenceKey = (it: CheckItem) => (it.relation ? `r:${it.relation}` : it.module ? `m:${it.module}` : null)
const toggleOpen = (key: string) => {
  const next = new Set(open.value)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  open.value = next
}
/** W4-2：可写理由放行的条目（模型层检查单标出 waivable，核心模块没有入边） */
const waivable = (it: CheckItem) => !!(it as CheckItem & { waivable?: boolean }).waivable && !!it.module
/** 复制引用：设计 · 类别 · 原文（智能体凭它定位） */
const refOf = (it: CheckItem) =>
  [
    `架构台 · 设计「${desk.versions.design.value?.name ?? ''}」认可前检查 · ${CHECK_KIND_LABELS[it.kind] ?? it.kind}：${it.text}`,
    it.module ? `模块 ${it.module}` : '',
    it.mount ? `草图 ${it.mount}` : '',
  ]
    .filter(Boolean)
    .join('\n')

/** 定位：切到那一张、选中模块 / 关系 */
const note = ref('')
function jump(it: CheckItem) {
  if (it.mount && it.mount !== e.mount.value) {
    const r = e.openMount(it.mount)
    if (!r.ok) return void (note.value = r.reason ?? '')
  }
  if (it.module) desk.select({ kind: 'module', id: it.module })
  else if (it.relation) desk.select({ kind: 'relation', id: it.relation })
}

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
      <!-- DL-118：待定开着不拦认可，只提醒 -->
      <span v-if="checks.counts.open" class="open-note" data-testid="checklist-open"> · 还有 {{ checks.counts.open }} 条待定</span>
      <span class="ro">只显示 · 由智能体处理</span>
    </p>
    <div v-for="g in groups" :key="g.kind" class="check-group" :data-check="g.kind">
      <ul>
        <li
          v-for="(it, k) in unfolded.has(g.kind) ? g.items : g.items.slice(0, FOLD)"
          :key="keyOf(it, k)"
          class="check-row"
          :class="{ open: open.has(keyOf(it, k)), remind: CHECK_REMINDERS.has(g.kind) }"
          data-testid="check-item"
          :data-kind="it.kind"
        >
          <span class="line">
            <span class="dot" aria-hidden="true" />
            <button class="text" :aria-expanded="open.has(keyOf(it, k))" title="展开 / 收起全文" @click="toggleOpen(keyOf(it, k))">
              <span class="kind">{{ CHECK_KIND_LABELS[g.kind] ?? g.kind }}</span> · {{ it.text }}
            </button>
            <span v-if="it.round" class="round">第 {{ it.round }} 轮</span>
          </span>
          <span class="acts">
            <span class="wait" data-testid="check-waiting">{{ WAITING[g.kind] ?? '待智能体处理' }}</span>
            <button v-if="hasTarget(it)" class="lk" data-testid="check-jump" @click="jump(it)">在图上定位</button>
            <EvidenceLink v-if="evidenceKey(it)" :anchor="evidenceKey(it)!" />
            <CopyRef :text="refOf(it)" />
          </span>
          <!-- W4-2：核心模块没有入边——写理由放行（认可类，写决定记录） -->
          <div v-if="waivable(it) && desk.write.canAccept" class="waive" data-testid="check-waive">
            <span class="muted">核心模块可以写理由放行（认可类，写决定记录）</span>
            <WriteForm label="放行" placeholder="为什么它暂时没有调用方也可以认可" :submit="t => desk.write.waive(it.module!, t)" />
          </div>
        </li>
      </ul>
      <button v-if="g.items.length > FOLD && !unfolded.has(g.kind)" class="link" @click="unfolded = new Set([...unfolded, g.kind])">
        还有 {{ g.items.length - FOLD }} 条
      </button>
    </div>
    <div v-if="noDecision.length" class="check-group" data-check="change" data-testid="check-no-decision">
      <p class="q2-head">
        每项改动都有决定说明：还差 {{ noDecision.length - noDecision.filter(k => pendingSet.has(k)).length }} 项<span class="muted"
          >（不拦检查单；认可时要么补决定，要么标待定）</span
        >
      </p>
      <ul>
        <li v-for="k in noDecision" :key="k" class="check-row remind" data-testid="check-item" data-kind="change" :data-key="k">
          <span class="line">
            <span class="dot" aria-hidden="true" />
            <span class="text"><span class="kind">改动没有决定说明</span> · {{ refs.changeText(k) }}</span>
          </span>
          <span class="acts">
            <span class="wait">{{ pendingSet.has(k) ? '已标「待定，先不实现」：任务单另列，不进待做' : '待智能体补一条决定，或在这里标待定' }}</span>
            <button class="lk" data-testid="check-pending" :aria-pressed="pendingSet.has(k)" @click="togglePending(k)">
              {{ pendingSet.has(k) ? '取消待定' : '标待定' }}
            </button>
            <CopyRef :text="`架构台 · 设计「${desk.versions.design.value?.name ?? ''}」改动没有决定说明：${refs.changeText(k)}（项键 ${k}）`" />
          </span>
        </li>
      </ul>
    </div>
    <div v-if="sayLine" class="check-group" data-check="say" data-testid="check-say" :data-state="sayLine.state">
      <ul>
        <li class="check-row" :class="{ remind: sayLine.state === 'done' }" data-testid="check-say-row">
          <span class="line">
            <span class="dot" aria-hidden="true" />
            <span class="text">{{ sayLine.text }}</span>
          </span>
          <span class="acts">
            <span class="wait">{{ sayLine.state === 'done' ? '可以认可' : '在右侧说一说里再说一轮，或标记缺口并认可' }}</span>
          </span>
        </li>
      </ul>
    </div>
    <p v-if="checks.handoffHidden" class="muted small" data-testid="handoff-hidden" :title="checks.handoffHiddenWhy">
      另有 {{ checks.handoffHidden }} 条旧交接不列（已写进记录 / 流程动作 / 已结项 / 认可之后的实现工作）
    </p>
    <p v-if="ov.impact" class="impact" data-testid="checklist-impact" title="影响面，按当前描述估（DL-97）：与认可总览同一份">
      影响面：直接改动 {{ ov.impact.directCount }} 个模块<template v-if="ov.direct.length"
        >（<span v-for="(g, k) in ov.direct" :key="g.group" :data-group="g.group">{{ k ? ' · ' : '' }}{{ GROUP_LABEL[g.group] }} {{ g.modules.length }}</span
        >）</template
      >
      · 直接受影响 {{ ov.impact.dependents.length }} 个<template v-if="ov.impact.closure"> · 更远的牵连 {{ ov.impact.closure }} 个</template>
    </p>
    <p v-if="note" class="muted small">{{ note }}</p>
  </section>
</template>

<style scoped>
.checks-head .ro {
  margin-left: 8px;
  font-weight: 400;
  font-size: 11px;
  color: var(--text-2);
}

.q2-head {
  margin: 6px 0 2px;
  font-size: 12px;
  font-weight: 600;
}

.q2-head .muted {
  font-weight: 400;
}

.check-row .kind {
  font-weight: 600;
}

.check-row .acts {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px 10px;
  padding-left: 18px;
}

.check-row .wait {
  flex: 1 1 100%;
  color: var(--text-2);
  font-size: 11.5px;
}

.check-row .lk {
  border: none;
  background: none;
  padding: 0;
  color: var(--accent);
  font-size: 12px;
  cursor: pointer;
}

.waive {
  margin: 4px 0 2px 18px;
  padding: 6px 8px;
  border-radius: 6px;
  background: var(--accent-soft);
  font-size: 11.5px;
}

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

.check-group[data-check='explainer'] .dot,
.check-group[data-check='open'] .dot {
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
