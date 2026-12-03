/**
 * 工作区规则（LY，ADR-0064；第二十三轮 ADR-0067 改为按情境固定排布）：视图区的排布（两组的标签、各组激活标签、分隔比例）、
 * 视图区与侧栏的开合与宽度是一个值 WorkspaceState，只经纯函数 workspaceTransition 改变；每次转移之后统一 normalize。
 * 标签分三类（LY-8）：视图标签按类型各一个、内容随主语变——常驻的是图解、描述、核对（设计里是图解、检视）；
 * 看接口来去（输入输出）、关系总览（矩阵）、履历按需打开（第二十八轮 IA-17、IA-19，ADR-0095 决策 5，W6）；
 * 视图区只有一个预览位：按需视图与资料（文档、依据）都开在这里，新开的替换旧的，能关，不设固定（回到 ADR-0064 决策 3）；
 * 情境标签（时序图）跟随场景、不跟随主语，有场景时常驻；资料标签（源代码、设计说明）不跟随主语。
 * 第二十七轮（ADR-0092）：对话不再是资料标签，是视图区底部常驻的对话条（dialogue：展开与高度，LY-36）；「问题」改为侧栏待办页、「改动」改为侧栏页（LY-31、LY-34）。
 * 排布由情境的固定排布表决定（LY-10e、LY-11）：标签在哪一组、组内次序都由表定，不可拖、不可跨组；资料标签开在表指定的组。
 * 这里只记「有哪几个、哪个激活」，内容是（主语 / 场景, 标签类型）的纯函数，不在工作区里。
 * 与 ViewState 不互相约束（情境由协调者从视图状态推出后经 setContext 告知），不进 URL 与历史。
 */

/**
 * 资料（LY-8 的资料标签）：源代码按路径（「+」打开的仓库文档、ADR 也按路径开成源代码，LY-39）；设计说明按文件（DL-10）。
 * 种类可扩展（DL-5）：加一种 kind 只动这个联合、DOC_KEYS 里的一行（可省，缺省按 kind 与其余字段推出键）与呈现层的种类表（dock/docKinds.ts）。
 * 第二十七轮（ADR-0092）删去对话（→ 底部对话条）、问题（→ 侧栏待办页）、改动（→ 侧栏改动页）三种。
 */
export type DocRef =
  | { kind: 'source'; path: string; line?: number | null }
  /** DA-10、DL-10：设计说明（designs/<设计>/notes/<名>.md 或仓库文档）的预览标签 */
  | { kind: 'note'; file: string }
  /** IA-20（第二十八轮 W6，ADR-0095 决策 5）：依据——锚点（agent-interface §6，自带上下文）在预览位打开 H25 的形态，内容与 `arch evidence` 同源 */
  | { kind: 'evidence'; anchor: string }
  /** 第二十九轮 ⑰（AN-7）：来源原文——只读的来源文档按段看抽出的结论，内容与 `arch anchor check --doc` / `anchor locate` 同源 */
  | { kind: 'sourceDoc'; doc: string }
  /** ⑯（第二十九轮 SY-45）：设计的「方案」——目标 + 每条决定一段（基于 / 为了 / 修订 / ⚠ 无根） */
  | { kind: 'plan'; design: string }

/** LY-36：视图区底部的对话条——open 展开（占视图区下半），height 展开时占视图区高度的比例（0.25–0.75，本机记住） */
export interface DialogueBarState {
  open: boolean
  height: number
}
export const DIALOGUE_HEIGHT_RANGE = [0.25, 0.75] as const
export const DEFAULT_DIALOGUE_HEIGHT = 0.5

/**
 * LY-8、LY-26（ADR-0083）：视图标签与情境标签（时序图，看当前场景）——工作区里都按类型各一个。
 * 输入输出（io）、矩阵（matrix）是二级图：当前主语换一个维度的投影，不持有状态
 */
