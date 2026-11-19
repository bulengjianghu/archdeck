// @vitest-environment jsdom
/**
 * 画布场景的结构视角（ADR-0031、ADR-0032）：结构边即束（L21：一对节点一条、最强形态与档、线宽按元素级边条数、「×N 元素」角标），
 * 节点不动（L15、V12）、过滤（B1 只引类型 / 只看交互使用、B4 只看未解释）与画布角计数、跨界折叠与悬停画出（B2）、选中束聚焦（B3）与反向高亮承载的交互（L22），
 * 表面展开（C6、L20：元素端口、散开为元素级边、越过入口记号、「表面 W」角标），指标角标（L17）、共用件折叠（O13）、影响面（K15）、允许依赖图（U16）、分层总览（O13③）。
 * 束与显示派生走真实的 DeskState（desk.facts.structureDisplay），画布输入的组装同 GraphCanvas（bundleDesk.ts）。
 */
import { describe, expect, it } from 'vitest'
import { loadModel, projectLevel, structureView, type FileDep } from '@/model'
import { LAYOUT_VERSION, cacheKey, layoutView, withOverlay, type PositionedView } from '../../src/layout/layout'
import { canvasScene, type CanvasInput } from '../../src/layout/canvas'
import { DEPS, MODEL, openDesk, sceneOf, settle } from './bundleDesk'

type Scene = ReturnType<typeof canvasScene>
const deps = (s: Scene) => s.edges.filter(e => e.type === 'dep')
const ids = (s: Scene) =>
  deps(s)
    .map(e => e.id)
    .sort()
const node = (s: Scene, id: string) => s.nodes.find(n => n.id === id)!
const dep = (s: Scene, id: string) => deps(s).find(e => e.id === id)!

describe('L15、L21 束：一对节点一条，换边不换节点', () => {
  it('结构视角的节点与位置与交互视角一样（V12），交互边换成束——一对节点同方向只有一条，走线取并集布局', async () => {
    const desk = await openDesk()
    const { scene: s, positioned: pv } = await sceneOf(desk)
    desk.setMode('interaction')
    const { scene: i } = await sceneOf(desk)
    expect(s.nodes.map(n => [n.id, n.position, n.width, n.height])).toEqual(i.nodes.map(n => [n.id, n.position, n.width, n.height]))
    expect(s.edges.every(e => e.type === 'dep')).toBe(true)
    expect(i.edges.every(e => e.type === 'route')).toBe(true)
    // 只引类型（util → log）收起，跨界（ui → api）折叠；impl → api 可由 impl → util → api 推出，静息态不画（L42）；节点上不再标「另直连 N」（ADR-0086）
    expect('direct' in node(s, 'core.impl').data).toBe(false)
    expect(ids(s)).toEqual(['bundle:core.api->core.log', 'bundle:core.impl->core.log', 'bundle:core.impl->core.util', 'bundle:core.util->core.api'])
    const pairs = deps(s).map(e => `${e.source}|${e.target}`)
    expect(new Set(pairs).size).toBe(pairs.length)
    for (const e of deps(s)) {
      expect(e.data.route.points).toEqual(pv!.edges.get(e.id)!.points)
      expect(e.zIndex).toBe(1)
    }
  })

  it('L57（ADR-0081）：束不进布局，另行走线（routeOverlay）；缓存键不含束 ID；开关切换节点不动', async () => {
    const desk = await openDesk()
    const links = desk.facts.layoutLinks.value!
    expect(links.edges.map(e => e.id).every(id => id.startsWith('bundle:'))).toBe(true)
    expect(links.edges.map(e => e.id)).toContain('bundle:core.util->core.log')
    const key = cacheKey(desk.view.value!, {}, desk.facts.layoutTiers.value)
    expect(key).toContain(LAYOUT_VERSION)
    expect(key).not.toContain('bundle:core.util->core.log')
    const closed = (await sceneOf(desk)).scene
    const open = (await sceneOf(desk, { typeOnly: true })).scene
    expect(ids(closed)).not.toContain('bundle:core.util->core.log')
    expect(ids(open)).toContain('bundle:core.util->core.log')
    expect(closed.nodes.map(n => [n.id, n.position])).toEqual(open.nodes.map(n => [n.id, n.position]))
  })
})

