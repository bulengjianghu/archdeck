<script setup lang="ts">
/**
 * 核对一张卡（CD-6–CD-9，ADR-0093，第二十七轮 4-2）：主语是模块、层模块或系统时，核对标签只有这一张卡，范围是主语和它的子树。
 * 卡顶「范围：<主语> 及其子模块」；卡头「⚠ k 件未通过 · m 条提示」/「都正常」，k = desk.todo.of(主语).count = 标签 ⚠k，m = 提示条数（不是合成后的行数，审核 M5）。
 * 待确认（看改动）· 待修（在图上 ›）· 提示（不计入，按种类合成一行，留在架构台）· 全部通过的检查折成一行 · 卡底「证据与清单 · N」折叠。
 * 第二十八轮（ADR-0098 决策 3，PO-1、PO-8；高保真 H20）：不再出现 GIX。核对卡只有认可类动作——人拥有的文件改了的条目给「认可 own ›」，
 * 基线可推进的条目给「认可新基线 ›」（二次确认、显示等价命令，见 GovernanceConfirm）；待确认的层与核心就地「确认」（W4-1，写 reviewed.yaml）。
 * 第二十八轮波 3（E2、E4，T5）：待确认、待修两组内可「不分 / 按模块对 / 按规则」分组（groupTodo），组头写件数，卡头总数始终是件数；
 * 每件只写人话结论 +「依据 ›」（在预览位打开，与 `arch evidence t:<键>` 同源；复制给智能体的引用在依据里），不放处理、修、授权、撤回类按钮。
 * 数据只读 desk.todo（TD-1），通过的检查读原核对行里 state 为 ok 的（不新算）。
 */
import { computed, onMounted, onUpdated, ref, watch } from 'vue'
import { useDesk } from '@/state/inject'
import { moduleName } from '@/model'
import {
  TODO_GROUPING_LABELS,
  groupTodo,
  hintLines,
  todoModuleName,
  type TodoGrouping,
  type TodoItem,
  type TodoScope,
  type TodoTarget,
} from '@/state/desk/browse/todo'
import type { CheckRow } from './panelCheck'
import EvidenceLink from './EvidenceLink.vue'
import { todoGrouping } from './todoGrouping'

const props = defineProps<{
  scope: string
  /** 原核对行（通过的折成一行） */ rows: CheckRow[]
  /** 变化即展开证据与清单（画布单击表面元素，C9） */ force?: number
  /** 审核 M7：多成员层（设计版本、草图里）——范围是这几个成员的子树，待办按 key 取并集；scope 传层键，label 是层名 */
  members?: readonly string[]
  label?: string
}>()
const desk = useDesk()
const idx = computed(() => desk.index.value!)
const isSystem = computed(() => props.scope === idx.value.rootId)
const scopeName = computed(() => props.label ?? (isSystem.value ? idx.value.model.system.name : moduleName(idx.value, props.scope)))
/** 多成员层：各成员子树的待办按 key 去重（跨成员的环、违规只算一次），与标签 ⚠k（stratumTodoCount）同一个数 */
const todo = computed<TodoScope | null>(() => {
  if (!props.members) return desk.todo.of(props.scope)
  const seen = new Set<string>()
  const pick = (xs: readonly TodoItem[]) => xs.filter(i => !seen.has(i.key) && (seen.add(i.key), true))
  const parts = props.members.map(id => desk.todo.of(id)).filter((x): x is TodoScope => !!x)
  const confirm = pick(parts.flatMap(p => p.confirm))
  const fix = pick(parts.flatMap(p => p.fix))
  const hint = pick(parts.flatMap(p => p.hint))
  return { scope: props.scope, confirm, fix, hint, count: confirm.length + fix.length }
})
const count = computed(() => todo.value?.count ?? 0)
/** 待办还没算出来，或代码事实还在读：卡头与正文都写读取中（Codex S2） */
const loading = computed(() => !todo.value || desk.facts.status.value === 'loading')
const lines = computed(() => hintLines(todo.value?.hint ?? []))
/** 全部通过的检查（演化不是检查，热度在提示里给排名，CD-8） */
const okRows = computed(() => props.rows.filter(r => r.state === 'ok' && r.key !== 'evolution'))

