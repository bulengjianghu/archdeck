/** 三态（V17，ADR-0083；取代 ADR-0031 / LY-6 的视角）：切换不变式与选中映射 V12、URL `v=c` / `v=f`（旧 `v=s` 兼容）、可用性；纯函数与 DeskState */
import { describe, expect, it } from 'vitest'
import { nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { loadModel, projectLevel, RELATION_TYPES } from '../../src/model'
import {
  DEFAULT_TOGGLES,
  LENS_REASON_NO_FACTS,
  LENS_REASON_SKETCH,
  bodyNodeKey,
  bodyPortKey,
  decodeLens,
  encodeView,
  lensAvailability,
  lensOf,
  pairEnds,
  pairInView,
  pairKey,
  parsePort,
  portOwner,
  selectedOf,
  sourcePortKey,
  stepHover,
  targetsOf,
  transition,
  type TransitionContext,
  type ViewAction,
  type ViewState,
} from '../../src/state/transition'
import { createDeskState, type SourceFetcher } from '../../src/state/useDeskState'
import type { FileDep, SourcePayload } from '../../src/model'
import { sampleFiles, scenarioFiles } from '../fixtures/sample'

const { index } = loadModel(sampleFiles())
const base: ViewState = { levelId: 'infra', selection: null, hover: null, toggles: DEFAULT_TOGGLES(RELATION_TYPES), playback: null }
const view = projectLevel(index, 'infra')
/** infra 层：Framework → Player 之间有依赖（结构边），Framework → MUs 之间没有 */
const pairs = new Set(['infra.framework->infra.player'])
const ctx: TransitionContext = { index, levelView: view, structurePair: (a, b) => pairs.has(`${a}->${b}`) }
const run = (s: ViewState, a: ViewAction, c: TransitionContext = ctx) => transition(s, a, c)
const to = (lens: 'claim' | 'contrast' | 'fact'): ViewAction => ({ type: 'setLens', lens })

describe('V17 三态（取代 V11 / LY-6 的两视角与 K9 事实叠加开关）', () => {
  it('缺省为主张；切到对照、事实进历史；同一态无动作；主张不存字段', () => {
    expect(lensOf(base)).toBe('claim')
    const r = run(base, to('contrast'))
    expect(r.history).toBe('push')
    expect(r.state.lens).toBe('contrast')
    expect(run(r.state, to('contrast')).state).toBe(r.state)
    const f = run(r.state, to('fact')).state
    expect(lensOf(f)).toBe('fact')
    const back = run(f, to('claim'))
    expect(lensOf(back.state)).toBe('claim')
    expect('lens' in back.state).toBe(false)
  })

  it('回放中切对照 / 事实不退出场景，三态照记（过渡函数 legacyModeOf、viewpointOf 第二十六轮 ADR-0087 删除）', () => {
    expect(lensOf({ ...base, lens: 'fact', playback: { scenarioId: 's', frameId: null, choices: new Map() } })).toBe('fact')
  })

  it('LY-6a 修订：场景里切对照 / 事实不退出场景，当前步仍是主语；打开、退出场景不改三态', () => {
    const { index: idx } = loadModel(scenarioFiles())
    const c: TransitionContext = { index: idx }
    const opened = transition({ ...base, levelId: 'sys' }, { type: 'openScenario', id: 'sc.play' }, c).state
    const stepped = { ...opened, playback: { ...opened.playback!, frameId: 'sc.play#start' } }
    const f = transition(stepped, to('fact'), c)
    expect([f.state.playback?.scenarioId, f.state.playback?.frameId, lensOf(f.state), f.history]).toEqual(['sc.play', 'sc.play#start', 'fact', 'push'])
    expect(selectedOf(f.state)).toEqual({ kind: 'step', id: 'sc.play#start' })
    const reopened = transition(f.state, { type: 'openScenario', id: 'sc.play' }, c).state
    expect(lensOf(reopened)).toBe('fact')
    const closed = transition(f.state, { type: 'closeScenario' }, c).state
    expect([lensOf(closed), closed.playback]).toEqual(['fact', null])
  })

  it('lensAvailability：主张总可用；草图里对照、事实不可用（草图没有代码事实）；没有代码事实的版本同理', () => {
    expect(lensAvailability(base, true)).toEqual({ claim: null, contrast: null, fact: null })
    const editing: ViewState = { ...base, editing: { kind: 'persistent', file: 'intent/skeleton.yaml' } as never }
    expect(lensAvailability(editing, true)).toEqual({ claim: null, contrast: LENS_REASON_SKETCH, fact: LENS_REASON_SKETCH })
    expect(lensAvailability(base, false)).toEqual({ claim: null, contrast: LENS_REASON_NO_FACTS, fact: LENS_REASON_NO_FACTS })
    // 不可用的态切不过去
    expect(run(base, to('fact'), { ...ctx, hasFacts: false }).state).toBe(base)
    expect(run(editing, to('contrast')).state).toBe(editing)
    // 草图里生效的总是主张（即使状态里留着进草图前的事实态）
    expect(lensOf({ ...editing, lens: 'fact' })).toBe('claim')
  })

  it('URL：对照写 v=c、事实写 v=f，主张不写；旧地址 v=s 解码为事实、写回 v=f；与场景并存；不可用时按主张恢复', () => {
    expect(encodeView(run(base, to('contrast')).state, index).v).toBe('c')
    expect(encodeView(run(base, to('fact')).state, index).v).toBe('f')
    expect(encodeView(base, index).v).toBeUndefined()
    expect(decodeLens('c')).toBe('contrast')
    expect(decodeLens('f')).toBe('fact')
    expect(decodeLens('s')).toBe('fact')
    expect(decodeLens('x')).toBe('claim')
    const old = run(base, { type: 'restore', query: { level: 'infra', v: 's' } }).state
    expect(lensOf(old)).toBe('fact')
    expect(encodeView(old, index).v).toBe('f')
    expect('lens' in run(old, { type: 'restore', query: { level: 'infra' } }).state).toBe(false)
    const { index: idx } = loadModel(scenarioFiles())
    const withSc = transition(base, { type: 'restore', query: { sc: 'sc.play', step: 'sc.play#start', v: 'c' } }, { index: idx }).state
    expect([lensOf(withSc), withSc.playback?.frameId]).toEqual(['contrast', 'sc.play#start'])
    expect(encodeView(withSc, idx)).toEqual({ sc: 'sc.play', step: 'sc.play#start', v: 'c' })
    expect(lensOf(run(base, { type: 'restore', query: { v: 'f' } }, { ...ctx, hasFacts: false }).state)).toBe('claim')
  })

  it('草图画布（X7a）下切换无效', () => {
    const editing: ViewState = { ...base, editing: { kind: 'persistent', file: 'intent/skeleton.yaml' } as never }
    expect(run(editing, to('fact')).state).toBe(editing)
    expect(lensOf({ ...editing, lens: 'fact' })).toBe('claim')
  })
})

describe('V12 切换不变式与选中映射（第二十六轮修订）', () => {
  it('层次、显示开关、悬停、影响面查询不变；模块、参与者、文件、关系、视图边、束、端口在三态都有效', () => {
    const edge = view.edges.find(e => e.from === 'infra.framework' && e.to === 'infra.mus')!
    const s: ViewState = { ...base, hover: { kind: 'module', id: 'infra.mus' }, toggles: { ...base.toggles, assembly: true, currentOnly: true } }
    for (const selection of [
      { kind: 'module', id: 'infra.mus' },
      { kind: 'actor', id: 'user' },
      { kind: 'file', id: 'src/a.ts' },
      { kind: 'relation', id: 'r4' },
      { kind: 'edge', id: edge.id },
      { kind: 'pair', id: 'infra.framework=>infra.mus' },
      { kind: 'port', id: 'if.sm' },
    ] as const) {
      for (const lens of ['contrast', 'fact'] as const) {
        const r = run({ ...s, selection }, to(lens))
        expect(r.state).toMatchObject({ levelId: 'infra', hover: s.hover, toggles: s.toggles, selection })
        expect(r.dropped).toBeUndefined()
        expect(run(r.state, to('claim')).state.selection).toEqual(selection)
      }
    }
  })

  it('CV-5（ADR-0096，修正 0083 决策 3）：依赖在对照、只看依赖有效；切到关：有同方向交互边选它，没有选这对模块，折进同一节点或不在本层清空并给原因', () => {
    const f = run(base, to('fact')).state
    const edge = view.edges.find(e => e.from === 'infra.framework' && e.to === 'infra.mus')!
    const sel = { kind: 'dep', id: 'infra.framework->infra.mus' } as const
    expect(run({ ...f, selection: sel }, to('contrast')).state.selection).toEqual(sel)
    // ① 同方向交互边
    expect(run({ ...f, selection: sel }, to('claim')).state.selection).toEqual({ kind: 'edge', id: edge.id })
    // ② 没有交互边：落在模块对上（方向同依赖），不清空
    const pair = run({ ...f, selection: { kind: 'dep', id: 'infra.mus->infra.player' } }, to('claim'))
    expect(pair.state.selection).toEqual({ kind: 'pair', id: 'infra.mus=>infra.player' })
    expect(pair.dropped).toBeUndefined()
    // ③ 两端折进同一个节点
    const same = run({ ...f, selection: { kind: 'dep', id: 'infra.framework.sm->infra.framework.pipeline' } }, to('claim'))
    expect(same.state.selection).toBeNull()
    expect(same).toMatchObject({ dropped: { kind: 'dep', id: 'infra.framework.sm->infra.framework.pipeline' }, droppedReason: 'same-node' })
    // ④ 一端不在本层
    const off = run({ ...f, selection: { kind: 'dep', id: 'nowhere->infra.player' } }, to('claim'))
    expect(off.state.selection).toBeNull()
    expect(off.droppedReason).toBe('off-level')
    // 回退与切态是同一步历史
    expect(pair.history).toBe('push')
  })

  it('CV-9：setLens 带 select 时切态并选中它（静息差异提示停在第 1 处），同一步进历史；不可用的态无动作', () => {
    const r = run(base, { type: 'setLens', lens: 'contrast', select: { kind: 'pair', id: 'infra.mus=>infra.player' } })
    expect(r.history).toBe('push')
    expect(r.state).toMatchObject({ lens: 'contrast', selection: { kind: 'pair', id: 'infra.mus=>infra.player' } })
    const none = run(base, { type: 'setLens', lens: 'contrast', select: { kind: 'pair', id: 'x=>y' } }, { ...ctx, hasFacts: false })
    expect(none.state).toBe(base)
  })
})

// ── DeskState：模式、结构视图派生与选中映射接到代码事实 ──

const REFS = `
modules:
  - { id: app.solution.core, parent: app.solution, name: Core, responsibility: x, codeRefs: [src/app/**] }
  - { id: domain.models.core, parent: domain.models, name: Core, responsibility: x, codeRefs: [src/domain/**] }
  - { id: infra.framework.extra, parent: infra.framework, name: Extra, responsibility: x, codeRefs: [src/framework/**] }
`
const LOCAL: SourcePayload = { status: 'local', root: '/repo', files: ['src/app/s.ts', 'src/domain/m.ts', 'src/framework/extra.ts'], packages: {} }
const dep = (from: string, to: string): FileDep => ({ from, to, via: to, kind: 'value', line: 1, uses: true, invokes: true })
const DEPS = [dep('src/framework/extra.ts', 'src/app/s.ts'), dep('src/app/s.ts', 'src/domain/m.ts')]
const fetcher: SourceFetcher = {
  tree: async () => LOCAL,
  file: async () => null,
  exports: async () => [],
  facts: async () => ({ deps: { deps: DEPS, external: {}, parsed: 3 }, baseline: null, ledger: [] }),
}
const flush = () => new Promise(r => setTimeout(r, 0))

async function open(url: string, version?: { design: string; revision: string }) {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { render: () => null } }] })
  await router.push(url)
  const desk = createDeskState(async () => ({ dir: 'model/test', files: [...scenarioFiles(), { path: 'modules/zz-refs.yaml', text: REFS }] }), {
    source: fetcher,
    version,
  })
  desk.attachRouter(router)
  await desk.init()
  await flush()
  await nextTick()
  return { desk, router }
}

