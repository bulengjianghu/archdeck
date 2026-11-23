<script setup lang="ts">
/**
 * IO（ADR-0085）：输入输出的端口行——只呈现 ioProjection 的结果，只发意图（选中、悬停、定位），不持有主语（ADR-0080）。
 * IO-7：左入右出，方向由左右位置给出，端口一端不画箭头；端口行最大宽度约 720 px、左对齐（03 Q6）；伪端口虚线框、标「表面未描述」。
 * 本地只有「哪些折叠的一方展开了」这一项界面态（点开展开，主语变了清空）。样式值取自原型 html/DrillIO.html、LayerIO.html。
 */
import { computed, ref, watch } from 'vue'
import type { IoGroup, IoLayerRow, IoParty, IoPortRow, IoProjection, RelationType } from '@/model'

/** 选中 / 悬停对象的形状（视图状态层 Selection 的子集） */
export interface IoTarget {
  kind: string
  id: string
}

const props = defineProps<{
  projection: IoProjection
  /** 当前选中（画布与这里是同一个选中对象） */
  selection: IoTarget | null
  /** 统一悬停通道当前的对象（画布上的悬停也会亮到这里） */
  hover: IoTarget | null
  /** IO-5：选中端口时这一行与它所在的组（desk.facts.ioFocus）；没有选中端口为 null */
  focus?: { row: IoPortRow; group: IoGroup } | null
}>()
const emit = defineEmits<{
  select: [target: IoTarget]
  hover: [target: IoTarget | null]
  locate: [target: { rows: string[]; pairs: string[]; note: string }]
}>()

const open = ref(new Set<string>())
watch(
  () => [props.projection.kind, props.projection.module],
  () => (open.value = new Set()),
)
const toggle = (k: string) => {
  const s = new Set(open.value)
  if (s.has(k)) s.delete(k)
  else s.add(k)
  open.value = s
}

const typeClass = (types: readonly RelationType[]) => (types.length === 1 ? `rel-${types[0]}` : 'rel-mixed')
const TYPE_TEXT: Record<RelationType, string> = { queries: '查询', commands: '委托', notifies: '通知', streams: '流', calls: '未分类' }
const partyTitle = (p: IoParty, dir: '入' | '出') =>
  [p.name, p.sideLabel, p.folded ? `${p.ends.length} 个模块` : '', `${dir} ${p.relations.length}`, p.types.map(t => TYPE_TEXT[t]).join('、')]
    .filter(Boolean)
    .join(' · ')

const mod = computed(() => (props.projection.kind === 'module' ? props.projection : null))
const lay = computed(() => (props.projection.kind === 'layer' ? props.projection : null))

/** IO-5：选中的端口（这张图里有它时） */
/** IO-5：选中端口的来去方由视图状态层给（desk.facts.ioFocus），这里只呈现 */
const focus = computed(() => (mod.value ? (props.focus ?? null) : null))
const dimRow = (r: IoPortRow) => !!focus.value && focus.value.row.key !== r.key
const dimGroup = (g: IoGroup) => !!focus.value && focus.value.group !== g
const hovered = (kind: string, id: string | null | undefined) => !!id && props.hover?.kind === kind && props.hover.id === id
const pairHovered = (p: IoParty) => hovered('pair', p.pair)

const portTarget = (r: IoPortRow): IoTarget => ({ kind: 'port', id: r.key })
const moduleTarget = (r: IoLayerRow): IoTarget | null => (r.body ? null : { kind: 'module', id: r.module })

const summary = computed(() => {
  const f = focus.value
  if (!f) return ''
  const ins = f.row.callers.map(c => `${c.name} ${c.relations.length}`).join(' · ')
  const outs = f.group.calls.map(c => c.name).join(' · ')
  return `选中端口「${f.row.name}」：入 ${f.row.in}${ins ? `（${ins}）` : ' '}· 出 ${f.group.out}${outs ? `（${outs}）` : ''}`
})

const locateInner = () => {
  const l = lay.value
  if (!l || !l.inner) return
  emit('locate', { rows: l.members, pairs: l.innerPairs, note: `${l.name} 层内 ${l.inner} 条` })
}
</script>

