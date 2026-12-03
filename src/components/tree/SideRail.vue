<script setup lang="ts">
/**
 * 侧栏竖栏（LY-3、LY-4，负责人 2026-11-08 走查；第二十七轮 ADR-0092 LY-31）：最左边一条 44px 竖栏，侧栏收起时它还在。
 * 顶部 44px 一格放侧栏开关（底线与三区页头的线连成一条，LY-2），下面自上而下是「模块」「场景」「文件」三页的图标，悬停显示名称；
 * 草图编辑时末尾多「改动」（含认可后的任务单，Q8；原视图区下组常驻的「改动」资料标签搬到这里），「场景」不可用。
 * 「改动」挂改动项数。「待办」页与它的徽标已删除（W4 A1，底稿 §14.4）：要人处理的在 GIX「等你」，画布角标给去处。
 * 点当前页的图标收起侧栏；点另一页的图标展开侧栏并切到那一页（只由人开合，LY-3）。只发意图：开合是工作区状态，页属于界面（SIDE_NAV）。
 */
import { computed } from 'vue'
import { useDesk } from '@/state/inject'
import { useSideNav, type SidePage } from '../shared/navTab'
import ToolIcon from '../shared/ToolIcon.vue'

const desk = useDesk()
const ws = desk.workspace
const { page } = useSideNav()
const open = computed(() => ws.state.value.sidebar.open)
const ready = computed(() => desk.status.value === 'ready')
const sketching = computed(() => desk.edit.active.value)
/** IA-36（ADR-0095；SPEC 第 2 节）：浏览——模块 / 场景 / 原则（IA-86）/ 设计 / 文件；设计里——模块 / 设计 / 改动（认可后叫任务单）/ 文件 */
const PAGES = computed<{ key: SidePage; label: string }[]>(() =>
  sketching.value
    ? [
        { key: 'modules', label: '模块' },
        { key: 'design', label: '设计' },
        { key: 'changes', label: desk.edit.approval.taskMode.value ? '任务单' : '改动' },
        { key: 'files', label: '文件' },
      ]
    : [
        { key: 'modules', label: '模块' },
        { key: 'scenes', label: '场景' },
        // IA-86（第二十九轮，SPEC §1）：原则——与模块、场景并列
        { key: 'principles', label: '原则' },
        { key: 'design', label: '设计' },
        { key: 'files', label: '文件' },
      ],
)
/** 竖栏徽标：改动 = 改动项数；认可后任务单 = 待做数（SPEC 第 2 节）；0 不画 */
const badge = (k: SidePage): number =>
  k !== 'changes' ? 0 : desk.edit.approval.taskMode.value ? (desk.edit.approval.tasks.value?.counts.todo ?? 0) : desk.edit.changes.items.value.length
const disabled = (k: SidePage) => !ready.value || (k === 'scenes' && desk.edit.active.value)
const title = (k: SidePage, label: string) => (k === 'scenes' && desk.edit.active.value ? '场景（草图编辑时不可用）' : label)
const toggle = () => ws.dispatch({ type: 'setSidebar', open: !open.value })
function pick(k: SidePage) {
  if (open.value && page.value === k) {
    ws.dispatch({ type: 'setSidebar', open: false })
    return
  }
  page.value = k
  if (!open.value) ws.dispatch({ type: 'setSidebar', open: true })
}
</script>

<template>
  <nav class="side-rail" aria-label="侧栏页" data-region="rail">
    <div class="top" data-head="rail">
      <button class="ri side-toggle" :class="{ on: open }" :aria-pressed="open" :title="open ? '收起侧栏' : '展开侧栏'" aria-label="侧栏" @click="toggle">
        <ToolIcon name="nav" />
      </button>
    </div>
    <button
      v-for="p in PAGES"
      :key="p.key"
      class="ri page"
      :class="{ on: open && page === p.key }"
      :aria-pressed="open && page === p.key"
      :aria-label="p.label"
      :title="title(p.key, p.label)"
      :disabled="disabled(p.key)"
      :data-rail="p.key"
      @click="pick(p.key)"
    >
      <ToolIcon :name="p.key" />
      <span v-if="ready && badge(p.key)" class="count" :class="p.key" data-rail-count>{{ badge(p.key) }}</span>
    </button>
  </nav>
</template>

<style scoped>
.side-rail {
  flex: none;
  width: 44px;
  display: flex;
  flex-direction: column;
  align-items: center;
  min-height: 0;
  background: var(--surface);
  border-right: 1px solid var(--border);
}

.top {
  flex: none;
  box-sizing: border-box;
  width: 100%;
  height: var(--head-h, 44px);
  display: grid;
  place-items: center;
  border-bottom: 1px solid var(--border);
}

.ri {
  position: relative;
  width: 32px;
  height: 32px;
  display: grid;
  place-items: center;
  padding: 0;
  border: none;
  border-radius: 7px;
  background: none;
  color: var(--text-3);
}

.ri.page {
  margin-top: 6px;
}

.ri:hover:not(:disabled) {
  color: var(--text);
  background: var(--surface-2);
}

.ri.on {
  color: var(--text);
  background: var(--surface-3);
}

.ri:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}

.ri :deep(.tool-icon) {
  width: 17px;
  height: 17px;
}

.count {
  position: absolute;
  top: -3px;
  right: -6px;
  min-width: 14px;
  padding: 0 3px;
  border-radius: 7px;
  font-size: 10px;
  line-height: 14px;
  background: var(--accent);
  color: var(--surface);
  font-variant-numeric: tabular-nums;
}
</style>
