<script setup lang="ts">
/**
 * 视图区的一组（LY-8–LY-10，ADR-0064；负责人 2026-11-08 走查修订）：第一行是标签栏（34px，不画底线），下面是活动标签的内容。
 * 标签样式取原型（第二十六轮 ADR-0083，原型 1、7、8 号的 .tab）：选中为浅蓝底蓝字加粗，未选中为灰字；「看 / 读 / 做」之间一条竖分隔（LY-26，sectionOf）。
 * 常驻标签是图解、描述、核对（设计里是图解、检视）；看接口来去（输入输出）、关系总览、履历、依据与「+」打开的文档都开在唯一的预览位
 * （第二十八轮 IA-17，ADR-0095 决策 5，W6）：预览标签斜体、带 ×，新开的替换旧的，不设固定；根层（主语是系统）的输入输出置灰、悬停说明原因（views/registry）；
 * 情境标签（时序图）跟随场景，名字带进度「时序图 · 2/8」；
 * 「核对」名字带结论「核对 ⚠2」（核对卡里要看的项数，LY-9b）。资料标签（源代码、设计说明）不跟随主语，
 * 常驻标签没有 ×（LY-9）。标签的组与次序由情境的排布表定，不可拖（LY-10e，ADR-0067）。
 * 「+」菜单只开文档（LY-39，ADR-0092）：标题「打开文档」，三类——源代码（当前主语模块的文件）、设计说明（主语的 docRefs）、ADR（主语的 adrs）；
 * 都开成资料标签（源代码视图），只在资料所在的那一组（LY-10a）；没有可开的项时灰显并写原因。对话在底部对话条、问题在侧栏待办页。
 * strip：这一组没有标签，折成一条只有「+」的栏（LY-10f）。
 * 只读工作区状态、只发意图（desk.workspace.dispatch）。
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useDesk } from '@/state/inject'
import { isResident, type Tab, type TabGroup } from '@/state/useDeskState'
import { sectionOf } from '@/state/transition'
import { viewUnavailable } from '../views/registry'
import SourceView from '../source/SourceView.vue'
import ViewDoc from './ViewDoc.vue'
import { docKindView, docLabel, docTip, VIEW_LABELS, type DocKindContext } from './docKinds'
import { checkWarnCount } from '../panel/checkRows'
import { principleCheckCount } from '../principle/count'

const props = defineProps<{ group: TabGroup; gi: number; count: number; docs: boolean; strip?: boolean }>()
const desk = useDesk()
const ws = desk.workspace
const active = computed(() => props.group.tabs.find(t => t.id === props.group.active) ?? null)

/** DL-5：资料标签的标签名、说明与记号查资料种类表，不写种类分支 */
const kindCtx: DocKindContext = {
  moduleName: id => (id === desk.index.value?.rootId ? desk.index.value.model.system.name : (desk.index.value?.modules.get(id)?.name ?? id)),
  scenarioName: () => desk.run.scenario.value?.name ?? null,
  noteTitle: file => desk.notes.list.value.find(n => n.file === file)?.title ?? file,
  taskMode: () => desk.edit.approval.taskMode.value,
  changeCount: () => desk.edit.changes.items.value.length,
}
/** IA-33（H12）：设计里「描述」标签装的是草图检视（只读），名字叫「检视」 */
const viewLabel = (v: Tab & { kind: 'view' }) => (v.view === 'description' && desk.edit.active.value ? '检视' : VIEW_LABELS[v.view])
const label = (t: Tab) => (t.kind === 'view' ? viewLabel(t) : docLabel(t.doc, kindCtx))
/** LY-8：时序图（情境标签）的进度「当前步 / 本层步数」；开头为 0 */
const progress = computed(() => {
  const total = desk.run.scenarioView.value?.messages.length ?? 0
  if (!desk.playback.value || !total) return ''
  const ci = desk.run.currentIndex.value
  return `${ci === null ? 0 : ci + 1}/${total}`
})
/** LY-9b：核对标签带的结论——核对卡里「要看」的项数 */
/** IA-91：原则情境里「核对」写原则类件数（同一批，R3） */
const checkCount = computed(() => (desk.workspace.context.value === 'principle' ? principleCheckCount(desk) : checkWarnCount(desk)))
/** 原型 7 号②：对照态「核对」标签写本层差异处数「N 处」（= facts.contrast.counts.places，与页头同源）；其余三态仍是核对项数 ⚠N（LY-9b） */
const checkPlaces = computed(() => (desk.lens.value === 'contrast' ? (desk.facts.contrast.value?.counts.places ?? null) : null))
const icon = (t: Tab) => (t.kind === 'doc' ? docKindView(t.doc)?.icon : undefined)
const tip = (t: Tab) =>
  t.kind === 'view'
    ? t.view === 'sequence'
      ? `${label(t)}（情境：跟随场景，不跟随主语；常驻）`
      : resident(t)
        ? `${label(t)}（视图：跟随主语；常驻）`
        : `${label(t)}（预览：跟随主语；再打开别的会替换它）`
    : docTip(t.doc, kindCtx) + '（预览：再打开别的会替换它）'
