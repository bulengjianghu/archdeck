/**
 * 1-5「线、表、详情、页头同一份数据」、验收 A3（线 G，ADR-0087）：同一个 LevelContrast（架构台自己的真实判定，冻结快照）喂四处——
 * 画布的线集合（canvas/contrast.ts contrastLines）、页头计数（counts）、核对的处清单（panel/contrastRows.ts）、矩阵投影（model/matrix.ts）——
 * 各处的计数与判定逐项相等。另含逐处导航（places.ts）与承载链和面板一致（A4）、未解释依赖反查零命中（A5）。
 */
import { describe, expect, it } from 'vitest'
import { DEFAULT_PROJECT_OPTIONS, carriersOf, matrixProjection, projectLevel, type Baseline, type LevelContrast, type LevelView } from '@/model'
import { levelContrast } from '@/model'
import { contrastLines } from '../../src/layout/canvas/contrast'
import { contrastRows } from '../../src/components/panel/contrastRows'
import { placeCursor, stepMember, stepPlace } from '../../src/state/desk/browse/places'
import { frozenH5player, frozenSelf } from '../model/governance/contrastFrozen'
import { pilotFrozenSourceAvailable } from '../pilot-fixture'
import { RULES, setup as k29 } from '../model/governance/helpers'

const LEVELS = ['state.desk', 'state', 'present', 'model']

function setup(level: string) {
  const s = frozenSelf()
  const view = projectLevel(s.index, level)
  const c = levelContrast(s.index, view, s.report, s.carriers, s.report.baseline)
  return { s, view, c }
}

const sum = <T>(xs: Iterable<T>, f: (x: T) => number) => [...xs].reduce((n, x) => n + f(x), 0)

/**
 * 四处逐项相等（B-02 K29：违规按条、已登记按条、未解释按依赖）：① 画布线集合 ② 页头 ③ 核对行（每处 = place.counts）④ 矩阵格；
 * 交互的无承载 / 缺段 / 不判定，依赖的未解释 / 违规 / 已登记都比
 */
function fourWays(index: Parameters<typeof contrastLines>[0], view: LevelView, c: LevelContrast, report: Parameters<typeof contrastLines>[3]) {
  const counts = {
    none: c.counts.none,
    partial: c.counts.partial,
    undescribed: c.counts.undescribed,
    violations: c.counts.violations,
    knownViolations: c.counts.knownViolations,
  }
  // ① 画布：同一条关系在视图边与核心跨层边上都出现时只算一次（own，同 levelContrast 的口径）
  const lines = contrastLines(index, view, c, report)
  const es = [...lines.edges.values()]
  expect({
    none: sum(es, e => e.own.none),
    partial: sum(es, e => e.own.partial),
    undescribed: sum(es, e => e.undescribed) + sum(lines.deps, d => d.undescribed),
    violations: sum(es, e => e.violations) + sum(lines.deps, d => d.violations),
    knownViolations: sum(es, e => e.knownViolations) + sum(lines.deps, d => d.knownViolations),
  }).toEqual(counts)
  expect(sum(es, e => e.own.unjudged)).toBe(c.counts.unjudged)
  // 每条差异依赖都能在画布上找到它的线（依赖差异线，或它挂着的同方向交互线）——选中它（d:）时那条线画出
  const onLines = new Set([...lines.deps.flatMap(d => d.deps), ...es.flatMap(e => e.deps)])
  for (const p of c.places) for (const m of p.members) if (m.kind === 'dep') expect(onLines.has(m.id)).toBe(true)
  // 画布上标了「处」的线 = 页头的处
  const drawnPlaces = new Set([...es.flatMap(e => (e.place ? [e.place] : [])), ...lines.deps.map(d => d.place)])
  expect([...drawnPlaces].sort()).toEqual(c.places.map(p => p.key).sort())
  // ② 页头：未证实 = 无承载 + 缺段；处数 = places
  expect(c.counts.unproven).toBe(c.counts.none + c.counts.partial)
  expect(c.counts.places).toBe(c.places.length)
  // ③ 核对：处清单与页头同数、同序；每处的五个数 = place.counts，相加 = 页头
  const rows = contrastRows(c)
  expect(rows.map(r => r.key)).toEqual(c.places.map(p => p.key))
  rows.forEach((r, i) =>
    expect({ none: r.none, partial: r.partial, undescribed: r.undescribed, violations: r.violations, knownViolations: r.knownViolations }).toEqual(
      c.places[i].counts,
    ),
  )
  expect({
    none: sum(rows, r => r.none),
    partial: sum(rows, r => r.partial),
    undescribed: sum(rows, r => r.undescribed),
    violations: sum(rows, r => r.violations),
    knownViolations: sum(rows, r => r.knownViolations),
  }).toEqual(counts)
  // ④ 矩阵（D）：对照态格的差异合计 = 页头（违规 = 新 + 已登记）
  const cells = [...matrixProjection(index, view, 'contrast', 'module', c, report as never).cells.values()]
  const d = (k: string) => sum(cells, x => (x.diff as Record<string, number> | undefined)?.[k] ?? 0)
  expect({
    none: d('none'),
    partial: d('partial'),
    undescribed: d('undescribed'),
    violations: d('violation') + d('known'),
    knownViolations: d('known'),
  }).toEqual(counts)
}