// ── 待确认：看改动（行内展开差异）；处理在 GIX ──
const diffOpen = ref<string | null>(null)
const diffText = (it: TodoItem) => it.detail ?? ''

// ── PO-8（H20）：认可类——人拥有的文件改了 → own；基线可推进 → baseline（只在当前版本，确认框挂在项目视图上） ──
const gov = desk.governance
const isOwned = (it: TodoItem) => it.key.startsWith('owned:')
const isBaseline = (it: TodoItem) => /^(cycle:resolved|baseline:|description:clarity\.)/.test(it.key)
/** 这一组「人拥有的文件改了」涉及的文件（从核对条目的出处取；取不到时 own 全部人拥有的文件） */
const ownedFiles = computed(() => [...new Set(desk.issues.value.filter(x => x.code.startsWith('owned.') && x.file).map(x => x.file!))])

// ── E2：分组（本次会话内各核对卡共用一个选择）；组多时默认只展开前两组，其余折叠（组头仍写件数） ──
const GROUPINGS: TodoGrouping[] = ['none', 'pair', 'cause']
const confirmBuckets = computed(() => groupTodo(idx.value, todo.value?.confirm ?? [], todoGrouping.value))
const fixBuckets = computed(() => groupTodo(idx.value, todo.value?.fix ?? [], todoGrouping.value))
const OPEN_FIRST = 2
const toggled = ref<Set<string>>(new Set())
const bucketOpen = (section: string, i: number, key: string) => i < OPEN_FIRST !== toggled.value.has(`${section}:${key}`)
const toggleBucket = (section: string, key: string) => {
  const s = new Set(toggled.value)
  const k = `${section}:${key}`
  if (s.has(k)) s.delete(k)
  else s.add(k)
  toggled.value = s
}
watch(todoGrouping, () => (toggled.value = new Set()))
/** E4：人话结论 */
const said = (it: TodoItem) => it.conclusion ?? it.text

// ── W4-1：确认（reviewed）——人看过后确认，写 reviewed.yaml 与决定记录 ──
const confirming = ref<string | null>(null)
const confirmNote = ref<Record<string, string>>({})
async function confirmRow(it: TodoItem) {
  if (!it.module) return
  confirming.value = it.key
  const r = await desk.review.confirm([it.module], '')
  confirming.value = null
  confirmNote.value = { ...confirmNote.value, [it.key]: r.ok ? '已确认 · 已写决定记录' : `没确认上：${r.error}` }
}

// ── 待修、提示：在图上 ›（待修切对照态并停在那一处） ──
function go(t: TodoTarget | null, contrast: boolean) {
  if (!t) return
  // 待修的「在图上 ›」一律切到对照态（PC-19：差异在对照态里画），目标是模块时定位并选中它
  if (t.kind === 'subject') return desk.select(t.selection)
  if (contrast && !desk.lensAvailable.value.contrast) desk.setLens('contrast')
  if (t.kind === 'module') return desk.revealModule(t.id)
  if (t.kind === 'place') desk.goTo(t.level, { kind: 'pair', id: t.place })
  else desk.goTo(t.level, t.selection)
}
const hintOpen = ref<Set<string>>(new Set())
const toggleHint = (key: string) => {
  const s = new Set(hintOpen.value)
  if (s.has(key)) s.delete(key)
  else s.add(key)
  hintOpen.value = s
}
const okOpen = ref(false)

/** 证据与清单的条数（同 CheckCard：slot 里直接子节点数） */
const listsEl = ref<HTMLElement | null>(null)
const listCount = ref(0)
const countLists = () => (listCount.value = listsEl.value ? listsEl.value.children.length : 0)
onMounted(countLists)
onUpdated(countLists)
const listsOpen = ref(false)
watch(
  () => props.force,
  v => v && (listsOpen.value = true),
  { immediate: true },
)
</script>