const resident = (t: Tab) => isResident(ws.state.value, t.id)
/** LY-26：「看」之后接「读」处一条竖分隔（原型 1、7、13 号的「输入输出 · 矩阵 │ 图解…」；草图下组「改动 · 图解 … 输入输出 · 矩阵」不画，同原型 9 号） */
const sepBefore = (i: number) => i > 0 && sectionOf(props.group.tabs[i - 1]) === 'see' && sectionOf(props.group.tabs[i]) === 'read'
/** 根层的输入输出置灰（原型 13 号⑦） */
const off = (t: Tab) => (t.kind === 'view' ? viewUnavailable(t.view, desk.facts.ioUnavailable()) : null)
/** 新种类的正文组件 */
const bodyOf = computed(() => (active.value?.kind === 'doc' ? docKindView(active.value.doc)?.component : undefined))

/** LY-39：「+」——打开文档（源代码、设计说明、ADR，都按主语模块取） */
const plusOpen = ref(false)
const plusEl = ref<HTMLElement>()
interface DocItem {
  kind: 'source' | 'note' | 'adr'
  path: string
  /** 右侧小字（路径或 ADR 编号与标题） */
  text: string
  /** IA-21（H8）：ADR 文件找不到——列出但不能开，标「缺文件」 */
  missing?: boolean
}
const KIND_TEXT = { source: '源代码', note: '设计说明', adr: 'ADR' } as const
/** 主语模块：选中的模块、层次的父模块；系统、关系等主语没有自己的文档 */
const subjectModule = computed(() => {
  const s = desk.subject.value
  return s?.kind === 'module' && desk.index.value?.modules.has(s.id) ? desk.index.value.modules.get(s.id)! : null
})
const docItems = computed<DocItem[]>(() => {
  const m = subjectModule.value
  if (!m) return []
  const entry = desk.files.entryOf(m.id)?.file
  // 入口文件在前；其次模块自己认领的（子树的文件很多）
  const depth = (f: string) => f.split('/').length
  // 模块自己认领的文件在子模块的之前（同文件页 LY-32 的高亮口径）
  const own = (f: string) => ((desk.files.ownership.value?.owners.get(f) ?? []).includes(m.id) ? 0 : 1)
  const files = [...desk.files.filesOf(m.id)].sort((a, b) => own(a) - own(b) || depth(b) - depth(a) || a.localeCompare(b))
  const sources = entry ? [entry, ...files.filter(f => f !== entry)] : files
  // IA-21：文档清单只在这里维护一份——模块自己的 ADR 与上级模块的 ADR（写「上级 · 模块名」），找不到文件的标「缺文件」
  const adrs: DocItem[] = [
    ...desk.files
      .adrsOf(m.id)
      .map(a => ({ kind: 'adr' as const, path: a.file ?? `adr:${a.n}`, text: a.title ? `${a.label} ${a.title}` : a.label, missing: !a.file })),
    ...desk.files.ancestorAdrsOf(m.id).map(a => ({
      kind: 'adr' as const,
      path: a.file ?? `adr:${a.id}:${a.n}`,
      text: `${a.title ? `${a.label} ${a.title}` : a.label} · 上级 · ${a.name}`,
      missing: !a.file,
    })),
  ]
  return [
    ...sources.map(f => ({ kind: 'source' as const, path: f, text: f })),
    ...(m.docRefs ?? []).map(f => ({ kind: 'note' as const, path: f, text: f })),
    ...adrs,
  ]
})
/** 原型 1 号④：每类先列一行（源代码是子树的全部文件，常常几十个），设计说明、ADR 各 3 条，其余「另 N 个」展开 */
const DOC_LIMIT = { source: 1, note: 3, adr: 3 } as const
const showAll = ref(false)
const docGroups = computed(() =>
  (['source', 'note', 'adr'] as const)
    .map(kind => {
      const all = docItems.value.filter(d => d.kind === kind)
      return { kind, all, items: showAll.value ? all : all.slice(0, DOC_LIMIT[kind]) }
    })
    .filter(g => g.all.length),
)
const noDocsReason = computed(() =>
  subjectModule.value ? `「${subjectModule.value.name}」没有登记源代码、设计说明或 ADR` : '当前主语不是模块：先在画布或侧栏选中一个模块',
)
function openDoc(d: DocItem) {
  if (d.missing) return
  plusOpen.value = false
  ws.open({ kind: 'source', path: d.path })
}
const onDoc = (e: MouseEvent) => {
  if (plusOpen.value && plusEl.value && !plusEl.value.contains(e.target as Node)) plusOpen.value = false
}
onMounted(() => document.addEventListener('mousedown', onDoc))
onBeforeUnmount(() => document.removeEventListener('mousedown', onDoc))
</script>