describe('四处同源（C5、1-5、A3；B-02 K29）：画布、页头、核对、矩阵读同一个 LevelContrast', () => {
  for (const level of LEVELS)
    it(`架构台 ${level}：各处的条数与处逐项相等`, () => {
      const { s, view, c } = setup(level)
      fourWays(s.index, view, c, s.report)
    })

  // h5player 两层（冻结快照 + 当时的治理基线，B 给的期望数）；冻结的试点项目源码不在本机（缺 ARCH_WORKSPACE_ROOT 指向上游检出）时跳过这组，收集期不加载
  const H5PLAYER_FROZEN = pilotFrozenSourceAvailable('h5player')
  const h5 = H5PLAYER_FROZEN ? frozenH5player() : undefined
  const h5Expect: Record<string, Partial<LevelContrast['counts']>> = {
    infra: { unproven: 9, undescribed: 0, violations: 164, knownViolations: 141, places: 9 },
    app: { unproven: 23, none: 22, partial: 1, undescribed: 0, violations: 164, knownViolations: 141, places: 12 },
  }
  for (const level of ['infra', 'app'])
    it.skipIf(!H5PLAYER_FROZEN)(`h5player ${level}：页头为 B 对过的数，四处逐项相等；已登记的处必有、排在新的之后`, () => {
      const view = projectLevel(h5!.index, level, DEFAULT_PROJECT_OPTIONS)
      const c = levelContrast(h5!.index, view, h5!.report, h5!.carriers, h5!.report.baseline)
      expect(c.counts).toMatchObject(h5Expect[level])
      fourWays(h5!.index, view, c, h5!.report)
      const firstKnown = c.places.findIndex(p => p.known)
      expect(firstKnown).toBeGreaterThanOrEqual(0)
      expect(c.places.slice(firstKnown).every(p => p.known)).toBe(true)
    })

  // B 的 K29 夹具：一条依赖两条违规（新旧各一）、已登记违规兼有未解释、新违规——Codex 说的没覆盖的情形
  it('K29 夹具（多条违规、新旧混合、兼有未解释）：四处逐项相等；兼有未解释的违规成员带「未解释」副标签', () => {
    const rules = RULES.replace(
      '    - { module: ui.view, mayDependOn: [ui.store], reason: 视图只认状态 }',
      '    - { module: ui.view, mayDependOn: [ui.store], reason: 视图只认状态 }\n    - { module: core.impl, mayDependOn: [], reason: 实现不外依赖 }',
    )
    const baseline: Baseline = {
      createdAt: '2026-11-19',
      violations: ['deps:ui.view:ui.view->core.util', 'layer:core:core.impl->ui.view'],
      cyclicity: k29(rules).report.cyclicity,
    }
    const f = k29(rules, baseline)
    const view = projectLevel(f.index, 'sys', DEFAULT_PROJECT_OPTIONS)
    const c = levelContrast(f.index, view, f.report, carriersOf(f.index, f.report, { entryOf: f.entryOf, own: f.own }), baseline)
    expect(c.counts).toMatchObject({ undescribed: 3, violations: 4, knownViolations: 2 })
    fourWays(f.index, view, c, f.report)
    const row = contrastRows(c)
      .flatMap(r => r.members)
      .find(m => m.id === 'core.impl->ui.view')!
    expect(row.alsoUndescribed).toBe(true)
  })
})

