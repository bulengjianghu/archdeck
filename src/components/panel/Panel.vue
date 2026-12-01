<script setup lang="ts">
/**
 * 属性栏的内容：按选中分派（V2，ADR-0012），每种对象的面板都是「头部 + 理解 · 核对 · 相关资料三卡」（V15、PC-1，ADR-0053）。
 * 结构视角：选中的对象，无选中时为当前父模块（根层显示系统）；回放：选中步骤 → 步骤面板，选中场景 → 场景面板，
 * 其他对象的理解卡首节为运行信息（V6）。代码 ▾ 切回关时映射不过去而被清空的选中（CV-5，droppedSelection / droppedReason；只有依赖两端折进同一节点或不在本层时发生）：顶部说明原因。
 * 代码依赖叠加线（K10）→ 代码依赖面板；耦合线（J7）→ 耦合面板；端口（L13）→ 端口面板（K11）。草图画布下（X7，ADR-0025）：描述标签只有草图面板（E3，第二十八轮 1a：下面不再挂阅读面板）。
 * 卡片直接立在画布上（CD-2）：第一张是身份卡（各面板的 `.id-card`，CD-3），粘在属性列滚动区上沿、不随内容滚走（第十八轮走查 4 改回粘顶，ADR-0061；原名称胶囊 CD-4 作废）。
 */
import { computed, provide } from 'vue'
import { useDesk } from '@/state/inject'
import { moduleName } from '@/model'
import ModulePanel from './ModulePanel.vue'
import RelationPanel from './RelationPanel.vue'
import EdgePanel from './EdgePanel.vue'
import SystemPanel from './SystemPanel.vue'
import ActorPanel from './ActorPanel.vue'
import FilePanel from './FilePanel.vue'
import DepPanel from './DepPanel.vue'
import CouplePanel from './CouplePanel.vue'
import PortPanel from './PortPanel.vue'
import CyclePanel from './CyclePanel.vue'
import StratumPanel from './StratumPanel.vue'
import SketchPanel from '../sketch/SketchPanel.vue'
import StepPanel from './StepPanel.vue'
import PairPanel from './PairPanel.vue'
import ContrastPlaces from './ContrastPlaces.vue'
import ScenarioPanel from './ScenarioPanel.vue'
import { PANEL_PART, type PanelPart } from '../shared/panelPart'
import { panelTargetOf, portCheckRowsOf } from './checkRows'

/** 第二十二轮波 2 过渡：住在「描述」标签（原面板全部内容）或「核对」标签（只核对卡）；抽屉已删（LY-16） */
const props = withDefaults(defineProps<{ part?: PanelPart }>(), { part: 'all' })
provide(PANEL_PART, props.part)
const desk = useDesk()
/** V12（第二十六轮修订，ADR-0083）：切到主张态时原选中的代码依赖没有对应的交互边，被清空（其余选中三态都有效） */
const dropped = computed(() => {
  const d = desk.droppedSelection.value
  const idx = desk.index.value
  if (!d || !idx) return null
  if (d.kind === 'dep') {
    const [a, b] = d.id.split('->')
    return `代码依赖 ${moduleName(idx, a)} → ${moduleName(idx, b)}`
  }
  return '选中的对象'
})
/** CV-5（ADR-0096 决策 5）：代码 ▾ 切回「关」时清空的原因——两端折进同一节点 / 一端不在本层 */
const droppedText = computed(() => {
  const why = desk.droppedReason.value
  const what = dropped.value
  if (why === 'same-node') return `切回「关」后，原选中（${what}）的两端在本层折进了同一个节点，没有可选的模块对，已取消选中`
  if (why === 'off-level') return `切回「关」后，原选中（${what}）有一端不在本层，已取消选中——回到上一级或下钻后再看`
  return `切回「关」后，原选中（${what}）没有对应的交互边，已取消选中`
})
const target = computed(() => panelTargetOf(desk))
/**
 * Codex S1（ADR-0093）：「核对」只讲当前主语——没有核对卡的主语（束、参与者、没有实现者的端口）不留空白页，
 * 写一句「这类主语没有核对」并给去处（描述标签里有它的成员或关系）
 */
const NO_CHECK: Partial<Record<NonNullable<ReturnType<typeof panelTargetOf>>['kind'], { what: string; go: string }>> = {
  pair: { what: '选中的是一束（两个节点之间的全部线）', go: '看这束的成员' },
  actor: { what: '选中的是参与者', go: '看它的入口关系' },
  port: { what: '这个端口还没有实现者', go: '看端口的定义与使用者' },
}
const noCheck = computed(() => {
  const t = target.value
  if (props.part !== 'check' || !t || desk.edit.active.value || desk.droppedSelection.value) return null
  if (t.kind === 'port' && portCheckRowsOf(desk, t.id).length) return null
  return NO_CHECK[t.kind] ?? null
})
</script>