describe('DeskState 的三态', () => {
  it('旧链接 v=s 直达事实态；结构视图派生（过渡：对照 / 事实）只在非主张态有；切换写进 URL（v=f / v=c，主张不写）', async () => {
    const { desk, router } = await open('/?v=s')
    expect(desk.lens.value).toBe('fact')
    expect(desk.lensAvailable.value).toEqual({ claim: null, contrast: null, fact: null })
    const sv = desk.facts.structure.value!
    expect(sv.facts).toBe(true)
    if (sv.facts) expect(sv.bundles.map(e => e.id)).toContain('bundle:infra->app')
    await flush()
    expect(router.currentRoute.value.query.v).toBe('f')
    desk.setLens('claim')
    await flush()
    expect(desk.facts.structure.value).toBeNull()
    expect(router.currentRoute.value.query.v).toBeUndefined()
    desk.setLens('contrast')
    await flush()
    expect(router.currentRoute.value.query.v).toBe('c')
  })

  it('V12：关系选中在三态都留着；依赖选中切回主张映射到交互边，找不到清空并记下；指标与影响面可查', async () => {
    const { desk } = await open('/')
    desk.select({ kind: 'relation', id: 'r3' })
    desk.setLens('fact')
    expect(desk.selection.value).toEqual({ kind: 'relation', id: 'r3' })
    desk.select({ kind: 'dep', id: 'app.solution.core->app.solution.core' })
    desk.setLens('claim')
    expect(desk.selection.value).toBeNull()
    expect(desk.droppedSelection.value).toEqual({ kind: 'dep', id: 'app.solution.core->app.solution.core' })
    expect(desk.droppedReason.value).toBe('same-node')
    desk.select({ kind: 'module', id: 'app' })
    expect(desk.droppedSelection.value).toBeNull()
    expect(desk.facts.metricsOf('app.solution.core')).toMatchObject({ ca: 1, ce: 1, instability: 0.5 })
    const imp = desk.facts.impactOf('app.solution.core')!
    expect(imp.impact.incoming.map(e => e.module)).toEqual(['infra.framework.extra'])
    expect(Object.fromEntries(imp.level!)).toMatchObject({ infra: { direction: 'in', distance: 1 }, domain: { direction: 'out', distance: 1 } })
  })

  it('27 Z：设计版本没有代码事实——对照、事实置灰带原因，v=s / v=f 按主张恢复；指标与影响面不适用', async () => {
    const { desk } = await open('/?v=s', { design: 'd', revision: 'r1' })
    expect(desk.lens.value).toBe('claim')
    expect(desk.lensAvailable.value).toEqual({ claim: null, contrast: LENS_REASON_NO_FACTS, fact: LENS_REASON_NO_FACTS })
    desk.setLens('fact')
    expect(desk.lens.value).toBe('claim')
    expect(desk.facts.structure.value).toBeNull()
    expect(desk.facts.metricsOf('app.solution')).toBeNull()
    expect(desk.facts.impactOf('app.solution')).toBeNull()
  })
})