export type ViewKind = 'io' | 'matrix' | 'explainer' | 'description' | 'check' | 'history' | 'sequence' | 'support' | 'evolution' | 'changed'
export const VIEW_KINDS: readonly ViewKind[] = ['io', 'matrix', 'explainer', 'description', 'check', 'history', 'sequence', 'support', 'evolution', 'changed']
/** LY-8：情境标签——跟随场景，不跟随主语 */
export const isContextView = (view: ViewKind) => view === 'sequence'
/** LY-9（第二十八轮 IA-17 修订）：常驻的视图标签（跟随主语）——图解、描述、核对；设计里只有图解、检视（description 标签装检视） */
export const SUBJECT_VIEWS: readonly ViewKind[] = ['explainer', 'description', 'check']
/**
 * IA-17、IA-19（ADR-0095 决策 5，W6）：按需打开的视图——看接口来去（输入输出）、关系总览（矩阵）、履历。
 * 它们和资料（文档、依据）共用视图区唯一的预览位：新开的替换旧的，能关，不设固定。
 */
export type PreviewView = 'io' | 'matrix' | 'history'
export const PREVIEW_VIEWS: readonly PreviewView[] = ['io', 'matrix', 'history']
export const isPreviewView = (v: ViewKind): v is PreviewView => (PREVIEW_VIEWS as readonly ViewKind[]).includes(v)

/** LY-26（ADR-0083）：标签按「看 / 读」排——看 = 二级图；读 = 图解、描述、核对、资料（「做」的对话、改动在第二十七轮移出标签，ADR-0092） */
export type TabSection = 'see' | 'read'
export function sectionOf(tab: Tab): TabSection {
  if (tab.kind === 'view') return tab.view === 'io' || tab.view === 'matrix' || tab.view === 'sequence' ? 'see' : 'read'
  return 'read'
}

/** LY-27（ADR-0083）：占满——none 常态；view = 视图区占满（画布收成左边窄栏）；canvas = 画布占满（视图区收起） */
export type Fill = 'none' | 'view' | 'canvas'

/** C7：视图区的一次性定位（不进 URL，不是选中）：打开矩阵并把这些行（与格）标成定位态，note 是一行说明；用户再操作即清 */
export interface Locate {
  view: 'matrix'
  rows: string[]
  pairs?: string[]
  note: string
}

export type Tab =
  | { id: string; kind: 'view'; view: ViewKind }
  /** 资料（文档、依据）：只在预览位里（IA-17），会被下一次打开替换 */
  | { id: string; kind: 'doc'; doc: DocRef }

export interface TabGroup {
  tabs: Tab[]
  active: string | null
}

/** LY-11：情境——自由、场景（回放中）、草图编辑、原则（IA-86）、一次设计（IA-86）；优先级 草图 > 场景 > 原则 > 自由（LY-11c） */
export type LayoutContext = 'free' | 'scenario' | 'sketch' | 'principle' | 'event'
export const LAYOUT_CONTEXTS: readonly LayoutContext[] = ['free', 'scenario', 'sketch', 'principle', 'event']

/** 排布里的一格：视图标签（第二十七轮起草图情境不再有占格的资料——对话、改动移出视图区，ADR-0092） */
export type Slot = ViewKind

/** 一个情境的固定排布（LY-10e、LY-11）：上下两组的格子次序、各组缺省激活的格子、缺省分隔比例、资料标签开在第几组 */
export interface Arrangement {
  groups: readonly [readonly Slot[], readonly Slot[]]
  active: readonly [Slot | null, Slot | null]
  split: number
  docs: 0 | 1
}

export interface SidebarState {
  open: boolean
  /** px（LY-10b） */
  width: number
}

