/** TD-6（ADR-0093，裁决 36）：热度排名——有代码的非根模块按改动次数降序，并列同名次，根与无代码为 null */
import { describe, expect, it } from 'vitest'
import { heatRank, type ModuleHistory } from '../../../src/model'

const h = (id: string, changes: number, lines = 10, direct = true): ModuleHistory => ({ id, direct, changes, fixes: 0, lines, heat: changes, fixHeat: 0, commits: [] })
const stats = (xs: ModuleHistory[]) => ({ modules: new Map(xs.map(x => [x.id, x])) })
const index = { rootId: 'sys' }

describe('TD-6 热度排名', () => {
  const s = stats([h('sys', 99), h('a', 9), h('b', 5), h('c', 5), h('d', 1), h('e', 30, 0)])
  it('按改动次数降序；并列同名次（1, 2, 2, 4）；名次的分母是参与排名的模块数', () => {
    expect(heatRank(s, index, 'a')).toEqual({ rank: 1, of: 4 })
    expect(heatRank(s, index, 'b')).toEqual({ rank: 2, of: 4 })
    expect(heatRank(s, index, 'c')).toEqual({ rank: 2, of: 4 })
    expect(heatRank(s, index, 'd')).toEqual({ rank: 4, of: 4 })
  })
  it('根不排名、不占名次；没有代码（行数 0）的模块不排名、不占名次', () => {
    expect(heatRank(s, index, 'sys')).toBeNull()
    expect(heatRank(s, index, 'e')).toBeNull()
  })
  it('审核 X5：纯容器（没有直接归属文件）不排名、不占名次', () => {
    const c = stats([h('a', 9), h('box', 50, 100, false), h('b', 5)])
    expect(heatRank(c, index, 'box')).toBeNull()
    expect(heatRank(c, index, 'a')).toEqual({ rank: 1, of: 2 })
  })
  it('没有演化数据或模块不在统计里为 null', () => {
    expect(heatRank(null, index, 'a')).toBeNull()
    expect(heatRank(s, index, 'zz')).toBeNull()
  })
})