<template>
  <div class="panel" :class="{ 'part-check': part === 'check' }" :data-part="part">
    <SketchPanel v-if="desk.edit.active.value && part !== 'check'" />
    <p v-if="desk.edit.active.value && part === 'check'" class="run-note" role="note">草图的核验在「描述」标签的草图面板里</p>
    <p v-if="dropped && !desk.edit.active.value" class="dropped" role="note" data-testid="dropped-note" :data-reason="desk.droppedReason.value ?? undefined">
      {{ droppedText }}
    </p>
    <!-- V24（ADR-0087）：对照态的「核对」先列本层的处（原型 2 号⑦、12 号⑧），与页头、画布、矩阵同一份结果 -->
    <ContrastPlaces v-if="part === 'check' && desk.lens.value === 'contrast' && !desk.playing.value && !desk.edit.active.value" />
    <p v-if="noCheck" class="run-note no-check" role="note" data-testid="no-check">
      {{ noCheck.what }}，这类主语没有核对。<button class="link" data-testid="no-check-go" @click="desk.workspace.showView('description')">
        {{ noCheck.go }} › 描述
      </button>
    </p>
    <template v-if="dropped && !desk.edit.active.value" />
    <!-- E3（第二十八轮 1a）：草图检视器下面不再挂阅读面板——描述标签里草图面板就是全部，阅读内容是重复的 -->
    <template v-else-if="desk.edit.active.value && part !== 'check'" />
    <template v-else-if="target">
      <!-- 回放中的步骤 / 场景面板（V6；第二十二轮波 4 起不再是运行视角特化：同一个分派） -->
      <StepPanel v-if="target.kind === 'step'" :key="`st:${target.id}`" />
      <ScenarioPanel v-else-if="target.kind === 'scenario'" :key="`sc:${target.id}`" />
      <template v-else>
        <FilePanel v-if="target.kind === 'file'" :key="`f:${target.id}`" :path="target.id" />
        <DepPanel v-else-if="target.kind === 'dep'" :key="`d:${target.id}`" />
        <CouplePanel v-else-if="target.kind === 'couple'" :key="`c:${target.id}`" />
        <CyclePanel v-else-if="target.kind === 'cycle'" :id="target.id" :key="`y:${target.id}`" />
        <StratumPanel v-else-if="target.kind === 'stratum'" :id="target.id" :key="`s:${target.id}`" />
        <ModulePanel v-else-if="target.kind === 'module'" :id="target.id" :key="`m:${target.id}`" />
        <RelationPanel v-else-if="target.kind === 'relation'" :id="target.id" :key="`r:${target.id}`" />
        <EdgePanel v-else-if="target.kind === 'edge'" :id="target.id" :key="`e:${target.id}`" />
        <ActorPanel v-else-if="target.kind === 'actor'" :id="target.id" :key="`a:${target.id}`" />
        <PortPanel v-else-if="target.kind === 'port'" :id="target.id" :key="`p:${target.id}`" />
        <PairPanel v-else-if="target.kind === 'pair'" :id="target.id" :key="`b:${target.id}`" />
        <SystemPanel v-else />
      </template>
    </template>
  </div>
</template>

<style>
/* LY-13b（第二十二轮波 3）：「描述」里面板头是一行操作——不粘顶、不成卡，名称与 ID 在主语条（多数面板按 usePanelPart 不渲染它们；
   没有引入它的面板用 subject-name / subject-id 两个类，在这里藏起）；「核对」里面板头不出现 */
.panel[data-part='description'] .id-card .subject-name,
.panel[data-part='description'] .id-card .subject-id,
.panel[data-part='check'] .id-card {
  display: none;
}

.panel[data-part='description'] .id-card {
  position: static;
  padding: 0 4px 2px;
  background: none;
  border: 0;
  box-shadow: none;
}

.panel[data-part='description'] .id-card .badges {
  margin-top: 0;
}

.panel .ends {
  font-size: 13.5px;
  font-weight: 400;
}

.panel .ends-label {
  margin-right: 6px;
  font-size: 12px;
  color: var(--text-3);
}

.panel .scenarios {
  margin: 8px 0 0;
  font-size: 12.5px;
  color: var(--text-2);
}

/* 「核对」标签只留核对卡（PanelCard 自己不渲染其余卡；身份卡、设计说明、出处等藏起） */
.panel.part-check > div > :not([data-card='check'], [data-card='summary']):not(:has([data-card='check'], [data-card='summary'])) {
  display: none;
}

