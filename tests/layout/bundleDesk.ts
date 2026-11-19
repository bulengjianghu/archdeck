/**
 * 画布场景结构视角第八轮单测的共用 fixture（ADR-0032）：两层模型、文件依赖与入口导出，经 DeskState 得到 desk.facts 的束与显示派生，
 * 再按画布组件同样的方式（GraphCanvas）组装 canvasScene 的输入——束、过滤、跨界折叠、聚焦、表面展开、承载叠加都走真实的派生。
 */
import { nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { createDeskState, type SourceFetcher } from '../../src/state/useDeskState'
import type { PositionedView } from '../../src/layout/layout'
import { canvasScene, type CanvasInput } from '../../src/layout/canvas'
import { targetsOf } from '../../src/state/transition'
import type { ExportedSymbol, FactsPayload, FileDep, SourcePayload } from '../../src/model'

export const MODEL = `
modules:
  - id: ui
    name: UI
    kind: layer
    order: 1
    responsibility: 界面层
    mayDependOn: [core]
    children:
      - { id: ui.view, name: View, responsibility: 视图, codeRefs: [src/ui/view/**] }
      - { id: ui.store, name: Store, responsibility: 状态, codeRefs: [src/ui/store/**] }
  - id: core
    name: Core
    kind: layer
    order: 2
    responsibility: 内核层
    mayDependOn: []
    children:
      - { id: core.api, name: Api, responsibility: 对外接口, codeRefs: [src/core/api/**], entry: src/core/api/index.ts, provides: [if.get] }
      - { id: core.impl, name: Impl, responsibility: 实现, codeRefs: [src/core/impl/**] }
      - { id: core.util, name: Util, responsibility: 工具, codeRefs: [src/core/util/**] }
      - { id: core.log, name: Log, responsibility: 日志, codeRefs: [src/core/log/**] }
interfaces:
  - { id: if.get, name: get, owner: core.api, signature: 'get(id: string): Item' }
relations:
  - { id: rel.q, from: core.util, to: core.api, type: queries, interface: if.get }
  - { id: rel.q2, from: core.util, to: core.api, type: queries, mode: async }
  - { id: rel.i, from: core.impl, to: core.util, type: commands }
  - { id: rel.2, from: ui.store, to: core.api, type: queries }
  - { id: rel.gap, from: core.log, to: core.util, type: commands }
`
export const SRC = [
  'src/ui/view/a.ts',
  'src/ui/store/s.ts',
  'src/core/api/index.ts',
  'src/core/api/client.ts',
  'src/core/impl/i.ts',
  'src/core/util/u.ts',
  'src/core/log/l.ts',
]
const call = (from: string, to: string, via: string, names: string[], line = 1): FileDep => ({
  from,
  to,
  via,
  kind: 'value',
  line,
  names,
  uses: true,
  invokes: true,
})
const API = 'src/core/api/client.ts'
const ENTRY = 'src/core/api/index.ts'
/**
 * core 层：impl → api 组装 Client + 端口实现 get（形态混合）；impl → util 调用 + 子类 Base（形态混合）；util → api 调 get（rel.q 覆盖）；
 * api → log 调用、没有关系（未解释）；util → log 只引类型；impl → log 值使用；ui.store → api 调 get（跨界，边界节点 ui）
 */
export const DEPS: FileDep[] = [
  { ...call('src/core/impl/i.ts', API, ENTRY, ['Client']), invokeKinds: ['new'] },
  {
    from: 'src/core/impl/i.ts',
    to: API,
    via: ENTRY,
    kind: 'type',
    line: 2,
    names: ['get'],
    inherits: [{ name: 'get', clause: 'implements', decl: 'interface' }],
  },
  call('src/core/impl/i.ts', 'src/core/util/u.ts', 'src/core/util/u.ts', ['run'], 3),
  {
    ...call('src/core/impl/i.ts', 'src/core/util/u.ts', 'src/core/util/u.ts', ['Base'], 4),
    invokeKinds: ['extends'],
    inherits: [{ name: 'Base', clause: 'extends', decl: 'class' }],
  },
  call('src/core/util/u.ts', API, ENTRY, ['get']),
  call('src/core/api/client.ts', 'src/core/log/l.ts', 'src/core/log/l.ts', ['log']),
  { from: 'src/core/util/u.ts', to: 'src/core/log/l.ts', via: 'src/core/log/l.ts', kind: 'type', line: 5, names: ['Level'] },
  { from: 'src/core/impl/i.ts', to: 'src/core/log/l.ts', via: 'src/core/log/l.ts', kind: 'value', line: 6, names: ['LEVELS'], uses: true },
  call('src/ui/store/s.ts', API, ENTRY, ['get']),
]
export const EXPORTS: Record<string, ExportedSymbol[]> = {
  [ENTRY]: [
    { name: 'get', kind: 'function', line: 1, from: API },
    { name: 'Client', kind: 'class', line: 2, from: API },
    { name: 'Item', kind: 'type', line: 3, from: API },
  ],
}

const LOCAL: Extract<SourcePayload, { status: 'local' }> = { status: 'local', root: '/repo', files: SRC, packages: {} }
const flush = () => new Promise(r => setTimeout(r, 2))

export interface Prefs {
  typeOnly: boolean
  invokesOnly: boolean
  uncoveredOnly: boolean
  stability: boolean
}
export const OFF: Prefs = { typeOnly: false, invokesOnly: false, uncoveredOnly: false, stability: false }

export async function openDesk(url = '/?level=core&v=s', deps: FileDep[] = DEPS, model = MODEL) {
  const facts: FactsPayload = { deps: { deps, external: {}, parsed: SRC.length }, baseline: null, ledger: [] }
  // 依赖里提到的文件也在源码树里（用例另加的文件，如父模块本身的代码）
  const files = [...new Set([...SRC, ...deps.flatMap(d => [d.from, d.to])])]
  const tree: SourcePayload = { ...LOCAL, files }
  const fetcher: SourceFetcher = { tree: async () => tree, file: async () => null, exports: async p => EXPORTS[p] ?? [], facts: async () => facts }
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { render: () => null } }] })
  await router.push(url)
  const desk = createDeskState(
    async () => ({
      dir: 'model/test',
      files: [
        { path: 'system.yaml', text: 'system: { id: sys, name: Sys }' },
        { path: 'modules.yaml', text: model },
      ],
    }),
    { source: fetcher },
  )
  desk.attachRouter(router)
  await desk.init()
  await settle(desk)
  return desk
}