<template>
  <div class="scope-check">
    <p class="scope-line" data-testid="check-scope">范围：{{ scopeName }}{{ members ? ' 的成员及其子模块' : isSystem ? ' 全项目' : ' 及其子模块' }}</p>
    <section class="card check-card" data-card="check" :data-count="loading ? undefined : count">
      <h3 class="head">
        <!-- Codex S2：数据没到（待办还没算、代码事实读取中）时卡头写「读取中」，不借用「都正常」 -->
        <span v-if="loading" class="muted" data-testid="check-head">读取中…</span>
        <span v-else-if="count" class="warn" data-testid="check-head">⚠ {{ count }} 件未通过</span>
        <span v-else class="okay" data-testid="check-head">✓ 都正常</span>
        <!-- 审核 M5：提示写条数（与待办页同一个数），合成成行只用于排版 -->
        <span class="hints muted" data-testid="check-hints">{{ todo?.hint.length ?? 0 }} 条提示</span>
      </h3>
      <p v-if="loading" class="muted">核对数据读取中</p>
      <template v-else-if="todo">
        <div v-if="count" class="grouping" role="radiogroup" aria-label="分组" data-testid="check-grouping">
          <button
            v-for="g in GROUPINGS"
            :key="g"
            type="button"
            role="radio"
            class="seg"
            :class="{ on: todoGrouping === g }"
            :aria-checked="todoGrouping === g"
            :data-grouping="g"
            @click="todoGrouping = g"
          >
            {{ TODO_GROUPING_LABELS[g] }}
          </button>
        </div>

        <div v-if="todo.confirm.length" class="group" data-group="confirm">
          <h4>待确认 · {{ todo.confirm.length }}</h4>
          <div v-for="(b, bi) in confirmBuckets" :key="b.key" class="bucket" :data-bucket="b.key">
            <button
              v-if="b.label"
              type="button"
              class="bucket-head"
              :aria-expanded="bucketOpen('confirm', bi, b.key)"
              data-testid="check-bucket"
              @click="toggleBucket('confirm', b.key)"
            >
              <span class="caret" aria-hidden="true">{{ bucketOpen('confirm', bi, b.key) ? '▾' : '▸' }}</span> {{ b.label }}
              <span class="n">· {{ b.items.length }} 件</span>
            </button>
            <template v-if="!b.label || bucketOpen('confirm', bi, b.key)">
              <div v-for="it in b.items" :key="it.key" class="todo-row" :data-todo="it.kind">
                <span class="st">⚠</span>
                <div class="body">
                  <div v-if="b.pairOf?.[it.key] && b.pairOf[it.key] !== todoModuleName(idx, it.module)" class="pair-of" data-testid="check-pair-of">
                    {{ b.pairOf[it.key] }}
                  </div>
                  <div class="title">{{ todoModuleName(idx, it.module) }}</div>
                  <div class="sub">
                    {{ it.text }}<template v-if="it.changes"> · {{ it.changes }} 处</template>
                  </div>
                  <div v-if="diffOpen === it.key" class="diff" data-testid="check-diff">{{ diffText(it) }}</div>
                </div>
                <div class="acts">
                  <button
                    class="link"
                    data-testid="check-see-diff"
                    :aria-expanded="diffOpen === it.key"
                    @click="diffOpen = diffOpen === it.key ? null : it.key"
                  >
                    看改动
                  </button>
                  <!-- W4-1（ADR-0098 决策 3）：层与核心的「确认」是认可类，留在界面；按当前描述算 hash 写 reviewed.yaml 与决定记录 -->
                  <button
                    v-if="it.module && desk.review.canReview"
                    class="link strong"
                    data-testid="check-confirm"
                    :disabled="confirming === it.key"
                    @click="confirmRow(it)"
                  >
                    确认
                  </button>
                  <EvidenceLink :anchor="`t:${it.key}`" />
                  <span v-if="confirmNote[it.key]" class="muted small" data-testid="check-confirm-note">{{ confirmNote[it.key] }}</span>
                </div>
              </div>
            </template>
          </div>
        </div>

        <div v-if="todo.fix.length" class="group" data-group="fix">
          <h4>待修 · {{ todo.fix.length }}</h4>
          <div v-for="(b, bi) in fixBuckets" :key="b.key" class="bucket" :data-bucket="b.key">
            <button
              v-if="b.label"
              type="button"
              class="bucket-head"
              :aria-expanded="bucketOpen('fix', bi, b.key)"
              data-testid="check-bucket"
              @click="toggleBucket('fix', b.key)"
            >
              <span class="caret" aria-hidden="true">{{ bucketOpen('fix', bi, b.key) ? '▾' : '▸' }}</span> {{ b.label }}
              <span class="n">· {{ b.items.length }} 件</span>
            </button>
            <template v-if="!b.label || bucketOpen('fix', bi, b.key)">
              <div v-for="it in b.items" :key="it.key" class="todo-row" :data-todo="it.kind">
                <span class="st bad">⚠</span>
                <div class="body">
                  <div v-if="b.pairOf?.[it.key]" class="pair-of" data-testid="check-pair-of">{{ b.pairOf[it.key] }}</div>
                  <div class="title" data-testid="check-conclusion">{{ said(it) }}</div>
                  <div v-if="it.detail" class="sub">{{ it.detail }}</div>
                </div>
                <div class="acts">
                  <button v-if="it.target" class="link" data-testid="check-on-map" @click="go(it.target, true)">在图上 ›</button>
                  <!-- 认可类（PO-8）：人拥有的文件改了 → own；基线可推进 → baseline -->
                  <button v-if="gov.enabled && isOwned(it)" class="link strong" data-testid="check-own" @click="gov.open('own', ownedFiles)">认可 own ›</button>
                  <button v-else-if="gov.enabled && isBaseline(it)" class="link strong" data-testid="check-baseline" @click="gov.open('baseline')">
                    认可新基线 ›
                  </button>
                  <EvidenceLink :anchor="`t:${it.key}`" />
                </div>
              </div>
            </template>
          </div>
        </div>

        <div v-if="lines.length" class="group" data-group="hint">
          <h4>提示 · 不计入</h4>
          <div v-for="l in lines" :key="l.key" class="todo-row hint" :data-todo="l.kind">
            <span class="st">·</span>
            <div class="body">
              <div class="title">
                <template v-if="l.items.length > 1">{{ l.label }} {{ l.items.length }} 条</template><template v-else>{{ l.items[0].text }}</template>
              </div>
              <ul v-if="hintOpen.has(l.key)" class="more">
                <li v-for="x in l.items" :key="x.key">
                  <button v-if="x.target" class="link plain" @click="go(x.target, false)">{{ x.text }}</button><span v-else>{{ x.text }}</span>
                </li>
              </ul>
            </div>
            <div class="acts">
              <button v-if="gov.enabled && l.items.some(isBaseline)" class="link strong" data-testid="check-baseline" @click="gov.open('baseline')">
                认可新基线 ›
              </button>
              <button v-if="l.items.length > 1" class="link" :aria-expanded="hintOpen.has(l.key)" @click="toggleHint(l.key)">
                {{ hintOpen.has(l.key) ? '收起' : '全部' }}
              </button>
              <button
                v-else-if="l.items[0].target && l.kind !== 'heat' && l.kind !== 'unchecked-invariants'"
                class="link"
                @click="go(l.items[0].target, false)"
              >
                在图上 ›
              </button>
              <EvidenceLink v-if="l.items.length === 1 && l.items[0].reworkId" :anchor="`t:${l.items[0].key}`" />
            </div>
          </div>
        </div>

        <div v-if="okRows.length" class="ok-fold" data-testid="check-ok">
          <button class="link plain" :aria-expanded="okOpen" @click="okOpen = !okOpen">
            {{ okOpen ? '▾' : '▸' }} 其余 {{ okRows.length }} 项正常：{{ okRows.map(r => `${r.label} ${r.text}`).join(' · ') }}
          </button>
          <ul v-if="okOpen" class="ok-list">
            <li v-for="r in okRows" :key="r.key" :data-check="r.key">
              <span class="st okm">✓</span><span class="dim">{{ r.label }}</span> {{ r.text }}<span v-if="r.title" class="muted"> · {{ r.title }}</span>
            </li>
          </ul>
        </div>
      </template>
    </section>
    <details v-if="$slots.default" class="lists-fold" :open="listsOpen" @toggle="listsOpen = ($event.target as HTMLDetailsElement).open">
      <summary data-testid="check-lists-fold">
        证据与清单<span v-if="listCount" class="count"> · {{ listCount }}</span>
      </summary>
      <div ref="listsEl" class="lists">
        <slot />
      </div>
    </details>
  </div>
