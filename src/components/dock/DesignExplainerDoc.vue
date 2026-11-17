<script setup lang="ts">
/**
 * 草图里的「图解」标签（R1，ADR-0069；EX-12–EX-15、DL-83；EX-12 第二十五轮修订、EX-20，ADR-0079）：跟着主语——选中非根模块看它的图解；
 * 没有选中模块时非根张看挂载模块的图解，根张或选中设计根看设计图解；模块图解顶部「设计图解 ›」临时看整份设计。
 * 设计里有的优先；没有时模块回落到当前版本的图解并标「当前版本」；都没有给「生成图解」。设计里的图解改了职责或关系后标「可能过期」、给「重新生成」。
 * 生成走对话的一轮（打开对话标签、发出「给 X 生成图解」），结果写进设计目录后随载荷立即显示。
 * iframe 与当前版本的图解同一机制（explainerFrame）：引用按设计的索引解析，单击在草图上选中那个框。
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useDesk } from '@/state/inject'
import { BASIS_CHANGE_TEXT } from '../shared/explainerText'
import { explainerSrcdoc, isExplainerMessage } from './explainerFrame'
import { useRefPeek } from './useRefPeek'

const desk = useDesk()
const ex = desk.designExplainers
const view = computed(() => ex.view.value)
const frame = ref<HTMLIFrameElement | null>(null)
const frameHeight = ref<number | null>(null)
const showChanges = ref(false)
const isDesign = computed(() => view.value?.target === '_design')
const title = computed(() => (view.value ? (isDesign.value ? '设计图解' : `「${ex.nameOf(view.value.target)}」的图解`) : ''))
const html = computed(() => (view.value && view.value.source !== 'none' ? view.value.html : null))
const srcdoc = computed(() =>
  view.value && view.value.source !== 'none' ? explainerSrcdoc(view.value.html, view.value.refs, window.location.origin, { notes: ex.notes.value }) : '',
)
const status = computed(() => (view.value?.source === 'design' ? view.value.status : null))
const staleLine = computed(() => {
  const s = status.value
  if (!s?.stale) return ''
  if (s.gone) return '可能过期 · 模块已不在设计里'
  return s.recorded ? `可能过期 · 设计改了 ${s.changes.length} 处` : '可能过期 · 未记录依据'
})

/** DL-83：生成 / 重新生成——打开对话、锚到这个模块（设计图解不改锚点），发出这一轮 */
function generate(again: boolean) {
  const v = view.value
  if (!v) return
  const d = desk.dialogue
  d.open(isDesign.value ? undefined : v.target)
  const lock = d.state.value.lock
  d.send({ text: ex.request(v.target, again), mode: lock ? 'ask' : 'edit', images: [] })
}

const { peek } = useRefPeek()
onBeforeUnmount(() => peek(null))
function onMessage(e: MessageEvent) {
  if (!frame.value || e.source !== frame.value.contentWindow || !isExplainerMessage(e.data)) return
  if (e.data.type === 'arch:size') {
    frameHeight.value = e.data.height
    return
  }
  const id = e.data.module
  if (e.data.type === 'arch:hover') return peek(id || null)
  // EX-14：引用按设计的索引——选中草图里的那个框（arch:open 同样是选中它，标签随主语跟随）
  if (desk.index.value?.modules.has(id)) desk.readExplainer(id)
}
onMounted(() => window.addEventListener('message', onMessage))
onBeforeUnmount(() => window.removeEventListener('message', onMessage))
</script>

