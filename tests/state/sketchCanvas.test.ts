/**
 * X56、X57、X59、X60（线 H，ADR-0089）视图状态层：草图挂在浏览的画布上——编辑态下照样投影（画布索引）、布局、行；
 * 换带是一条改动项、改动晕进画布场景；禁区给原因；拖回原带按基线次序；A11：AI 连改三轮，未改动的模块带内次序不变、文件里不写坐标。
 * 取代第二十三轮的 sketchStrataDrop.test.ts（旧画布的「拖进层带 = 换层 + 落位」）。
 */
import { describe, expect, it } from 'vitest'
import { nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { loadModel, seedFromBaseline, sketchText, stratumByKey, UNSTRATIFIED, UNSTRATIFIED_STRATUM, type EditBlock } from '../../src/model'
import { createDeskState, type ModelPayload } from '../../src/state/useDeskState'
import { NO_WRITER } from '../../src/state/sync/writer'
import { saveRequest } from '../../src/state/desk/edit/save'
import { rowsFor } from '../../src/layout/rows'
import { layoutView, restLines } from '../../src/layout/layout'
import { canvasScene } from '../../src/layout/canvas'

const SYSTEM = { path: 'system.yaml', text: 'system: { id: sys, name: S }' }
const BASE = {
  path: 'modules.yaml',
  text: `modules:
  - id: core
    name: Core
    kind: layer
    order: 1
    children:
      - id: core.a
        name: A
        children:
          - { id: core.a.x, name: X }
          - { id: core.a.y, name: Y }
          - { id: core.a.z, name: Z }
          - { id: core.a.w, name: W }
  - id: edge
    name: Edge
    kind: layer
    order: 2
    children:
      - { id: edge.b, name: B }
      - { id: edge.c, name: C }
relations:
  - { id: rel.x-y, from: core.a.x, to: core.a.y, type: queries }
  - { id: rel.y-z, from: core.a.y, to: core.a.z, type: queries }
  - { id: rel.b-x, from: edge.b, to: core.a.x, type: commands }
strata:
  core.a:
    - { id: up, name: 上, order: 1, asks: 问, admits: 判, mayDependOn: [down], members: [core.a.x, core.a.y] }
    - { id: down, name: 下, order: 2, asks: 问, admits: 判, members: [core.a.z, core.a.w] }
`,
}
const baseline = loadModel([SYSTEM, BASE]).index
const SKETCH = { path: 'sketches/core.a.yaml', text: sketchText(seedFromBaseline('core.a', baseline, { id: 'd' })) }

async function setup() {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { render: () => null } }] })
  await router.push('/')
  const payload: ModelPayload = {
    dir: 'x',
    files: [SYSTEM, SKETCH],
    compare: { current: { label: '当前版本', dir: 'x', files: [SYSTEM, BASE] } },
    sketch: { file: 'designs/d/sketches/core.a.yaml', path: 'sketches/core.a.yaml', hash: 'h0' },
    sketchFiles: [{ mount: 'core.a', file: 'designs/d/sketches/core.a.yaml', path: 'sketches/core.a.yaml', hash: 'h0' }],
    sketchPrompt: 'PROMPT',
    designs: [{ id: 'd', name: 'D', status: 'draft', revisions: [], problems: [] }],
  }
  const desk = createDeskState(async () => payload, { version: { design: 'd', revision: 'sketch' }, writer: NO_WRITER, project: 'p' })
  desk.attachRouter(router)
  await desk.init()
  return desk
}
const band = (desk: Awaited<ReturnType<typeof setup>>, id: string) => desk.view.value!.bands!.find(b => b.stratum === `core.a/${id}`)!
const members = (desk: Awaited<ReturnType<typeof setup>>) =>
  Object.fromEntries(rowsFor(desk.view.value!, desk.layoutTiers.value).map(r => [r.id, r.members.filter(m => !m.startsWith('more:'))]))
const edit = (ops: unknown[]): EditBlock => ({ kind: 'edit', ops: ops as EditBlock['ops'] })

describe('X56 草图 = 浏览的画布', () => {
  it('编辑态照样投影：分层总览、两条带；画布索引带着范围外的上下文（框外芯片 edge.b）；设计索引仍只有草图', async () => {
    const desk = await setup()
    expect(desk.edit.active.value).toBe(true)
    const v = desk.view.value!
    expect(v.mode).toBe('layered')
    expect(v.bands!.map(b => b.stratum)).toEqual(['core.a/up', 'core.a/down'])
    expect(v.nodes.some(n => n.id === 'boundary:edge')).toBe(true)
    // 草图没引用的 edge.c：画布索引里有（当前版本作底），设计索引里没有（校验、对比、改动清单的口径不变）
    expect(desk.index.value!.modules.has('edge.c')).toBe(true)
    expect(desk.edit.index.value!.modules.has('edge.c')).toBe(false)
    // 刚打开没有改动：没有晕
    expect(desk.editMarks.value!.halo.size).toBe(0)
    await nextTick()
    expect(desk.positioned.value?.view).toBe(v)
  })
})