</template>

<style scoped>
.link.strong {
  font-weight: 600;
}

.grouping {
  display: inline-flex;
  margin: 0 0 8px;
  border: 1px solid var(--border);
  border-radius: 6px;
  overflow: hidden;
}
.seg {
  border: none;
  background: var(--surface);
  padding: 2px 10px;
  font-size: 12px;
  color: var(--text-2);
  cursor: pointer;
}
.seg + .seg {
  border-left: 1px solid var(--border);
}
.seg.on {
  background: var(--accent-soft, #e6eefc);
  color: var(--accent);
  font-weight: 600;
}
/* E6：「其余 N 对」里每行原来的模块对 */
.pair-of {
  font-size: 11.5px;
  color: var(--text-3);
}
.bucket-head {
  display: flex;
  align-items: baseline;
  gap: 4px;
  width: 100%;
  border: none;
  background: none;
  padding: 4px 0 2px;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--text);
  text-align: left;
  cursor: pointer;
}
.bucket-head .n {
  font-weight: 400;
  color: var(--text-2);
}
.bucket-head .caret {
  color: var(--text-2);
  width: 1em;
}

.scope-line {
  margin: 0 0 6px;
  padding: 0 4px;
  font-size: 12px;
  color: var(--text-2);
}

.check-card {
  padding: 9px 13px 10px;
}