/* CD-2：属性列不是面板——底色就是画布（透明），卡片直接立在上面，四周 12、卡间距 12 */
.panel {
  min-height: 100%;
  font-size: 13.5px;
  padding: 10px 10px var(--card-gap) 2px;
}

.panel > :not(.sk-panel) + *,
.panel > div:not(.sk-panel, .id-card) > * + * {
  margin-top: var(--card-gap);
}
/* CD-1、CD-6：身份卡、三卡与其余块都是同一种卡片 */
.panel .id-card,
.panel .card,
.panel .dropped,
.panel .run-note,
.panel .design-section,
.panel .commit-section,
.panel .sk-panel > :is(.skp-checks, .skp-body, .skp-meta) {
  background: var(--card-bg);
  border: 1px solid var(--card-border);
  border-radius: var(--card-radius);
  box-shadow: var(--card-shadow);
}

.panel .dropped {
  margin: 0;
  padding: 10px 14px;
  font-size: 12.5px;
  color: var(--warning);
  background: var(--warning-soft);
}

.panel .run-note {
  margin: 0;
  padding: 10px 14px;
  font-size: 12.5px;
  color: var(--text-2);
}

.panel :is(.design-section, .commit-section) > .head {
  padding: 12px 14px 6px;
}

/* CD-3：身份卡——名称 16px 半粗；ID 等宽灰字与徽标；动作另起一行；粘在属性列滚动区上沿、不随内容滚走（第十八轮走查 4，ADR-0061），其后的卡片从它底下滚过；右上角留给 ×（DeskView） */
.panel .id-card {
  position: sticky;
  top: 0;
  z-index: 6;
  padding: 9px 34px 9px 14px;
}

.panel .id-card h2 {
  font-size: 16px;
  font-weight: 600;
}

.panel .id-card .badges {
  margin-top: 2px;
}

.panel .id-card .acts {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 5px;
}

.panel .id-card .acts button {
  font-size: 12px;
  line-height: 18px;
  padding: 0 9px;
  color: var(--text-2);
  background: none;
  border: 1px solid var(--border);
  border-radius: 7px;
}

.panel .id-card .acts button:hover {
  color: var(--accent);
  border-color: var(--accent);
}

/* CD-4：名称胶囊已作废（ADR-0061）——身份卡粘顶后不再需要 */

.panel h2 {
  margin: 0;
  font-size: 16px;
  line-height: 1.35;
}

/* PC-1：卡片里的节去掉面板级的分隔与边距（清单是一行一个折叠标题） */
.panel .card .section {
  padding: 3px 0;
  border-top: 0;
}

.panel .card .section h3 {
  margin-bottom: 2px;
}

.panel .title {
  display: flex;
  align-items: center;
  gap: 10px;
}

.panel .drill,
.panel .small {
  font-size: 12px;
  padding: 1px 8px;
}

.panel .badges {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-top: 5px;
}

.panel .badges code {
  font-size: 11.5px;
  color: var(--text-3);
}

.panel .badge {
  font-size: 11px;
  padding: 0 7px;
  border-radius: 10px;
  background: var(--surface-2);
  color: var(--text-2);
  border: 1px solid var(--border);
}

.panel .badge.accent {
  background: var(--accent-soft);
  color: var(--accent);
  border-color: transparent;
}

.panel .badge.bad {
  background: var(--danger-soft, var(--warning-soft));
  color: var(--danger);
  border-color: transparent;
}

.panel button.badge.couple {
  font: inherit;
  font-size: 11px;
  cursor: pointer;
}

.panel .badge.warn {
  background: var(--warning-soft);
  color: var(--warning);
  border-color: transparent;
}

.panel ul.plain {
  list-style: none;
  margin: 0;
  padding: 0;
}

.panel .item {
  border: 1px solid var(--border);
  border-radius: 6px;
  margin: 6px 0;
}

.panel .item summary {
  display: flex;
  align-items: baseline;
  gap: 8px;
  padding: 5px 10px;
  cursor: pointer;
}

.panel .item summary .name {
  font-weight: 600;
}

.panel .item summary .id {
  font-size: 11px;
  color: var(--text-3);
}

.panel .item .body {
  padding: 0 10px 10px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.panel .item .meta,
.panel .item .sub {
  font-size: 12px;
  color: var(--text-3);
}

/* CD-6：出处是一枚小号的淡卡 */
.panel .src {
  padding: 6px 12px;
  font-size: 11px;
  word-break: break-all;
  background: var(--card-bg);
  border: 1px solid var(--card-border);
  border-radius: 10px;
  opacity: 0.85;
}

/* ③「需要注意」行单击跳转到位时闪一次（V15b） */
.panel .jump-flash {
  animation: jump-flash 1.2s ease-out;
}

@keyframes jump-flash {
  from {
    background: var(--accent-soft);
  }
}
</style>
