<script setup lang="ts">
/**
 * 侧栏（LY-3、LY-4，ADR-0064；第二十七轮 ADR-0092 LY-31）：左边是导航——每一页都是「去哪里看」。停靠在画布左边，可收起、可拖宽
 * （开合与宽度是工作区状态、按本机记住，只由人开合）。页头 44px 是项目标题（项目菜单，LY-2，由项目视图摆在侧栏顶上）；其下四页——
 * 模块（树，根行 = 系统，每个模块挂 ⚠N，LY-33）、场景（列表，单击进入回放；回放中先列这个场景的步骤，LY-4c；场景只在这里选，LY-37）、
 * 文件（文件树，行右写所属模块，LY-32）、待办（全项目待办，LY-34）；草图编辑时末尾多「改动」（含认可后的任务单，Q8）。
 * 切页在最左的竖栏（SideRail）；页内第一行是页名，右端「筛选 ▾」（有生效的筛选时带数量），弹层里是这一页的全部筛选
 * （LY-4d：模块页——排序、只看有待办；场景页——范围、类别、发起者；文件页——只看未归属、只看超长；待办页——范围）。
 * 待办页的页名一行另有「待办 N」、排法「按模块 · 按种类」与「…」菜单（复制为 Markdown，Q10）。
 * 页只属于这块界面（SIDE_NAV，由项目视图持有），不进视图状态与 URL；进入回放切到「场景」页、选中文件切到「文件」页（只换页，不开合侧栏）。
 */
import { computed, onBeforeUnmount, onMounted, provide, ref, watch } from 'vue'
import { useDesk } from '@/state/inject'
import { useSideNav } from '../shared/navTab'
import ScenarioList from '../ScenarioList.vue'
import ModuleTree from './ModuleTree.vue'
import StepTree from './StepTree.vue'
import FileTree from './FileTree.vue'
import TodoPage from './TodoPage.vue'
import ChangesTab from './ChangesTab.vue'
import SketchTree from '../sketch/SketchTree.vue'
import ScenarioFilters from './ScenarioFilters.vue'
import { SIDE_FILTERS, activeFilterCount, useSideFilters } from '../shared/sideFilters'
import type { SidePage } from '../shared/navTab'
import { todoShown, useTodo } from './todoSource'

const desk = useDesk()
const { page } = useSideNav()
const playing = computed(() => !!desk.playback.value)
/** LY-4c：回放中场景页先列步骤；「全部场景」换回列表 */
const showList = ref(false)
watch(
  playing,
  on => {
    showList.value = false
    if (on) page.value = 'scenes'
  },
  { immediate: true },
)
/** 选中文件时切到文件页（G14，LY-32） */
watch(
  () => desk.files.selected.value,
  f => {
    if (f) page.value = 'files'
  },
)
/** 离开草图时「改动」页不在了，回到模块页 */
watch(
  () => desk.edit.active.value,
  on => {
    if (!on && page.value === 'changes') page.value = 'modules'
  },
)