export interface WorkspaceState {
  context: LayoutContext
  /** 恒为上下两组（LY-10e）；下组没有标签时折成一条（LY-10f） */
  groups: [TabGroup, TabGroup]
  /** 上组所占比例（LY-10b） */
  split: number
  /** 人调过的各情境分隔比例（LY-10b，本机记住） */
  splits: Partial<Record<LayoutContext, number>>
  /** 离开一个情境时各组激活的标签，回到这个情境时恢复（LY-11e；只在本次会话里，不记本机） */
  lastActive: Partial<Record<LayoutContext, readonly [string | null, string | null]>>
  /** 视图区整体收起（LY-12） */
  collapsed: boolean
  /** 视图区占项目视图宽度的比例（LY-10b） */
  width: number
  /** LY-3 */
  sidebar: SidebarState
  /** LY-27：占满（不记本机，不改 width）；缺省 none */
  fill: Fill
  /** C7：视图区的一次性定位（矩阵的定位态）；用户再操作即清 */
  locate?: Locate | null
  /** LY-36：底部对话条（展开、高度）；高度本机记住 */
  dialogue: DialogueBarState
  /** I8 flashBand：让画布上某条带闪一下的一次性信号（层模块 ID + 序号；画布读、闪完不清，序号变才闪）；不进 URL、不改选中 */
  flash?: { band: string; seq: number } | null
}

export type WorkspaceAction =
  /** IA-17：在预览位打开资料（文档、依据）：已开即激活（源代码更新目标行）；否则替换预览位里原有的那一个 */
  | { type: 'open'; doc: DocRef }
  /** IA-17、IA-19：在预览位打开按需视图（看接口来去、关系总览、履历）；已开即激活 */
  | { type: 'openView'; view: PreviewView }
  | { type: 'activate'; id: string }
  /** 关闭一个标签；常驻标签无效（LY-9、LY-9a） */
  | { type: 'close'; id: string }
  | { type: 'setSplit'; split: number }
  | { type: 'setContext'; context: LayoutContext }
  | { type: 'setCollapsed'; collapsed: boolean }
  | { type: 'setWidth'; width: number }
  | { type: 'setSidebar'; open?: boolean; width?: number }
  /** LY-27：占满切换；再点同一个即回到 none（主语不丢——主语在视图状态里，这里不碰） */
  | { type: 'setFill'; fill: Fill }
  /** C7：打开矩阵标签并定位（null = 清掉定位态）；画布占满时先还原，视图区收起时展开 */
  | { type: 'locate'; target: Locate | null }
  /** LY-36：对话条展开 / 收起、拖高度（比例夹在 0.25–0.75） */
  | { type: 'setDialogueBar'; open?: boolean; height?: number }
  /** I8：让一条带闪一下 */
  | { type: 'flashBand'; band: string }
  /** 同步适配器读到的本机记忆（启动时一次）：各情境的分隔比例、视图区收起、宽度、侧栏、对话条高度 */
  | {
      type: 'restore'
      splits?: Partial<Record<LayoutContext, number>>
      collapsed?: boolean
      width?: number
      sidebar?: SidebarState
      dialogueHeight?: number
    }

/** LY-10b：取值范围与缺省 */
export const SPLIT_RANGE = [0.2, 0.8] as const
export const WIDTH_RANGE = [0.2, 0.75] as const
export const SIDEBAR_RANGE = [200, 400] as const
/** 第二十六轮「密度」（原型）：1440 宽时视图区约 405、侧栏 232，画布约 760；本机记住的宽度仍然优先 */
export const DEFAULT_WIDTH = 0.29
export const DEFAULT_SIDEBAR_WIDTH = 232
/** LY-3：没有本机记忆时，窗口宽 ≥ 1440 侧栏缺省展开 */
export const SIDEBAR_OPEN_MIN = 1440
export const defaultSidebarOpen = (windowWidth: number) => windowWidth >= SIDEBAR_OPEN_MIN

const clamp = (v: number, [lo, hi]: readonly [number, number]) => Math.min(hi, Math.max(lo, v))

