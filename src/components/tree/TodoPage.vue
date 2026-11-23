<script setup lang="ts">
/**
 * 侧栏「待办」页（LY-34，ADR-0092；取代「问题」资料标签与它的返工清单 IssueList）：全项目的待办，读待办的唯一数据源（I7，desk.todo，线 D）。
 * - 分组同核对：待确认 / 待修 / 提示（提示不计入，缺省折成一行「表面 132 · 时间耦合 74 …」）；
 * - 排法（页头切换，本机记住）：按模块 = 层（根的子模块）→ 模块（层下一级）→ 条目；按种类 = 检查种类 → 条目（每种先列 8 条，「… 另 N 个」展开）；
 * - 单击一条 = 选中那个模块或那一处（模块行 = 选中模块，条目 = 条目的跳转目标）；页面本身不清空、不跳动——
 *   展开状态只在打开这一页时按当时的选中定一次，之后只由人展开 / 收起，滚动位置不随选中变，可以一件一件往下走；
 * - 页头「…」菜单「复制为 Markdown」（整份返工清单，与命令行 `arch issues --md` 同一份，Q10）。
 * 只读派生数据、只发意图。
 */
import { computed, ref } from 'vue'
import { useDesk } from '@/state/inject'
import { useSideFilters } from '../shared/sideFilters'
import { hintLines, kindLabel, todoModuleName, todoShown, TODO_GROUP_LABELS, type TodoGroup, type TodoItem, type TodoScope } from './todoSource'

const desk = useDesk()
const filters = useSideFilters()
const idx = computed(() => desk.index.value)

/** 范围：全项目（缺省）或当前层次的子树（筛选里切，议 LY-35）；与页头同一个值（todoShown，审核 M4） */
const shown = todoShown(desk, filters)
const data = computed<TodoScope | null>(() => shown.value.scope)
const nameOf = (id: string | null) => (idx.value ? todoModuleName(idx.value, id === idx.value.rootId ? null : id) : (id ?? ''))

/** 根的子模块的描述次序（按模块排时层的先后） */
const topOrder = computed(() => new Map((idx.value?.childrenOf.get(idx.value.rootId) ?? []).map((id, k) => [id, k])))
/** 模块的第二级（层下一级）；本身就是层时为它自己 */
const subOf = (it: TodoItem) => (it.module ? (idx.value?.pathOf.get(it.module)?.[2] ?? it.top ?? it.module) : null)

interface SubBlock {
  id: string | null
  items: TodoItem[]
}
interface TopBlock {
  id: string | null
  count: number
  subs: SubBlock[]
}
function byModule(items: readonly TodoItem[]): TopBlock[] {
  const tops = new Map<string | null, Map<string | null, TodoItem[]>>()
  for (const it of items) {
    const subs = tops.get(it.top) ?? new Map<string | null, TodoItem[]>()
    tops.set(it.top, subs)
    const s = subOf(it)
    subs.set(s, [...(subs.get(s) ?? []), it])
  }
  const rank = (id: string | null) => (id === null ? Infinity : (topOrder.value.get(id) ?? 1e6))
  return [...tops]
    .sort((a, b) => rank(a[0]) - rank(b[0]))
    .map(([id, subs]) => ({ id, count: [...subs.values()].reduce((n, l) => n + l.length, 0), subs: [...subs].map(([sid, l]) => ({ id: sid, items: l })) }))
}
interface KindBlock {
  label: string
  items: TodoItem[]
}
function byKind(items: readonly TodoItem[]): KindBlock[] {
  const m = new Map<string, TodoItem[]>()
  for (const it of items) {
    const k = kindLabel(it)
    m.set(k, [...(m.get(k) ?? []), it])
  }
  return [...m].map(([label, l]) => ({ label, items: l })).sort((a, b) => b.items.length - a.items.length)
}