/** LY-4d：「筛选 ▾」——模块页（不在草图里）与场景列表才有 */
const filters = useSideFilters()
// 树与场景列表读同一份——没有项目视图提供时也一样
provide(SIDE_FILTERS, filters)
const PAGE_NAME = computed<Record<SidePage, string>>(() => ({
  modules: '模块',
  scenes: '场景',
  files: '文件',
  todo: '待办',
  changes: desk.edit.approval.taskMode.value ? '任务单' : '改动',
}))
const filterPage = computed<SidePage | null>(() => {
  const p = page.value
  if (p === 'modules') return desk.edit.active.value ? null : 'modules'
  if (p === 'scenes') return !desk.edit.active.value && (!playing.value || showList.value) ? 'scenes' : null
  if (p === 'files' || p === 'todo') return p
  return null
})
const filterCount = computed(() => (filterPage.value ? activeFilterCount(filterPage.value, filters) : 0))
/** LY-34：待办页页头的数（= 画布胶囊 = 竖栏徽标） */
const todo = useTodo(desk)
const todoCount = computed(() => todo.project.value?.count ?? 0)
/** LY-35（审核 M4）：页头的数读待办页正在显示的范围（与列表同一个值）；范围是当前层次时数后写「本层」 */
const todoHead = todoShown(desk, filters)
/** Q10：待办页「…」菜单——复制为 Markdown（整份返工清单） */
const moreOpen = ref(false)
const copied = ref(false)
async function copyMarkdown() {
  moreOpen.value = false
  try {
    await navigator.clipboard.writeText(desk.reworkPrompt())
    copied.value = true
    setTimeout(() => (copied.value = false), 1500)
  } catch {
    copied.value = false
  }
}
const popOpen = ref(false)
const popEl = ref<HTMLElement>()
watch(filterPage, () => (popOpen.value = false))
const onDoc = (e: MouseEvent) => {
  if (popEl.value && !popEl.value.contains(e.target as Node)) {
    popOpen.value = false
    moreOpen.value = false
  }
}
onMounted(() => document.addEventListener('mousedown', onDoc))
onBeforeUnmount(() => document.removeEventListener('mousedown', onDoc))
const evoReady = computed(() => desk.evolution.status.value === 'ready')
const heatKind = computed(() => (desk.toggles.heat === 'fixes' ? '缺陷' : '修改'))

// LY-3：右沿可拖宽（200–400 由状态层夹住）
const root = ref<HTMLElement>()
function onResizeDown(e: PointerEvent) {
  const el = e.currentTarget as HTMLElement
  el.setPointerCapture(e.pointerId)
  const move = (ev: PointerEvent) => {
    const left = root.value?.getBoundingClientRect().left ?? 0
    desk.workspace.dispatch({ type: 'setSidebar', width: ev.clientX - left })
  }
  const up = () => {
    el.removeEventListener('pointermove', move)
    el.removeEventListener('pointerup', up)
  }
  el.addEventListener('pointermove', move)
  el.addEventListener('pointerup', up)
}
</script>

