<script setup lang="ts">
/**
 * 画布页头（LY-5、LY-2，ADR-0064）：44px（含 1px 底线），与侧栏项目标题、视图区主语条底线对齐；取代全宽顶栏（LY-1、LY-16）。
 * 常规画布：左起面包屑，回放中紧跟「▶ 场景名 · 第 k 步 ✕」（LY-37）；右侧「代码 ▾」（ADR-0096，取代三态「线」）、「显示 ▾」、⌕、⋯（提交历史、帮助）、视图区开关。
 * 第二十八轮波 3 G（IA-14，高保真 H12）：信息条并进页头，不再另占一行——
 * - 设计的草图 / 持久草图：「<当前张> N 张 ▾」（草图切换，含所在路径）· 只读状态一句 | 「基线 863c ▾」（对比弹层）· ⋯（复制展开指令）· 退出；
 * - 提交版本 / 设计轮次：面包屑照旧，右侧加「对比 … ▾」，「说明与变更清单」进 ⋯。
 * 只发意图：开合是工作区状态（侧栏 LY-3、视图区 LY-12），只由人开合。视图区占满（LY-27）时画布整块收成窄栏、页头不在（LY-28）。
 */
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { isCommitVersion, isIntentVersion, isSketchVersion } from '@/model'
import { useDesk } from '@/state/inject'
import Breadcrumb from './Breadcrumb.vue'
import CodeMenu from './CodeMenu.vue'
import ScenarioChip from './ScenarioChip.vue'
import DisplayMenu from './display/DisplayMenu.vue'
import SearchPalette from './SearchPalette.vue'
import MoreMenu from './MoreMenu.vue'
import CompareItem from './principle/CompareItem.vue'
import ToolIcon from './shared/ToolIcon.vue'
import SketchSwitch from './infobar/SketchSwitch.vue'
import CompareZone from './infobar/CompareZone.vue'
import VersionItems from './infobar/VersionItems.vue'
import { leaveSketch } from './edit/leave'

const search = defineModel<boolean>('search', { required: true })
const desk = useDesk()
const router = useRouter()
const ws = desk.workspace
const e = desk.edit
const ready = computed(() => desk.status.value === 'ready')
const viewsOpen = computed(() => ws.shown.value)
const toggleViews = () => ws.dispatch({ type: 'setCollapsed', collapsed: viewsOpen.value })
/** 版本种类：当前版本为 null；草图（设计的草图、持久草图）、提交、设计轮次 */
const v = desk.version
const mode = v ? (isCommitVersion(v) ? 'commit' : isSketchVersion(v) ? 'sketch' : 'round') : null
const sketching = computed(() => mode === 'sketch' && e.active.value)
/** 只读状态一句（原信息条动作区）：认可后、已实现、已放弃都只读；起草中写改动按哪个口径标出 */
const status = computed(() => e.approval.status.value)
const stateText = computed(() =>
  e.target?.kind !== 'design'
    ? '只读 · 人拥有的长期约束'
    : status.value === 'accepted'
      ? '已认可 · 只读'
      : status.value === 'implemented' || status.value === 'abandoned'
        ? '只读'
        : e.compareMode.value === 'baseline'
          ? '只读 · 改动按基线标出'
          : '只读 · 改动按当前版本标出',
)
/** 版本信息是否齐（原信息条的出现条件） */
const versionReady = computed(() => (!mode ? false : mode === 'commit' ? !!desk.versions.commit.value : !!desk.versions.design.value || isIntentVersion(v)))
const note = ref('')
function flash(text: string) {
  note.value = text
  setTimeout(() => note.value === text && (note.value = ''), 3000)
}
/** 退出：回到进入草图之前的版本（界面不改草图，没有未保存的东西要问） */
function exit() {
  e.exit(true)
  leaveSketch(router, desk.project!)
}
</script>

<template>
  <header class="canvas-head" data-head="canvas" aria-label="画布页头" :class="{ sketch: sketching }">
    <!-- E5（88 N4）：页头放不下时只裁这一段；「退出」与视图区开关在段外，一直看得到 -->
    <div class="head-main">
      <template v-if="sketching && ready">
        <SketchSwitch />
        <span class="ro" data-testid="sketch-readonly" title="只读：草图由智能体通过 CLI / MCP 修改">{{ stateText }}</span>
      </template>
      <template v-else>
        <Breadcrumb v-if="ready" />
        <ScenarioChip v-if="ready && !e.active.value" />
      </template>
      <span class="spacer" />
      <!-- ADR-0096（CV-1）：「代码 ▾」按需画法；草图里置灰写原因（W4-9） -->
      <CodeMenu v-if="ready" />
      <!-- L49、TB-3：「显示 ▾」——没有画布记号的显示设置；有非默认设置时带一个点 -->
      <DisplayMenu v-if="ready && !e.active.value" />
      <CompareZone v-if="ready && mode && versionReady" :mode="mode" />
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
      <MoreMenu :history="!e.active.value">
        <template #default="{ close }">
          <VersionItems v-if="ready && mode && versionReady" :mode="mode" :close="close" @note="flash" />
          <CompareItem v-if="ready" :close="close" />
        </template>
      </MoreMenu>
    </div>
    <template v-if="sketching && ready">
      <span class="vsep" />
      <button class="exit" data-testid="exit-sketch" title="退出草图，回到进入草图之前的版本" @click="exit">退出</button>
    </template>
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
    <span v-if="note" class="note" role="status" data-testid="handoff-copied">{{ note }}</span>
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
}

.canvas-head > * {
  flex-shrink: 0;
}

/* G15：画布很窄时这一段放不下的部分横向裁掉，不压到视图区页头上（下拉、搜索面板向下展开，不受影响）；
   E5：「退出」与视图区开关在段外、不收缩，窄屏也点得到 */
.canvas-head > .head-main {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 6px;
  overflow-x: clip;
}

.head-main > * {
  flex-shrink: 0;
}

.head-main > :deep(.crumbs) {
  flex-shrink: 1;
}

.spacer {
  flex: 1 1 0;
  min-width: 8px;
}

.ro {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  color: var(--text-2);
}

.head-main > .ro {
  flex-shrink: 1;
}

.vsep {
  width: 1px;
  height: 18px;
  background: var(--border);
}

.exit {
  height: 28px;
  padding: 0 10px;
  font-size: 12.5px;
}

.note {
  position: absolute;
  top: calc(100% + 4px);
  right: 12px;
  z-index: 41;
  padding: 3px 10px;
  border-radius: 6px;
  background: var(--surface);
  border: 1px solid var(--border);
  box-shadow: 0 4px 12px rgb(0 0 0 / 10%);
  font-size: 12px;
  white-space: nowrap;
}

.ib {
  width: 28px;
  height: 28px;
  border-radius: 6px;
}
</style>