/** 提示按种类合成（同核对卡，hintLines） */
/** 提示按种类合成（同核对卡，hintLines）；键用 HintLine.key（同名的两行——返工的拆分信号与合成的——不串，审核 M5），数写条数 */
const hints = computed(() => hintLines(data.value?.hint ?? []).map(l => ({ key: l.key, label: l.label, items: l.items })))

const GROUPS: readonly Exclude<TodoGroup, 'hint'>[] = ['confirm', 'fix']

// ── 展开状态：打开这一页时按当时的选中定一次（选中模块所在的层与模块展开），之后只由人改（不跳动） ──
const sel = computed(() => desk.selection.value)
const selModule = computed(() => (sel.value?.kind === 'module' ? sel.value.id : null))
const initial = (() => {
  const path = selModule.value ? (idx.value?.pathOf.get(selModule.value) ?? []) : []
  return new Set(path.slice(1, 3).flatMap(id => GROUPS.map(g => `${g}:${id}`)))
})()
const open = ref<Set<string>>(initial)
const isOpen = (k: string) => open.value.has(k)
function toggle(k: string) {
  const next = new Set(open.value)
  if (!next.delete(k)) next.add(k)
  open.value = next
}
/** 按种类：每种先列 8 条 */
const KIND_LIMIT = 8
const hintOpen = ref(false)

/** 单击一条 = 选中那个模块或那一处（不改展开、不滚动） */
function go(it: TodoItem) {
  const t = it.target
  if (!t) return
  if (t.kind === 'module') desk.revealModule(t.id)
  else if (t.kind === 'selection') {
    if (t.selection.kind === 'relation') desk.revealRelation(t.selection.id)
    else if (t.selection.kind === 'module') desk.revealModule(t.selection.id)
    else desk.goTo(t.level, t.selection)
  } else {
    // 对照态的一处（I7 place）：切到对照态、到那一层，再选中那一处（选中键 pair，同 D 的核对卡「在图上 ›」）
    desk.setLens('contrast')
    desk.goTo(t.level, { kind: 'pair', id: t.place })
  }
}
const isSel = (it: TodoItem) => {
  const t = it.target
  const s = sel.value
  if (!t || !s) return false
  if (t.kind === 'module') return s.kind === 'module' && s.id === t.id
  if (t.kind === 'selection') return s.kind === t.selection.kind && 'id' in s && 'id' in t.selection && s.id === t.selection.id
  return s.kind === 'pair' && s.id === t.place
}
const pickModule = (id: string | null) => id && idx.value?.modules.has(id) && desk.revealModule(id)
/**
 * 一条的显示（审核 F6）：模块名（加粗，模板里写）+ 一句话——按模块排时组名是层下一级的模块，组里的条目可能属于它的子模块，所以每条都写自己是哪个模块；
 * 一句话里开头重复的模块名去掉（D 的待确认条目以「<模块名>：…」开头时）
 */
const itemText = (it: TodoItem) => {
  const nm = nameOf(it.module)
  return it.text.startsWith(`${nm}：`) ? it.text.slice(nm.length + 1) : it.text
}

defineExpose({ data })
</script>

