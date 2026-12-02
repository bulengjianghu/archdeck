<script setup lang="ts">
/**
 * 主语条（LY-7、LY-2）：视图区的页头，44px（含 1px 底线），与侧栏项目标题、画布页头底线对齐。
 * 一行：所在路径（灰）› 名称 + ID + 角色徽标；全页只这一处。右端两个图标按钮「视图区占满」「画布占满」（LY-27，原型 1 号⑨；悬停给文字）。
 * 视图区占满时（画布收成窄栏）「代码 ▾」挪到这里（LY-28，原型 7 号②；ADR-0096 取代三态控件，草图里置灰写原因，W4-9），
 * 对照态时其后是对照画布条（ContrastBar：「本层差异 N 处（成员 M 条）‹ 第 k 处 › · 成员 m / n」，同画布左上角那一份组件、同一份 facts.contrast，原型 7 号②），
 * 再后「Esc 还原」。只读主语、只发意图。
 */
import { computed } from 'vue'
import { useDesk } from '@/state/inject'
import { moduleName } from '@/model'
import { subjectLabel } from './subjectLabel'
import CodeMenu from '../CodeMenu.vue'
import ContrastBar from '../ContrastBar.vue'
import { principleSubject } from '../principle/subject'

const desk = useDesk()
const label = computed(() => {
  const idx = desk.index.value
  const s = desk.subject.value
  if (!idx || !s) return null
  const f = desk.run.frame.value
  const sc = desk.run.scenario.value
  // 第二十六轮走查 G14：与回放胶囊同一写法——分支点之后未定时总数写「≥ N」
  const total = desk.run.scenarioView.value?.messages.length ?? 0
  const step =
    s.kind === 'step' && f && sc
      ? {
          scenario: sc.name,
          label: f.label || `${moduleName(idx, f.from)} → ${moduleName(idx, f.to)}`,
          position: `第 ${desk.run.walked.value} / ${desk.run.path.value?.pending ? '≥ ' : ''}${total} 步`,
        }
      : null
  return subjectLabel(idx, s, step)
})
/** IA-86：原则类主语——名字与灰色编号由原则数据给（副标题在正文第一行，R10） */
const plabel = computed(() => principleSubject(desk.principles, desk.subject.value, desk.project))
const isEvent = computed(() => desk.subject.value?.kind === 'design')
const ws = desk.workspace
const fill = computed(() => ws.state.value.fill)
const sketch = computed(() => desk.edit.active.value)
/** LY-28、原型 7 号②：画布收起时对照计数与逐处导航挂在这里（回放、草图里没有，同画布那一处的条件） */
const contrastHead = computed(() => desk.lens.value === 'contrast' && !desk.playing.value && !sketch.value)
</script>

<template>
  <header class="subject" data-head="views" aria-label="主语">
    <div v-if="plabel" class="st" :title="plabel.name">
      <b class="nm" data-testid="subject-name">{{ plabel.name }}</b>
      <code v-if="plabel.gid" class="id">{{ plabel.gid }}</code>
      <!-- M7：一次设计是临时主语，✕ 回到全部原则 -->
      <button v-if="isEvent" class="ib x-close" data-testid="event-close" title="回到全部原则（Esc）" aria-label="回到全部原则" @click="desk.select(null)">
        ✕
      </button>
    </div>
    <div v-else-if="label" class="st" :title="`${[...label.path, label.name].join(' › ')}（${label.id}）`">
      <span v-if="label.path.length" class="path">{{ label.path.join(' › ') }} ›</span>
      <b class="nm" data-testid="subject-name">{{ label.name }}</b>
      <code class="id">{{ label.id }}</code>
      <span v-if="label.badge" class="tag">{{ label.badge }}</span>
    </div>
    <span v-else class="st" />
    <template v-if="fill === 'view'">
      <CodeMenu />
      <span v-if="contrastHead" class="head-contrast" data-testid="views-contrast-head"><ContrastBar /></span>
      <span class="esc" title="按 Esc 或单击左边的窄栏还原画布">Esc 还原</span>
    </template>
    <button
      class="ib"
      data-fill="view"
      :class="{ on: fill === 'view' }"
      :aria-pressed="fill === 'view'"
      :title="fill === 'view' ? '视图区占满（已开）：再点还原' : '视图区占满：画布收成左边窄栏'"
      :aria-label="fill === 'view' ? '视图区占满（已开）' : '视图区占满'"
      @click="ws.setFill('view')"
    >
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <rect x="2" y="3" width="12" height="10" rx="1.5" />
        <path d="M6 3v10" />
        <path d="M11 6.5L9 8l2 1.5" />
      </svg>
    </button>
    <button class="ib" data-fill="canvas" title="画布占满：收起视图区（专注地图）" aria-label="画布占满（收起视图区）" @click="ws.setFill('canvas')">
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <rect x="2" y="3" width="12" height="10" rx="1.5" />
        <path d="M10 3v10" />
        <path d="M5 6.5L7 8 5 9.5" />
      </svg>
    </button>
  </header>
</template>

<style scoped>
.subject {
  flex: none;
  box-sizing: border-box;
  height: var(--head-h, 44px);
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 8px 0 16px;
  border-bottom: 1px solid var(--border);
  background: var(--surface);
}

.st {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: baseline;
  gap: 8px;
  overflow: hidden;
  white-space: nowrap;
}

/* 第二十六轮走查 G4：名称优先完整显示，路径与 ID 先让位（截断），全称与 ID 在悬停提示里 */
.path {
  flex: 0 100 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: 12.5px;
  color: var(--text-3);
}

.nm {
  flex: 0 1 auto;
  min-width: 2em;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: 13.5px;
  font-weight: 600;
}

.id {
  flex: 0 100 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  font-family: var(--mono);
  font-size: 11.5px;
  color: var(--text-3);
}

.tag {
  flex: none;
  padding: 0 6px;
  border-radius: 4px;
  font-size: 11px;
  background: var(--surface-2);
  color: var(--text-2);
}

.ib {
  flex: none;
  width: 30px;
  height: 30px;
  display: grid;
  place-items: center;
  padding: 0;
  border: none;
  border-radius: 6px;
  background: none;
  color: var(--text-3);
}

.ib:hover {
  background: var(--surface-2);
  color: var(--text);
}

/* 原型 .ic.on：选中的图标按钮浅蓝底蓝字 */
.ib.on {
  background: var(--accent-soft);
  color: var(--accent);
}

/* 原型 7 号 .cnt：页头里的计数条——细描边 7px 圆角、11.5px、不带投影（画布上那一份是浮动胶囊） */
.head-contrast {
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
}

.head-contrast :deep(.contrast-bar) {
  padding: 2px 4px 2px 9px;
  border: 1px solid var(--border);
  border-radius: 7px;
  background: var(--surface);
  box-shadow: none;
  font-size: 11.5px;
  line-height: 20px;
}

.esc {
  flex: none;
  font-family: var(--mono);
  font-size: 11px;
  color: var(--text-3);
  white-space: nowrap;
}

.ib svg {
  width: 16px;
  height: 16px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.5;
}
</style>