/**
 * LY-11、LY-26（第二十六轮，ADR-0083 换表；草图那张原出 ADR-0070 决策 4 / LY-17）：固定排布表——加一种情境只加一行。
 * 自由：一组 `输入输出 · 矩阵 │ 图解 · 描述 · 核对 · 履历`，资料随它开在同一组（下组空、折成一条，LY-10f）；
 * 场景：上组 `时序图 · 输入输出 · 矩阵`、资料开在上组，下组 `图解 · 描述 · 核对 · 履历`，约 46/54；
 * 草图（第二十七轮 ADR-0092 改）：一组 `图解 · 描述 · 核对 · 履历 · 输入输出 · 矩阵`，资料随它开在同一组；对话在底部对话条、改动在侧栏改动页。
 * 「│」是看 / 读 / 做的分段，由 sectionOf 推出、不占格。同时最多三块内容区：画布、上组、下组
 */
export const DEFAULT_ARRANGEMENTS: Readonly<Record<LayoutContext, Arrangement>> = {
  free: { groups: [['explainer', 'description', 'check'], []], active: ['explainer', null], split: 0.58, docs: 0 },
  scenario: {
    groups: [['sequence'], ['explainer', 'description', 'check']],
    active: ['sequence', 'explainer'],
    split: 0.46,
    docs: 0,
  },
  // IA-32、IA-33（ADR-0095 决策 5 的 D 表）：设计里常驻图解、检视（description 标签装只读检视）；按需只有文档与依据
  sketch: { groups: [['explainer', 'description'], []], active: ['explainer', null], split: 0.58, docs: 0 },
  // IA-86（第二十九轮，R11、M7）：原则类主语（全部原则、目标、原则、结论）——支撑 · 履历 · 核对；一次设计（履历事件）——改了什么
  principle: { groups: [['support', 'evolution', 'check'], []], active: ['support', null], split: 0.58, docs: 0 },
  event: { groups: [['changed'], []], active: ['changed', null], split: 0.58, docs: 0 },
}

export const defaultArrangement = (context: LayoutContext): Arrangement => DEFAULT_ARRANGEMENTS[context]

/** 已有种类的键（沿用旧键：E2E 认它们）；不在表里的种类按 genericDocKey 推出 */
const DOC_KEYS: Record<string, (doc: never) => string> = {
  source: (d: { path: string }) => `src:${d.path}`,
}

/** DL-5：缺省键 = 种类 + 除定位行号外的其余字段（按字段名排序），同一份资料同一个键 */
export function genericDocKey(doc: { kind: string } & Record<string, unknown>): string {
  const rest = Object.keys(doc)
    .filter(k => k !== 'kind' && k !== 'line')
    .sort()
    .map(k => String(doc[k]))
  return [doc.kind, ...rest].join(':')
}

export function docKey(doc: DocRef): string {
  const f = DOC_KEYS[doc.kind] as ((d: DocRef) => string) | undefined
  return f ? f(doc) : genericDocKey(doc as unknown as { kind: string } & Record<string, unknown>)
}

/** 视图标签的键（每类一个） */
export const viewKey = (view: ViewKind) => `view:${view}`

const viewTab = (view: ViewKind): Tab => ({ id: viewKey(view), kind: 'view', view })
const slotId = (slot: Slot) => viewKey(slot)
/** LY-31：第二十七轮之前的种类（对话、问题、改动）——不再是资料标签；规整时丢掉（迁移，03 第六节） */
const RETIRED_DOC_KINDS: ReadonlySet<string> = new Set(['dialogue', 'issues', 'changes'])

/** LY-9、IA-17：常驻标签——这个情境排布表里的格子（自由：图解、描述、核对；场景另有时序图；设计：图解、检视）；其余都是预览位 */
export function isResident(s: Pick<WorkspaceState, 'context'>, id: string): boolean {
  return DEFAULT_ARRANGEMENTS[s.context].groups.some(g => g.some(v => viewKey(v) === id))
}

/** IA-17：这个情境的预览位能放什么——设计里没有看接口来去、关系总览、履历（D 表） */
const previewAllowed = (context: LayoutContext, t: Tab): boolean =>
  t.kind === 'doc' ? !RETIRED_DOC_KINDS.has(t.doc.kind) : isPreviewView(t.view) && context !== 'sketch'

