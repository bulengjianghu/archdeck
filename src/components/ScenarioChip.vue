<script setup lang="ts">
/**
 * 场景胶囊（LY-5，ADR-0064；第二十六轮从 PerspectiveSwitch 拆出，三态控件另在 LensSwitch，ADR-0083）：
 * 没有场景时为「场景 ▾」，单击下拉场景列表（与侧栏「场景」页同一组件），选定即进入回放；回放中为「场景名 ✕」，✕ 退出场景（三态不变，V17），
 * 单击名字同样下拉列表换场景。场景名最多 12 字、超出截断，悬停看全名。草图画布下不出现。
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useDesk } from '@/state/inject'
import ScenarioList from './ScenarioList.vue'

const desk = useDesk()
const open = ref(false)
const root = ref<HTMLElement>()
function onDocClick(e: MouseEvent) {
  if (open.value && root.value && !root.value.contains(e.target as Node)) open.value = false
}
onMounted(() => document.addEventListener('mousedown', onDocClick))
onBeforeUnmount(() => document.removeEventListener('mousedown', onDocClick))
/** 场景名最多 12 字 */
const SCENE_MAX = 12
const scene = computed(() => desk.run.scenario.value?.name ?? '')
const sceneShort = computed(() => (scene.value.length > SCENE_MAX ? `${scene.value.slice(0, SCENE_MAX)}…` : scene.value))
</script>

<template>
  <div ref="root" class="scenario-chip">
    <span v-if="scene" class="chip on" data-scene-chip :title="`正在回放：${scene}（单击换场景）`">
      <button class="t" :aria-label="`场景 ${scene}`" :aria-expanded="open" @click="open = !open">{{ sceneShort }}</button>
      <button class="x" title="退出场景（三态不变）" aria-label="退出场景" @click="desk.closeScenario()">
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 4.5l7 7M11.5 4.5l-7 7" /></svg>
      </button>
    </span>
    <button v-else class="chip" data-scene-chip title="场景：选一个，看它这一次怎么走" aria-label="场景" :aria-expanded="open" @click="open = !open">
      <span class="t">场景</span><span class="caret" aria-hidden="true">▾</span>
    </button>
    <ScenarioList v-if="open" class="drop" @picked="open = false" />
  </div>
</template>

<style scoped>
.scenario-chip {
  position: relative;
  display: flex;
  align-items: center;
  gap: 8px;
  flex: none;
}

.drop {
  left: auto;
  right: 0;
}

.chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  max-width: 220px;
  height: 26px;
  padding: 0 8px 0 10px;
  border: 1px solid var(--border);
  border-radius: 7px;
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