<template>
  <nav ref="root" class="side-bar" aria-label="侧栏" data-region="sidebar">
    <div ref="popEl" class="page-head">
      <b class="page-name" data-side-page-name
        >{{ PAGE_NAME[page]
        }}<template v-if="page === 'todo' && todoHead.scope"
          ><span class="todo-n" data-todo-total> {{ todoHead.scope.count }}</span
          ><span v-if="todoHead.level" class="lvl" data-todo-level> · 本层</span></template
        ></b
      >
      <!-- LY-34：待办页的排法（按模块 · 按种类，本机记住） -->
      <span v-if="page === 'todo'" class="sorts" role="group" aria-label="待办的排法">
        <button
          :class="{ on: filters.todoSort.value === 'module' }"
          :aria-pressed="filters.todoSort.value === 'module'"
          data-todo-sort="module"
          @click="filters.todoSort.value = 'module'"
        >
          按模块</button
        ><span class="dot">·</span
        ><button
          :class="{ on: filters.todoSort.value === 'kind' }"
          :aria-pressed="filters.todoSort.value === 'kind'"
          data-todo-sort="kind"
          @click="filters.todoSort.value = 'kind'"
        >
          按种类
        </button>
      </span>
      <button
        v-if="filterPage"
        class="fbtn"
        :class="{ open: popOpen }"
        :aria-expanded="popOpen"
        aria-haspopup="true"
        data-side-filter
        @click="popOpen = !popOpen"
      >
        筛选<template v-if="filterCount">
          · <span class="n" data-filter-count>{{ filterCount }}</span></template
        >
        ▾
      </button>
      <!-- Q10：待办页「…」菜单 -->
      <span v-if="page === 'todo'" class="more-wrap">
        <button
          class="fbtn more"
          :class="{ open: moreOpen }"
          :aria-expanded="moreOpen"
          aria-haspopup="menu"
          title="更多"
          aria-label="待办的更多操作"
          data-todo-more
          @click="moreOpen = !moreOpen"
        >
          {{ copied ? '已复制' : '…' }}
        </button>
        <span v-if="moreOpen" class="mpop" role="menu">
          <button role="menuitem" data-todo-copy :disabled="!desk.rework.value?.items.length" @click="copyMarkdown">复制为 Markdown</button>
        </span>
      </span>
      <div v-if="popOpen && filterPage" class="fpop" role="dialog" aria-label="筛选" data-filter-pop>
        <template v-if="filterPage === 'modules'">
          <div v-if="!playing" class="grp">
            <div class="fl">排序</div>
            <div class="seg" role="group" aria-label="模块排序">
              <button :class="{ on: filters.sort.value === 'order' }" :aria-pressed="filters.sort.value === 'order'" @click="filters.sort.value = 'order'">
                描述顺序
              </button>
              <button
                :class="{ on: filters.sort.value === 'heat' }"
                :aria-pressed="filters.sort.value === 'heat'"
                :disabled="!evoReady"
                :title="evoReady ? `按${heatKind}热度降序（同一父模块下）` : '没有演化事实'"
                @click="filters.sort.value = 'heat'"
              >
                按热度
              </button>
            </div>
          </div>
          <label v-if="todoCount || filters.onlyTodo.value" class="chk">
            <input v-model="filters.onlyTodo.value" type="checkbox" data-only-todo /> 只看有待办 <span class="warn">{{ todoCount }}</span>
          </label>
        </template>
        <template v-else-if="filterPage === 'files'">
          <label class="chk"><input v-model="filters.fileOnlyUnowned.value" type="checkbox" /> 只看未归属</label>
          <label class="chk"><input v-model="filters.fileOnlyLong.value" type="checkbox" /> 只看超长</label>
          <button class="small" title="重新列出源码文件" @click="desk.files.refresh()">刷新文件清单</button>
        </template>
        <template v-else-if="filterPage === 'todo'">
          <div class="grp">
            <div class="fl">范围</div>
            <div class="seg" role="group" aria-label="待办的范围">
              <button
                :class="{ on: filters.todoScope.value === 'all' }"
                :aria-pressed="filters.todoScope.value === 'all'"
                @click="filters.todoScope.value = 'all'"
              >
                全项目
              </button>
              <button
                :class="{ on: filters.todoScope.value === 'level' }"
                :aria-pressed="filters.todoScope.value === 'level'"
                @click="filters.todoScope.value = 'level'"
              >
                当前层次
              </button>
            </div>
          </div>
        </template>
        <ScenarioFilters v-else stacked />
      </div>
    </div>
    <div class="body">
      <template v-if="page === 'scenes' && !desk.edit.active.value">
        <template v-if="playing && !showList">
          <button class="back" data-testid="all-scenes" @click="showList = true">‹ 全部场景</button>
          <StepTree />
        </template>
        <template v-else>
          <button v-if="playing" class="back" @click="showList = false">‹ 这个场景的步骤</button>
          <ScenarioList inline />
        </template>
      </template>
      <FileTree v-else-if="page === 'files'" />
      <TodoPage v-else-if="page === 'todo'" />
      <ChangesTab v-else-if="page === 'changes' && desk.edit.active.value" />
      <SketchTree v-else-if="desk.edit.active.value" />
      <ModuleTree v-else />
    </div>
    <div class="resize" role="separator" aria-orientation="vertical" aria-label="拖动调整侧栏宽度" @pointerdown="onResizeDown" />
  </nav>
</template>

<style scoped>
.side-bar {
  position: relative;
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  min-width: 0;
}

.page-head {
  position: relative;
  flex: none;
  height: 36px;
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 0 8px 0 14px;
}

