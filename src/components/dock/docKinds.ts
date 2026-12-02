/**
 * 资料种类的呈现表（DL-5）：每种资料（LY-8 的资料标签）的标签名、悬停说明、种类记号，以及（新种类的）正文组件。
 * 标签栏与分组逻辑只查这张表，不写种类分支；加一种资料 = workspace.ts 的联合加一种 + 这里加一行。
 * 源代码的正文由 DockGroup 的既有分支渲染；视图标签（图解、描述、核对、时序图）的正文是 ViewDoc。
 * 第二十七轮（ADR-0092）删去对话、改动、问题三种（对话 → 底部对话条，改动 → 侧栏改动页，问题 → 侧栏待办页）。
 */
import { defineAsyncComponent, type Component } from 'vue'
import type { DocRef, ViewKind } from '@/state/useDeskState'

export interface DocKindContext {
  moduleName: (id: string) => string
  scenarioName: () => string | null
  /** DL-10：设计说明的标题 */
  noteTitle?: (file: string) => string
  /** LY-17：设计已认可（「改动」标签名变成「任务单」） */
  taskMode?: () => boolean
  /** LY-17：改动项数 */
  changeCount?: () => number
}

export interface DocKindView {
  label: (doc: DocRef, ctx: DocKindContext) => string
  /** 悬停说明（不含过期与预览的尾注）；缺省同标签名 */
  tip?: (doc: DocRef, ctx: DocKindContext) => string
  /** 标签名前的种类记号 */
  icon?: string
  /** 正文组件（props: doc） */
  component?: Component
}

/** LY-8：视图标签的名字（按类型各一个，不带主语——主语在主语条） */
export const VIEW_LABELS: Record<ViewKind, string> = {
  io: '输入输出',
  // IA-18（W6）：矩阵一律叫「关系总览」
  matrix: '关系总览',
  explainer: '图解',
  description: '描述',
  check: '核对',
  history: '履历',
  sequence: '时序图',
  // IA-86（R11、M7）：原则类主语的标签
  support: '支撑',
  evolution: '履历',
  changed: '改了什么',
}

export const DOC_KIND_VIEWS: Record<string, DocKindView> = {
  source: {
    // LY-39：「+」打开的仓库文档（设计说明、ADR）也开成源代码视图，标签写「文档」
    label: d => {
      const p = (d as { path: string }).path
      return `${/\.md$/i.test(p) ? '文档' : '源代码'} · ${p.split('/').pop()}`
    },
    tip: d => (d as { path: string }).path,
  },
  // IA-20（H25）：依据——预览位里的证据面板，内容与 `arch evidence` 同源
  evidence: {
    label: () => '依据',
    tip: d => `依据 · ${(d as { anchor: string }).anchor}`,
    component: defineAsyncComponent(() => import('./EvidenceDoc.vue')),
  },
  // 第二十九轮 ⑰：来源原文（只读）
  sourceDoc: {
    label: d => `来源 · ${docTitle((d as { doc: string }).doc)}`,
    tip: d => `来源 · 只读 · ${(d as { doc: string }).doc}`,
    icon: '❝',
    component: defineAsyncComponent(() => import('../principle/SourceDoc.vue')),
  },
  note: {
    label: (d, c) => c.noteTitle?.((d as { file: string }).file) ?? '设计说明',
    tip: (d, c) => `设计说明（目标态 · 未实现）· ${c.noteTitle?.((d as { file: string }).file) ?? (d as { file: string }).file}`,
    icon: '✎',
    component: defineAsyncComponent(() => import('./NoteDoc.vue')),
  },
  // ⑯（SY-45）：设计的「方案」——目标 + 每条决定一段
  plan: {
    label: () => '方案',
    tip: d => `方案 · ${(d as { design: string }).design}`,
    icon: '☰',
    component: defineAsyncComponent(() => import('./PlanDoc.vue')),
  },
}

/** 来源文档的短名：ADR 写「ADR-0019」，其余写文件名 */
export const docTitle = (path: string) => {
  const f = path.split('/').pop() ?? path
  const adr = /^(\d{4})-/.exec(f)
  return adr && path.includes('/adr/') ? `ADR-${adr[1]}` : f.replace(/\.md$/i, '')
}

export const docKindView = (doc: DocRef, views: Record<string, DocKindView> = DOC_KIND_VIEWS): DocKindView | undefined => views[doc.kind]

/** 表里没有的种类退回种类名，标签栏照常可用 */
export const docLabel = (doc: DocRef, ctx: DocKindContext, views = DOC_KIND_VIEWS) => docKindView(doc, views)?.label(doc, ctx) ?? doc.kind
export const docTip = (doc: DocRef, ctx: DocKindContext, views = DOC_KIND_VIEWS) => {
  const v = docKindView(doc, views)
  return v?.tip?.(doc, ctx) ?? docLabel(doc, ctx, views)
}