describe('V24 逐处导航（places.ts）：停在一处选中 b:，当前成员选中 r: / d:；先过新的', () => {
  const { c } = setup('state.desk')
  it('不在任何一处时下一处 = 第 1 处；首尾循环；成员按处内次序', () => {
    expect(c.places.length).toBeGreaterThan(1)
    const first = stepPlace(c, null, 1)
    expect(first).toEqual({ kind: 'pair', id: c.places[0].key })
    expect(placeCursor(c, first)).toEqual({ place: 0, member: null, total: c.places.length })
    expect(stepPlace(c, first, -1)).toEqual({ kind: 'pair', id: c.places[c.places.length - 1].key })
    const m = stepMember(c, first, 1)!
    const m0 = c.places[0].members[0]
    expect(m).toEqual({ kind: m0.kind === 'relation' ? 'relation' : 'dep', id: m0.id })
    expect(placeCursor(c, m)).toMatchObject({ place: 0, member: 0 })
    // 从成员上「下一处」走到第 2 处
    expect(stepPlace(c, m, 1)).toEqual({ kind: 'pair', id: c.places[1].key })
  })
  it('已登记的处排在新的之后（K29，裁决 46③）', () => {
    const known = (x: LevelContrast['places'][number]) => x.known
    const firstKnown = c.places.findIndex(known)
    if (firstKnown >= 0) expect(c.places.slice(firstKnown).every(known)).toBe(true)
  })
})

describe('A4、A5：承载链与面板同一份判定；未解释的依赖反查零命中', () => {
  it('承载链命中（K20）与承载的段一致：每条依赖的 carries 里的交互，其承载链都有一段落在这条依赖上', () => {
    const { s, c } = setup('state.desk')
    for (const [key, d] of c.deps)
      for (const r of d.carries) expect(s.carriers.get(r)!.segments.some(seg => seg.edge && `${seg.edge.fromModule}->${seg.edge.toModule}` === key)).toBe(true)
  })
  // 第二十七轮快照 2026-11-20：架构台自己（与另两个冻结项目）已没有未解释的依赖，改用 K29 夹具（未解释 3 条）验同一条判定
  it('未解释的依赖：承载链命中 0 条（没有交互亮起），也没有覆盖关系（K29 夹具）', () => {
    const f = k29()
    const view = projectLevel(f.index, 'sys', DEFAULT_PROJECT_OPTIONS)
    const c = levelContrast(f.index, view, f.report, carriersOf(f.index, f.report, { entryOf: f.entryOf, own: f.own }), f.report.baseline)
    const undescribed = [...c.deps.values()].filter(d => d.undescribed)
    expect(undescribed.length).toBeGreaterThan(0)
    for (const d of undescribed) {
      expect(d.carries).toEqual([])
      expect(d.covers).toEqual([])
    }
  })
})

describe('带到带每个方向一束（原型 1 号，ADR-0087）', () => {
  // 第二十七轮 ADR-0090：快照里已没有多成员带（s:<父>/<层>），改用分层的「接入」层次里模型源 → 存储（层即模块）按种类的两条视图边
  it('接入：模型源 → 存储按种类的几条视图边在画布上合成一条（×N、混合灰、选中键 b:），选中合进去的一条视图边时这一束也选中', async () => {
    const { mergeBandEdges } = await import('../../src/layout/canvas/bands')
    const { layoutView } = await import('../../src/layout/layout')
    const { canvasScene } = await import('../../src/layout/canvas')
    const { s, view } = setup('access')
    const pv = await layoutView(view, {}, null)
    const m = mergeBandEdges(pv)
    const id = 'pair:access.model-source=>access.store'
    expect(m.merged.get(id)?.length).toBeGreaterThan(1)
    expect(m.mixedKinds.has(id)).toBe(true)
    const total = view.edges.filter(e => e.from === 'access.model-source' && e.to === 'access.store').reduce((n, e) => n + e.relationIds.length, 0)
    const base = {
      index: s.index,
      hover: null,
      stage: null,
      scenarioView: null,
      emphasis: null,
      participants: new Map(),
      mode: 'hide' as const,
      reveal: [],
      diff: null,
      fileHits: null,
      branchPointId: null,
    }
    const scene = canvasScene({ ...base, positioned: pv, selection: { kind: 'edge', id: m.merged.get(id)![0] } })
    const e = scene.edges.find(x => x.id === id)!
    expect(e.data.label.startsWith(`×${total}`)).toBe(true)
    expect(e.data.mixedKinds).toBe(true)
    expect(e.data.selected).toBe(true)
    expect(scene.edges.filter(x => m.merged.get(id)!.includes(x.id))).toHaveLength(0)
  })
})