describe('L16、L21① 束的编码', () => {
  it('线型与端点取最强形态、档取最强；线宽按束内元素级边条数三档；形态不止一种时「×N 元素」角标，悬停列各形态与元素', async () => {
    const desk = await openDesk()
    // impl → api 可推出（L42）：悬停 impl 时画出
    desk.setHover({ kind: 'module', id: 'core.impl' })
    const { scene: s } = await sceneOf(desk, { typeOnly: true })
    const asm = dep(s, 'bundle:core.impl->core.api').data
    expect(asm.dep).toMatchObject({ kind: 'assembly', tier: 'invokes', forms: ['assembly', 'implements'], elements: 2, deps: 2 })
    expect(asm.weight).toBe(2)
    expect(asm.label).toBe('×2 元素')
    expect(asm.dep!.title).toContain('组装：Client（操作）')
    expect(asm.dep!.title).toContain('端口实现：get（端口）')
    // 子类强于使用
    expect(dep(s, 'bundle:core.impl->core.util').data.dep).toMatchObject({ kind: 'subclass', forms: ['subclass', 'use'] })
    expect(dep(s, 'bundle:core.impl->core.log').data.dep).toMatchObject({ kind: 'use', tier: 'value' })
    expect(dep(s, 'bundle:core.util->core.log').data.dep).toMatchObject({ kind: 'use', tier: 'type' })
    // 单一形态不带角标、线宽 1
    const one = dep(s, 'bundle:core.util->core.api').data
    expect(one.label).toBe('')
    expect(one.weight).toBe(1)
    expect(one.dep!.elements).toBeUndefined()
    // api → log：有调用、没有交互覆盖（K7）→ 未解释
    expect(dep(s, 'bundle:core.api->core.log').data).toMatchObject({ label: '未解释', warn: true, dep: { unexplained: true } })
    expect(one.dep!.title).toContain('交互覆盖 2 条')
  })

  it('U15：违规按状态给出三档红晕，违规的束不论档位照画', async () => {
    const rules = MODEL.replace('mayDependOn: []', 'mayDependOn: []\n    # 内核不得依赖界面')
    const desk = await openDesk(
      '/?level=core&v=s',
      [...DEPS, { from: 'src/core/log/l.ts', to: 'src/ui/view/a.ts', via: 'src/ui/view/a.ts', kind: 'type', line: 9 }],
      rules,
    )
    const { scene: s } = await sceneOf(desk)
    const v = dep(s, 'bundle:core.log->boundary:ui')
    expect(v.data.dep).toMatchObject({ tier: 'type', violation: 'new' })
    // L26：基线外的违规在标签位写「违规」（警示色），排在未解释之前
    expect(v.data.label.split(' · ')).toContain('违规')
    expect(v.data.warn).toBe(true)
  })
})

describe('B1–B4 过滤与计数', () => {
  it('缺省只引类型收起；只看交互使用时值使用也收起；只看未解释只留未解释的束；各自计数', async () => {
    const desk = await openDesk()
    // ADR-0086：画布角只剩值使用 / 已解释的留痕与说明；只引类型、另直连的计数挪到面板与矩阵（structureDisplay.hidden 照旧计数）
    expect((await sceneOf(desk)).scene.structure).toEqual({ valueHidden: 0, coveredHidden: 0, note: null })
    expect(desk.facts.structureDisplay({ typeOnly: false, invokesOnly: false, uncoveredOnly: false })!.hidden).toMatchObject({
      type: 1,
      reducible: 1,
      cycle: 0,
    })
    const inv = (await sceneOf(desk, { invokesOnly: true })).scene
    expect(ids(inv)).not.toContain('bundle:core.impl->core.log')
    expect(inv.structure!.valueHidden).toBe(1)
    const unc = (await sceneOf(desk, { uncoveredOnly: true })).scene
    expect(ids(unc)).toEqual(['bundle:core.api->core.log'])
    expect(unc.structure!.coveredHidden).toBe(6)
  })
})