export type Desk = Awaited<ReturnType<typeof createDeskState>>

/** 等代码事实、入口导出与布局都到齐 */
export async function settle(desk: Desk) {
  for (let i = 0; i < 200; i++) {
    await flush()
    await nextTick()
    desk.facts.surfaceOf('core.api')
    const pv = desk.positioned.value
    if (desk.facts.status.value === 'ready' && pv && pv.view === desk.view.value && !desk.layoutPending.value) {
      if (i > 3) return
    }
  }
}

/** 与 GraphCanvas 同样地组装画布输入：三态（V17）、事实态的束与显示派生、对照态的线集合、承载链与依赖反查（ADR-0087） */
export async function sceneOf(desk: Desk, prefs: Partial<Prefs> = {}, extra: Partial<CanvasInput> = {}) {
  const p = { ...OFF, ...prefs }
  const f = desk.facts
  const positioned: PositionedView | null = desk.positioned.value
  const lens = desk.lens.value
  const structureMode = lens === 'fact' && !desk.playing.value
  const interaction = lens !== 'fact' && !desk.playing.value
  const sel = desk.selection.value
  const c = f.contrast.value
  const input: CanvasInput = {
    positioned,
    index: desk.index.value,
    selection: sel,
    // V19：统一悬停换成本层的视图节点（同 GraphCanvas 的 hoverNode）
    hover: (() => {
      const h = desk.hover.value
      return h && positioned && (h.kind === 'module' || h.kind === 'actor') ? (targetsOf(h, positioned.view).nodes[0] ?? null) : null
    })(),
    stage: null,
    scenarioView: null,
    emphasis: null,
    participants: new Map(),
    mode: 'hide',
    reveal: [],
    diff: null,
    fileHits: null,
    branchPointId: null,
    evolution: null,
    structure: structureMode
      ? {
          view: f.structure.value,
          display: f.structureDisplay(p),
          typeOnly: p.typeOnly,
          invokesOnly: p.invokesOnly,
          uncoveredOnly: p.uncoveredOnly,
          metrics: f.metrics.value,
          stability: p.stability,
          impact: f.queried.value?.impact ?? null,
          impactMode: f.queried.value?.mode ?? 'in',
          cycles: f.level.value?.cycles ?? null,
          report: f.report.value,
        }
      : null,
    carrier: interaction && sel?.kind === 'relation' ? f.carrierOf(sel.id) : null,
    lens,
    contrast:
      lens === 'contrast' && c && f.report.value && positioned && desk.index.value
        ? { result: c, report: f.report.value, weak: { module: false, external: false } }
        : null,
    depCarries: lens === 'claim' ? null : (c?.deps ?? null),
    pair: sel?.kind === 'pair' ? sel.id : null,
    facts: interaction && lens === 'contrast' ? f.level.value : null,
    ...extra,
  }
  return { scene: canvasScene(input), positioned }
}
