<script setup lang="ts">
/**
 * 场景胶囊（LY-5，ADR-0064；第二十七轮 ADR-0092 LY-37 改）：场景只在侧栏「场景」页选，画布页头不再有「场景 ▾」下拉。
 * 只在回放中出现，紧挨面包屑：「▶ 场景名 · 第 k 步 ✕」——单击名字把侧栏切到场景页（侧栏关着就打开），✕ 退出场景（三态不变，V17）。
 * 第 k 步 = 当前帧在本层可见消息里的序号（与时序图标签的进度同一口径，LY-8）；停在开头写「开头」。场景名最多 12 字、超出截断，悬停看全名。草图画布下不出现。
 */
import { computed } from 'vue'
import { useDesk } from '@/state/inject'
import { openSidePage, useSideNav } from './shared/navTab'

const desk = useDesk()
const sideNav = useSideNav()
/** 场景名最多 12 字 */
const SCENE_MAX = 12
const scene = computed(() => (desk.playback.value ? (desk.run.scenario.value?.name ?? '') : ''))
const sceneShort = computed(() => (scene.value.length > SCENE_MAX ? `${scene.value.slice(0, SCENE_MAX)}…` : scene.value))
/** 本层可见消息里的序号（时序图同一口径） */
const step = computed(() => {
  const ci = desk.run.currentIndex.value
  return ci === null ? '开头' : `第 ${ci + 1} 步`
})
const showScenes = () => openSidePage(sideNav, desk, 'scenes')
</script>

<template>
  <span v-if="scene" class="chip on" data-scene-chip :title="`正在回放：${scene}（单击在侧栏场景页看步骤）`">
    <button class="t" :aria-label="`场景 ${scene}`" data-scene-name @click="showScenes">
      ▶ {{ sceneShort }}<span class="step" data-scene-step> · {{ step }}</span>
    </button>
    <button class="x" title="退出场景（三态不变）" aria-label="退出场景" @click="desk.closeScenario()">
      <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 4.5l7 7M11.5 4.5l-7 7" /></svg>
    </button>
  </span>
</template>

<style scoped>
.chip {
  flex: none;
  display: inline-flex;
  margin-left: 10px;
  align-items: center;
  gap: 4px;
  max-width: 300px;
  height: 26px;
  padding: 0 8px 0 10px;
  border: 1px solid var(--border);
  border-radius: 999px;
  background: none;
  color: var(--text-2);
  font-size: 12.5px;
  white-space: nowrap;
}

.chip .t {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  padding: 0;
  border: none;
  background: none;
  color: inherit;
  font-size: 12.5px;
}

.chip .caret {
  color: var(--text-3);
}

.chip.on {
  padding-right: 4px;
  border-color: var(--accent);
  background: var(--accent-soft);
  color: var(--accent);
}

.chip .x {
  width: 18px;
  height: 18px;
  display: grid;
  place-items: center;
  padding: 0;
  border: none;
  border-radius: 4px;
  background: none;
  color: inherit;
  opacity: 0.7;
}

.chip .x:hover {
  opacity: 1;
  background: var(--surface);
}

.chip .x svg {
  width: 12px;
  height: 12px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.5;
}
</style>