describe('B2 跨界折叠', () => {
  it('一端是边界节点的束缺省不画（「界外」记号撤掉，量感在框外芯片的入 · 出，ADR-0086）；悬停或选中一端时画出', async () => {
    const desk = await openDesk()
    const { scene: s } = await sceneOf(desk)
    expect(ids(s)).not.toContain('bundle:boundary:ui->core.api')
    expect('crossFold' in node(s, 'core.api').data).toBe(false)
    desk.setHover({ kind: 'module', id: 'ui' })
    expect(ids((await sceneOf(desk)).scene)).toContain('bundle:boundary:ui->core.api')
    desk.setHover(null)
    desk.select({ kind: 'module', id: 'core.api' })
    await settle(desk)
    // 选中一端时画出（ADR-0081：表面展开不再进布局，束不散开到元素）
    expect(ids((await sceneOf(desk)).scene)).toContain('bundle:boundary:ui->core.api')
  })
})

describe('B3 选中束：聚焦与反向高亮承载的交互（L22）', () => {
  it('选中束时它高亮、不展开被依赖方（T2-7），不与两端相连的束变淡；它承载的交互临时画出；取消选中恢复', async () => {
    const desk = await openDesk()
    desk.select({ kind: 'dep', id: 'core.util->core.api' })
    await settle(desk)
    const { scene: s } = await sceneOf(desk)
    // 选中束只聚焦与高亮，不散开为元素级边（元素在面板看）
    const own = deps(s).filter(e => e.data.selected)
    expect(own.map(e => e.id)).toEqual(['bundle:core.util->core.api'])
    expect(dep(s, 'bundle:core.impl->core.log').data.dim).toBe(true)
    expect(dep(s, 'bundle:core.impl->core.util').data.dim).toBe(false)
    const carried = s.edges.filter(e => e.data.temp === 'carried')
    expect(carried).toHaveLength(1)
    expect(carried[0].data.edge.relationIds.sort()).toEqual(['rel.q', 'rel.q2'])
    // L26：标签位只写条数（「承载」由强调色晕表达，说明在悬停里）
    expect(carried[0].data.label).toBe('×2')
    expect(carried[0].data.title).toMatch(/^这条束承载的交互/)
    desk.select(null)
    const back = (await sceneOf(desk)).scene
    expect(deps(back).some(e => e.data.dim)).toBe(false)
    expect(back.edges.some(e => e.data.temp === 'carried')).toBe(false)
  })
})

describe('L22 承载叠加（交互视角）', () => {
  it('选中一条交互时承载段以结构边的形态记号临时画出并高亮，接到元素；缺段标「缺段」（L26，缺哪段在悬停）；无关的边与节点变淡', async () => {
    const desk = await openDesk('/?level=core')
    desk.select({ kind: 'relation', id: 'rel.q' })
    await settle(desk)
    const { scene: s } = await sceneOf(desk)
    const seg = s.edges.find(e => e.id.startsWith('carrier:rel.q:'))!
    expect(seg.type).toBe('dep')
    expect(seg.data.dep).toMatchObject({ carrier: true, kind: 'use', element: { name: 'get' } })
    expect(seg.data.selected).toBe(true)
    expect(seg.source).toBe('core.util')
    expect(seg.target).toBe('core.api')
    expect(s.edges.filter(e => e.type === 'route' && !e.data.selected && !e.data.temp).every(e => e.data.dim)).toBe(true)
    expect(node(s, 'core.log').data.dim).toBe(true)
    expect(node(s, 'core.util').data.dim).toBe(false)
    desk.select({ kind: 'relation', id: 'rel.gap' })
    await settle(desk)
    const gap = (await sceneOf(desk)).scene.edges.find(e => e.data.temp === 'carrier-gap')!
    expect(gap.data).toMatchObject({ label: '缺段', pill: true, warn: true, factState: 'unconfirmed' })
    expect(gap.data.title).toMatch(/缺段：/)
  })
})

