/** L37（第十四轮 F16，ADR-0043）：节点注记的位置表与静息态上限 */
import { describe, expect, it } from 'vitest'
import { NODE_MARK_SLOTS, REST_MARKS, markShown, presentMarks, restMarks, type NodeData } from '../../src/layout/canvas'

const base: NodeData = { moduleId: 'm', name: 'M', childCount: 0, selected: false, dim: false }
describe('L37 节点注记的位置表（ADR-0086 修订：只剩身份和状态）', () => {
  it('每槽只表一个维度，槽不重复；计入上限的只剩状态一槽；端口、量、没画出来的线、界外的槽撤掉', () => {
    expect(new Set(NODE_MARK_SLOTS.map(s => s.slot)).size).toBe(NODE_MARK_SLOTS.length)
    expect(new Set(NODE_MARK_SLOTS.map(s => s.dimension)).size).toBe(NODE_MARK_SLOTS.length)
    expect(NODE_MARK_SLOTS.filter(s => s.counted).map(s => s.slot)).toEqual(['top-left'])
    expect(NODE_MARK_SLOTS.map(s => s.dimension)).not.toContain('端口')
    expect(NODE_MARK_SLOTS.map(s => s.dimension)).not.toContain('量')
    expect(NODE_MARK_SLOTS.map(s => s.dimension)).not.toContain('没画出来的线')
    expect(REST_MARKS).toBe(3)
  })

  it('受上限约束的只有状态与环，按 状态 ＞ 环；不超过上限时不动', () => {
    const d: NodeData = { ...base, cycle: 1, change: 'added' }
    expect(presentMarks(d)).toEqual(['state', 'cycle'])
    expect(restMarks(d, false)).toBe(d)
    expect(markShown(d, 'cycle')).toBe(true)
    expect(markShown({ restHidden: ['cycle'] }, 'cycle')).toBe(false)
  })
})

describe('L36 层的状态记号', () => {
  it('声明的层按确认状态：指纹一致为已确认，未确认与需复核为待确认；算出的层另有文字', async () => {
    const { LAYER_STATUS, layerStatusOf } = await import('../../src/layout/layout')
    expect(layerStatusOf('reviewed')).toBe('confirmed')
    expect(layerStatusOf('stale')).toBe('pending')
    expect(layerStatusOf('unreviewed')).toBe('pending')
    expect([LAYER_STATUS.computed.text, LAYER_STATUS.pending.text, LAYER_STATUS.confirmed.text]).toEqual(['算出', '待确认', '已确认'])
  })
})

describe('IA-8 线的预算提示（ADR-0095，W1；延续 L43、L63）', () => {
  it('只在超出预算时出（左下「这一层关系较多 · 关系总览 ›」）；折叠中的条数另给，组件另起一行', async () => {
    const { LINE_BUDGET, budgetLine } = await import('../../src/layout/layout')
    expect(LINE_BUDGET).toBe(15)
    expect(budgetLine({ shown: 15, actors: 2 })).toEqual({ over: false, shown: 15, actors: 2, budget: 15, folded: 0 })
    expect(budgetLine({ shown: 16, actors: 1, folded: 4 })).toEqual({ over: true, shown: 16, actors: 1, budget: 15, folded: 4 })
  })
})

describe('IA-7① 折叠中的线（ADR-0095，W1）', () => {
  it('只计至少一端折进「+N」的子模块对；两端都画着的带内直连不算；给出点开要展开的层', async () => {
    const { foldedLines } = await import('../../src/layout/layout')
    const graph = {
      mode: 'graph' as const,
      parentId: 'p',
      nodes: [{ id: 'p.a' }, { id: 'p.b' }, { id: 'more:p' }] as never,
      alias: { 'p.c': 'more:p', 'p.d': 'more:p' },
    }
    const pairs = [
      { from: 'p.c', to: 'p.d', count: 3 },
      { from: 'p.a', to: 'p.b', count: 5 },
    ]
    expect(foldedLines(graph, pairs, () => undefined)).toEqual({ total: 3, pairs: [pairs[0]], bands: ['p'] })
    const layered = { mode: 'layered' as const, parentId: 'r', nodes: [{ id: 's:x' }, { id: 'r.a' }] as never }
    const lp = [
      { from: 'r.a', to: 'r.h', count: 2 },
      { from: 'r.a', to: 'r.a2', count: 1 },
    ]
    // r.a2 也画着（核心）时不算折叠
    const withA2 = { ...layered, nodes: [...layered.nodes, { id: 'r.a2' }] as never }
    expect(foldedLines(withA2, lp, id => (id === 'r.h' ? 's:x' : undefined))).toEqual({ total: 2, pairs: [lp[0]], bands: ['s:x'] })
    expect(foldedLines(graph, [], () => undefined).total).toBe(0)
  })
})