<template>
  <div class="todo-page" data-testid="todo-page" :data-sort="filters.todoSort.value">
    <p v-if="!data" class="muted pad">正在加载…</p>
    <p v-else-if="!data.count && !data.hint.length" class="muted pad">都正常：没有要你处理的事。</p>
    <template v-else>
      <section v-for="g in GROUPS" :key="g" class="grp" :data-todo-group="g">
        <template v-if="data[g].length">
          <h4 class="gh">
            {{ TODO_GROUP_LABELS[g] }} · <span class="n">{{ data[g].length }}</span>
          </h4>
          <!-- 按模块：层 → 模块 → 条目 -->
          <ul v-if="filters.todoSort.value === 'module'" class="list">
            <li v-for="t in byModule(data[g])" :key="String(t.id)">
              <button class="row top" :aria-expanded="isOpen(`${g}:${t.id}`)" data-todo-top :data-id="t.id ?? ''" @click="toggle(`${g}:${t.id}`)">
                <span class="caret">{{ isOpen(`${g}:${t.id}`) ? '▾' : '▸' }}</span>
                <span class="nm">{{ nameOf(t.id) }}</span>
                <span class="cnt">{{ t.count }}</span>
              </button>
              <ul v-if="isOpen(`${g}:${t.id}`)" class="list">
                <li v-for="s in t.subs" :key="String(s.id)">
                  <!-- 模块行：单击选中模块；▸ 展开它的条目（层本身的条目直接列） -->
                  <template v-if="s.id !== t.id">
                    <div class="row sub" :class="{ sel: selModule === s.id }" data-todo-module :data-id="s.id ?? ''">
                      <button
                        class="caret"
                        :aria-expanded="isOpen(`${g}:${s.id}`)"
                        :aria-label="isOpen(`${g}:${s.id}`) ? '收起' : '展开'"
                        @click="toggle(`${g}:${s.id}`)"
                      >
                        {{ isOpen(`${g}:${s.id}`) ? '▾' : '▸' }}
                      </button>
                      <button class="nm" :title="`选中 ${nameOf(s.id)}`" @click="pickModule(s.id)"><span class="warn">⚠</span> {{ nameOf(s.id) }}</button>
                      <span class="cnt">{{ s.items.length }}</span>
                    </div>
                    <ul v-if="isOpen(`${g}:${s.id}`)" class="list">
                      <li v-for="it in s.items" :key="it.key">
                        <button class="row item deep" :class="{ sel: isSel(it) }" data-todo-item :data-key="it.key" :title="it.text" @click="go(it)">
                          <b class="mn" data-todo-item-module>{{ nameOf(it.module) }}</b> <span class="tx muted">{{ itemText(it) }}</span>
                        </button>
                      </li>
                    </ul>
                  </template>
                  <ul v-else class="list">
                    <li v-for="it in s.items" :key="it.key">
                      <button class="row item" :class="{ sel: isSel(it) }" data-todo-item :data-key="it.key" :title="it.text" @click="go(it)">
                        <span class="warn">⚠</span> <b class="mn" data-todo-item-module>{{ nameOf(it.module) }}</b>
                        <span class="tx muted">{{ itemText(it) }}</span>
                      </button>
                    </li>
                  </ul>
                </li>
              </ul>
            </li>
          </ul>
          <!-- 按种类：种类 → 条目 -->
          <ul v-else class="list">
            <li v-for="k in byKind(data[g])" :key="k.label">
              <button class="row top" :aria-expanded="!isOpen(`${g}#${k.label}`)" data-todo-kind @click="toggle(`${g}#${k.label}`)">
                <span class="caret">{{ isOpen(`${g}#${k.label}`) ? '▸' : '▾' }}</span>
                <span class="nm">{{ k.label }}</span>
                <span class="cnt">{{ k.items.length }}</span>
              </button>
              <ul v-if="!isOpen(`${g}#${k.label}`)" class="list">
                <li v-for="it in isOpen(`${g}+${k.label}`) ? k.items : k.items.slice(0, KIND_LIMIT)" :key="it.key">
                  <button class="row item" :class="{ sel: isSel(it) }" data-todo-item :data-key="it.key" :title="it.text" @click="go(it)">
                    <span class="warn">⚠</span> <b class="mn">{{ nameOf(it.module) }}</b> <span class="tx muted">{{ itemText(it) }}</span>
                  </button>
                </li>
                <li v-if="k.items.length > KIND_LIMIT && !isOpen(`${g}+${k.label}`)">
                  <button class="row more" @click="toggle(`${g}+${k.label}`)">… 另 {{ k.items.length - KIND_LIMIT }} 个</button>
                </li>
              </ul>
            </li>
          </ul>
        </template>
      </section>
      <!-- 提示：不计入；缺省折成一行 -->
      <section v-if="data.hint.length" class="grp hint" data-todo-group="hint">
        <button class="gh fold" :aria-expanded="hintOpen" @click="hintOpen = !hintOpen">
          <span class="caret">{{ hintOpen ? '▾' : '▸' }}</span
          >提示 · <span class="n">{{ data.hint.length }}</span
          >（不计入）
        </button>
        <p v-if="!hintOpen" class="summary muted" data-todo-hint-summary>
          {{ hints.map(k => `${k.label} ${k.items.length}`).join(' · ') }}
        </p>
        <ul v-else class="list">
          <li v-for="k in hints" :key="k.key">
            <button class="row top" :aria-expanded="isOpen(`hint#${k.key}`)" :data-hint-key="k.key" @click="toggle(`hint#${k.key}`)">
              <span class="caret">{{ isOpen(`hint#${k.key}`) ? '▾' : '▸' }}</span>
              <span class="nm">{{ k.label }}</span>
              <span class="cnt">{{ k.items.length }}</span>
            </button>
            <ul v-if="isOpen(`hint#${k.key}`)" class="list">
              <li v-for="it in isOpen(`hint+${k.key}`) ? k.items : k.items.slice(0, KIND_LIMIT)" :key="it.key">
                <button class="row item" :class="{ sel: isSel(it) }" data-todo-item :data-key="it.key" :title="it.text" @click="go(it)">
                  <b class="mn">{{ nameOf(it.module) }}</b> <span class="tx muted">{{ itemText(it) }}</span>
                </button>
              </li>
              <li v-if="k.items.length > KIND_LIMIT && !isOpen(`hint+${k.key}`)">
                <button class="row more" @click="toggle(`hint+${k.key}`)">… 另 {{ k.items.length - KIND_LIMIT }} 个</button>
              </li>
            </ul>
          </li>
        </ul>
      </section>
    </template>
  </div>