describe('L17 指标角标、O13 共用件折叠、K15 影响面', () => {
  it('L17 修订（ADR-0086）：节点上不写 Ca / Ce；不稳定度色条只在「显示」打开时给（缺省关），交互视角不给', async () => {
    const desk = await openDesk()
    const { scene: s } = await sceneOf(desk)
    expect(node(s, 'core.impl').data.stability).toBeUndefined()
    expect('metrics' in node(s, 'core.impl').data).toBe(false)
    const m = desk.facts.metrics.value!.get('core.impl')!
    const { scene: on } = await sceneOf(desk, { stability: true })
    if (m.band) expect(node(on, 'core.impl').data.stability).toEqual({ band: m.band, instability: m.instability, ca: m.ca, ce: m.ce })
    desk.setMode('interaction')
    expect(node((await sceneOf(desk, { stability: true })).scene, 'core.impl').data.stability).toBeUndefined()
  })

  it('与架上共用件之间的束缺省不画、聚焦时画；节点上不再标「共用 ×N」（ADR-0086，去矩阵）', async () => {
    const shared = MODEL.replace('{ id: core.log, name: Log,', '{ id: core.log, name: Log, role: shared,')
    const desk = await openDesk('/?level=core&v=s', DEPS, shared)
    const { scene: s, positioned } = await sceneOf(desk)
    expect(positioned!.view.shelf).toEqual(['core.log'])
    // api → log 未解释（逐条的例外，F10），但另一端是共用件：仍按共用件折叠（L42①，议）
    expect(ids(s).some(id => id.endsWith('->core.log'))).toBe(false)
    expect('sharedCount' in node(s, 'core.impl').data).toBe(false)
    desk.setHover({ kind: 'module', id: 'core.impl' })
    expect(ids((await sceneOf(desk)).scene)).toContain('bundle:core.impl->core.log')
  })

  it('K15b：选中模块不投影闭包；面板查询影响面后按方向与距离标在节点上，闭包外变淡', async () => {
    const desk = await openDesk()
    desk.select({ kind: 'module', id: 'core.log' })
    await settle(desk)
    const { scene: quiet } = await sceneOf(desk)
    expect(quiet.nodes.some(n => n.data.impact || n.data.impactSelf)).toBe(false)
    desk.queryImpact({ mode: 'in', types: true })
    const { scene: s } = await sceneOf(desk)
    expect(node(s, 'core.api').data.impact).toMatchObject({ direction: 'in', distance: 1 })
    expect(node(s, 'core.log').data.impactSelf).toBe(true)
  })
})

describe('U16 没有代码事实时的允许依赖图', () => {
  const plain = (s: Partial<CanvasInput['structure']> & object, pv: PositionedView, index: ReturnType<typeof loadModel>['index']): CanvasInput => ({
    positioned: pv,
    index,
    selection: null,
    hover: null,
    stage: null,
    scenarioView: null,
    emphasis: null,
    participants: new Map(),
    mode: 'hide',
    reveal: [],
    diff: null,
    fileHits: null,
    branchPointId: null,
    structure: { view: null, typeOnly: false, metrics: null, impact: null, impactMode: 'in', cycles: null, ...s },
  })

  it('只画允许边（点线，不带档与指标），画布角注明；正在读取时不画边', async () => {
    const { index } = loadModel([
      { path: 'system.yaml', text: 'system: { id: sys, name: Sys }' },
      { path: 'modules.yaml', text: MODEL },
    ])
    const view = projectLevel(index, index.rootId)
    const sv = structureView(index, view, null)
    const pv = withOverlay(await layoutView(view, {}, null), { edges: sv.facts ? [] : sv.edges })
    const s = canvasScene(plain({ view: sv }, pv, index))
    expect(deps(s).map(e => [e.id, e.data.dep!.kind])).toEqual([['allowed:ui->core', 'allowed']])
    expect(s.structure!.note).toBe('没有代码事实，只画允许依赖')
    expect(s.nodes.every(n => !n.data.stability)).toBe(true)
    const loading = canvasScene(plain({ view: null, note: '正在读取代码事实…' }, pv, index))
    expect(deps(loading)).toHaveLength(0)
    expect(loading.structure!.note).toBe('正在读取代码事实…')
  })
})

