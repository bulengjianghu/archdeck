/** L58 / R1、L60（ADR-0086）：框外芯片的层序 side、量感「入 · 出」与本体——读冻结的架构台描述 */
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { cellKey, layerInnerCounts, loadModel, matrixProjection, projectLevel, chipSide, undrawnDeps, type ViewNode } from '@/model'
import { layoutView, type PositionedView } from '../../src/layout/layout'
import { canvasScene, type CanvasInput } from '../../src/layout/canvas'
import { readModelDir } from '../../vite/readModelDir'
import { FROZEN_MODEL_ROOT, SELF } from '../fixtures/frozen'

const { files } = readModelDir(path.join(FROZEN_MODEL_ROOT, SELF), FROZEN_MODEL_ROOT)
const { index } = loadModel(files)
const restInput = (positioned: PositionedView): CanvasInput => ({
  positioned,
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
})
const chips = (parent: string) => new Map(projectLevel(index, parent).nodes.filter(n => n.role === 'boundary').map(n => [n.moduleId, n] as [string, ViewNode]))

describe('L58 / R1：边界芯片按顶层的层比', () => {
  it('DeskState：呈现层在上，状态规则、Layout 与并列的接入层同层，模型层在下（原型 1 号）', () => {
    const c = chips('state.desk')
    const side = (id: string) => c.get(id)?.side
    expect(side('present')).toBe('above')
    const same = [...c.values()].filter(n => n.side === 'same').map(n => n.moduleId)
    expect(same.length).toBeGreaterThan(0)
    for (const id of same) expect(index.pathOf.get(id)![1]).not.toBe('present')
    expect(side('state.transition')).toBe('same')
    expect(side('state.layout')).toBe('same')
    // 第二十七轮 ST-9：接入层与视图状态层并列（order 相同），框外芯片算同层（chipSide 按 order 比，与矩阵同口径）
    expect(side('access')).toBe('same')
    expect(side('model')).toBe('below')
  })
  it('同一顶层的层里不同带的邻居仍算同层；参与者不带 side', () => {
    const view = projectLevel(index, 'state.desk')
    for (const n of view.nodes.filter(n => n.role === 'actor')) expect(n.side).toBeUndefined()
    expect(chipSide(index, 'state.desk', 'state.desk')).toBe('same')
  })
})

describe('L60 / 1-7b：芯片量感与本体', () => {
  it('呈现层 → 模型层：根层合计 = 子模块 + 本体（A9；冻结描述里是 7 = 6 + 1，原型示意数据是 8 = 6 + 2）', () => {
    const root = projectLevel(index, index.rootId)
    const rootEdges = root.edges.filter(e => e.from === 'present' && e.to === 'model')
    const rootCount = rootEdges.reduce((s, e) => s + e.relationIds.length, 0)
    const m = chips('present').get('model')!
    expect((m.outbound ?? 0) + (m.bodyOut ?? 0)).toBe(rootCount)
    expect(rootCount).toBe(7)
    expect(m.outbound).toBe(6)
    expect(m.bodyOut).toBe(1)
    expect(m.side).toBe('below')
  })
  it('DeskState 芯片量感（原型 1 号的读法，2026-11-20 快照的数）：呈现层入 84，状态规则出 12、Layout 出 8，接入层出 1，模型层出 37（另本体出 2）', () => {
    const c = chips('state.desk')
    expect(c.get('present')!.inbound).toBe(84)
    expect(c.get('state.transition')!.outbound).toBe(12)
    expect(c.get('state.layout')!.outbound).toBe(8)
    expect(c.get('access')!.outbound).toBe(1)
    expect(c.get('model')!.outbound).toBe(37)
    expect(c.get('model')!.bodyOut).toBe(2)
  })
  it('入 · 出以当前框为准：与画出的边界边条数一致（不含本体）', () => {
    const view = projectLevel(index, 'state.desk')
    for (const n of view.nodes.filter(n => n.role === 'boundary')) {
      const inc = view.edges.filter(e => e.from === n.id).reduce((s, e) => s + e.relationIds.length, 0) + (view.shelfEdges ?? []).filter(e => e.from === n.id).reduce((s, e) => s + e.relationIds.length, 0)
      const out = view.edges.filter(e => e.to === n.id).reduce((s, e) => s + e.relationIds.length, 0) + (view.shelfEdges ?? []).filter(e => e.to === n.id).reduce((s, e) => s + e.relationIds.length, 0)
      expect(n.inbound ?? 0).toBe(inc)
      expect(n.outbound ?? 0).toBe(out)
    }
  })
})

