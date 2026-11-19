/**
 * 1-5「线、表、详情、页头同一份数据」、验收 A3（线 G，ADR-0087）：同一个 LevelContrast（架构台自己的真实判定，冻结快照）喂四处——
 * 画布的线集合（canvas/contrast.ts contrastLines）、页头计数（counts）、核对的处清单（panel/contrastRows.ts）、矩阵投影（model/matrix.ts）——
 * 各处的计数与判定逐项相等。另含逐处导航（places.ts）与承载链和面板一致（A4）、未解释依赖反查零命中（A5）。
 */
import { describe, expect, it } from 'vitest'
import { matrixProjection, projectLevel, type LevelContrast } from '@/model'
import { levelContrast } from '@/model'
import { contrastLines } from '../../src/layout/canvas/contrast'
import { contrastRows } from '../../src/components/panel/contrastRows'
import { placeCursor, stepMember, stepPlace } from '../../src/state/desk/browse/places'
import { frozenSelf } from '../model/governance/contrastFrozen'

const LEVELS = ['state.desk', 'state', 'present', 'model']

function setup(level: string) {
  const s = frozenSelf()
  const view = projectLevel(s.index, level)
  const c = levelContrast(s.index, view, s.report, s.carriers, s.report.baseline)
  return { s, view, c }
}

const sum = <T>(xs: Iterable<T>, f: (x: T) => number) => [...xs].reduce((n, x) => n + f(x), 0)

