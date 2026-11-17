/**
 * LY-24（第二十四轮走查 W4、W5）：「改动」标签一行的措辞——芯片只写类别，标题「谁 → 去哪」，ID 小字；展开看几步。
 */
import { describe, expect, it } from 'vitest'
import { CHANGE_CHIP, changeRowTitle, changeSteps } from '../../src/components/tree/changeRow'

const names: Record<string, string> = { 'state.desk.actions': 'dispatch 与操作', 'state.desk.browse': '浏览', a: '甲', b: '乙' }
const nameOf = (id: string) => names[id] ?? id

describe('LY-24 改动行', () => {
  it('芯片只写类别（移动不带括号说明）', () => {
    expect(CHANGE_CHIP.moved).toBe('移动')
    expect(Object.values(CHANGE_CHIP).every(x => !x.includes('（'))).toBe(true)
  })
  it('移动：「谁 → 去哪」，ID 小字', () => {
    const it0 = {
      kind: 'moved' as const,
      entity: 'module' as const,
      id: 'state.desk.browse.actions',
      parts: [
        {
          kind: 'moved' as const,
          entity: 'module' as const,
          id: 'state.desk.browse.actions',
          name: 'dispatch 与操作',
          from: ['state.desk.actions'],
          parent: 'state.desk.browse',
          message: '移动 …',
        },
      ],
    }
    expect(changeRowTitle(it0, nameOf)).toEqual({ title: 'dispatch 与操作 → 浏览', sub: 'state.desk.browse.actions' })
  })
  it('合并、改 ID、修改的标题', () => {
    const part = (kind: 'merged' | 'renamed' | 'changed', extra: object) => ({ kind, entity: 'module' as const, id: 'n', name: '新', message: 'm', ...extra })
    expect(changeRowTitle({ kind: 'merged', entity: 'module', id: 'n', parts: [part('merged', { from: ['a', 'b'] })] }, nameOf).title).toBe('甲、乙 → 新')
    expect(changeRowTitle({ kind: 'renamed', entity: 'module', id: 'n', parts: [part('renamed', { from: ['a'] })] }, nameOf).sub).toBe('a → n')
    expect(
      changeRowTitle({ kind: 'changed', entity: 'module', id: 'n', fields: ['responsibility', 'abstraction'], parts: [part('changed', {})] }, nameOf).title,
    ).toBe('新：职责、原则')
  })
  it('展开看几步：每一步一句话', () => {
    expect(changeSteps({ parts: [{ message: '一' }, { message: '二' }] as never })).toEqual(['一', '二'])
  })
})