<template>
  <div class="io" :data-kind="projection.kind">
    <!-- 一个模块 / 下钻：端口行 -->
    <template v-if="mod">
      <div class="io-total">
        <span>入 {{ mod.in }} · 出 {{ mod.out }}</span>
        <span v-if="mod.inner" class="muted">子模块之间 {{ mod.inner }} 条（不在这里画）</span>
      </div>
      <div class="io-grid io-head" aria-hidden="true">
        <span class="r">{{ mod.drill ? '框外调入' : '调用方' }}</span>
        <span class="c">端口</span>
        <span>进到哪个子模块 · 调出</span>
      </div>
      <div v-for="g in mod.groups" :key="g.child ?? '#body'" class="io-group" :class="{ dim: dimGroup(g) }" :data-group="g.name">
        <div class="io-grid io-rows" :style="{ gridTemplateRows: `repeat(${Math.max(1, g.ports.length)}, auto)` }">
          <template v-for="(r, i) in g.ports" :key="r.key">
            <div
              class="io-callers"
              :class="{ dim: dimRow(r) }"
              :style="{ gridRow: i + 1 }"
              @mouseenter="emit('hover', portTarget(r))"
              @mouseleave="emit('hover', null)"
            >
              <span v-if="!r.callers.length" class="muted">—</span>
              <template v-for="p in r.callers" :key="p.module">
                <button
                  type="button"
                  class="chip"
                  :class="[typeClass(p.types), { folded: p.folded, hov: pairHovered(p) }]"
                  :title="partyTitle(p, '入')"
                  @mouseenter.stop="emit('hover', p.pair ? { kind: 'pair', id: p.pair } : portTarget(r))"
                  @mouseleave.stop="emit('hover', portTarget(r))"
                  @click="p.folded && toggle(`${r.key}|${p.module}`)"
                >
                  {{ p.relations.length > 1 ? `${p.name} ${p.relations.length}` : p.name }}
                </button>
                <span v-if="open.has(`${r.key}|${p.module}`)" class="ends">
                  <span v-for="e in p.ends" :key="e.id" class="chip end" :class="typeClass(p.types)">{{
                    e.relations.length > 1 ? `${e.name} ${e.relations.length}` : e.name
                  }}</span>
                </span>
              </template>
            </div>
            <button
              type="button"
              class="io-port"
              :class="{ pseudo: !r.described, on: focus?.row.key === r.key, dim: dimRow(r), hov: hovered('port', r.key) }"
              :style="{ gridRow: i + 1 }"
              :data-port="r.key"
              :title="r.described ? `${r.name}${r.interfaceId ? ` · ${r.interfaceId}` : ''}` : '表面未描述：这些交互没有落到描述过的端口上'"
              :aria-pressed="focus?.row.key === r.key"
              @click="emit('select', portTarget(r))"
              @mouseenter="emit('hover', portTarget(r))"
              @mouseleave="emit('hover', null)"
            >
              <span class="pn">{{ r.name }}</span>
              <span v-if="!r.described" class="ps">表面未描述</span>
            </button>
          </template>
          <template v-if="!g.ports.length">
            <div class="io-callers" :style="{ gridRow: 1 }"><span class="muted">—</span></div>
            <div class="io-port none" :style="{ gridRow: 1 }" title="这个子模块没有描述到的端口，只有调出">—</div>
          </template>
          <div class="io-right" :style="{ gridRow: `1 / span ${Math.max(1, g.ports.length)}` }">
            <div class="into">
              → {{ g.child ? g.name : g.ports.some(r => !r.described) ? '表面未描述' : '本体' }}
              <span v-for="r in g.ports.filter(x => x.into.length)" :key="r.key" class="muted"> （落到 {{ r.into.length }} 个子模块）</span>
            </div>
            <div class="calls">
              <span v-if="!g.calls.length" class="muted">—</span>
              <template v-for="p in g.calls" :key="p.module">
                <button
                  type="button"
                  class="chip"
                  :class="[typeClass(p.types), { folded: p.folded, hov: pairHovered(p) }]"
                  :title="partyTitle(p, '出')"
                  @mouseenter="p.pair && emit('hover', { kind: 'pair', id: p.pair })"
                  @mouseleave="emit('hover', null)"
                  @click="p.folded && toggle(`${g.child}>|${p.module}`)"
                >
                  {{ p.relations.length > 1 ? `${p.name} ${p.relations.length}` : p.name }}
                </button>
                <span v-if="open.has(`${g.child}>|${p.module}`)" class="ends">
                  <span v-for="e in p.ends" :key="e.id" class="chip end" :class="typeClass(p.types)">{{
                    e.relations.length > 1 ? `${e.name} ${e.relations.length}` : e.name
                  }}</span>
                </span>
              </template>
            </div>
          </div>
        </div>
      </div>
      <p v-if="!mod.groups.length" class="muted empty">没有进出这个模块的交互</p>
      <p v-if="summary" class="io-summary">{{ summary }}</p>
    </template>

    <!-- 一层：只画边界 -->
    <template v-else-if="lay">
      <div class="io-total">
        <span>入 {{ lay.in }} · 出 {{ lay.out }}</span>
        <span class="muted">只画边界</span>
      </div>
      <div class="io-grid io-head io-lcols" aria-hidden="true">
        <span class="r">谁进来（按层）</span>
        <span class="c">进到 / 从哪个模块出去</span>
        <span>到哪（按层）</span>
      </div>
      <template
        v-for="sec in [
          { title: '有外部入口', rows: lay.entry },
          { title: '只有外部出口', rows: lay.exitOnly },
        ]"
        :key="sec.title"
      >
        <div v-if="sec.rows.length" class="io-sec">{{ sec.title }}</div>
        <div
          v-for="r in sec.rows"
          :key="r.module"
          class="io-grid io-lrow"
          :data-member="r.module"
          @mouseenter="moduleTarget(r) && emit('hover', moduleTarget(r))"
          @mouseleave="emit('hover', null)"
        >
          <div class="io-callers">
            <span v-if="!r.callers.length" class="muted">—</span>
            <template v-for="p in r.callers" :key="p.module">
              <button
                type="button"
                class="chip"
                :class="[typeClass(p.types), { folded: p.folded, hov: pairHovered(p) }]"
                :title="partyTitle(p, '入')"
                @mouseenter.stop="p.pair && emit('hover', { kind: 'pair', id: p.pair })"
                @mouseleave.stop="moduleTarget(r) && emit('hover', moduleTarget(r))"
                @click="p.folded && toggle(`${r.module}|${p.module}`)"
              >
                {{ p.name }} <span class="side">{{ p.sideLabel }}</span> 入 {{ p.relations.length }}
              </button>
              <span v-if="open.has(`${r.module}|${p.module}`)" class="ends">
                <span v-for="e in p.ends" :key="e.id" class="chip end" :class="typeClass(p.types)">{{
                  e.relations.length > 1 ? `${e.name} ${e.relations.length}` : e.name
                }}</span>
              </span>
            </template>
          </div>
          <button
            type="button"
            class="io-member"
            :class="{ body: r.body, on: selection?.kind === 'module' && selection.id === r.module, hov: hovered('module', r.module) }"
            :disabled="r.body"
            :title="r.body ? '写在层模块本身、没落到成员上的交互' : `${r.name}：单击选中`"
            @click="moduleTarget(r) && emit('select', moduleTarget(r)!)"
          >
            <span class="pn">{{ r.name }}</span>
            <span class="num">入 {{ r.in }} · 出 {{ r.out }}</span>
          </button>
          <div class="calls">
            <span v-if="!r.targets.length" class="muted">—</span>
            <template v-for="p in r.targets" :key="p.module">
              <button
                type="button"
                class="chip"
                :class="[typeClass(p.types), { folded: p.folded, hov: pairHovered(p) }]"
                :title="partyTitle(p, '出')"
                @mouseenter.stop="p.pair && emit('hover', { kind: 'pair', id: p.pair })"
                @mouseleave.stop="moduleTarget(r) && emit('hover', moduleTarget(r))"
                @click="p.folded && toggle(`${r.module}>|${p.module}`)"
              >
                {{ p.name }} <span class="side">{{ p.sideLabel }}</span> 出 {{ p.relations.length }}
              </button>
              <span v-if="open.has(`${r.module}>|${p.module}`)" class="ends">
                <span v-for="e in p.ends" :key="e.id" class="chip end" :class="typeClass(p.types)">{{
                  e.relations.length > 1 ? `${e.name} ${e.relations.length}` : e.name
                }}</span>
              </span>
            </template>
          </div>
        </div>
      </template>
      <p v-if="lay.idle.length" class="io-idle">没有边界交互：{{ lay.idle.map(x => x.name).join('、') }}</p>
      <button v-if="lay.inner" type="button" class="io-inner" @click="locateInner">
        <span>层内 {{ lay.inner }} 条</span>
        <span class="go">在矩阵里看 ›</span>
      </button>
    </template>
  </div>
