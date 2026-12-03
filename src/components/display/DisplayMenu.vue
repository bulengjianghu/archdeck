<script setup lang="ts">
/**
 * 「显示 ▾」菜单（L49，ADR-0056；第二十八轮 IA-13，ADR-0095）：只放**没有画布记号的设置**——有记号的开关（关系类型、不稳定度、热度与口径、组装、
 * 只引类型、细分模块级 / 外部）都在图例（IA-11、IA-12），一个开关只出现在一处：
 * - 回放时交互关系的显示方式（V8；回放外也能先设好）；
 * - 边界节点、只看现状（隐藏目标态）；
 * - 只看交互使用、只看未解释：按现有情境条件出现（事实态、有代码事实，L21），是人的聚焦手段。
 * 这几个筛选打开后由画布右上那一条筛选痕迹显示并能恢复（IA-7②）。
 * 按钮不带摘要（TB-3）：有非默认设置时按钮右上角一个点，悬停列出。单击菜单外或 Esc 收起。
 * 开关读写视图状态（desk.toggles）与显示偏好（useStructurePrefs，画布同读），不进 URL。
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useDesk } from '@/state/inject'
import { useStage } from '../stage/useStageDisplay'
import { useStructurePrefs } from './useDisplayPrefs'
import { MODES, MODE_HINT, MODE_LABEL } from './labels'
import type { StructureFilter } from '@/state/desk/browse/facts'

const desk = useDesk()
const stage = useStage()
const sp = useStructurePrefs(desk.project)
const run = computed(() => desk.playing.value)
const structure = computed(() => desk.lens.value === 'fact' && !desk.playing.value)

const open = ref(false)
const root = ref<HTMLElement>()
const onDoc = (e: MouseEvent) => {
  if (open.value && root.value && !root.value.contains(e.target as Node)) open.value = false
}
const onKey = (e: KeyboardEvent) => {
  if (open.value && e.key === 'Escape') {
    e.stopPropagation()
    open.value = false
  }
}
onMounted(() => {
  document.addEventListener('mousedown', onDoc)
  window.addEventListener('keydown', onKey, true)
})
onBeforeUnmount(() => {
  document.removeEventListener('mousedown', onDoc)
  window.removeEventListener('keydown', onKey, true)
})

// ── 结构筛选（L21：只适用于结构视角，有代码事实时）──
const facts = computed(() => desk.facts.status.value === 'ready' && !!desk.facts.structure.value?.facts)
const invokesOnly = computed({ get: () => sp.prefs.value.invokesOnly, set: sp.setInvokesOnly })
const uncoveredOnly = computed({ get: () => sp.prefs.value.uncoveredOnly, set: sp.setUncoveredOnly })
const filter = computed<StructureFilter>(() => ({ typeOnly: sp.prefs.value.typeOnly, invokesOnly: invokesOnly.value, uncoveredOnly: uncoveredOnly.value }))
/** 按某个开关的取值算收起的条数（其余开关按当前取值） */
const hiddenWith = (patch: Partial<StructureFilter>) => desk.facts.structureDisplay({ ...filter.value, ...patch })?.hidden ?? null
const valueCount = computed(() => hiddenWith({ invokesOnly: true })?.value ?? 0)
const coveredCount = computed(() => hiddenWith({ uncoveredOnly: true })?.covered ?? 0)

/** TB-3：非默认的设置（只算菜单里的这几项），有就在按钮上加一个点 */
const summary = computed(() => {
  const t = desk.toggles
  return [
    stage.mode.value === 'hide' ? '' : `回放时交互关系：${MODE_LABEL[stage.mode.value]}`,
    t.showBoundaries ? '' : '无边界节点',
    t.currentOnly ? '只看现状' : '',
    desk.principles.showUnrooted.value ? '标出没关联原则的模块' : '',
    structure.value && invokesOnly.value ? '只看交互使用' : '',
    structure.value && uncoveredOnly.value ? '只看未解释' : '',
  ].filter(Boolean)
})
</script>