.page-name {
  flex: none;
  font-weight: 600;
  font-size: 12.5px;
  white-space: nowrap;
}

.page-head > * {
  flex-shrink: 0;
  white-space: nowrap;
}

.lvl {
  font-weight: 400;
  font-size: 11.5px;
  color: var(--text-3);
}

.todo-n {
  color: var(--warning);
  font-variant-numeric: tabular-nums;
}

.sorts {
  display: inline-flex;
  align-items: center;
  margin-left: auto;
  font-size: 12px;
}

.sorts button {
  white-space: nowrap;
  padding: 2px 2px;
  border: none;
  background: none;
  font-size: 12px;
  color: var(--text-2);
}

.sorts button.on {
  color: var(--accent);
  font-weight: 600;
}

.sorts .dot,
.sorts + .fbtn::before {
  color: var(--text-3);
}

.sorts + .fbtn {
  margin-left: 0;
}

.more-wrap {
  position: relative;
}

.fbtn.more {
  margin-left: 0;
  padding: 2px 6px;
}

.mpop {
  position: absolute;
  top: 24px;
  right: 0;
  z-index: 31;
  display: grid;
  min-width: 140px;
  padding: 4px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 8px;
  box-shadow: 0 8px 24px rgb(0 0 0 / 10%);
}

.mpop button {
  padding: 5px 8px;
  border: none;
  border-radius: 5px;
  background: none;
  text-align: left;
  font-size: 12.5px;
  white-space: nowrap;
}

.mpop button:hover:not(:disabled) {
  background: var(--surface-2);
}

.fbtn {
  margin-left: auto;
  padding: 2px 8px;
  border: none;
  border-radius: 6px;
  background: none;
  font-size: 12px;
  color: var(--text-2);
}

.fbtn:hover,
.fbtn.open {
  color: var(--text);
  background: var(--surface-2);
}

.fbtn .n {
  color: var(--accent);
  font-variant-numeric: tabular-nums;
}

.fpop {
  position: absolute;
  top: 34px;
  left: 8px;
  right: 8px;
  z-index: 30;
  display: grid;
  gap: 10px;
  padding: 10px 12px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 9px;
  box-shadow: 0 8px 24px rgb(0 0 0 / 10%);
  font-size: 12.5px;
}

.fl {
  margin-bottom: 4px;
  font-size: 11px;
  color: var(--text-3);
}

.seg {
  display: flex;
  width: 100%;
}

.seg button {
  flex: 1 1 0;
  min-width: 0;
  font-size: 12px;
  border-radius: 0;
  white-space: nowrap;
}

.seg button:first-child {
  border-radius: 6px 0 0 6px;
}

.seg button:last-child {
  border-radius: 0 6px 6px 0;
  margin-left: -1px;
}

.seg button.on {
  position: relative;
  background: var(--accent-soft);
  color: var(--accent);
  border-color: var(--accent);
}

.chk {
  display: flex;
  align-items: center;
  gap: 6px;
}

.warn {
  color: var(--warning);
  font-variant-numeric: tabular-nums;
}

.count {
  margin-left: 4px;
  padding: 0 5px;
  border-radius: 8px;
  font-size: 11px;
  background: var(--accent-soft);
  color: var(--accent);
}

.body {
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
  padding: 0 0 12px;
  font-size: 12.5px;
  scrollbar-width: thin;
}

.back {
  margin: 0 10px 4px;
  padding: 2px 4px;
  border: none;
  background: none;
  font-size: 12px;
  color: var(--accent);
}

.resize {
  position: absolute;
  top: 0;
  right: -3px;
  bottom: 0;
  width: 6px;
  cursor: col-resize;
  z-index: 5;
}

.resize:hover {
  background: linear-gradient(to right, transparent 2px, var(--border-strong) 2px, var(--border-strong) 3px, transparent 3px);
}
</style>