describe('四处同源（C5、1-5、A3）：画布、页头、核对、矩阵读同一个 LevelContrast', () => {
  for (const level of LEVELS)
    it(`${level}：各处的条数与处逐项相等`, () => {
      const { s, view, c } = setup(level)
      // ① 画布：交互线（视图边）上的无承载 / 缺段、交互线与依赖差异线上的违规 / 未解释
      const lines = contrastLines(s.index, view, c, s.report)
      // 同一条关系在视图边与核心跨层边上都出现时只算一次（own，同 levelContrast 的口径）
      expect(sum(lines.edges.values(), e => e.own.none)).toBe(c.counts.none)
      expect(sum(lines.edges.values(), e => e.own.partial)).toBe(c.counts.partial)
      expect(sum(lines.edges.values(), e => e.own.unjudged)).toBe(c.counts.unjudged)
      expect(sum(lines.edges.values(), e => e.violations) + sum(lines.deps, d => d.violations)).toBe(c.counts.violations)
      expect(sum(lines.edges.values(), e => e.knownViolations) + sum(lines.deps, d => d.knownViolations)).toBe(c.counts.knownViolations)
      expect(sum(lines.edges.values(), e => e.undescribed) + sum(lines.deps, d => d.undescribed)).toBe(c.counts.undescribed)
      // 每条差异依赖都能在画布上找到它的线（依赖差异线，或它挂着的同方向交互线）——选中它（d:）时那条线画出
      const onLines = new Set([...lines.deps.flatMap(d => d.deps), ...[...lines.edges.values()].flatMap(e => e.deps)])
      for (const p of c.places) for (const m of p.members) if (m.kind === 'dep') expect(onLines.has(m.id)).toBe(true)
      // 画布上标了「处」的线 = 页头的处
      const drawnPlaces = new Set([...[...lines.edges.values()].flatMap(e => (e.place ? [e.place] : [])), ...lines.deps.map(d => d.place)])
      expect([...drawnPlaces].sort()).toEqual(c.places.map(p => p.key).sort())
      // ② 页头：未证实 = 无承载 + 缺段；处数 = places
      expect(c.counts.unproven).toBe(c.counts.none + c.counts.partial)
      expect(c.counts.places).toBe(c.places.length)
      // ③ 核对：处清单与页头同数、同序；交互成员的无承载 / 缺段合计 = 页头
      const rows = contrastRows(c)
      expect(rows.map(r => r.key)).toEqual(c.places.map(p => p.key))
      expect(sum(rows, r => r.none)).toBe(c.counts.none)
      expect(sum(rows, r => r.partial)).toBe(c.counts.partial)
      // ④ 矩阵（D）：对照态格里的交互差异合计 = 页头
      const m = matrixProjection(s.index, view, 'contrast', 'module', c, s.report)
      const cells = [...m.cells.values()]
      expect(sum(cells, x => x.diff?.none ?? 0)).toBe(c.counts.none)
      expect(sum(cells, x => x.diff?.partial ?? 0)).toBe(c.counts.partial)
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
  it('未解释的依赖：承载链命中 0 条（没有交互亮起），也没有覆盖关系', () => {
    const { c } = setup('state.desk')
    const undescribed = [...c.deps.values()].filter(d => d.undescribed)
    expect(undescribed.length).toBeGreaterThan(0)
    for (const d of undescribed) {
      expect(d.carries).toEqual([])
      expect(d.covers).toEqual([])
    }
  })
})

describe('带到带每个方向一束（原型 1 号，ADR-0087）', () => {
  it('DeskState：同步适配器 → 会话按种类的几条视图边在画布上合成一条（×N、混合灰、选中键 b:），选中合进去的一条视图边时这一束也选中', async () => {
    const { mergeBandEdges } = await import('../../src/layout/canvas/bands')
    const { layoutView } = await import('../../src/layout/layout')
    const { canvasScene } = await import('../../src/layout/canvas')
    const { s, view } = setup('state.desk')
    const pv = await layoutView(view, {}, null)
    const m = mergeBandEdges(pv)
    const id = 'pair:s:state.desk/sync=>s:state.desk/session'
    expect(m.merged.get(id)?.length).toBeGreaterThan(1)
    expect(m.mixedKinds.has(id)).toBe(true)
    const total = view.edges.filter(e => e.from === 's:state.desk/sync' && e.to === 's:state.desk/session').reduce((n, e) => n + e.relationIds.length, 0)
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
  it('选中「浏览」：它到呈现层、状态规则、Layout、模型层的一跳各一条（ID pair:），走正交线；核心跨层边也改走正交线', async () => {
    const { layoutView } = await import('../../src/layout/layout')
    const { canvasScene } = await import('../../src/layout/canvas')
    const { s, view } = setup('state.desk')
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
    const core = scene.edges.filter(e => e.id.startsWith('core:'))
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
  const scene = (sel: { kind: string; id: string } | null, hover: { kind: string; id: string } | null) =>
    canvasScene({
      ...base,
      index: idx,
      positioned: pv,
      selection: sel,
      link: {
        hover: hover ? linkTargets(hover as never, view, idx, portRelations) : null,
        select: sel ? linkTargets(sel as never, view, idx, portRelations) : null,
      },
    })
  // 静息不画的一束：框外芯片 → 核心模块「浏览」（矩阵的格按模块写，画布上落到芯片）
  const chipPair = () => {
    const sel = canvasScene({ ...base, index: idx, positioned: pv, selection: { kind: 'module', id: 'state.desk.browse' } })
    const hop = sel.edges.find(e => e.id.startsWith('pair:') && e.target === 'state.desk.browse' && e.source.startsWith('boundary:'))!
    return hop.id.slice('pair:'.length)
  }

  it('悬停矩阵格（模块对模块，静息不画）：画布临时画出这一束并加悬停光晕；离开收回', () => {
    const pair = chipPair()
    const rest = scene(null, null)
    expect(rest.edges.some(e => e.id === `pair:${pair}`)).toBe(false)
    const h = scene(null, { kind: 'pair', id: pair })
    expect(h.edges.some(e => e.id === `pair:${pair}`)).toBe(true)
    expect(h.hoverEdges).toContain(`pair:${pair}`)
  })

  it('悬停画着的一束（带到带合成的）：落到那一束', () => {
    const merged = scene(null, null).edges.find(e => e.id.startsWith('pair:') && !e.data.dim)!
    const h = scene(null, { kind: 'pair', id: merged.id.slice('pair:'.length) })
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
    const glowing = sc.edges.filter(e => e.data.selected).map(e => `${e.source}=>${e.target}`)
    for (const p of t.pairs) expect(glowing).toContain(p)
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