describe('O13③ 分层总览', () => {
  it('带间画层间的束；核心模块的跨层依赖按对合成一条，只在聚焦它时画', async () => {
    const core = MODEL.replace('{ id: core.api, name: Api,', '{ id: core.api, name: Api, role: core,')
    const desk = await openDesk('/?v=s', DEPS, core)
    const { scene: quiet, positioned: pv } = await sceneOf(desk)
    expect(pv!.view.mode).toBe('layered')
    const band = dep(quiet, 'bundle:ui->core')
    expect(band.data.route).toEqual(pv!.edges.get('bundle:ui->core'))
    expect(ids(quiet).some(id => id.startsWith('chip:'))).toBe(false)
    expect(desk.facts.layoutLinks.value!.core!.map(e => e.id)).toContain('chip:bundle:ui->core.api')
    desk.setHover({ kind: 'module', id: 'core.api' })
    const hovered = (await sceneOf(desk)).scene
    const chip = dep(hovered, 'chip:bundle:ui->core.api')
    expect(chip.data.route).toEqual(pv!.coreEdges.get(chip.id))
    // L57（ADR-0081）：核心跨层依赖也经 routeOverlay 走正交线（不再是曲线）
    expect(chip.data.route.curve).toBeFalsy()
    expect(chip.data.route.points.length).toBeGreaterThan(1)
  })
})

describe('L42 环按组、可推出的退到计数（第十四轮 F9、F10）', () => {
  // util ⇄ log 成环（两条值使用，不是逐条例外）
  const use = (from: string, to: string): FileDep => ({ from, to, via: to, kind: 'value', line: 9, names: ['X'], uses: true })
  const CYC = [...DEPS, use('src/core/log/l.ts', 'src/core/util/u.ts'), use('src/core/util/u.ts', 'src/core/log/l.ts')]

  it('环内的束静息态不画（计数去面板「环」与环编号，画布角与节点不再写，ADR-0086）；单击环编号选中环组时画出，成员之外变淡', async () => {
    // 环：util → api → log → util（api → log 未解释，是逐条的例外，照画），另有 util → log
    const desk = await openDesk('/?level=core&v=s', CYC)
    const { scene: s } = await sceneOf(desk)
    expect(ids(s)).toContain('bundle:core.api->core.log')
    expect(ids(s)).not.toContain('bundle:core.util->core.log')
    expect(ids(s)).not.toContain('bundle:core.log->core.util')
    expect(ids(s)).not.toContain('bundle:core.util->core.api')
    expect('cycleHidden' in s.structure!).toBe(false)
    const no = node(s, 'core.util').data.cycle!
    expect(desk.facts.cycleHidden.value.get(no)).toBe(3)
    desk.select({ kind: 'cycle', id: String(no) })
    await settle(desk)
    const { scene: picked } = await sceneOf(desk)
    expect(ids(picked)).toEqual(expect.arrayContaining(['bundle:core.util->core.log', 'bundle:core.log->core.util']))
    expect(node(picked, 'core.util').data.cycleSelected).toBe(true)
    expect(node(picked, 'core.impl').data.dim).toBe(true)
    expect(desk.facts.cycleHidden.value.get(no) ?? 0).toBe(0)
  })

  it('可推出的束：静息不画（节点不再标「另直连 N」，ADR-0086），悬停一端时画出', async () => {
    const desk = await openDesk()
    const { scene: s } = await sceneOf(desk)
    expect(ids(s)).not.toContain('bundle:core.impl->core.api')
    expect(desk.facts.structureDisplay({ typeOnly: false, invokesOnly: false, uncoveredOnly: false })!.direct.get('core.impl')).toHaveLength(1)
    desk.setHover({ kind: 'module', id: 'core.api' })
    expect(ids((await sceneOf(desk)).scene)).toContain('bundle:core.impl->core.api')
  })
})

describe('L43 醒目度跟信息量走（第十四轮 F11）', () => {
  it('照画的例外（api → log 未解释）标 exception、画得最醒目；骨架不标', async () => {
    const desk = await openDesk()
    const { scene: s } = await sceneOf(desk)
    expect(dep(s, 'bundle:core.api->core.log').data.dep!.exception).toBe(true)
    expect(dep(s, 'bundle:core.util->core.api').data.dep!.exception).toBeUndefined()
  })
})