<template>
  <div v-if="view" class="explainer" :data-design-explainer="view.target" :data-source="view.source">
    <div v-if="!isDesign" class="crumb">
      <button class="link" data-testid="explainer-to-design" title="看整份设计的图解；选中或换张后回到主语的图解" @click="ex.showDesign()">设计图解 ›</button>
    </div>
    <div v-else-if="ex.overview.value" class="crumb">
      <button class="link" data-testid="explainer-back" @click="ex.showDesign(false)">‹ 回到「{{ ex.nameOf(ex.subject.value) }}」的图解</button>
    </div>
    <div class="bar">
      <span class="title">{{ title }}</span>
      <span v-if="view.source === 'current'" class="chip" data-testid="explainer-current" title="设计里还没有它的图解，这是当前版本的">当前版本</span>
      <span class="sp" />
      <button v-if="staleLine" class="stale" :aria-expanded="showChanges" data-testid="explainer-maybe-stale" @click="showChanges = !showChanges">
        {{ staleLine }} {{ status?.changes.length ? (showChanges ? '▴' : '▾') : '' }}
      </button>
      <button v-if="staleLine" class="act" data-testid="explainer-regenerate" @click="generate(true)">重新生成</button>
      <button v-if="view.source === 'current'" class="act" data-testid="explainer-generate" title="按设计生成一份，替代当前版本的" @click="generate(false)">
        按设计生成
      </button>
    </div>
    <ul v-if="showChanges && status?.changes.length" class="changes">
      <li v-for="c in status.changes" :key="c.key">
        <span class="kind">{{ BASIS_CHANGE_TEXT[c.kind] }}</span> {{ c.label }}
      </li>
    </ul>
    <iframe
      v-if="html"
      ref="frame"
      :key="`${view.source}:${view.target}`"
      class="frame"
      :title="title"
      sandbox="allow-scripts"
      referrerpolicy="no-referrer"
      :srcdoc="srcdoc"
      :style="{ height: frameHeight === null ? '100%' : `${frameHeight}px` }"
    />
    <div v-else class="empty" data-testid="design-explainer-empty">
      <p class="lead">{{ isDesign ? '这份设计还没有设计图解' : `「${ex.nameOf(view.target)}」还没有图解` }}</p>
      <p class="why">
        {{ isDesign ? '设计图解分三段：改之前 / 改之后 / 怎么变过来，多图少文。' : '图解讲这个模块为什么这样设计，多图少文；设计里与当前版本里都还没有。' }}
      </p>
      <button class="primary" data-testid="explainer-generate" @click="generate(false)">生成图解</button>
    </div>
  </div>
</template>

<style scoped>
.explainer {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
}

.crumb {
  padding: 6px 16px 0;
  font-size: 12px;
  flex: none;
}

.link {
  padding: 0;
  border: 0;
  background: none;
  color: var(--accent);
  cursor: pointer;
  font: inherit;
}

.link:hover {
  text-decoration: underline;
}

.bar {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 16px 0;
  font-size: 12px;
  flex: none;
  min-width: 0;
}

.title {
  color: var(--text-2);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.chip {
  flex: none;
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 0 7px;
  color: var(--text-3);
}

.sp {
  flex: 1;
}

.stale {
  flex: none;
  border: 1px solid var(--warning);
  background: var(--warning-soft);
  color: var(--warning);
  border-radius: 10px;
  padding: 1px 8px;
  font-size: 12px;
}

.act {
  flex: none;
  border: 1px solid var(--border);
  background: var(--bg);
  border-radius: 10px;
  padding: 1px 8px;
  color: var(--text-2);
  font-size: 12px;
}

.act:hover {
  color: var(--accent);
  border-color: var(--accent);
}

.changes {
  margin: 6px 16px 0;
  padding: 6px 12px 8px 28px;
  border-radius: 8px;
  font-size: 12px;
  color: var(--text-2);
  background: var(--bg);
  flex: none;
}

.changes .kind {
  display: inline-block;
  min-width: 1.4em;
  color: var(--warning);
}

.frame {
  flex: none;
  display: block;
  width: 100%;
  min-height: 120px;
  border: none;
  background: var(--surface);
  color-scheme: light dark;
}

.empty {
  padding: 24px 20px;
  font-size: 13px;
  color: var(--text-2);
}

.lead {
  margin: 0 0 6px;
  font-size: 14px;
  font-weight: 600;
  color: var(--text);
}

.why {
  margin: 0 0 12px;
  max-width: 60ch;
}

.primary {
  border: 1px solid var(--accent);
  background: var(--accent);
  color: #fff;
  border-radius: 6px;
  padding: 4px 12px;
  font-size: 12.5px;
}
</style>