export const findTab = (s: Pick<WorkspaceState, 'groups'>, id: string): { group: number; index: number } | null => {
  for (let g = 0; g < s.groups.length; g++) {
    const index = s.groups[g].tabs.findIndex(t => t.id === id)
    if (index >= 0) return { group: g, index }
  }
  return null
}

export const hasTab = (s: Pick<WorkspaceState, 'groups'>, id: string) => findTab(s, id) !== null

/** 资料标签开在第几组（LY-10a：由情境的排布表定） */
export const docGroupOf = (context: LayoutContext) => DEFAULT_ARRANGEMENTS[context].docs

/**
 * LY-10e、LY-9：规整——标签的位置全由排布表推出：表里的格子按表的次序放在表定的组（视图标签常驻，不在就补上；时序图只在场景；
 * 对话、改动只在草图里占格，在草图里常驻、不在就补上——LY-17，D5），其余资料标签按原有次序接在表指定的那一组后面；去重；
 * 激活标签不在该组时取表的缺省格，再没有取第一个。没有变化时返回原状态。
 */
export function normalize(s: WorkspaceState): WorkspaceState {
  const a = DEFAULT_ARRANGEMENTS[s.context]
  const seen = new Set<string>()
  const all = s.groups.flatMap(g => g.tabs).filter(t => !seen.has(t.id) && seen.add(t.id))
  const byId = new Map(all.map(t => [t.id, t]))
  const slotted = new Set(a.groups.flat().map(slotId))
  // IA-17：预览位只有一个——不在格子里、这个情境允许的标签只留最后打开的那一个
  const docs = all.filter(t => !slotted.has(t.id) && previewAllowed(s.context, t)).slice(-1)
  const groups = a.groups.map((slots, g) => {
    const tabs: Tab[] = []
    for (const slot of slots) {
      tabs.push(byId.get(slotId(slot)) ?? viewTab(slot))
    }
    if (g === a.docs) tabs.push(...docs)
    const old = s.groups[g]?.active
    const want = a.active[g] && slotId(a.active[g])
    const active = tabs.some(t => t.id === old) ? old : tabs.some(t => t.id === want) ? want : (tabs[0]?.id ?? null)
    return { tabs, active: active ?? null }
  }) as [TabGroup, TabGroup]
  return sameGroups(s.groups, groups) ? s : { ...s, groups }
}

function sameGroups(a: readonly TabGroup[], b: readonly TabGroup[]): boolean {
  return (
    a.length === b.length && a.every((g, k) => g.active === b[k].active && g.tabs.length === b[k].tabs.length && g.tabs.every((t, i) => t === b[k].tabs[i]))
  )
}

/** 各组激活的标签按「候选次序」取第一个在该组里的 */
function withActives(s: WorkspaceState, wants: readonly (readonly (string | null | undefined)[])[]): WorkspaceState {
  const groups = s.groups.map((g, k) => {
    const id = wants[k]?.find(w => w && g.tabs.some(t => t.id === w))
    return id && id !== g.active ? { ...g, active: id } : g
  }) as [TabGroup, TabGroup]
  return sameGroups(s.groups, groups) ? s : { ...s, groups }
}

/** 新状态：给定情境的排布 */
export function initialWorkspace(context: LayoutContext = 'free'): WorkspaceState {
  const a = defaultArrangement(context)
  return normalize({
    context,
    groups: [
      { tabs: [], active: null },
      { tabs: [], active: null },
    ],
    split: a.split,
    splits: {},
    lastActive: {},
    collapsed: false,
    width: DEFAULT_WIDTH,
    sidebar: { open: false, width: DEFAULT_SIDEBAR_WIDTH },
    fill: 'none',
    locate: null,
    dialogue: { open: false, height: DEFAULT_DIALOGUE_HEIGHT },
    flash: null,
  })
}

export const EMPTY_WORKSPACE: WorkspaceState = initialWorkspace()