describe('L61「+N 条未画」与 L62「层内 N」', () => {
  // 第二十七轮 ADR-0090：快照里已没有多成员带（DeskState 不再分层），改看接入层——同序并列的单成员层不是多成员带，层间直连照画、不计入「+N」
  it('接入层：只有多成员带的带内直连才计入「+N」——同序并列的单成员层之间照画（ModelSource 插件 → agent 接口 2 条），不计', () => {
    const v = projectLevel(index, 'access')
    expect(v.undrawn).toBeUndefined()
    const drawn = v.edges.filter(e => e.from === 'access.model-source' && e.to === 'access.agent').reduce((n, e) => n + e.relationIds.length, 0)
    expect(drawn).toBe(2)
  })
  it('根层：层内关系不计入「+N」，没有真正省掉的线；带头「层内 N」等于矩阵按层汇总的对角（同一个 matrixProjection，Codex 第 8 条）', async () => {
    const v = projectLevel(index, index.rootId)
    expect(v.undrawn).toBeUndefined()
    const inner = layerInnerCounts(index, v, 'claim', null)
    const m = matrixProjection(index, v, 'claim', 'auto', null, null)
    const diag = new Map(m.rows.filter(a => a.kind === 'layer').map(a => [a.node, m.cells.get(cellKey(a.id, a.id))?.count ?? 0]))
    expect(diag.size).toBe(v.bands!.length)
    expect(inner).toEqual(diag)
    // 含更深一层内部的交互：视图状态层的对角大于它的子模块之间的条数（原 18）
    expect(inner.get('state')!).toBeGreaterThan(18)
    // 画布的带头读同一份：canvasScene 的带节点数据 = 矩阵对角
    const scene = canvasScene({ ...restInput(await layoutView(v)), bandInner: inner })
    for (const b of v.bands!) expect(scene.nodes.find(n => n.id === b.layerId)!.data.band?.inner).toBe(diag.get(b.layerId) || undefined)
  })
  it('普通层次：两端都折进同一个「+N」占位的关系计入；聚合进带间线 / 画出的线不计', () => {
    const files = [
      { path: 'system.yaml', text: 'system: { id: sys, name: Sys }' },
      {
        path: 'modules.yaml',
        text: `modules:
  - { id: p, name: P, responsibility: x }
${['c', 'a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8'].map(id => `  - { id: p.${id}, parent: p, name: ${id}, responsibility: x${id === 'c' ? ', role: core' : ''} }`).join('\n')}
relations:
  - { id: r1, from: p.a1, to: p.a2, type: commands }
  - { id: r2, from: p.a1, to: p.a2, type: queries }
  - { id: r3, from: p.c, to: p.a3, type: commands }
`,
      },
    ]
    const { index: idx } = loadModel(files)
    const v = projectLevel(idx, 'p')
    expect(v.fold?.members.length).toBe(8)
    expect(v.undrawn).toEqual([{ from: 'p.a1', to: 'p.a2', relationIds: ['r1', 'r2'] }])
    expect(undrawnDeps(idx, v, [{ from: 'p.a1', to: 'p.a3' }, { from: 'p.c', to: 'p.a3' }])).toEqual([{ from: 'p.a1', to: 'p.a3', count: 1 }])
  })
  it('叶子模块的层次为空：本体关系不补芯片', () => {
    const leaf = [...index.modules.keys()].find(id => !(index.childrenOf.get(id) ?? []).length)!
    expect(projectLevel(index, leaf).nodes).toEqual([])
  })
})
