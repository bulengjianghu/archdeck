<script setup lang="ts">
/**
 * 描述只留四块（PC-14–PC-18，ADR-0093，第二十七轮 4-1）：做什么 / 怎么分 / 守住什么 / 在别处看；底部出处与「让 AI 改描述」。
 * 适用主语：模块、层模块、系统（id = 系统根）。别处已经画得更好的（边界、协作、场景）只给一行和跳转，不再用文字抄一遍。
 * ✓ / ⚠ 只来自机器能查的规则（裁决 35，guards.ts）；「在此设计」在画布右键菜单（C），不在这里。
 */
import { computed, ref } from 'vue'
import { useDesk } from '@/state/inject'
import { excludesOf, moduleName, summaryOf } from '@/model'
import Markdown from './Markdown.vue'
import AdrLink from './AdrLink.vue'
import ModuleWhy from '../principle/ModuleWhy.vue'
import { guardHead, guardRowsOf, ordersOf, splitLayersOf, type SplitLayer } from '@/state/desk/browse/guards'
import { askDialogue, flashBand, useSideJump } from './intents'

const props = defineProps<{ id: string }>()
const desk = useDesk()
const idx = computed(() => desk.index.value!)
const isSystem = computed(() => props.id === idx.value.rootId)
/** IA-22：最近改它的提交次数（演化事实还没读到时为 null，入口不写数） */
const commits = computed(() => (desk.evolution.status.value === 'ready' ? (desk.evolution.moduleOf(props.id)?.changes ?? 0) : null))
const m = computed(() => (isSystem.value ? null : (idx.value.modules.get(props.id) ?? null)))
const name = computed(() => (isSystem.value ? idx.value.model.system.name : moduleName(idx.value, props.id)))

// ── 做什么（PC-14）：一句话职责原样 ──
const summary = computed(() => (m.value ? summaryOf(m.value) : null))
const responsibility = computed(() => (isSystem.value ? (idx.value.model.system.description ?? '') : (m.value?.responsibility ?? '')))
const fullOpen = ref(false)
const showFull = computed(() => !!responsibility.value && !(summary.value && !summary.value.pending && summary.value.text === responsibility.value.trim()))

// ── 怎么分（PC-15）：分层逐层一行；未分层列本级次序规则；原文折叠 ──
const layers = computed(() => splitLayersOf(idx.value, props.id))
const orders = computed(() => ordersOf(idx.value, props.id))
const children = computed(() => idx.value.childrenOf.get(props.id) ?? [])
const abstraction = computed(() => m.value?.abstraction ?? '')
const hasSplit = computed(() => layers.value.length > 0 || children.value.length > 0 || !!abstraction.value)
const rows = computed(() => {
  // 同 order 的层并列一行（ST-9）：显示上逐层一行，并列的标「并列」
  const byOrder = new Map<number, number>()
  for (const l of layers.value) byOrder.set(l.order, (byOrder.get(l.order) ?? 0) + 1)
  return layers.value.map(l => ({ ...l, parallel: (byOrder.get(l.order) ?? 0) > 1 }))
})
const onMap = (l: SplitLayer) => flashBand(desk, props.id, l.module ?? l.key)

// ── 守住什么（PC-16、PC-17） ──
const guards = computed(() => guardRowsOf(idx.value, desk.version ? null : desk.facts.report.value, props.id))
const head = computed(() => guardHead(guards.value))
const MARK = { ok: '✓', violated: '⚠', unchecked: '—' } as const

// ── 在别处看（PC-18） ──
const side = useSideJump()
const excludes = computed(() => (m.value ? excludesOf(m.value).length : 0))
const mayDepend = computed(() => {
  const s = idx.value.stratumOf.get(props.id)
  const own = m.value?.mayDependOn ?? []
  const names =
    s && s.members.length === 1
      ? (s.mayDependOn ?? []).map(d => (idx.value.strata.get(s.parent) ?? []).find(x => x.id === d)?.name ?? d)
      : own.map(x => moduleName(idx.value, x))
  return names
})
const collab = computed(() => {
  if (isSystem.value) return null
  const rows = desk.facts.collaborations(props.id)
  return { in: rows.filter(c => c.dir === 'in').length, out: rows.filter(c => c.dir === 'out').length }
})
const scenarios = computed(() => (isSystem.value ? idx.value.scenarios.size : (idx.value.scenariosOf.get(props.id) ?? []).length))
const toScenes = () => (isSystem.value ? side.scenes('') : side.scenes(props.id))