/**
 * LY-11、LY-11e、LY-9c：换情境——标签按新情境的排布表重摆（资料标签移到表指定的组；对话、改动：进草图时补上，离开草图时移出）；
 * 离开的情境记下各组激活的标签，回到它时恢复；进场景时上组激活时序图（对 ADR-0064「不做自动打开」的有意例外，ADR-0067）；
 * 分隔比例取这个情境人调过的，没有则取缺省。
 */
function relayout(s: WorkspaceState, context: LayoutContext): WorkspaceState {
  const lastActive = { ...s.lastActive, [s.context]: [s.groups[0].active, s.groups[1].active] as const }
  const tabs = s.groups.flatMap(g => g.tabs)
  const a = defaultArrangement(context)
  const placed = normalize({
    ...s,
    context,
    lastActive,
    split: clamp(s.splits[context] ?? a.split, SPLIT_RANGE),
    groups: [
      { tabs, active: null },
      { tabs: [], active: null },
    ],
  })
  const back = lastActive[context]
  const def = a.active.map(x => (x ? slotId(x) : null))
  const wants = [0, 1].map(k => (context === 'scenario' && k === 0 ? [viewKey('sequence')] : [back?.[k], def[k]]))
  return withActives(placed, wants)
}

/** LY-27：视图区是否露出（没收起、也不是画布占满） */
export const viewsShownOf = (s: Pick<WorkspaceState, 'collapsed' | 'fill'>) => !s.collapsed && s.fill !== 'canvas'

/** C7：用户在视图区的操作（换标签、关标签、换情境）即清掉一次性定位 */
const LOCATE_CLEARED_BY: ReadonlySet<WorkspaceAction['type']> = new Set(['activate', 'close', 'setContext', 'open', 'openView'])

export function workspaceTransition(s: WorkspaceState, a: WorkspaceAction): WorkspaceState {
  const next = step(s, a)
  return next.locate && LOCATE_CLEARED_BY.has(a.type) && next !== s ? { ...next, locate: null } : next
}

function step(s: WorkspaceState, a: WorkspaceAction): WorkspaceState {
  switch (a.type) {
    case 'setFill': {
      const fill: Fill = a.fill === s.fill ? 'none' : a.fill
      // 从画布占满还原时一并展开收起的视图区（两种说法同一件事：视图区不在）
      if (fill === s.fill) return s
      return { ...s, fill, ...(fill === 'none' && s.collapsed ? { collapsed: false } : {}) }
    }
    case 'locate': {
      if (!a.target) return s.locate ? { ...s, locate: null } : s
      const shown = { ...s, ...(s.fill === 'canvas' ? { fill: 'none' as const } : {}), collapsed: false }
      const opened = s.context === 'sketch' ? shown : place(shown, viewTab('matrix'))
      return { ...opened, locate: a.target }
    }
    case 'open':
      return place(s, { id: docKey(a.doc), kind: 'doc', doc: a.doc })
    case 'openView':
      return place(s, viewTab(a.view))
    case 'activate': {
      const at = findTab(s, a.id)
      if (!at || s.groups[at.group].active === a.id) return s
      return { ...s, groups: s.groups.map((g, k) => (k === at.group ? { ...g, active: a.id } : g)) as [TabGroup, TabGroup] }
    }
    case 'close':
      return close(s, a.id)
    case 'setSplit': {
      const split = clamp(a.split, SPLIT_RANGE)
      return split === s.split ? s : { ...s, split, splits: { ...s.splits, [s.context]: split } }
    }
    case 'setContext':
      return a.context === s.context ? s : relayout(s, a.context)
    case 'setCollapsed':
      if (!a.collapsed && s.fill === 'canvas') return { ...s, collapsed: false, fill: 'none' }
      return a.collapsed === s.collapsed ? s : { ...s, collapsed: a.collapsed }
    case 'setWidth': {
      const width = clamp(a.width, WIDTH_RANGE)
      return width === s.width ? s : { ...s, width }
    }
    case 'setSidebar': {
      const open = a.open ?? s.sidebar.open
      const width = a.width === undefined ? s.sidebar.width : clamp(a.width, SIDEBAR_RANGE)
      return open === s.sidebar.open && width === s.sidebar.width ? s : { ...s, sidebar: { open, width } }
    }
    case 'setDialogueBar': {
      const open = a.open ?? s.dialogue.open
      const height = a.height === undefined ? s.dialogue.height : clamp(a.height, DIALOGUE_HEIGHT_RANGE)
      if (open === s.dialogue.open && height === s.dialogue.height) return s
      // 展开对话条是人的动作：视图区收起或画布占满时一并还原（同 locate）
      const shown = open && !s.dialogue.open ? { collapsed: false, ...(s.fill === 'canvas' ? { fill: 'none' as const } : {}) } : {}
      return { ...s, ...shown, dialogue: { open, height } }
    }
    case 'flashBand':
      return { ...s, flash: { band: a.band, seq: (s.flash?.seq ?? 0) + 1 } }
    case 'restore': {
      const splits: Partial<Record<LayoutContext, number>> = {}
      for (const c of LAYOUT_CONTEXTS) {
        const v = a.splits?.[c]
        if (typeof v === 'number' && Number.isFinite(v)) splits[c] = clamp(v, SPLIT_RANGE)
      }
      return {
        ...s,
        splits,
        split: splits[s.context] ?? defaultArrangement(s.context).split,
        collapsed: a.collapsed ?? s.collapsed,
        width: a.width === undefined ? s.width : clamp(a.width, WIDTH_RANGE),
        sidebar: a.sidebar ? { open: a.sidebar.open, width: clamp(a.sidebar.width, SIDEBAR_RANGE) } : s.sidebar,
        dialogue:
          typeof a.dialogueHeight === 'number' && Number.isFinite(a.dialogueHeight)
            ? { ...s.dialogue, height: clamp(a.dialogueHeight, DIALOGUE_HEIGHT_RANGE) }
            : s.dialogue,
      }
    }
  }
}

