<script setup lang="ts">
/**
 * 画布页头（LY-5、LY-2，ADR-0064）：44px（含 1px 底线），与侧栏项目标题、视图区主语条底线对齐；取代全宽顶栏（LY-1、LY-16）。
 * 左起：面包屑（侧栏开关在竖栏顶格，负责人 2026-11-08 走查），回放中紧跟「▶ 场景名 · 第 k 步 ✕」（LY-37，ADR-0092：场景只在侧栏选，页头不再有「场景 ▾」）；
 * 右侧：三态「线：主张 ｜ 对照 · N ｜ 事实」（V17，ADR-0083）、「显示 ▾」、⌕、⋯（帮助）、视图区开关。
 * 只发意图：开合是工作区状态（侧栏 LY-3、视图区 LY-12），只由人开合。草图画布下面包屑是草图的（各张挂载点，LY-5b），三态只有主张（对照、事实置灰带原因，1-5m），没有场景与显示。
 * 视图区占满（LY-27）时画布整块收成窄栏、页头不在，三态挪到视图区页头（LY-28，SubjectBar）。「对照 · N」的数字由 G 接（contrast.counts.places）。
 */
import { computed } from 'vue'
import { useDesk } from '@/state/inject'
import Breadcrumb from './Breadcrumb.vue'
import LensSwitch from './LensSwitch.vue'
import ScenarioChip from './ScenarioChip.vue'
import DisplayMenu from './display/DisplayMenu.vue'
import SearchPalette from './SearchPalette.vue'
import MoreMenu from './MoreMenu.vue'
import ToolIcon from './shared/ToolIcon.vue'

const search = defineModel<boolean>('search', { required: true })
const desk = useDesk()
const ws = desk.workspace
const ready = computed(() => desk.status.value === 'ready')
const viewsOpen = computed(() => ws.shown.value)
const toggleViews = () => ws.dispatch({ type: 'setCollapsed', collapsed: viewsOpen.value })
/** 裁决 39②、V20（ADR-0087）：「对照 · N 处」的 N = 本层的处数（facts.contrast.counts.places，四处同源）；没有代码事实时不写 */
/** IA-32（ADR-0095，第二十八轮 L-UI）：设计内画布只读——原「＋ 模块 / ＋ 层 / 引用外部模块」撤掉，写草图归智能体（sketch write） */
const places = computed(() => (desk.lens.value === 'claim' ? (desk.facts.contrast.value?.counts.places ?? null) : null))
</script>

<template>
  <header class="canvas-head" data-head="canvas" aria-label="画布页头">
    <Breadcrumb v-if="ready" />
    <ScenarioChip v-if="ready && !desk.edit.active.value" />
    <span class="spacer" />
    <LensSwitch v-if="ready" :count="places" />
    <!-- L49、TB-3：「显示 ▾」——没有画布记号的显示设置；有非默认设置时带一个点 -->
    <DisplayMenu v-if="ready && !desk.edit.active.value" />
    <button
      class="ib"
      data-search-toggle
      :class="{ on: search }"
      title="搜索模块（⌘K）"
      aria-label="搜索模块"
      :aria-expanded="search"
      @click="search = !search"
    >
      <ToolIcon name="search" />
    </button>
    <MoreMenu />
    <button
      class="ib views-toggle"
      :class="{ on: viewsOpen }"
      :aria-pressed="viewsOpen"
      :title="viewsOpen ? '收起视图区（专注地图）' : '展开视图区'"
      aria-label="视图区"
      @click="toggleViews"
    >
      <ToolIcon name="props" />
    </button>
    <SearchPalette v-if="ready" v-model:open="search" />
  </header>
</template>

<style scoped>
.canvas-head {
  position: relative;
  flex: none;
  box-sizing: border-box;
  height: var(--head-h, 44px);
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 0 10px 0 14px;
  border-bottom: 1px solid var(--border);
  background: var(--surface);
  min-width: 0;
  /* G15：画布很窄时右侧控件放不下的部分横向裁掉，不压到视图区页头上（下拉、搜索面板向下展开，不受影响；窄画布退化随 1-10 下一轮） */
  overflow-x: clip;
}

.canvas-head > * {
  flex-shrink: 0;
}

.canvas-head > :deep(.crumbs) {
  flex-shrink: 1;
}

.spacer {
  flex: 1 1 0;
  min-width: 8px;
}

.ib {
  width: 28px;
  height: 28px;
  border-radius: 6px;
}
</style>