const src = computed(() => {
  const s = isSystem.value ? idx.value.model.systemSrc : m.value?.src
  return s ? `${s.file}${s.line ? `:${s.line}` : ''}` : null
})
const askRewrite = () => askDialogue(desk, `请改「${name.value}」的描述：`, isSystem.value ? undefined : props.id)
</script>

<template>
  <div class="describe" data-sec="describe">
    <!-- 做什么 -->
    <section class="card dcard" data-card="what" data-sec="purpose">
      <h3 class="dhead">做什么</h3>
      <p v-if="summary || responsibility" class="summary" data-testid="summary">
        {{ summary?.text ?? responsibility }}<span v-if="summary?.pending" class="pending" title="描述没有写 summary：取自职责首句截断（M30）">待提炼</span>
        <button v-if="showFull && !isSystem" class="link full" :aria-expanded="fullOpen" @click="fullOpen = !fullOpen">
          {{ fullOpen ? '收起全文' : '全文 ▸' }}
        </button>
      </p>
      <p v-else class="muted">职责未填写</p>
      <Markdown v-if="fullOpen || (isSystem && responsibility)" class="full-text" :text="responsibility" />
    </section>

    <!-- 怎么分 -->
    <section v-if="hasSplit" class="card dcard" data-card="split" data-sec="split">
      <h3 class="dhead">怎么分</h3>
      <ul v-if="rows.length" class="layers" data-testid="split-layers">
        <li v-for="l in rows" :key="l.key" class="layer" :data-stratum="l.key">
          <div class="l-main">
            <span class="l-name"
              >{{ l.name }}<span class="muted"> · {{ l.members }} 个</span><span v-if="l.parallel" class="tag">并列</span></span
            >
            <span v-if="l.admits" class="l-admits">{{ l.admits }}</span>
          </div>
          <button class="link go" data-testid="split-on-map" @click="onMap(l)">在图上 ›</button>
        </li>
      </ul>
      <template v-else-if="children.length">
        <p class="nostrata muted" data-testid="split-nostrata">
          没有分层 · {{ children.length }} 个子模块<template v-if="orders.length"> · 次序规则 {{ orders.length }} 条</template>
        </p>
        <ul v-if="orders.length" class="orders" data-testid="split-orders">
          <li v-for="o in orders" :key="o.id"><span class="tag">次序</span>{{ o.text }}</li>
        </ul>
      </template>
      <details v-if="abstraction" class="orig" data-testid="split-original">
        <summary>为什么这样分（原文）</summary>
        <Markdown :text="abstraction" />
      </details>
    </section>

    <!-- 守住什么 -->
    <section v-if="guards.length" class="card dcard" data-card="guard" data-sec="invariants">
      <h3 class="dhead">
        守住什么<span class="dsum" data-testid="guard-head">{{ head }}</span>
      </h3>
      <ul class="guards" data-testid="invariants">
        <li v-for="g in guards" :key="g.key" class="guard" :class="g.state" :data-guard="g.state">
          <span class="st">{{ MARK[g.state] }}</span>
          <span class="g-text"
            ><span v-if="g.kind === 'order'" class="tag">次序</span>{{ g.text }}<AdrLink v-if="g.adr !== undefined" :n="g.adr" /><span
              v-if="g.gated"
              class="gated"
              data-testid="guard-gated"
              title="放行门的架构检查（arch gate）判这一条：新增违规会拦下，门上引用的原则就是这一条"
              >进了架构检查</span
            ><span v-if="g.state === 'violated'" class="muted"> · 违规 {{ g.violations }}</span></span
          >
          <button v-if="g.ask" class="link go" data-testid="guard-ask" @click="askDialogue(desk, g.ask, isSystem ? undefined : id)">加检查</button>
        </li>
      </ul>
    </section>

    <!-- 第二十九轮 ⑮：为什么（支撑链，只读；ui-principle 拥有） -->
    <ModuleWhy v-if="!isSystem" :id="id" />

    <!-- 在别处看 -->
    <section class="card dcard" data-card="elsewhere" data-sec="elsewhere">
      <h3 class="dhead">在别处看</h3>
      <ul class="else">
        <li v-if="!isSystem" data-else="boundary">
          <span
            >边界：不负责 {{ excludes }} 项<template v-if="mayDepend.length"> · 可依赖 {{ mayDepend.join('、') }}</template></span
          >
          <button class="link go" data-testid="open-matrix" @click="desk.workspace.showView('matrix')">关系总览 ›</button>
        </li>
        <!-- IA-19：系统（根层）也有关系总览的入口（层头入口在画布，canvas 线） -->
        <li v-if="isSystem" data-else="overview">
          <span>这一层的关系</span>
          <button class="link go" data-testid="open-matrix" @click="desk.workspace.showView('matrix')">关系总览 ›</button>
        </li>
        <!-- CV-8、W4-6（ADR-0096 能力去向）：选中模块时「看代码联系 ›」——切到只看依赖、保留选中；没有代码事实时不出 -->
        <li v-if="!isSystem && !desk.lensAvailable.value.fact && desk.lens.value !== 'fact'" data-else="code">
          <span>代码里的依赖</span>
          <button class="link go" data-testid="open-code-deps" @click="desk.code.open('fact')">看代码联系 ›</button>
        </li>
        <li v-if="collab" data-else="collab">
          <span>协作：入 {{ collab.in }} · 出 {{ collab.out }}</span>
          <button class="link go" data-testid="open-io" @click="desk.workspace.showView('io')">看接口来去 ›</button>
        </li>
        <li data-else="scenes">
          <span>{{ scenarios ? `出现在 ${scenarios} 个场景` : '不在任何场景里' }}</span>
          <button v-if="scenarios" class="link go" @click="toScenes">侧栏 ›</button>
        </li>
      </ul>
    </section>

    <footer class="dfoot">
      <span v-if="src" class="muted">出处 {{ src }}</span>
      <!-- IA-19、IA-22：履历的入口在描述底部，开在预览位（来源是提交记录，只计模块；版本里没有演化事实时不出） -->
      <button v-if="!isSystem && !desk.version" class="link go" data-testid="open-history" @click="desk.workspace.showView('history')">
        最近改它的提交{{ commits === null ? '' : ` ${commits} 次` }} ›
      </button>
      <button class="link go" data-testid="ask-rewrite" @click="askRewrite">让 AI 改描述</button>
    </footer>
  </div>