describe('V18 束与伪端口的键', () => {
  it('束：pairKey / pairEnds 往返；URL 往返；两端在模型里不存在即丢弃；给了目标层次视图时两端要是它能指到的（节点、alias、本体、子树模块）', () => {
    const edge = view.edges.find(e => e.from === 'infra.framework' && e.to === 'infra.mus')!
    const id = pairKey(edge.from, edge.to)
    expect(pairEnds(id)).toEqual([edge.from, edge.to])
    expect(pairEnds('a=>a')).toBeNull()
    expect(pairEnds('ab')).toBeNull()
    const s = run(base, { type: 'select', selection: { kind: 'pair', id } }).state
    expect(encodeView(s, index).sel).toBe(`b:${id}`)
    expect(run(base, { type: 'restore', query: { level: 'infra', sel: `b:${id}` } }).state.selection).toEqual({ kind: 'pair', id })
    expect(run(base, { type: 'restore', query: { level: 'infra', sel: 'b:nope=>infra.mus' } }).state.selection).toBeNull()
    // 本体与子树里的模块（矩阵模块粒度，D-01）
    expect(pairInView(view, `${bodyNodeKey('infra')}=>infra.mus`)).toBe(true)
    expect(run(base, { type: 'restore', query: { level: 'infra', sel: 'b:body:infra=>infra.mus' } }).state.selection).toEqual({
      kind: 'pair',
      id: 'body:infra=>infra.mus',
    })
    expect(pairInView(view, 'infra.framework.sm=>infra.mus')).toBe(false)
    expect(pairInView(view, 'infra.framework.sm=>infra.mus', index)).toBe(true)
    // 另一层的节点：不在 infra 的视图里
    expect(pairInView(view, 'app=>infra.mus', index)).toBe(false)
  })

  it('伪端口：本体 #body、按来源 #from:<来源>（来源可带 boundary: 前缀）；所属模块不存在或格式不对即丢弃', () => {
    expect(bodyPortKey('infra.framework')).toBe('infra.framework#body')
    expect(sourcePortKey('infra.framework', 'boundary:app')).toBe('infra.framework#from:boundary:app')
    expect(parsePort('if.sm')).toEqual({ kind: 'interface', id: 'if.sm' })
    expect(parsePort('infra.framework#from:boundary:app')).toEqual({ kind: 'from', module: 'infra.framework', source: 'boundary:app' })
    expect(parsePort('infra.framework#x')).toBeNull()
    const restoreSel = (sel: string) => run(base, { type: 'restore', query: { level: 'infra', sel } }).state.selection
    expect(restoreSel('p:infra.framework#body')).toEqual({ kind: 'port', id: 'infra.framework#body' })
    expect(restoreSel('p:infra.framework#from:boundary:app')).toEqual({ kind: 'port', id: 'infra.framework#from:boundary:app' })
    expect(restoreSel('p:nope#body')).toBeNull()
    expect(restoreSel('p:infra.framework#from:nope')).toBeNull()
    expect(portOwner(index, 'if.sm')).toBe('infra.framework.sm')
    expect(portOwner(index, 'infra.framework#body')).toBe('infra.framework')
  })
})