<template>
  <section class="group" :class="{ strip }" :data-group="gi" :data-strip="strip ? '' : undefined">
    <header class="tabs" role="tablist" :aria-label="count > 1 ? `视图 · ${gi === 0 ? '上' : '下'}组` : '视图'">
      <template v-for="(t, i) in group.tabs" :key="t.id">
        <span v-if="sepBefore(i)" class="sep" aria-hidden="true" />
        <span
          class="tab"
          :class="{
            on: t.id === group.active,
            preview: !resident(t),
            view: t.kind === 'view',
            pin: resident(t),
            off: !!off(t),
          }"
          :data-doc="t.id"
          :data-view-tab="t.kind === 'view' ? t.view : undefined"
          :data-doc-tab="t.kind === 'doc' ? t.doc.kind : undefined"
          :data-unavailable="off(t) ? '' : undefined"
        >
          <button
            role="tab"
            class="lbl"
            :aria-selected="t.id === group.active"
            :aria-disabled="off(t) ? 'true' : undefined"
            :title="off(t) ?? tip(t)"
            @click="!off(t) && ws.dispatch({ type: 'activate', id: t.id })"
          >
            <span v-if="icon(t)" class="kind-ic" aria-hidden="true">{{ icon(t) }}</span
            >{{ label(t) }}<span v-if="t.kind === 'view' && t.view === 'sequence' && progress" class="ctx" data-tab-progress> · {{ progress }}</span
            ><span v-if="t.kind === 'view' && t.view === 'check' && checkPlaces !== null" class="cnt" data-tab-count data-places>{{ checkPlaces }} 处</span
            ><span v-else-if="t.kind === 'view' && t.view === 'check' && checkCount === null" class="cnt mut" data-tab-count title="原则还没读到或读不出"
              >—</span
            ><span v-else-if="t.kind === 'view' && t.view === 'check' && checkCount" class="cnt" data-tab-count>⚠{{ checkCount }}</span>
          </button>
          <button
            v-if="!resident(t)"
            class="x"
            :title="`关闭${label(t)}`"
            :aria-label="`关闭${label(t)}`"
            @click.stop="ws.dispatch({ type: 'close', id: t.id })"
          >
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 4.5l7 7M11.5 4.5l-7 7" /></svg>
          </button>
        </span>
      </template>
      <!-- LY-39（原型 1 号④）：标签栏末尾「+ ▾」——打开文档（源代码、设计说明、ADR）；资料标签开在这一组（LY-10a） -->
      <span v-if="docs" ref="plusEl" class="plus-wrap">
        <button class="plus" title="打开文档（源代码、设计说明、ADR）" aria-label="打开文档" :aria-expanded="plusOpen" data-plus @click="plusOpen = !plusOpen">
          + <span class="caret">▾</span>
        </button>
        <span v-if="plusOpen" class="plus-menu" role="menu" aria-label="打开文档" data-plus-menu>
          <span class="mh">打开文档</span>
          <template v-for="g in docGroups" :key="g.kind">
            <button
              v-for="(d, k) in g.items"
              :key="d.path"
              role="menuitem"
              :data-add-doc="g.kind"
              :title="d.missing ? '源码根目录下找不到这个 ADR 文件' : d.path"
              :aria-disabled="d.missing ? 'true' : undefined"
              :class="{ missing: d.missing }"
              @click="openDoc(d)"
            >
              <span class="k" :class="{ blank: k > 0 }">{{ KIND_TEXT[g.kind] }}</span
              ><span class="note">{{ d.text }}</span
              ><span v-if="d.missing" class="miss" data-doc-missing>缺文件</span>
            </button>
            <button v-if="g.all.length > g.items.length" class="more" @click="showAll = true">… 另 {{ g.all.length - g.items.length }} 个</button>
          </template>
          <span v-if="!docGroups.length" class="empty" data-plus-empty>{{ noDocsReason }}</span>
        </span>
      </span>
    </header>
    <div v-if="!strip" class="body">
      <template v-if="active">
        <ViewDoc v-if="active.kind === 'view'" :key="active.id" :view="active.view" />
        <SourceView v-else-if="active.doc.kind === 'source'" :key="active.id" :path="active.doc.path" :line="active.doc.line ?? undefined" />
        <!-- DL-5：其余种类的正文由资料种类表给出 -->
        <component :is="bodyOf" v-else-if="bodyOf" :key="active.id" :doc="active.doc" />
      </template>
    </div>
  </section>