</template>

<style scoped>
.describe {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.dcard {
  padding: 8px 13px 9px;
}

.dhead {
  display: flex;
  align-items: baseline;
  margin: 0 0 5px;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--text-2);
}

.dsum {
  margin-left: auto;
  font-size: 12px;
  font-weight: 400;
  color: var(--text-3);
}

.summary {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  line-height: 1.45;
}

.pending {
  margin-left: 6px;
  padding: 0 4px;
  font-size: 11px;
  font-weight: 400;
  color: var(--warning);
  border: 1px solid currentColor;
  border-radius: 4px;
}

.full {
  margin-left: 6px;
  font-size: 12px;
  font-weight: 400;
}

.full-text {
  margin-top: 4px;
  font-size: 12.5px;
}

.layers,
.orders,
.gated {
  margin-left: 6px;
  padding: 0 6px;
  border-radius: 999px;
  font-size: 11px;
  color: var(--text-2);
  background: var(--bg);
  border: 1px solid var(--border, rgba(127, 127, 127, 0.3));
  white-space: nowrap;
}

.guards,
.else {
  margin: 0;
  padding: 0;
  list-style: none;
}

.layer,
.guard,
.else li {
  display: flex;
  gap: 8px;
  align-items: baseline;
  padding: 4px 0;
  font-size: 12.5px;
  border-top: 1px solid var(--border);
}

.layer:first-child,
.guard:first-child,
.else li:first-child {
  border-top: 0;
}

.l-main,
.g-text {
  flex: 1;
  min-width: 0;
}

.l-name {
  font-weight: 600;
}

.l-admits {
  display: block;
  color: var(--text-2);
}

.go {
  flex: none;
  margin-left: auto;
  white-space: nowrap;
}

.tag {
  margin: 0 6px 0 0;
  padding: 0 5px;
  font-size: 11px;
  color: var(--text-2);
  background: var(--surface-2, #f1f3f6);
  border-radius: 4px;
}

.l-name .tag {
  margin-left: 6px;
}

.orders li {
  padding: 2px 0;
  font-size: 12.5px;
}

.nostrata {
  margin: 0 0 4px;
  font-size: 12.5px;
}

.orig {
  margin-top: 6px;
  font-size: 12.5px;
}

.orig summary {
  color: var(--text-2);
  cursor: pointer;
}

.st {
  flex: none;
  width: 14px;
  color: var(--text-3);
}

.ok .st {
  color: var(--rel-streams, #2e8b57);
}

.violated .st {
  color: var(--warning);
}

.dfoot {
  display: flex;
  align-items: baseline;
  padding: 0 4px;
  font-size: 12px;
}
</style>