/** IA-17（W6）：预览位只有一个——已开即激活（资料换成新的引用，源代码更新目标行）；否则放进排布表指定的组末尾、替换原来的预览，并激活 */
function place(s: WorkspaceState, tab: Tab): WorkspaceState {
  if (!previewAllowed(s.context, tab)) return s
  const at = findTab(s, tab.id)
  if (at)
    return {
      ...s,
      groups: s.groups.map((g, k) => (k === at.group ? { active: tab.id, tabs: g.tabs.map(t => (t.id === tab.id ? tab : t)) } : g)) as [TabGroup, TabGroup],
    }
  const gi = docGroupOf(s.context)
  const groups = s.groups.map(g => ({ ...g, tabs: g.tabs.filter(t => isResident(s, t.id)) })) as [TabGroup, TabGroup]
  groups[gi] = { tabs: [...groups[gi].tabs, tab], active: tab.id }
  return normalize({ ...s, groups })
}

/** LY-9、LY-9a：关闭后激活同位置的右邻（没有则左邻）；常驻标签不可关 */
function close(s: WorkspaceState, id: string): WorkspaceState {
  if (isResident(s, id)) return s
  const at = findTab(s, id)
  if (!at) return s
  const g = s.groups[at.group]
  const tabs = g.tabs.filter(t => t.id !== id)
  const active = g.active !== id ? g.active : (tabs[at.index]?.id ?? tabs[at.index - 1]?.id ?? null)
  return normalize({ ...s, groups: s.groups.map((x, k) => (k === at.group ? { tabs, active } : x)) as [TabGroup, TabGroup] })
}

/** LY-11c：情境由视图状态与编辑会话推出；IA-86：主语是原则类（全部原则、目标、原则、结论）时为 principle，一次设计为 event（优先级 草图 > 场景 > 原则 > 自由） */
export const layoutContextOf = (scenario: boolean, sketching: boolean, principle: 'principle' | 'event' | null = null): LayoutContext =>
  sketching ? 'sketch' : scenario ? 'scenario' : (principle ?? 'free')