describe('V21 对照标签的避让（spreadLabels）', () => {
  it('压到已放的标签时沿自己的线滑开；不压的不动；同样输入同样输出', async () => {
    const { spreadLabels } = await import('../../src/layout/canvas/contrast')
    const line = (id: string, y: number) => ({
      id,
      points: [
        { x: 0, y },
        { x: 400, y },
      ],
      at: { x: 200, y },
      w: 80,
    })
    const slots = [line('a', 0), line('b', 6), line('c', 100)]
    const moved = spreadLabels(slots, [])
    expect([...moved.keys()]).toEqual(['b'])
    expect(moved.get('b')!.x).not.toBe(200)
    expect(spreadLabels(slots, [])).toEqual(moved)
  })
  it('L79 例外（终审 R-21）：rank 0（选中的线、承载链段）放不下也不收、占原位；rank 1 放不下时收进悬停，后放的让开 rank 0', async () => {
    const { spreadLabels } = await import('../../src/layout/canvas/contrast')
    const seg = (id: string, rank: number) => ({
      id,
      points: [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
      ],
      at: { x: 50, y: 0 },
      w: 90,
      rank,
    })
    // 整条线都压着障碍：没有可用的位置
    const wall = [
      { x: -20, y: -30, w: 140, h: 22 },
      { x: -20, y: 8, w: 140, h: 22 },
      { x: -20, y: -8, w: 4, h: 16 },
    ]
    const sel = seg('sel', 0)
    expect(spreadLabels([sel], [{ x: -20, y: -20, w: 140, h: 40 }]).get('sel')?.folded).toBeUndefined()
    expect(spreadLabels([{ ...sel, rank: 1 }], [{ x: -20, y: -20, w: 140, h: 40 }]).get('sel')?.folded).toBe(true)
    // rank 0 先放、占位：同一处的 rank 1 不能压它，只能收起或挪开
    const moved = spreadLabels([seg('b', 1), seg('a', 0)], wall)
    expect(moved.get('a')).toBeUndefined()
    const b = moved.get('b')
    expect(b && (b.folded || Math.abs(b.x - 50) >= 90)).toBeTruthy()
  })
})

describe('27 U、V21⑬（ADR-0087）：主张态的影响面按交互；分层总览选中核心模块时到框外芯片的一跳', () => {
  it('interactionImpact：传入 / 传出闭包按交互走、带最短距离，子树内不算', async () => {
    const { interactionImpact } = await import('../../src/state/desk/browse/facts')
    const { s } = setup('state.desk')
    const imp = interactionImpact(s.index, 'state.desk.browse')!
    expect(imp.outgoing.length).toBeGreaterThan(0)
    expect(imp.incoming.every(e => !e.module.startsWith('state.desk.browse.'))).toBe(true)
    expect(imp.outgoing[0].distance).toBe(1)
  })
  // 第二十七轮 ADR-0090：DeskState 不再分层，改在分层的「状态」层次（成员 state.desk / state.transition / state.layout）选中核心模块「浏览」
  it('选中「浏览」：按层收束（ADR-0091，取代 V21⑬ 的逐条一跳）——到框外芯片每个方向一根、到别的带一束或一根（ID pair:），都走正交线；核心跨层边不再逐条画', async () => {
    const { layoutView } = await import('../../src/layout/layout')
    const { canvasScene } = await import('../../src/layout/canvas')
    const { s, view } = setup('state')
    const pv = await layoutView(view, {}, null)
    const base = {
      index: s.index,
      hover: null,
      stage: null,
      scenarioView: null,
      emphasis: null,
      participants: new Map(),
      mode: 'hide' as const,
      reveal: [],
      diff: null,
      fileHits: null,
      branchPointId: null,
    }
    const scene = canvasScene({ ...base, positioned: pv, selection: { kind: 'module', id: 'state.desk.browse' } })
    const hops = scene.edges.filter(e => e.id.startsWith('pair:state.desk.browse=>') || (e.id.startsWith('pair:') && e.id.endsWith('=>state.desk.browse')))
    const chips = new Set(hops.map(e => (e.source === 'state.desk.browse' ? e.target : e.source)))
    expect(chips.has('boundary:model')).toBe(true)
    expect(hops.every(e => !e.data.dim && !e.data.route.curve)).toBe(true)
    expect(scene.edges.filter(e => e.id.startsWith('core:') && (e.source === 'state.desk.browse' || e.target === 'state.desk.browse'))).toHaveLength(0)
    const core = scene.edges.filter(e => e.data.bundleMembers && !e.source.startsWith('boundary:') && !e.target.startsWith('boundary:'))
    expect(core.length).toBeGreaterThan(0)
    expect(core.every(e => !e.data.route.curve)).toBe(true)
    // 一跳线与核心跨层边是激活的线（浮在带之上）；节点（芯片、核心模块）连同 ▣ 等记号仍在它们之上，命中区盖不住（explainer.spec:14）
    const leaves = scene.nodes.filter(n => n.type !== 'band' && n.type !== 'frame' && n.type !== 'tier')
    const top = Math.max(...[...hops, ...core].map(e => e.zIndex))
    expect(leaves.filter(n => chips.has(n.id) || n.id === 'state.desk.browse').every(n => n.zIndex > top)).toBe(true)
  })
})