</template>

<style scoped>
.group {
  flex: 1 1 0;
  display: flex;
  flex-direction: column;
  min-height: 0;
}

/* 标签栏不画底线（视图区只有主语条那一条横线），选中标签的下划线压在栏的底边 */
.tabs {
  position: relative;
  flex: none;
  box-sizing: border-box;
  height: 37px;
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 0 10px;
  border-bottom: 1px solid var(--surface-2);
  background: var(--surface);
  font-size: 12.5px;
}

/* LY-26：看 / 读 / 做之间的竖分隔（原型 .sep） */
.sep {
  flex: none;
  width: 1px;
  height: 16px;
  margin: 0 8px;
  background: var(--border-strong);
}

/* LY-10f：没有标签的组折成一条（只有标签栏） */
.group.strip {
  flex: none;
}

.tab {
  position: relative;
  display: inline-flex;
  align-items: center;
  flex: 0 1 auto;
  min-width: 0;
  max-width: 220px;
  border-radius: 6px;
  color: var(--text-2);
  user-select: none;
}

.tab:hover {
  background: var(--surface-2);
  color: var(--text);
}

/* 原型 .tab.on：浅蓝底、蓝字、加粗 */
.tab.on {
  background: var(--accent-soft);
  color: var(--accent);
  font-weight: 600;
}

/* 根层的输入输出（原型 13 号⑦ .tab:disabled）：灰字、不可激活，悬停写原因 */
.tab.off,
.tab.off:hover {
  background: none;
  color: var(--border-strong);
}

.tab.off .lbl {
  cursor: not-allowed;
}

.tab .lbl {
  border: none;
  background: none;
  padding: 4px 10px;
  color: inherit;
  font-weight: inherit;
  font-size: 12.5px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  cursor: pointer;
}

.tab.preview .lbl {
  font-style: italic;
}

.tab .ctx {
  color: var(--text-3);
  font-variant-numeric: tabular-nums;
}

.tab .cnt {
  margin-left: 4px;
  color: var(--warning);
  font-size: 11.5px;
  font-variant-numeric: tabular-nums;
}

.kind-ic {
  margin-right: 4px;
  font-style: normal;
  color: var(--accent);
}

/* IA-17：预览位的 × 常显（能关），悬停加深 */
.tab .x {
  flex: none;
  width: 16px;
  height: 16px;
  margin: 0 4px 0 -6px;
  display: grid;
  place-items: center;
  padding: 0;
  border: none;
  border-radius: 4px;
  background: none;
  color: var(--text-3);
  opacity: 0.55;
}

.tab:hover .x,
.tab .x:focus-visible {
  opacity: 0.7;
}

.tab .x:hover {
  opacity: 1;
  background: var(--border);
}

.tab .x svg {
  width: 12px;
  height: 12px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.5;
}

.plus-wrap {
  position: relative;
  flex: none;
  margin-left: auto;
  align-self: center;
}

/* 原型 1 号②：标签栏末尾的「资料」写成同一种标签样式 */
.plus {
  padding: 4px 10px;
  border: none;
  border-radius: 6px;
  background: none;
  color: var(--text-2);
  font-size: 12.5px;
  white-space: nowrap;
}

.plus:hover,
.plus[aria-expanded='true'] {
  background: var(--surface-2);
  color: var(--text);
}

.plus-menu {
  position: absolute;
  top: 30px;
  right: 0;
  max-width: 380px;
  z-index: 30;
  display: flex;
  flex-direction: column;
  min-width: 180px;
  padding: 4px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 9px;
  box-shadow: 0 8px 24px rgb(0 0 0 / 10%);
}

.plus-menu .mh {
  padding: 6px 8px 2px;
  font-size: 11px;
  color: var(--text-3);
}

.plus-menu button {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding: 5px 8px;
  border: none;
  border-radius: 6px;
  background: none;
  text-align: left;
  font-size: 12.5px;
}

.plus-menu button:hover {
  background: var(--surface-2);
}

.plus-menu .k {
  flex: none;
  min-width: 56px;
}

.plus-menu .k.blank {
  visibility: hidden;
}

.plus-menu .note {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text-3);
  font-family: var(--mono, ui-monospace, monospace);
  font-size: 11.5px;
}

.plus-menu button.missing {
  cursor: default;
  color: var(--text-2);
}
.plus-menu .miss {
  margin-left: 6px;
  color: #8a5608;
  font-size: 11px;
  flex: none;
}
.plus-menu .more {
  color: var(--text-3);
}

.plus .caret {
  font-size: 10px;
  color: var(--text-3);
}

.plus-menu .empty {
  padding: 6px 8px;
  font-size: 12px;
  color: var(--text-3);
}

.body {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: var(--surface);
}
</style>
