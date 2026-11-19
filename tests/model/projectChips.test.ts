/** L58 / R1、L60（ADR-0086）：框外芯片的层序 side、量感「入 · 出」与本体——读冻结的架构台描述 */
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { loadModel, projectLevel, chipSide, type ViewNode } from '@/model'
import { readModelDir } from '../../vite/readModelDir'
import { FROZEN_MODEL_ROOT, SELF } from '../fixtures/frozen'

const { files } = readModelDir(path.join(FROZEN_MODEL_ROOT, SELF), FROZEN_MODEL_ROOT)
const { index } = loadModel(files)
const chips = (parent: string) => new Map(projectLevel(index, parent).nodes.filter(n => n.role === 'boundary').map(n => [n.moduleId, n] as [string, ViewNode]))

describe('L58 / R1：边界芯片按顶层的层比', () => {
  it('DeskState：呈现层在上，状态规则、Layout 同层，接入层、模型层在下（原型 1 号）', () => {
    const c = chips('state.desk')
    const side = (id: string) => c.get(id)?.side
    expect(side('present')).toBe('above')
    const same = [...c.values()].filter(n => n.side === 'same').map(n => n.moduleId)
    expect(same.length).toBeGreaterThan(0)
    for (const id of same) expect(index.pathOf.get(id)![1]).not.toBe('present')
    expect(side('state.transition')).toBe('same')
    expect(side('state.layout')).toBe('same')
    expect(side('access')).toBe('below')
    expect(side('model')).toBe('below')
  })
  it('同一顶层的层里不同带的邻居仍算同层；参与者不带 side', () => {
    const view = projectLevel(index, 'state.desk')
    for (const n of view.nodes.filter(n => n.role === 'actor')) expect(n.side).toBeUndefined()
    expect(chipSide(index, 'state.desk', 'state.desk')).toBe('same')
  })
})

describe('L60 / 1-7b：芯片量感与本体', () => {
  it('呈现层 → 模型层：根层合计 = 子模块 + 本体（A9；冻结描述里是 6 = 5 + 1，原型示意数据是 8 = 6 + 2）', () => {
    const root = projectLevel(index, index.rootId)
    const rootEdges = root.edges.filter(e => e.from === 'present' && e.to === 'model')
    const rootCount = rootEdges.reduce((s, e) => s + e.relationIds.length, 0)
    const m = chips('present').get('model')!
    expect((m.outbound ?? 0) + (m.bodyOut ?? 0)).toBe(rootCount)
    expect(rootCount).toBe(6)
    expect(m.outbound).toBe(5)
    expect(m.bodyOut).toBe(1)
    expect(m.side).toBe('below')
  })
  it('DeskState 芯片量感与原型 1 号一致：呈现层入 81，状态规则、Layout 出 9，接入层出 1，模型层出 35（另本体出 2）', () => {
    const c = chips('state.desk')
    expect(c.get('present')!.inbound).toBe(81)
    expect(c.get('state.transition')!.outbound).toBe(9)
    expect(c.get('state.layout')!.outbound).toBe(9)
    expect(c.get('access')!.outbound).toBe(1)
    expect(c.get('model')!.outbound).toBe(35)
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