describe('V21⑱（审核 S1、I2）：二级图的悬停与选中在画布上有对应的高亮目标（linkTargets 同一份映射，画布只管画）', async () => {
  const { layoutView } = await import('../../src/layout/layout')
  const { canvasScene } = await import('../../src/layout/canvas')
  const { linkTargets } = await import('../../src/state/transition/targets')
  const base = {
    hover: null,
    stage: null,
    scenarioView: null,
    emphasis: null,
    participants: new Map(),
    mode: 'hide' as const,
    reveal: [],
    diff: null,
    fileHits: null,
    branchPointId: null,
  }
  const { s, view } = setup('state.desk')
  const pv = await layoutView(view, {}, null)
  const idx = s.index
  // 应用里取输入输出同一份投影的那一行（desk.facts.portRelations）；单测没有表面数据，按交互声明的接口取
  const portRelations = (key: string) => [...idx.relations.values()].filter(r => r.interface === key).map(r => r.id)
  const sceneOf = (v: typeof view, p: typeof pv) => (sel: { kind: string; id: string } | null, hover: { kind: string; id: string } | null) =>
    canvasScene({
      ...base,
      index: idx,
      positioned: p,
      selection: sel,
      link: {
        hover: hover ? linkTargets(hover as never, v, idx, portRelations) : null,
        select: sel ? linkTargets(sel as never, v, idx, portRelations) : null,
      },
    })
  const scene = sceneOf(view, pv)
  // 第二十七轮 ADR-0090：DeskState 不再分层，静息不画的一束改在分层的「状态」层次（「浏览」是其中的核心模块）
  const layered = setup('state')
  const layeredPv = await layoutView(layered.view, {}, null)
  const layeredScene = sceneOf(layered.view, layeredPv)
  // 静息不画的一束：框外芯片 → 核心模块「浏览」（矩阵的格按模块写，画布上落到芯片）
  const chipPair = () => {
    const sel = canvasScene({ ...base, index: idx, positioned: layeredPv, selection: { kind: 'module', id: 'state.desk.browse' } })
    const hop = sel.edges.find(e => e.id.startsWith('pair:') && e.target === 'state.desk.browse' && e.source.startsWith('boundary:'))!
    return hop.id.slice('pair:'.length)
  }

  it('悬停矩阵格（模块对模块，静息不画；「状态」层次）：画布临时画出这一束并加悬停光晕；离开收回', () => {
    const pair = chipPair()
    const rest = layeredScene(null, null)
    expect(rest.edges.some(e => e.id === `pair:${pair}`)).toBe(false)
    const h = layeredScene(null, { kind: 'pair', id: pair })
    expect(h.edges.some(e => e.id === `pair:${pair}`)).toBe(true)
    expect(h.hoverEdges).toContain(`pair:${pair}`)
  })

  // 第二十七轮 ADR-0090：没有多成员带了，带到带合成的一束改在分层的「接入」层次（模型源 → 存储等按种类合成）
  it('悬停画着的一束（带到带合成的，「接入」层次）：落到那一束', async () => {
    const a = setup('access')
    const aScene = sceneOf(a.view, await layoutView(a.view, {}, null))
    const merged = aScene(null, null).edges.find(e => e.id.startsWith('pair:') && !e.data.dim)!
    const h = aScene(null, { kind: 'pair', id: merged.id.slice('pair:'.length) })
    expect(h.hoverEdges).toContain(merged.id)
  })

  it('选中端口（p:）：所属模块保持选中样子、一跳照旧，端口所在的束加选中光晕；悬停端口行落到同一束', () => {
    const key = 'if.desk.actions'
    const t = linkTargets({ kind: 'port', id: key }, view, idx, portRelations)!
    expect(t.focus).toBe('state.desk.browse')
    expect(t.relations.length).toBeGreaterThan(0)
    expect(t.pairs.length).toBeGreaterThan(0)
    const sc = scene({ kind: 'port', id: key }, null)
    expect(sc.nodes.find(n => n.id === 'state.desk.browse')!.data.selected).toBe(true)
    const modSel = canvasScene({ ...base, index: idx, positioned: pv, selection: { kind: 'module', id: 'state.desk.browse' } })
    const hops = (x: typeof sc) =>
      x.edges.filter(e => e.id.startsWith('pair:') && (e.source === 'state.desk.browse' || e.target === 'state.desk.browse')).map(e => e.id)
    expect(hops(sc).sort()).toEqual(hops(modSel).sort())
    // ADR-0091：端口所在的模块对收进了一束时，加光晕的是那一束（成员里有这个对端）
    const glowing = sc.edges.filter(e => e.data.selected)
    for (const p of t.pairs) {
      const [a, b] = p.split('=>')
      expect(glowing.some(e => `${e.source}=>${e.target}` === p || (e.data.bundleMembers?.includes(a === 'state.desk.browse' ? b : a) ?? false))).toBe(true)
    }
    const h = scene(null, { kind: 'port', id: key })
    expect(h.hoverEdges?.length).toBeGreaterThan(0)
  })
})