</template>

<style scoped>
.todo-page {
  padding: 0 0 12px;
}

.pad {
  margin: 0;
  padding: 8px 14px;
}

.muted {
  color: var(--text-3);
}

.grp {
  margin-top: 6px;
}

.gh {
  margin: 6px 0 2px;
  padding: 0 14px;
  font-size: 12px;
  font-weight: 500;
  color: var(--text-2);
}

.gh .n {
  font-variant-numeric: tabular-nums;
}

.gh.fold {
  display: flex;
  align-items: center;
  gap: 2px;
  width: 100%;
  padding: 2px 8px;
  border: none;
  background: none;
  text-align: left;
}

.summary {
  margin: 2px 0 0;
  padding: 0 14px 0 26px;
  font-size: 12px;
  line-height: 1.6;
}

.list {
  list-style: none;
  margin: 0;
  padding: 0;
}

.row {
  display: flex;
  align-items: center;
  gap: 4px;
  width: 100%;
  min-height: 24px;
  padding: 1px 10px 1px 8px;
  border: none;
  border-radius: 0;
  background: none;
  text-align: left;
  color: var(--text);
  font-size: 12.5px;
  cursor: pointer;
}

.row:hover {
  background: var(--surface-2);
}

.row.sel {
  background: var(--accent-soft);
}

.caret {
  flex: none;
  width: 16px;
  padding: 0;
  border: none;
  background: none;
  font-size: 11px;
  color: var(--text-3);
  text-align: center;
}

.nm {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

button.nm {
  padding: 0;
  border: none;
  background: none;
  color: inherit;
  font-size: inherit;
  text-align: left;
}

.cnt {
  flex: none;
  margin-left: auto;
  font-size: 11.5px;
  font-variant-numeric: tabular-nums;
  color: var(--text-3);
}

.sub {
  padding-left: 22px;
}

.item {
  display: block;
  padding-left: 26px;
  line-height: 1.45;
  white-space: normal;
}

.item .mn,
.item .warn {
  display: inline;
}

.item.deep {
  padding-left: 52px;
}

.item .tx {
  min-width: 0;
  white-space: normal;
}

.mn {
  flex: none;
  font-weight: 500;
}

.warn {
  flex: none;
  color: var(--warning);
}

.more {
  padding-left: 30px;
  color: var(--text-3);
}
</style>