.head {
  display: flex;
  align-items: baseline;
  margin: 0 0 6px;
  font-size: 14px;
  font-weight: 600;
}

.warn {
  color: var(--warning);
}

.okay {
  color: var(--rel-streams, #2e8b57);
}

.hints {
  margin-left: auto;
  font-size: 12px;
  font-weight: 400;
}

.group {
  margin-top: 6px;
}

.group h4 {
  margin: 0 0 2px;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--text-2);
}

.todo-row {
  display: flex;
  gap: 8px;
  align-items: baseline;
  padding: 5px 0;
  font-size: 12.5px;
  border-top: 1px solid var(--border);
}

.group h4 + .todo-row {
  border-top: 0;
}

.st {
  flex: none;
  width: 14px;
  color: var(--warning);
}

.hint .st {
  color: var(--text-3);
}

.body {
  flex: 1;
  min-width: 0;
}

.title {
  font-weight: 500;
  overflow-wrap: anywhere;
}

.hint .title {
  font-weight: 400;
}

.sub,
.diff {
  color: var(--text-2);
  overflow-wrap: anywhere;
}

.diff {
  margin-top: 3px;
  padding: 4px 6px;
  font-size: 12px;
  background: var(--warning-soft);
  border-radius: 6px;
}

.acts {
  display: flex;
  flex: none;
  gap: 8px;
  align-items: baseline;
  white-space: nowrap;
}

.more {
  margin: 3px 0 0;
  padding-left: 0;
  list-style: none;
}

.more li {
  padding: 1px 0;
}

.plain {
  text-align: left;
  color: inherit;
}

.ok-fold {
  margin-top: 6px;
  padding-top: 5px;
  font-size: 12.5px;
  color: var(--text-2);
  border-top: 1px solid var(--border);
}

.ok-list {
  margin: 4px 0 0;
  padding: 0;
  list-style: none;
}

.ok-list li {
  padding: 1px 0;
}

.okm {
  color: var(--rel-streams, #2e8b57);
}

.dim {
  margin-right: 4px;
  color: var(--text-2);
}

.lists-fold {
  margin-top: 8px;
  padding: 0 4px;
}

.lists-fold summary {
  font-size: 12px;
  font-weight: 600;
  color: var(--text-2);
  cursor: pointer;
  list-style: none;
}

.lists-fold summary::before {
  content: '▸ ';
  color: var(--text-3);
}

.lists-fold[open] summary::before {
  content: '▾ ';
}

.lists-fold .count {
  font-weight: 500;
  color: var(--text-3);
}

.lists {
  margin-top: 6px;
}
</style>