describe('V19 统一悬停与 targetsOf', () => {
  it('模块 → 本层节点（含边界节点）；关系、视图边、束 → 边与两端；伪端口 → 所属模块；文件、环为空', () => {
    const edge = view.edges.find(e => e.from === 'infra.framework' && e.to === 'infra.mus')!
    expect(targetsOf({ kind: 'module', id: 'infra.mus' }, view).nodes).toEqual(['infra.mus'])
    const boundary = view.nodes.find(n => n.role === 'boundary')
    if (boundary) expect(targetsOf({ kind: 'module', id: boundary.moduleId }, view).nodes).toEqual([boundary.id])
    expect(targetsOf({ kind: 'edge', id: edge.id }, view)).toEqual({ nodes: [edge.from, edge.to], edges: [edge.id] })
    const rel = edge.relationIds[0]
    expect(targetsOf({ kind: 'relation', id: rel }, view).edges).toContain(edge.id)
    expect(targetsOf({ kind: 'pair', id: pairKey(edge.from, edge.to) }, view)).toEqual({
      nodes: [edge.from, edge.to],
      edges: view.edges.filter(e => e.from === edge.from && e.to === edge.to).map(e => e.id),
    })
    expect(targetsOf({ kind: 'port', id: 'infra.framework#body' }, view).nodes).toEqual(['infra.framework'])
    expect(targetsOf({ kind: 'file', id: 'src/a.ts' }, view)).toEqual({ nodes: [], edges: [] })
  })

  it('stepHover：一步写它的关系；没有关系的帧不悬停', () => {
    const plan = {
      frames: new Map([
        ['f1', { relation: 'r1' }],
        ['f2', {}],
      ]),
    }
    expect(stepHover(plan, 'f1')).toEqual({ kind: 'relation', id: 'r1' })
    expect(stepHover(plan, 'f2')).toBeNull()
    expect(stepHover(null, 'f1')).toBeNull()
  })
})