describe('X57 换带：一条改动项，图按新的带重排，改动晕进画布', () => {
  it('换带 → 清单一条「换带」；视图里它在新带；晕「restratified」、徽标「移」；跨带变带内的关系总是画出', async () => {
    const desk = await setup()
    expect(desk.edit.restratify('core.a.y', 'down')).toMatchObject({ ok: true })
    const items = desk.edit.changes.items.value
    expect(items.map(i => [i.kind, i.by])).toEqual([['restratified', 'human']])
    // 带内次序 = 声明顺序（父模块的子模块顺序，L56）：y 在 z、w 之前声明
    expect(band(desk, 'down').coreModuleIds).toEqual(['core.a.y', 'core.a.z', 'core.a.w'])
    const m = desk.editMarks.value!
    expect(m.halo.get('core.a.y')).toBe('restratified')
    expect(m.badges.get('core.a.y')).toBe('移')
    // y → z 由跨带变带内（裁决 22）：从「未画」挪进 editEdges（X59、Q9；不进布局的边，节点不动）
    expect(desk.view.value!.editEdges?.some(e => e.relationIds.includes('rel.y-z'))).toBe(true)
    expect(desk.view.value!.edges.some(e => e.relationIds.includes('rel.y-z'))).toBe(false)
    expect((desk.view.value!.undrawn ?? []).flatMap(u => u.relationIds)).not.toContain('rel.y-z')
    // Q9：预算把它计入常显关系束、「+N 条未画」不计它（草图里预算与未画照常给，1-1）
    // 预算数画布静息场景画出的线（budget.ts restLines，审核 86 G3）：编辑层把 editEdges 画出来，所以计入
    const v = desk.view.value!
    const scene = canvasScene({
      positioned: await layoutView(v),
      index: desk.index.value,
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
      edit: desk.editMarks.value,
    })
    const shown = restLines(scene.edges, new Set()).shown
    const drawnEdit = scene.edges.filter(e => v.editEdges!.some(x => x.id === e.id)).length
    expect(drawnEdit).toBe(v.editEdges!.length)
    expect(shown).toBeGreaterThanOrEqual(v.editEdges!.length + 1)
    expect(desk.facts.undrawn.value?.total ?? 0).toBe((desk.view.value!.undrawn ?? []).reduce((n, u) => n + u.relationIds.length, 0))
  })

  it('禁区：「未归层」与不存在的带给原因、不产生改动', async () => {
    const desk = await setup()
    expect(desk.edit.restratifyRefusal('core.a.x', UNSTRATIFIED)).toContain('未归层')
    expect(desk.edit.restratify('core.a.x', 'nope')).toMatchObject({ ok: false })
    expect(desk.edit.changes.items.value).toEqual([])
  })

  it('X58：拖回原带按基线次序插回，项消失、草图不算改过', async () => {
    const desk = await setup()
    desk.edit.restratify('core.a.x', 'down')
    desk.edit.restratify('core.a.x', 'up')
    expect(band(desk, 'up').coreModuleIds).toEqual(['core.a.x', 'core.a.y'])
    expect(desk.edit.changes.items.value).toEqual([])
    expect(desk.edit.dirty.value).toBe(false)
  })
})

describe('X60 「未归层」带：没指定层的新模块落在最下面一条合成带里，永远按多成员的带画、带名「未归层」', () => {
  it('只加一个也不按单成员层画（不以模块自己命名）；不是落点、不在设计索引里', async () => {
    const desk = await setup()
    expect(
      desk.edit.changes.applyAgentRound(
        [edit([{ op: 'edit', sketch: 'core.a', edit: { op: 'addModule', parent: 'core.a', name: '新的', id: 'core.a.fresh' } }])],
        't1',
      ),
    ).toMatchObject({ applied: true })
    const last = desk.view.value!.bands!.at(-1)!
    expect(last.stratum).toBe(`core.a/${UNSTRATIFIED_STRATUM}`)
    expect(last.layerId.startsWith('s:')).toBe(true)
    expect(last.coreModuleIds).toEqual(['core.a.fresh'])
    expect(stratumByKey(desk.index.value!, last.stratum)?.name).toBe('未归层')
    expect(desk.view.value!.nodes.find(n => n.id === 'core.a.fresh')?.role).toBe('core')
    expect(desk.edit.index.value!.strata.get('core.a')!.some(s => s.id === UNSTRATIFIED_STRATUM)).toBe(false)
  })
})

describe('A11：AI 连改三轮，未改动的模块带内次序不变；文件里不写坐标', () => {
  it('三轮各加一个模块：上、下两带里原有模块的次序不变，新模块排带尾；保存的草图没有 layout', async () => {
    const desk = await setup()
    const before = members(desk)
    const add = (n: number, stratum: string) =>
      desk.edit.changes.applyAgentRound(
        [
          edit([
            { op: 'edit', sketch: 'core.a', edit: { op: 'addModule', parent: 'core.a', name: `N${n}`, id: `core.a.n${n}` } },
            { op: 'edit', sketch: 'core.a', edit: { op: 'setStratum', id: `core.a.n${n}`, stratum } },
          ]),
        ],
        `t${n}`,
      )
    for (const [n, s] of [
      [1, 'up'],
      [2, 'down'],
      [3, 'up'],
    ] as const)
      expect(add(n, s)).toMatchObject({ applied: true })
    const after = members(desk)
    const up = before[band(desk, 'up').layerId]
    const down = before[band(desk, 'down').layerId]
    expect(after[band(desk, 'up').layerId]).toEqual([...up, 'core.a.n1', 'core.a.n3'])
    expect(after[band(desk, 'down').layerId]).toEqual([...down, 'core.a.n2'])
    const req = saveRequest(desk.edit.session.value!, baseline)
    expect(req.sketches.every(w => w.sketch.layout === undefined)).toBe(true)
  })
})
