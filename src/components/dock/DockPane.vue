<script setup lang="ts">
/**
 * 视图区（LY-7–LY-12，ADR-0064；ADR-0067）：页头是主语条，其下上下两组标签，组高按分隔比例（LY-10b），分隔可拖。
 * 标签的组与次序由情境的排布表定，不可拖（LY-10e）；下组没有标签时折成一条，只留标签栏与「+」（LY-10f）。
 * 视图标签跟随主语，资料标签不跟随；只读工作区状态、只发意图（desk.workspace.dispatch）。
 * LY-15：内容里的模块引用都带 data-ref-module，悬停时在画布上提示位置（悬停意图，不移动视口），单击即选中。
 * LY-36（ADR-0092）：底部常驻对话条（默认插槽，由项目视图放进来）——收着时只占一条；展开时与标签组按 dialogue.height 分高，
 * 中间一条分隔可拖（比例 0.25–0.75 由状态层夹住，本机记住）。
 */
import { computed, ref } from 'vue'
import { useDesk } from '@/state/inject'
import { docGroupOf } from '@/state/useDeskState'
import DockGroup from './DockGroup.vue'
import SubjectBar from './SubjectBar.vue'
import SayPane from '../say/SayPane.vue'
import { useRefPeek } from './useRefPeek'

const desk = useDesk()
const ws = desk.workspace
/** LY-15：视图里悬停模块引用（data-ref-module），画布上提示它在本层的位置；离开即消失 */
const refPeek = useRefPeek()
/** ADR-0100：开着说一说 / 猜一猜 / 回忆时，主语条与正文换成它（标签组不变，收起即回来） */
const sayOn = computed(() => {
  const s = desk.say.state.value
  return !!(s.session || s.predict || s.recall)
})
/** LY-10f：下组没有标签时折成一条，上组占满、分隔不可拖 */
const stripped = computed(() => ws.state.value.groups[1].tabs.length === 0)
const docsAt = computed(() => docGroupOf(ws.state.value.context))
/** LY-26：下组空、又不是资料组（自由情境只有一组，原型 1 号②）——连那一条也不画 */
const single = computed(() => stripped.value && docsAt.value !== 1)
const flexOf = (gi: number) => (stripped.value ? undefined : { flex: `${gi === 0 ? ws.state.value.split : 1 - ws.state.value.split} 1 0` })
/** LY-36：对话条展开时，标签组与对话条按 dialogue.height 分高 */
const barOpen = computed(() => ws.state.value.dialogue.open)
const groupsFlex = computed(() => (barOpen.value ? { flex: `${1 - ws.state.value.dialogue.height} 1 0` } : undefined))
const barFlex = computed(() => (barOpen.value ? { flex: `${ws.state.value.dialogue.height} 1 0` } : undefined))
const paneEl = ref<HTMLElement>()
function onBarDown(e: PointerEvent) {
  const el = e.currentTarget as HTMLElement
  el.setPointerCapture(e.pointerId)
  const move = (ev: PointerEvent) => {
    const top = groupsEl.value?.getBoundingClientRect().top ?? 0
    const bottom = paneEl.value?.getBoundingClientRect().bottom ?? 0
    if (bottom > top) ws.dispatch({ type: 'setDialogueBar', height: (bottom - ev.clientY) / (bottom - top) })
  }
  const up = () => {
    el.removeEventListener('pointermove', move)
    el.removeEventListener('pointerup', up)
  }
  el.addEventListener('pointermove', move)
  el.addEventListener('pointerup', up)
}

// LY-10b：上下两组的分隔可拖（比例 0.2–0.8 由状态层夹住）
const groupsEl = ref<HTMLElement>()
function onSplitDown(e: PointerEvent) {
  const el = e.currentTarget as HTMLElement
  el.setPointerCapture(e.pointerId)
  const move = (ev: PointerEvent) => {
    const r = groupsEl.value?.getBoundingClientRect()
    if (r && r.height > 0) ws.dispatch({ type: 'setSplit', split: (ev.clientY - r.top) / r.height })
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
  <section ref="paneEl" class="views" aria-label="视图" data-region="views" @mouseover="refPeek.onOver" @mouseleave="refPeek.onLeave">
    <SayPane v-if="sayOn" />
    <SubjectBar v-else />
    <div v-show="!sayOn" ref="groupsEl" class="groups" :style="groupsFlex">
      <template v-for="(g, gi) in ws.state.value.groups" :key="gi">
        <template v-if="gi === 0 || !single">
          <div
            v-if="gi > 0 && !stripped"
            class="gsplit"
            role="separator"
            aria-orientation="horizontal"
            aria-label="拖动调整上下组高度"
            @pointerdown="onSplitDown"
          />
          <div v-else-if="gi > 0" class="gline" />
          <DockGroup :group="g" :gi="gi" :count="stripped ? 1 : 2" :docs="gi === docsAt" :strip="gi > 0 && stripped" :style="flexOf(gi)" />
        </template>
      </template>
    </div>
    <div
      v-if="barOpen && $slots.default"
      class="bsplit"
      role="separator"
      aria-orientation="horizontal"
      aria-label="拖动调整对话高度"
      data-dialogue-split
      @pointerdown="onBarDown"
    />
    <div v-if="$slots.default" class="bar" :class="{ open: barOpen }" :style="barFlex"><slot /></div>
  </section>
</template>

<style scoped>
.views {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  background: var(--surface);
}

.groups {
  position: relative;
  flex: 1 1 0;
  display: flex;
  flex-direction: column;
  min-height: 0;
}

/* 上下两组之间只画 1px 线；拖拽的命中区在线两侧透明扩展，不占可见高度 */
.gsplit {
  position: relative;
  z-index: 3;
  flex: none;
  height: 1px;
  cursor: row-resize;
  background: var(--border);
}

.gsplit::after {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  top: -4px;
  bottom: -4px;
}

.gsplit:hover {
  background: var(--border-strong);
}

/* LY-36：对话条——收着只占自己的高度；展开时按比例分高 */
.bar {
  flex: none;
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.bar.open {
  min-height: 120px;
}

.bsplit {
  position: relative;
  z-index: 3;
  flex: none;
  height: 0;
  cursor: row-resize;
}

.bsplit::after {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  top: -4px;
  bottom: -4px;
}

.bsplit:hover + .bar {
  box-shadow: inset 0 1px 0 var(--border-strong);
}

/* LY-10f：下组折成一条时与上组之间仍是 1px 线，但不可拖 */
.gline {
  flex: none;
  height: 1px;
  background: var(--border);
}
</style>
