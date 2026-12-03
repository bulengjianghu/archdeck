<script setup lang="ts">
/**
 * 画布视口提示位的一行（IA-87、IA-88，高保真 ① ② ③ ④ ⑥ ⑦ ⑰；R1、R8）：每屏一行——
 * 对比开着写「对比 X → 现在 ✕」；悬停联动写落点（来源段落）；透镜开着写「按原则看：… ✕」；
 * 都没有、在原则页时写覆盖「本层 N 个模块里 M 个关联了原则」（没有链写「—」，不叠覆盖着色）。图例收进「?」（R8）。
 */
import { computed, ref } from 'vue'
import { useDesk } from '@/state/inject'

const desk = useDesk()
const P = desk.principles
const pill = computed(() => P.pill.value)
const ctx = computed(() => desk.workspace.context.value)
const showCoverage = computed(() => !pill.value && (desk.principlePage.value || ctx.value === 'principle' || ctx.value === 'event') && !desk.edit.active.value)
const legend = ref(false)
function close() {
  const p = pill.value
  if (!p) return
  if (p.kind === 'compare') desk.setCompare(null)
  else if (p.kind === 'hover') P.setHover(null)
  else desk.setPrincipleLens(null)
}
</script>

<template>
  <div v-if="pill" class="p-pill lens" data-testid="principle-pill" :data-kind="pill.kind">
    {{ pill.text }}
    <button
      class="x"
      :aria-label="pill.kind === 'compare' ? '退出对比' : pill.kind === 'hover' ? '清除' : '关闭透镜'"
      data-testid="principle-pill-close"
      @click="close"
    >
      ✕
    </button>
  </div>
  <div v-else-if="showCoverage" class="p-pill" data-testid="principle-coverage">
    <template v-if="P.status.value === 'ready' && P.coverage.value"
      >覆盖：{{ P.coverage.value.total }} 个模块里 {{ P.coverage.value.rooted }} 个关联了原则</template
    >
    <template v-else-if="P.status.value === 'loading'">覆盖：正在读…</template>
    <template v-else>覆盖：—（还没有链）</template>
    <button v-if="P.status.value === 'ready'" class="x" aria-label="图例" title="图例" @click="legend = !legend">?</button>
    <div v-if="legend" class="p-legend" role="note">
      <div><span class="sw in" /> 描边：在透镜范围</div>
      <div><span class="sw out" /> 变淡：与透镜无关</div>
      <div><span class="sw add" /> 新增 <span class="sw mod" /> 修改（对比、一次设计）</div>
      <div>⚠ ✕ 贴身记号：原则类核对</div>
    </div>
  </div>
</template>

<style scoped>
.p-pill {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 6px 0 12px;
  border-radius: 999px;
  background: var(--surface);
  border: 1px solid var(--border);
  font-size: 12px;
  color: var(--text);
  box-shadow: 0 1px 2px rgb(15 23 42 / 5%);
  white-space: nowrap;
  align-self: flex-end;
  pointer-events: auto;
}
.p-pill.lens {
  border-color: var(--accent);
  color: #1e4fb0;
  background: #f5f8fe;
}
.x {
  height: 22px;
  padding: 0 6px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;
}
.x:hover {
  background: var(--surface-2);
}
.p-legend {
  position: absolute;
  top: 32px;
  right: 0;
  z-index: 5;
  padding: 8px 10px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 8px;
  box-shadow: 0 8px 24px rgb(0 0 0 / 10%);
  display: grid;
  gap: 4px;
  color: var(--text-2);
}
.sw {
  display: inline-block;
  width: 14px;
  height: 10px;
  border-radius: 3px;
  vertical-align: -1px;
  border: 1px solid var(--border-strong);
}
.sw.in {
  border: 2px solid #1c2330;
}
.sw.out {
  background: #f1f3f6;
  border-color: #e5e8ed;
}
.sw.add {
  background: var(--diff-added-soft);
}
.sw.mod {
  background: var(--diff-changed-soft);
}
</style>