<template>
  <div ref="root" class="display-menu">
    <button
      class="menu-btn"
      :class="{ on: open }"
      :aria-expanded="open"
      aria-haspopup="true"
      :title="`显示设置（没有画布记号的开关；有记号的开关在图例上）${summary.length ? `\n非默认：${summary.join(' · ')}` : ''}`"
      @click="open = !open"
    >
      显示 ▾<span v-if="summary.length" class="dot" data-testid="display-summary" :data-summary="summary.join(' · ')" aria-hidden="true" />
    </button>
    <section v-if="open" class="menu" role="menu" aria-label="显示">
      <div class="setting" role="group" aria-label="交互关系">
        <span class="setting-label">回放时的交互关系</span>
        <span class="segmented">
          <button
            v-for="m in MODES"
            :key="m"
            :class="{ on: stage.mode.value === m }"
            :aria-pressed="stage.mode.value === m"
            :title="MODE_HINT[m]"
            @click="stage.setMode(m)"
          >
            {{ MODE_LABEL[m] }}
          </button>
        </span>
      </div>
      <div v-if="run" class="info" title="回放中舞台不受边界节点、只看现状、关系类型筛选与代码事实影响；退出场景后恢复">ⓘ 场景中显示全部节点与关系类型</div>
      <template v-else>
        <hr class="sep" />
        <label class="check" title="边界节点：排在父模块框与系统框之间的虚线框（L4）"
          ><input v-model="desk.toggles.showBoundaries" type="checkbox" aria-label="边界节点" /> 边界节点</label
        >
        <label class="check" title="status 为目标态的模块及其后代不显示（L7）；隐藏时画布右上的筛选痕迹计数、可恢复"
          ><input v-model="desk.toggles.currentOnly" type="checkbox" aria-label="只看现状" /> 只看现状<span class="hint">（隐藏目标态）</span></label
        >
        <!-- 第二十九轮 V3：没关联任何结论的模块挂「无原则」记号（只在有原则链时出现） -->
        <label v-if="desk.principles.status.value === 'ready'" class="check" title="没有任何结论落到这个模块（含祖先），在它右上角挂「无原则」"
          ><input v-model="desk.principles.showUnrooted.value" type="checkbox" aria-label="没关联原则的模块" data-testid="show-unrooted" />
          没关联原则的模块<span class="hint">（标「无原则」）</span></label
        >
        <template v-if="structure && facts">
          <label class="check" title="只画交互使用档的束，值使用也收起（聚焦时用）；收起时画布右上的筛选痕迹计数、可恢复">
            <input v-model="invokesOnly" type="checkbox" role="switch" aria-label="只看交互使用" />
            <span data-testid="value-count"
              >只看交互使用 · <template v-if="invokesOnly">值使用的束 {{ valueCount }} 条已收起</template
              ><span v-else class="hint">打开后收起值使用的束 {{ valueCount }} 条</span></span
            >
          </label>
          <label class="check" title="只画未解释的束：既没有交互覆盖、形态也不是端口实现 / 子类 / 组装（查缺口用）；收起时画布右上的筛选痕迹计数、可恢复">
            <input v-model="uncoveredOnly" type="checkbox" role="switch" aria-label="只看未解释" />
            <span data-testid="uncovered-count"
              >只看未解释 · <template v-if="uncoveredOnly">已解释的束 {{ coveredCount }} 条已收起</template
              ><span v-else class="hint">打开后收起已解释的束 {{ coveredCount }} 条</span></span
            >
          </label>
        </template>
      </template>
    </section>
  </div>
</template>

<style scoped>
.display-menu {
  position: relative;
  min-width: 0;
}

.menu-btn {
  position: relative;
  font-size: 12px;
  padding: 3px 12px;
  border-radius: 8px;
  background: none;
  white-space: nowrap;
}

.menu-btn.on {
  background: var(--accent-soft);
  color: var(--accent);
  border-color: var(--accent);
}

.dot {
  position: absolute;
  top: 3px;
  right: 3px;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--warning);
}

.menu {
  position: absolute;
  top: calc(100% + 6px);
  right: 0;
  z-index: 30;
  min-width: 240px;
  padding: 6px 12px 10px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  box-shadow: 0 8px 24px rgb(0 0 0 / 12%);
  font-size: 12px;
  color: var(--text);
}

.sep {
  margin: 6px 0;
  border: none;
  border-top: 1px solid var(--border);
}

.setting {
  display: flex;
  align-items: center;
  gap: 14px;
  min-height: 26px;
}

.setting-label {
  color: var(--text-2);
  white-space: nowrap;
}

.check {
  display: flex;
  align-items: center;
  gap: 4px;
  white-space: nowrap;
  color: var(--text-2);
  min-height: 24px;
  cursor: pointer;
}

.hint {
  color: var(--text-3);
}

.segmented {
  display: inline-flex;
  border: 1px solid var(--border);
  border-radius: 6px;
  overflow: hidden;
}

.segmented button {
  border: none;
  border-radius: 0;
  background: none;
  padding: 1px 10px;
  font: inherit;
  color: var(--text-2);
  white-space: nowrap;
}

.segmented button + button {
  border-left: 1px solid var(--border);
}

.segmented button.on {
  background: var(--accent-soft);
  color: var(--accent);
  font-weight: 600;
}

.info {
  margin: 2px 0;
  font-size: 11.5px;
  color: var(--text-3);
  cursor: help;
}
</style>
