<script setup lang="ts">
/**
 * 任务视角的信息条（TV-10，原型改动点 A3，契约 X5）：从 GIX 深链进来时住在画布列顶上，与版本信息条同一位置、同一套样式——
 * 「◆ 任务视角 · <任务> · 约定 / 实际 · 偏离 n · 架构检查 ✓/✗ · 回到放行门 ↗」。
 * 只读 desk.task.summary，只有「回到放行门」一个出口（深链带来的地址，新标签打开）。
 * 偏离 Claude Code 的地方：Claude Code 没有「从别处进来的工作情境」这一层；这里沿用架构台版本信息条（F-60）的身份区写法，状态用胶囊。
 */
import { computed } from 'vue'
import { useDesk } from '@/state/inject'

const desk = useDesk()
const s = computed(() => desk.task?.summary.value ?? null)
const short = (h: string) => (/^[0-9a-f]{40}$/.test(h) ? h.slice(0, 8) : h)
const range = computed(() => (s.value ? `${short(s.value.base)}..${short(s.value.head)}` : ''))
/** R3（L-89）：约定新建、代码已落在父模块下的模块——不算偏离，合入后说明书补上 */
const plannedNewTitle = computed(() =>
  (s.value?.plannedNewModules ?? []).length
    ? `约定新建的模块，代码已落在父模块下，不算偏离；合入后说明书补上：${s.value!.plannedNewModules.map(m => `${m.name}（在 ${m.parent} 下，${m.files.length} 个文件）`).join('；')}`
    : '',
)
const verdictText = computed(() => (s.value?.verdict === 'green' ? '架构检查 ✓' : s.value?.verdict === 'red' ? '架构检查 ✗' : '架构检查 …'))
const verdictTitle = computed(() =>
  s.value?.verdict === 'green'
    ? '同一份描述下 base 与 head 各算一遍：没有新增违规、环没有增加、没有新增没描述的依赖（契约 X3）'
    : s.value?.verdict === 'red'
      ? `这次新增了 ${s.value.counts.violations} 处违反架构规矩（越层、成环或没描述的依赖），画布上标红`
      : '正在取 base 与 head 的代码事实',
)
</script>

<template>
  <div v-if="s" class="task-bar" data-testid="task-bar" :data-status="s.status" :data-verdict="s.verdict ?? ''">
    <div class="zone who">
      <span class="kind" :title="s.fromGix ? '从 GIX 任务进来' : '任务视角'">◆ 任务视角</span>
      <strong class="name" data-testid="task-name" :title="s.fromGix ? `GIX 任务 ${s.task}（从 GIX 任务进来）` : s.task">{{ s.task }}</strong>
      <span
        class="chip mono"
        data-testid="task-range"
        :title="`实际：${s.base} .. ${s.head}（被描述项目的提交；描述用架构台这一份，I1）${s.baseFromHead ? '；深链没带 base，用 head 的父提交' : ''}`"
        >{{ range }}</span
      >
      <span
        class="chip"
        data-testid="task-landing"
        :title="
          s.hasSketch ? `约定要加 / 改的模块 ${s.counts.agreed} 个；实际改到的模块 ${s.counts.actual} 个` : `没有约定草图；实际改到的模块 ${s.counts.actual} 个`
        "
        >约定 {{ s.hasSketch ? s.counts.agreed : '—' }} / 实际 {{ s.counts.actual }}</span
      >
      <span
        class="chip"
        :class="{ deviation: s.counts.deviations > 0 }"
        data-testid="task-deviations"
        :title="s.hasSketch ? '和约定（草图）对不上的地方，画布上标黄；只提示不拦（契约 X4）' : '没有约定草图，不核偏离'"
        >偏离 {{ s.hasSketch ? s.counts.deviations : '—' }}</span
      >
      <span v-if="s.plannedNewModules.length" class="chip" data-testid="task-planned-new" :title="plannedNewTitle"
        >约定新建 {{ s.plannedNewModules.length }}</span
      >
      <span class="chip" :class="s.verdict ?? 'pending'" data-testid="task-verdict" :title="verdictTitle">{{ verdictText }}</span>
      <span v-if="s.status === 'loading'" class="chip pending">正在取事实…</span>
      <span v-for="e in s.errors" :key="e" class="chip error" data-testid="task-error" :title="e">{{ e }}</span>
    </div>
    <div v-if="s.back" class="zone act">
      <a class="back" :href="s.back" target="_blank" rel="noopener" data-testid="task-back">回到放行门 ↗</a>
    </div>
  </div>
</template>

<style scoped>
.task-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: stretch;
  min-height: 38px;
  font-size: 12.5px;
  background: var(--surface);
  border-bottom: 1px solid var(--border);
}

.zone {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 4px 12px;
  min-width: 0;
}

.zone + .zone {
  border-left: 1px solid var(--border);
}

.who {
  flex: 1 1 260px;
  overflow: hidden;
}

.kind {
  flex: none;
  font-size: 11px;
  font-weight: 600;
  line-height: 18px;
  padding: 0 6px;
  border-radius: 4px;
  color: var(--task-agreed);
  border: 1px solid var(--task-agreed);
  background: var(--task-agreed-bg);
}

.name {
  font-size: 13.5px;
  white-space: nowrap;
}

.chip {
  flex: none;
  font-size: 11.5px;
  line-height: 18px;
  padding: 0 8px;
  border-radius: 10px;
  white-space: nowrap;
  color: var(--text-2);
  background: var(--surface-2);
}

.chip.mono {
  font-family: var(--mono);
}

.chip.deviation {
  color: var(--task-deviation-text);
  background: var(--task-deviation-bg);
}

.chip.green {
  color: var(--diff-added);
  background: var(--diff-added-soft);
}

.chip.red {
  color: #fff;
  background: var(--task-violation);
}

.chip.error {
  max-width: 360px;
  overflow: hidden;
  text-overflow: ellipsis;
  color: var(--task-violation);
  background: var(--surface-2);
}

.back {
  white-space: nowrap;
  color: var(--accent);
  text-decoration: none;
}

.back:hover {
  text-decoration: underline;
}
</style>