describe('1-8、A6（Codex 审核第 5 条）：承载链的元素名与次序和输入输出的端口行同源（portOrder）', async () => {
  const { carriersOf, ioProjection, interactionBundle, portOrder, surfaceOf } = await import('../../src/model')
  const s = frozenSelf()
  const src = { entryOf: s.entryOf, own: s.own }
  const surface = (m: string) => surfaceOf(s.index, src, m, s.report)
  const ports = (m: string) => portOrder(s.index, m, surface(m), s.own).flatMap(g => g.ports)
  const carriers = carriersOf(s.index, s.report, src, undefined, ports)
  const segs = [...carriers.values()].flatMap(c => c.segments.filter(x => x.port && x.edge))
  /** 输入输出里一个模块的端口行（同一份 portOrder 与交互散开），按显示次序 */
  const ioRows = (m: string) => {
    const parent = s.index.pathOf.get(m)!.slice(-2)[0]
    const io = ioProjection(
      s.index,
      projectLevel(s.index, parent),
      { kind: 'module', id: m },
      x => portOrder(s.index, x, surface(x), s.own),
      (x, ids) => interactionBundle(s.index, surface(x), ids),
    )
    return io?.kind === 'module' ? io.groups.flatMap(g => g.ports) : []
  }

  it('每一段找到的元素是这一段被接方的一个端口：键与名与输入输出那一行相同', () => {
    let checked = 0
    for (const seg of segs) {
      // 输入输出按「一层」看的模块（层模块）没有端口行，不比
      const rows = ioRows(seg.to)
      if (!rows.length) continue
      checked++
      expect(rows.find(r => r.key === seg.port!.key)?.name).toBe(seg.port!.name)
    }
    expect(checked).toBeGreaterThan(0)
  })

  it('段内有几个候选元素时取端口次序最前的那个（与输入输出的行序一致）：不给端口次序时取到的不会排在它前面', () => {
    const plain = carriersOf(s.index, s.report, src)
    for (const [id, c] of carriers)
      c.segments.forEach((seg, i) => {
        if (!seg.port) return
        const keys = ioRows(seg.to).map(r => r.key)
        const mine = keys.indexOf(seg.port.key)
        const other = plain.get(id)!.segments[i].edge?.element
        const otherKey = other ? (other.interfaceId ?? keys.find(k => k.endsWith(`#${other.name}`))) : undefined
        const theirs = otherKey ? keys.indexOf(otherKey) : -1
        if (mine >= 0 && theirs >= 0) expect(mine).toBeLessThanOrEqual(theirs)
      })
  })
})
