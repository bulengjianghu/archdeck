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

describe('L43③、L63 线的预算提示（ADR-0086，裁决 33）', () => {
  it('统一一行「常显关系束 X / 15（含参与者 k 条）· 可在矩阵查到的未画 N 条」；不超时也写，超出或有带折叠时为提醒样式', async () => {
    const { LINE_BUDGET, budgetLine } = await import('../../src/layout/layout')
    expect(LINE_BUDGET).toBe(15)
    const root = budgetLine({ shown: 9, actors: 2, undrawn: 0 })
    expect(root.text).toBe('常显关系束 9 / 15（含参与者 2 条）· 可在矩阵查到的未画 0 条')
    expect(root.warn).toBe(false)
    expect(budgetLine({ shown: 13, actors: 0, undrawn: 0 }).text).toBe('常显关系束 13 / 15（含参与者）· 可在矩阵查到的未画 0 条')
    const over = budgetLine({ shown: 16, actors: 1, undrawn: 4 })
    expect(over.warn).toBe(true)
    expect(over.text).toBe('常显关系束 16 / 15（含参与者 1 条），超出预算 · 可在矩阵查到的未画 4 条')
    const folded = budgetLine({ shown: 7, actors: 1, undrawn: 35, folded: ['区块'] })
    expect(folded.text).toBe('区块带已折叠 · 常显关系束 7 / 15（含参与者 1 条）· 可在矩阵查到的未画 35 条')
    expect(folded.warn).toBe(true)
  })
})
