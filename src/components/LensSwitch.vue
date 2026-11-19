<script setup lang="ts">
/**
 * 三态控件（V17，ADR-0083；取代 PerspectiveSwitch 的「结构 ｜ 交互」视角段与 K9 的事实叠加开关）：「线：主张 ｜ 对照 · N ｜ 事实」。
 * 「对照 · N」的 N 由 props 给（G 接 contrast.counts.places，主张态的对照入口，裁决 39②）；不可用的态（草图、没有代码事实的版本）置灰，悬停写原因。
 * 同一个组件挂在画布页头，视图区占满时挂到视图区页头（LY-28）；草图里视图区占满时不挪，只写「线：主张」（协调者裁定 Q7，用 static）。
 * 只发意图（desk.setLens）。样式取自原型静态页的 .seg（1 号①、7 号②）。
 * 过渡（G 合入时删）：根元素带 class viewpoint、主张 / 事实两段带 data-mode="interaction" / "structure"，给还没迁的 E2E 选择器用。
 */
import { computed } from 'vue'
import { useDesk } from '@/state/inject'
import type { Lens } from '@/state/useDeskState'

const props = defineProps<{ count?: number | null; static?: boolean }>()
const desk = useDesk()
const lens = computed(() => desk.lens.value)
const avail = computed(() => desk.lensAvailable.value)
const LENS_ITEMS: { lens: Lens; label: string; hint: string; legacy?: string }[] = [
  { lens: 'claim', label: '主张', hint: '主张：只画描述里的交互（实线）', legacy: 'interaction' },
  { lens: 'contrast', label: '对照', hint: '对照：看主张与代码事实的差异——对得上的安静画，醒目画无承载、缺段、未解释与违规' },
  { lens: 'fact', label: '事实', hint: '事实：只画代码依赖（虚线）', legacy: 'structure' },
]
const text = (l: Lens, label: string) => (l === 'contrast' && props.count != null ? `${label} · ${props.count}` : label)
const title = (l: Lens, hint: string) => {
  const why = avail.value[l]
  if (why) return `${hint}——不可用：${why}`
  return l === 'contrast' && props.count != null ? `${hint}；本层 ${props.count} 处` : hint
}
</script>

<template>
  <span v-if="static" class="seg lens viewpoint" role="group" aria-label="线" data-lens-static>
    <span class="l">线</span><span class="fixed" :title="avail.contrast ?? undefined">主张</span>
  </span>
  <span v-else class="seg lens viewpoint" role="group" aria-label="线">
    <span class="l">线</span>
    <button
      v-for="it in LENS_ITEMS"
      :key="it.lens"
      :data-lens="it.lens"
      :data-mode="it.legacy"
      :class="{ on: lens === it.lens }"
      :aria-pressed="lens === it.lens"
      :disabled="!!avail[it.lens]"
      :title="title(it.lens, it.hint)"
      @click="desk.setLens(it.lens)"
    >
      {{ text(it.lens, it.label) }}
    </button>
  </span>
</template>

<style scoped>
/* 原型 .seg：描边 7px 圆角，左侧小字「线」，选中段蓝底白字，不可用段灰字灰底 */
.seg {
  display: inline-flex;
  align-items: center;
  flex: none;
  height: 26px;
  box-sizing: border-box;
  border: 1px solid var(--border);
  border-radius: 7px;
  overflow: hidden;
  background: var(--surface);
}

.seg .l {
  padding: 0 6px 0 9px;
  color: var(--text-3);
  font-size: 11.5px;
}

.seg button,
.seg .fixed {
  height: 100%;
  padding: 0 10px;
  border: 0;
  border-left: 1px solid var(--surface-2);
  border-radius: 0;
  background: none;
  color: var(--text-2);
  font-size: 12px;
  white-space: nowrap;
  display: inline-flex;
  align-items: center;
}

.seg button.on,
.seg .fixed {
  background: var(--accent);
  color: #fff;
}

.seg button:disabled {
  color: var(--text-3);
  background: var(--surface-2);
  cursor: not-allowed;
}

.seg button:not(.on, :disabled):hover {
  background: var(--surface-2);
  color: var(--text);
}
</style>
