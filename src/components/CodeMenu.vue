<script setup lang="ts">
/**
 * 「代码 ▾」（ADR-0096 决策 1、2，CV-1、CV-2；取代 LensSwitch 的三段切换）：按需的代码画法，三值 关 / 对照 / 只看依赖，默认关——关时画布只画主张。
 * 状态写在按钮上：「代码 ▾ 关」「代码 ▾ 对照 · 94db1ac7」「代码 ▾ 只看依赖 · 94db1ac7」（来源提交，W4-3）。
 * 不可用（草图、没有代码事实的版本）时按钮置灰、旁边写原因（H23，W4-9）。菜单「关」一行下写选中回退的规则（CV-5，H5）。
 * 同一个组件挂在画布页头与视图区占满时的页头。只发意图（desk.code.open）。单击菜单外或 Esc 收起。
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useDesk } from '@/state/inject'
import type { Lens } from '@/state/useDeskState'
import { LENS_REASON_SKETCH } from '@/state/transition'
import { codeSourceText } from '@/state/desk/browse/code'

const desk = useDesk()
const lens = computed(() => desk.lens.value)
const why = computed(() => desk.lensAvailable.value.contrast)
const source = computed(() => codeSourceText(desk.code.source.value))
const ITEMS: { lens: Lens; label: string; hint: string }[] = [
  { lens: 'claim', label: '关', hint: '只看描述' },
  { lens: 'contrast', label: '对照', hint: '差异 + 没写的依赖' },
  { lens: 'fact', label: '只看依赖', hint: '整图画代码依赖' },
]
const label = computed(() => ITEMS.find(i => i.lens === lens.value)!.label)
/** H23：置灰时旁边一句——草图「草图只画主张」，其余「这个版本没有代码事实」；完整原因在悬停里 */
const short = computed(() => (why.value === LENS_REASON_SKETCH ? '草图只画主张' : '这个版本没有代码事实'))
const open = ref(false)
const root = ref<HTMLElement>()
const pick = (l: Lens) => {
  open.value = false
  desk.code.open(l)
}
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
</script>

<template>
  <div ref="root" class="code-menu" data-testid="code-menu" :data-code="why ? 'off' : lens">
    <button
      class="menu-btn"
      data-testid="code-btn"
      :class="{ on: open, active: !why && lens !== 'claim' }"
      :disabled="!!why"
      :aria-expanded="open"
      aria-haspopup="menu"
      :title="why ? `代码画法不可用：${why}` : `代码画法：关时画布只画描述（主张）；对照、只看依赖按需打开${source ? `\n代码事实取自 ${source}` : ''}`"
      @click="open = !open"
    >
      代码 {{ open ? '▴' : '▾' }} {{ why ? '关' : label
      }}<template v-if="!why && lens !== 'claim' && source">
        · <code class="src" data-testid="code-source">{{ source }}</code></template
      >
    </button>
    <span v-if="why" class="why" data-testid="code-why" :title="why">{{ short }}</span>
    <section v-if="open" class="menu" role="menu" aria-label="代码画法">
      <button
        v-for="it in ITEMS"
        :key="it.lens"
        class="item"
        role="menuitemradio"
        :aria-checked="lens === it.lens"
        :data-code-item="it.lens"
        :class="{ on: lens === it.lens }"
        @click="pick(it.lens)"
      >
        <span class="check" aria-hidden="true">{{ lens === it.lens ? '✓' : '' }}</span>
        <span class="name">{{ it.label }}</span>
        <span class="hint">{{ it.hint }}</span>
      </button>
      <p class="rule" data-testid="code-fallback-rule">切回「关」时：有同方向的交互边就选中它；没有就选本层的模块对；两端折叠或不在本层时清空，并说明原因。</p>
      <p v-if="source" class="from">
        代码事实取自 <code>{{ source }}</code>
      </p>
    </section>
  </div>
</template>

<style scoped>
.code-menu {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.menu-btn {
  font-size: 12px;
  padding: 3px 12px;
  border-radius: 8px;
  background: none;
  white-space: nowrap;
}

.menu-btn.on,
.menu-btn.active {
  background: var(--accent-soft);
  color: var(--accent);
  border-color: var(--accent);
}

.menu-btn:disabled {
  color: var(--text-3);
  background: var(--surface-2);
  cursor: not-allowed;
}

.src {
  font-family: ui-monospace, 'SF Mono', Menlo, monospace;
  font-size: 11.5px;
}

.why {
  font-size: 11.5px;
  color: var(--text-2);
  white-space: nowrap;
}

.menu {
  position: absolute;
  top: calc(100% + 6px);
  right: 0;
  z-index: 30;
  width: 260px;
  padding: 6px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  box-shadow: 0 8px 24px rgb(0 0 0 / 12%);
  font-size: 12px;
  color: var(--text);
}

.item {
  display: flex;
  align-items: baseline;
  gap: 6px;
  width: 100%;
  padding: 5px 6px;
  border: none;
  border-radius: 6px;
  background: none;
  text-align: left;
  font: inherit;
  cursor: pointer;
}

.item:hover {
  background: var(--surface-2);
}

.item.on .name {
  color: var(--accent);
  font-weight: 600;
}

.check {
  width: 12px;
  color: var(--accent);
}

.name {
  min-width: 56px;
}

.hint {
  color: var(--text-2);
}

.rule,
.from {
  margin: 6px 6px 0;
  padding-top: 6px;
  border-top: 1px solid var(--border);
  color: var(--text-2);
  font-size: 11.5px;
  line-height: 1.5;
}

.from {
  border-top: none;
  padding-top: 0;
  margin-top: 2px;
}
</style>