</template>

<style scoped>
.io {
  /* IO-7：视图区窄（缺省约 405 px）时两侧的芯片列压缩、芯片截断，中间列定宽不被压 */
  container-type: inline-size;
  max-width: 720px;
  padding: 6px 14px 14px;
  font-size: 11px;
  color: var(--text);
}
.io-total {
  display: flex;
  gap: 10px;
  align-items: baseline;
  padding: 4px 0 2px;
  font-size: 11px;
}
.muted {
  color: var(--text-3);
}
.io-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 8.5em minmax(0, 1.3fr);
  column-gap: 8px;
  align-items: center;
}
.io-head {
  font-size: 10.5px;
  color: #667080;
  padding: 6px 0 2px;
}
.io-head .r {
  text-align: right;
}
.io-head .c {
  text-align: center;
}
.io-group {
  border-bottom: 1px solid var(--surface-2);
  padding: 6px 0;
}
.io-rows {
  row-gap: 4px;
}
.io-callers {
  grid-column: 1;
  display: flex;
  flex-wrap: wrap;
  gap: 3px;
  justify-content: flex-end;
  align-items: center;
}
.io-port,
.io-member {
  grid-column: 2;
  font: inherit;
  font-size: 11px;
  font-weight: 600;
  text-align: center;
  padding: 3px 8px;
  border-radius: 6px;
  background: #eef3fd;
  color: #1f4fae;
  border: 1px solid #c9d8f7;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  align-items: center;
  line-height: 1.3;
}
.io-port.pseudo,
.io-member.body {
  background: var(--surface-2);
  color: var(--text-2);
  border: 1px dashed var(--border-strong);
}
.io-port .ps {
  font-size: 9.5px;
  font-weight: 400;
}
.io-port.none {
  background: transparent;
  border: 1px dashed var(--border);
  color: var(--text-3);
  cursor: default;
}
.io-port.on,
.io-member.on {
  border: 1.5px solid var(--text);
  box-shadow: 0 0 0 3px rgba(28, 35, 48, 0.12);
}
.io-port.hov,
.io-member.hov,
.chip.hov {
  box-shadow: 0 0 0 3px rgba(242, 201, 76, 0.55);
}
.io-right {
  grid-column: 3;
  align-self: start;
}
.into {
  font-size: 11.5px;
  color: var(--text);
  margin-bottom: 3px;
}
.calls {
  display: flex;
  flex-wrap: wrap;
  gap: 3px;
  align-items: center;
}
.chip {
  font: inherit;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: 10.5px;
  padding: 1px 6px;
  border-radius: 9px;
  border: 1px solid var(--rel, var(--text-3));
  background: var(--bg);
  color: var(--text);
  white-space: nowrap;
  cursor: default;
}
.chip.folded {
  cursor: pointer;
}
.chip.rel-mixed {
  --rel: #7d8794;
}
.chip.end {
  background: var(--surface);
  border-style: dashed;
}
.chip .side {
  color: var(--text-3);
}
.ends {
  display: contents;
}
.dim {
  opacity: 0.35;
}
.io-summary {
  margin: 10px 0 0;
  font-size: 11.5px;
  color: var(--text);
}
.io-sec {
  font-size: 11px;
  font-weight: 600;
  padding: 8px 0 2px;
}
.io-lrow {
  padding: 5px 0;
  border-bottom: 1px solid var(--surface-2);
}
.io-lrow .calls {
  grid-column: 3;
}
.io-member {
  flex-direction: column;
  align-items: stretch;
  gap: 0;
  text-align: left;
  background: var(--surface);
  color: var(--text);
  border-color: var(--border-strong);
  font-weight: 500;
  min-width: 0;
}
/* 一层：中间列（成员名 + 入 · 出）定宽，两侧芯片多时换行，不压到它 */
.io-lrow,
.io-lcols {
  grid-template-columns: minmax(0, 1fr) 10em minmax(0, 1fr);
}
.io-port,
.io-member {
  width: 100%;
  min-width: 0;
  box-sizing: border-box;
}
.io-port .pn,
.io-member .pn {
  /* 名字换行、不截断（端口名是这张图的主角） */
  max-width: 100%;
  overflow-wrap: anywhere;
}
.io-member .num {
  white-space: nowrap;
}
.io-callers,
.calls,
.io-right {
  min-width: 0;
}
@container (max-width: 520px) {
  /* 窄时芯片不写方位字样（悬停提示里仍有） */
  .chip .side {
    display: none;
  }
}
.io-member .num {
  color: var(--text-2);
  font-weight: 400;
  font-size: 10.5px;
}
.io-member:disabled {
  cursor: default;
}
.io-idle {
  margin: 10px 0 4px;
  color: var(--text-2);
  font-size: 11px;
}
.io-inner {
  display: flex;
  justify-content: space-between;
  width: 100%;
  font: inherit;
  font-size: 11.5px;
  margin-top: 6px;
  padding: 8px 12px;
  border: 0;
  border-radius: 6px;
  background: var(--surface-2);
  color: var(--text-2);
  cursor: pointer;
}
.io-inner .go {
  color: var(--accent);
}
.empty {
  padding: 10px 0;
}
@media (prefers-color-scheme: dark) {
  .io-port:not(.pseudo):not(.none) {
    background: var(--accent-soft);
    color: var(--accent);
    border-color: var(--border-strong);
  }
  .io-head {
    color: var(--text-3);
  }
}
</style>
